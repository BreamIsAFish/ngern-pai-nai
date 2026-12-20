import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../ai/ai_provider.dart';
import '../ai/ai_settings.dart';
import '../auth/google_auth_service.dart';
import '../categories/category.dart';
import '../imports/meowjot_csv_parser.dart';
import '../imports/meowjot_import_service.dart';
import '../receipts/receipt_image_store.dart';
import '../receipts/receipt_import_service.dart';
import '../receipts/receipt_batch_progress_store.dart';
import '../sheets/sheets_gateway.dart';
import '../tags/tag.dart';
import '../transactions/transaction.dart';
import 'bridge_message.dart';

class BridgeController {
  const BridgeController({
    required GoogleAuthService auth,
    required SheetsGateway sheets,
    AiSettingsStore? aiSettings,
    Future<void> Function()? openSettings,
    ReceiptImportService? receiptImports,
    ReceiptBatchProgressStore? receiptProgress,
    MeowJotImportService? meowJotImports,
  }) : _auth = auth,
       _sheets = sheets,
       _aiSettings = aiSettings,
       _openSettings = openSettings,
       _receiptImports = receiptImports,
       _receiptProgress = receiptProgress,
       _meowJotImports = meowJotImports;

  final GoogleAuthService _auth;
  final SheetsGateway _sheets;
  final AiSettingsStore? _aiSettings;
  final Future<void> Function()? _openSettings;
  final ReceiptImportService? _receiptImports;
  final ReceiptBatchProgressStore? _receiptProgress;
  final MeowJotImportService? _meowJotImports;

  Future<BridgeResponse> handleMessage(String message) async {
    var requestId = 'unknown';
    try {
      final decoded = jsonDecode(message);
      if (decoded is! Map<String, dynamic>) {
        throw const FormatException('Invalid bridge request.');
      }
      final request = BridgeRequest.fromJson(decoded);
      requestId = request.id;
      if (_isDataWrite(request.operation)) {
        try {
          final info = await _sheets.schemaInfo();
          final version = info['version'] as int?;
          if (version != null && version > (info['latest'] as int)) {
            throw const SheetReadOnly();
          }
          if (version != null &&
              version < (info['latest'] as int) &&
              _isUserDataWrite(request.operation)) {
            throw const SheetMigrationPending();
          }
        } on GoogleAuthRequired {
          // The operation below reports the normal sign-in error.
        } on SheetNotReady {
          // The operation below reports the normal sheet setup error.
        }
      }
      return BridgeResponse.success(
        id: request.id,
        data: await _route(request),
      );
    } on SheetRateLimited {
      return _failure(
        requestId,
        'RATE_LIMITED',
        'Google is busy. Try again in a minute.',
      );
    } on GoogleAuthCancelled {
      return _failure(
        requestId,
        'AUTH_CANCELLED',
        'Google connection was cancelled.',
      );
    } on GoogleAuthRequired {
      return _failure(
        requestId,
        'AUTH_REQUIRED',
        'Connect Google to continue.',
      );
    } on SheetNotReady {
      return _failure(
        requestId,
        'SHEET_NOT_READY',
        'Set up your Google Sheet first.',
      );
    } on SheetReadOnly {
      return _failure(
        requestId,
        'UPDATE_REQUIRED',
        'This sheet uses a newer schema. Update the app to make changes.',
      );
    } on SheetMigrationPending {
      return _failure(
        requestId,
        'MIGRATION_REQUIRED',
        'Upgrade your sheet before making changes.',
      );
    } on SheetFormatInvalid {
      return _failure(
        requestId,
        'SHEET_FORMAT_INVALID',
        'A Sheet tab has unexpected columns. Fix its header before continuing.',
      );
    } on AiNotConfigured {
      return _failure(
        requestId,
        'AI_NOT_CONFIGURED',
        'ตั้งค่าและตรวจสอบ API key ของผู้ให้บริการ AI ก่อน',
      );
    } on TransactionNotFound {
      return _failure(
        requestId,
        'NOT_FOUND',
        'That transaction no longer exists.',
      );
    } on ItemNotFound {
      return _failure(requestId, 'NOT_FOUND', 'That item no longer exists.');
    } on ItemInUse catch (error) {
      return _failure(
        requestId,
        'IN_USE',
        'This item has ${error.count} transaction${error.count == 1 ? '' : 's'} and cannot be deleted. Archive it to keep history.',
      );
    } on ItemLocked {
      return _failure(
        requestId,
        'ITEM_LOCKED',
        'Default categories cannot be changed.',
      );
    } on ItemLimitReached {
      return _failure(
        requestId,
        'LIMIT_REACHED',
        'This list has reached its item limit.',
      );
    } on DuplicateName {
      return _failure(
        requestId,
        'DUPLICATE_NAME',
        'That name is already in use.',
      );
    } on ReceiptDuplicate catch (error) {
      return _failure(
        requestId,
        'DUPLICATE_RECEIPT',
        'รายการนี้ซ้ำกับรายการที่มีอยู่',
        data: error.record.toJson(),
      );
    } on MeowJotImportInvalid catch (error) {
      return _failure(requestId, 'IMPORT_INVALID', error.message);
    } on FormatException catch (error) {
      return _failure(
        requestId,
        'INVALID_REQUEST',
        'Check the details and try again.',
        data: {
          'type': error.runtimeType.toString(),
          'message': error.toString(),
        },
      );
    } catch (error, stackTrace) {
      if (kDebugMode) {
        debugPrint('[BridgeController] request $requestId failed: $error');
        debugPrintStack(stackTrace: stackTrace);
      }
      return _failure(
        requestId,
        'UNEXPECTED',
        'Something went wrong. Please try again.',
        data: {
          'type': error.runtimeType.toString(),
          'message': error.toString(),
        },
      );
    }
  }

  Future<Object?> _route(BridgeRequest request) async {
    return switch (request.operation) {
      'app.capabilities' => {
        'ledgerVersion': 2,
        'configuredSheetTitle': SheetsGateway.spreadsheetName,
      },
      'app.getStatus' => _status(),
      'google.signIn' => _signIn(),
      'google.disconnect' => _disconnect(),
      'sheet.bootstrap' => _bootstrapSheet(),
      'sheet.restore' => _restoreSheet(),
      'sheet.createReplacement' => _createReplacementSheet(),
      'sheet.resetTransactions' => _resetTransactions(),
      'testData.clear' => _clearTestData(),
      'schema.getInfo' => _sheets.schemaInfo(forceRefresh: true),
      'schema.acquireLock' => _acquireSchemaLock(),
      'schema.releaseLock' => _releaseSchemaLock(request.payload),
      'schema.setVersion' => _setSchemaVersion(request.payload),
      'sheet.backupCopy' => _backupCopy(request.payload),
      'sheet.readWorkbook' => _readWorkbook(request.payload),
      'sheet.writeWorkbook' => _writeWorkbook(request.payload),
      'sheet.listTabs' => _sheets.listTabs(
        force: request.payload['force'] == true,
      ),
      'ai.getStatus' => _aiStatus(),
      'ai.openSettings' => _showAiSettings(),
      'receipts.acceptPrivacy' => _acceptReceiptPrivacy(),
      'receipts.pick' => _pickReceipts(request.payload),
      'receipts.process' => _processReceipt(request.payload),
      'receipts.cancel' => _cancelReceiptBatch(request.payload),
      'receipts.discard' => _discardReceiptBatch(request.payload),
      'receipts.takeInterrupted' => _takeInterruptedReceipts(),
      'imports.meowjot' => _importMeowJot(request.payload),
      'transactions.list' => _listTransactions(request.payload),
      'transactions.create' => _createTransaction(request.payload),
      'transactions.update' => _updateTransaction(request.payload),
      'transactions.delete' => _deleteTransaction(request.payload),
      'transactions.createGroup' => _createTransactionGroup(request.payload),
      'transactions.updateGroup' => _updateTransactionGroup(request.payload),
      'transactions.deleteGroup' => _deleteTransactionGroup(request.payload),
      'accounts.list' => _listLedgerTable('accounts'),
      'data.initialTables' => _initialTables(request.payload),
      'accounts.create' => _createLedgerItem(request.payload, 'account'),
      'accounts.update' => _updateLedgerItem(request.payload, 'account'),
      'accounts.reorder' => _reorderAccounts(request.payload),
      'accounts.delete' => _deleteLedgerItem(request.payload, 'account'),
      'holdings.list' => _listLedgerTable('holdings'),
      'holdings.create' => _createLedgerItem(request.payload, 'holding'),
      'holdings.update' => _updateLedgerItem(request.payload, 'holding'),
      'holdings.delete' => _deleteLedgerItem(request.payload, 'holding'),
      'prices.list' => _listPrices(request.payload),
      'prices.append' => _appendPrices(request.payload),
      'categories.list' => _listCategories(),
      'categories.create' => _createCategory(request.payload),
      'categories.update' => _updateCategory(request.payload),
      'categories.delete' => _deleteCategory(request.payload),
      'tags.list' => _listTags(),
      'tags.create' => _createTag(request.payload),
      'tags.update' => _updateTag(request.payload),
      'tags.delete' => _deleteTag(request.payload),
      _ => throw const FormatException('Unsupported bridge operation.'),
    };
  }

  bool _isDataWrite(String operation) =>
      operation.startsWith('transactions.create') ||
      operation.startsWith('transactions.update') ||
      operation.startsWith('transactions.delete') ||
      operation.startsWith('categories.create') ||
      operation.startsWith('categories.update') ||
      operation.startsWith('categories.delete') ||
      operation.startsWith('tags.create') ||
      operation.startsWith('tags.update') ||
      operation.startsWith('tags.delete') ||
      operation == 'schema.acquireLock' ||
      operation == 'schema.releaseLock' ||
      operation == 'schema.setVersion' ||
      operation == 'sheet.writeWorkbook' ||
      operation.startsWith('accounts.create') ||
      operation.startsWith('accounts.update') ||
      operation == 'accounts.reorder' ||
      operation.startsWith('accounts.delete') ||
      operation.startsWith('holdings.create') ||
      operation.startsWith('holdings.update') ||
      operation.startsWith('holdings.delete') ||
      operation == 'testData.clear' ||
      operation == 'prices.append' ||
      operation == 'imports.meowjot' ||
      operation == 'receipts.process';

  bool _isUserDataWrite(String operation) =>
      !operation.startsWith('schema.') &&
      operation != 'sheet.writeWorkbook' &&
      _isDataWrite(operation);

  Future<Map<String, dynamic>> _status({bool includeSchema = false}) async {
    final account = _auth.currentAccount ?? await _auth.restoreSession();
    final spreadsheetId = account == null
        ? null
        : await _sheets.storedSpreadsheetId(account.id);
    final sheetReady = spreadsheetId != null;
    final schema = sheetReady && includeSchema
        ? await _sheets.schemaInfo()
        : const <String, Object?>{};
    final version = schema['version'] as int?;
    final latest =
        schema['latest'] as int? ?? int.parse(SheetsGateway.schemaVersion);
    return {
      'signedIn': account != null,
      'sheetReady': sheetReady,
      if (account != null) 'accountEmail': account.email,
      if (sheetReady) 'spreadsheetName': SheetsGateway.spreadsheetName,
      if (spreadsheetId != null)
        'spreadsheetUrl': SheetsGateway.spreadsheetUrl(spreadsheetId),
      if (version != null) 'sheetSchemaVersion': version,
      if (schema['unsupportedMessage'] != null)
        'sheetSchemaMessage': schema['unsupportedMessage'],
      'readOnly':
          schema['unsupportedMessage'] != null ||
          (version != null && version > latest),
    };
  }

  Future<Map<String, dynamic>> _signIn() async {
    await _auth.signIn();
    return _status();
  }

  Future<Map<String, dynamic>> _disconnect() async {
    await _auth.disconnect();
    return {'signedIn': false, 'sheetReady': false};
  }

  Future<Map<String, dynamic>> _bootstrapSheet() async {
    try {
      await _sheets.bootstrap();
      return await _status(includeSchema: true);
    } on SchemaUpgradeRequired {
      return {...await _status(), 'schemaResetRequired': true};
    } on SpreadsheetTrashed catch (error) {
      return {
        ...await _status(),
        'sheetReady': false,
        'spreadsheetTrashed': true,
        'spreadsheetName': SheetsGateway.spreadsheetName,
        'spreadsheetUrl': SheetsGateway.spreadsheetUrl(error.spreadsheetId),
      };
    }
  }

  Future<Map<String, dynamic>> _resetTransactions() async {
    await _sheets.resetTransactionsForSchemaUpgrade();
    return _status(includeSchema: true);
  }

  Future<Map<String, dynamic>> _acquireSchemaLock() =>
      _sheets.acquireSchemaLock();
  Future<Map<String, dynamic>> _releaseSchemaLock(
    Map<String, dynamic> payload,
  ) async {
    await _sheets.releaseSchemaLock(_requiredString(payload, 'lockToken'));
    return {'released': true};
  }

  Future<Map<String, dynamic>> _setSchemaVersion(
    Map<String, dynamic> payload,
  ) async {
    final version = payload['version'];
    if (version is! int) throw const FormatException('Invalid schema version.');
    await _sheets.setSchemaVersion(version);
    return {'version': version};
  }

  Future<Map<String, dynamic>> _backupCopy(Map<String, dynamic> payload) async {
    final from = payload['from'];
    final to = payload['to'];
    if (from is! int || to is! int) {
      throw const FormatException('Invalid schema version.');
    }
    return {'url': await _sheets.backupCopy(from, to)};
  }

  Future<Map<String, dynamic>> _readWorkbook(
    Map<String, dynamic> payload,
  ) async => {
    'sheets': await _sheets.readWorkbook(_stringList(payload['sheetNames'])),
  };
  Future<Map<String, dynamic>> _writeWorkbook(
    Map<String, dynamic> payload,
  ) async {
    final workbook = _object(payload, 'workbook');
    final raw = workbook['sheets'];
    if (raw is! Map) throw const FormatException('Invalid workbook.');
    final sheets = <String, List<List<String>>>{};
    for (final entry in raw.entries) {
      if (entry.key is! String || entry.value is! List) {
        throw const FormatException('Invalid workbook.');
      }
      sheets[entry.key as String] = (entry.value as List).map((row) {
        if (row is! List || row.any((cell) => cell is! String)) {
          throw const FormatException('Invalid workbook row.');
        }
        return row.cast<String>();
      }).toList();
    }
    final deleteSheets =
        (payload['deleteSheets'] as List?)?.whereType<String>().toList() ??
        const <String>[];
    await _sheets.writeWorkbook(sheets, deleteSheets: deleteSheets);
    return {'written': sheets.keys.toList()};
  }

  Future<Map<String, dynamic>> _aiStatus() async {
    final store = _aiSettings;
    if (store == null) {
      return {
        'provider': AiProvider.openAi.id,
        'providerName': AiProvider.openAi.displayName,
        'configured': false,
        'verified': false,
        'model': AiProvider.openAi.defaultModel,
        'privacyNoticeSeen': false,
      };
    }
    return {
      ...(await store.read()).toJson(),
      'privacyNoticeSeen': await store.hasSeenPrivacyNotice(),
    };
  }

  Future<Map<String, dynamic>> _acceptReceiptPrivacy() async {
    final store = _aiSettings;
    if (store == null) throw const FormatException('Settings unavailable.');
    await store.markPrivacyNoticeSeen();
    return {'accepted': true};
  }

  Future<Map<String, dynamic>> _pickReceipts(
    Map<String, dynamic> payload,
  ) async {
    final imports = _receiptImports;
    if (imports == null) throw const FormatException('Importer unavailable.');
    return (await imports.pick(
      ReceiptImageSource.parse(_requiredString(payload, 'source')),
    )).toJson();
  }

  Future<Map<String, dynamic>> _processReceipt(
    Map<String, dynamic> payload,
  ) async {
    final imports = _receiptImports;
    if (imports == null) throw const FormatException('Importer unavailable.');
    return imports.process(
      batchId: _requiredString(payload, 'batchId'),
      imageId: _requiredString(payload, 'imageId'),
      accountId: _requiredString(payload, 'accountId'),
      holdingId: _requiredString(payload, 'holdingId'),
    );
  }

  Map<String, dynamic> _cancelReceiptBatch(Map<String, dynamic> payload) {
    final imports = _receiptImports;
    if (imports == null) throw const FormatException('Importer unavailable.');
    imports.cancel(_requiredString(payload, 'batchId'));
    return {'cancelled': true};
  }

  Future<Map<String, dynamic>> _discardReceiptBatch(
    Map<String, dynamic> payload,
  ) async {
    final imports = _receiptImports;
    if (imports == null) throw const FormatException('Importer unavailable.');
    await imports.discard(_requiredString(payload, 'batchId'));
    return {'discarded': true};
  }

  Future<Map<String, dynamic>> _takeInterruptedReceipts() async {
    final progress = _receiptProgress;
    return {'completed': await progress?.takeInterruptedCount() ?? 0};
  }

  Future<Map<String, dynamic>> _importMeowJot(
    Map<String, dynamic> payload,
  ) async {
    final imports = _meowJotImports;
    if (imports == null) throw const FormatException('Importer unavailable.');
    return (await imports.pickAndImport(
      accountId: _requiredString(payload, 'accountId'),
      holdingId: _requiredString(payload, 'holdingId'),
      priceCurrency: _requiredString(payload, 'priceCurrency'),
    )).toJson();
  }

  Future<Map<String, dynamic>> _showAiSettings() async {
    final open = _openSettings;
    if (open == null) throw const FormatException('Settings unavailable.');
    await open();
    return _aiStatus();
  }

  Future<Map<String, dynamic>> _restoreSheet() async {
    await _sheets.restoreStoredSpreadsheet();
    return _status(includeSchema: true);
  }

  Future<Map<String, dynamic>> _createReplacementSheet() async {
    await _sheets.createReplacementSpreadsheet();
    return _status(includeSchema: true);
  }

  Future<Map<String, dynamic>> _listTransactions(
    Map<String, dynamic> payload,
  ) async {
    final months = _stringList(payload['utcMonths']);
    final result = await _sheets.listTransactions(
      months,
      force: payload['force'] == true,
    );
    return {
      'transactions': result.records.map((record) => record.toJson()).toList(),
      'skippedRows': result.skippedRows,
    };
  }

  Future<Map<String, dynamic>> _createTransaction(
    Map<String, dynamic> payload,
  ) async {
    final input = TransactionInput.fromJson(_object(payload, 'transaction'));
    if (input.source != TransactionSource.manual) {
      throw const FormatException('Receipt imports use a separate operation.');
    }
    return (await _sheets.createTransaction(input)).toJson();
  }

  Future<Map<String, dynamic>> _updateTransaction(
    Map<String, dynamic> payload,
  ) async {
    final id = _requiredString(payload, 'id');
    final sourceUtcMonth = _requiredString(payload, 'sourceUtcMonth');
    final input = TransactionInput.fromJson(_object(payload, 'transaction'));
    return (await _sheets.updateTransaction(
      id: id,
      sourceUtcMonth: sourceUtcMonth,
      input: input,
    )).toJson();
  }

  Future<Map<String, dynamic>> _deleteTransaction(
    Map<String, dynamic> payload,
  ) async {
    final id = _requiredString(payload, 'id');
    await _sheets.deleteTransaction(
      id: id,
      utcMonth: _requiredString(payload, 'utcMonth'),
    );
    return {'id': id};
  }

  Future<Map<String, dynamic>> _createTransactionGroup(
    Map<String, dynamic> payload,
  ) async => {
    'legs': await _sheets.createTransactionGroup(_objectList(payload['legs'])),
  };
  Future<Map<String, dynamic>> _updateTransactionGroup(
    Map<String, dynamic> payload,
  ) async => {
    'legs': await _sheets.updateTransactionGroup(
      _requiredString(payload, 'groupId'),
      _objectList(payload['legs']),
    ),
  };
  Future<Map<String, dynamic>> _deleteTransactionGroup(
    Map<String, dynamic> payload,
  ) async {
    final groupId = _requiredString(payload, 'groupId');
    await _sheets.deleteTransactionGroup(groupId);
    return {'groupId': groupId};
  }

  Future<List<Map<String, dynamic>>> _listLedgerTable(String kind) async {
    final rows = kind == 'accounts'
        ? await _sheets.listAccounts()
        : await _sheets.listHoldings();
    return rows.map((row) => _wireFields(row, kind)).toList();
  }

  Future<Map<String, dynamic>> _initialTables(
    Map<String, dynamic> payload,
  ) async {
    final tables = await _sheets.listInitialTables(
      force: payload['force'] == true,
    );
    return {
      'accounts': tables['Accounts']!
          .map((row) => _wireFields(row, 'accounts'))
          .toList(),
      'holdings': tables['Holdings']!
          .map((row) => _wireFields(row, 'holdings'))
          .toList(),
      'prices': tables['Prices']!
          .map((row) => _wireFields(row, 'prices'))
          .toList(),
      'categories': tables['Categories']!
          .where((row) => row['id'] != '')
          .map(
            (row) => CategoryRecord.fromSheetRow(
              [
                'id',
                'name',
                'type',
                'icon_url',
                'is_default',
                'created_at',
                'updated_at',
              ].map((key) => row[key]).toList(),
            ).toJson(),
          )
          .toList(),
      'tags': tables['Tags']!
          .where((row) => row['id'] != '')
          .map(
            (row) => TagRecord.fromSheetRow(
              [
                'id',
                'name',
                'created_at',
                'updated_at',
              ].map((key) => row[key]).toList(),
            ).toJson(),
          )
          .toList(),
    };
  }

  Future<Map<String, dynamic>> _createLedgerItem(
    Map<String, dynamic> payload,
    String kind,
  ) async {
    final input = _object(payload, kind);
    final row = kind == 'account'
        ? await _sheets.createAccount(input)
        : await _sheets.createHolding(input);
    return _wireFields(row, kind == 'account' ? 'accounts' : 'holdings');
  }

  Future<Map<String, dynamic>> _updateLedgerItem(
    Map<String, dynamic> payload,
    String kind,
  ) async {
    final idKey = kind == 'account' ? 'accountId' : 'holdingId';
    final id = _requiredString(payload, idKey);
    final input = _object(payload, kind);
    final row = kind == 'account'
        ? await _sheets.updateAccount(id, input)
        : await _sheets.updateHolding(id, input);
    return _wireFields(row, kind == 'account' ? 'accounts' : 'holdings');
  }

  Future<Map<String, dynamic>> _reorderAccounts(
    Map<String, dynamic> payload,
  ) async {
    await _sheets.reorderAccounts(_stringList(payload['accountIds']));
    return {'reordered': true};
  }

  Future<Map<String, dynamic>> _deleteLedgerItem(
    Map<String, dynamic> payload,
    String kind,
  ) async {
    final idKey = kind == 'account' ? 'accountId' : 'holdingId';
    final id = _requiredString(payload, idKey);
    if (kind == 'account') {
      await _sheets.deleteAccount(id);
    } else {
      await _sheets.deleteHolding(id);
    }
    return {idKey: id};
  }

  Future<List<Map<String, dynamic>>> _listPrices(
    Map<String, dynamic> payload,
  ) async {
    final ids = payload['holdingIds'];
    final rows = await _sheets.listPrices(
      holdingIds: ids == null ? null : _stringList(ids),
    );
    return rows.map((row) => _wireFields(row, 'prices')).toList();
  }

  Future<Map<String, dynamic>> _appendPrices(
    Map<String, dynamic> payload,
  ) async => {
    'appended': await _sheets.appendPrices(_objectList(payload['prices'])),
  };

  Future<Map<String, dynamic>> _clearTestData() async {
    await _sheets.clearTestData();
    return {'cleared': true};
  }

  List<Map<String, dynamic>> _objectList(Object? value) {
    if (value is! List || value.any((item) => item is! Map)) {
      throw const FormatException('Invalid list.');
    }
    return value.map((item) => Map<String, dynamic>.from(item as Map)).toList();
  }

  Map<String, dynamic> _wireFields(Map<String, dynamic> row, String kind) {
    const mappings = <String, Map<String, String>>{
      'accounts': {
        'account_id': 'accountId',
        'base_currency': 'baseCurrency',
        'in_default_boundary': 'inDefaultBoundary',
      },
      'holdings': {
        'holding_id': 'holdingId',
        'account_id': 'accountId',
        'price_currency': 'priceCurrency',
        'track_profit': 'trackProfit',
      },
      'prices': {'holding_id': 'holdingId', 'price_currency': 'priceCurrency'},
    };
    final mapping = mappings[kind] ?? const <String, String>{};
    Object? convert(String key, Object? value) {
      if (key == 'in_default_boundary' ||
          key == 'archived' ||
          key == 'track_profit') {
        return value.toString().toLowerCase() == 'true';
      }
      if (key == 'order' || key == 'price') {
        return num.tryParse(value.toString()) ?? value;
      }
      if (key == 'account_id' && value.toString().isEmpty) return null;
      return value;
    }

    return {
      for (final entry in row.entries)
        mapping[entry.key] ?? entry.key: convert(entry.key, entry.value),
    };
  }

  Future<List<Map<String, dynamic>>> _listCategories() async =>
      (await _sheets.listCategories()).map((item) => item.toJson()).toList();
  Future<Map<String, dynamic>> _createCategory(
    Map<String, dynamic> payload,
  ) async => (await _sheets.createCategory(
    CategoryInput.fromJson(_object(payload, 'category')),
  )).toJson();
  Future<Map<String, dynamic>> _updateCategory(
    Map<String, dynamic> payload,
  ) async => (await _sheets.updateCategory(
    id: _requiredString(payload, 'id'),
    input: CategoryInput.fromJson(_object(payload, 'category')),
  )).toJson();
  Future<Map<String, dynamic>> _deleteCategory(
    Map<String, dynamic> payload,
  ) async {
    final id = _requiredString(payload, 'id');
    await _sheets.deleteCategory(id);
    return {'id': id};
  }

  Future<List<Map<String, dynamic>>> _listTags() async =>
      (await _sheets.listTags()).map((item) => item.toJson()).toList();
  Future<Map<String, dynamic>> _createTag(Map<String, dynamic> payload) async =>
      (await _sheets.createTag(
        TagInput.fromJson(_object(payload, 'tag')),
      )).toJson();
  Future<Map<String, dynamic>> _updateTag(Map<String, dynamic> payload) async =>
      (await _sheets.updateTag(
        id: _requiredString(payload, 'id'),
        input: TagInput.fromJson(_object(payload, 'tag')),
      )).toJson();
  Future<Map<String, dynamic>> _deleteTag(Map<String, dynamic> payload) async {
    final id = _requiredString(payload, 'id');
    await _sheets.deleteTag(id);
    return {'id': id};
  }

  Map<String, dynamic> _object(Map<String, dynamic> payload, String key) {
    final value = payload[key];
    if (value is! Map) throw const FormatException('Missing object.');
    return Map<String, dynamic>.from(value);
  }

  String _requiredString(Map<String, dynamic> payload, String key) {
    final value = payload[key];
    if (value is! String || value.isEmpty) {
      throw const FormatException('Missing value.');
    }
    return value;
  }

  List<String> _stringList(Object? value) {
    if (value is! List || value.any((item) => item is! String)) {
      throw const FormatException('Invalid list.');
    }
    return value.cast<String>();
  }

  BridgeResponse _failure(
    String id,
    String code,
    String message, {
    Object? data,
  }) => BridgeResponse.failure(
    id: id,
    error: BridgeError(code: code, message: message, data: data),
  );
}

class SheetReadOnly implements Exception {
  const SheetReadOnly();
}

class SheetMigrationPending implements Exception {
  const SheetMigrationPending();
}
