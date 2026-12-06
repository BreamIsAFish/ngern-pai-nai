import 'dart:async';

import 'package:flutter/foundation.dart' show visibleForTesting;
import 'package:googleapis/drive/v3.dart' as drive;
import 'package:googleapis/sheets/v4.dart' as sheets;
import 'package:uuid/uuid.dart';

import '../auth/google_auth_service.dart';
import '../categories/category.dart';
import '../categories/default_categories.dart';
import '../categories/reconcile_default_categories.dart';
import '../receipts/receipt_duplicate.dart';
import '../storage/spreadsheet_store.dart';
import '../tags/tag.dart';
import '../transactions/transaction.dart';

class SheetsGateway {
  SheetsGateway({
    required GoogleAuthService auth,
    required SpreadsheetStore store,
    Uuid uuid = const Uuid(),
  }) : _auth = auth,
       _store = store,
       _uuid = uuid;

  static const defaultSpreadsheetName = 'NgernPaiNai_data';
  static const spreadsheetName = String.fromEnvironment(
    'SPREADSHEET_NAME',
    defaultValue: defaultSpreadsheetName,
  );
  static const categoriesSheet = 'Categories';
  static const tagsSheet = 'Tags';
  static const metadataSheet = '_Metadata';
  static const latestSchemaVersion = 4;
  static const schemaVersion = '$latestSchemaVersion';
  static const legacyTransactionHeaders = [
    'id',
    'date',
    'time',
    'type',
    'category',
    'tag',
    'amount',
    'note',
    'destination',
    'transaction_number',
    'source',
    'date_inferred',
    'created_at',
    'updated_at',
  ];
  static const transactionHeaders = [
    ...legacyTransactionHeaders,
    'group_id',
    'direction',
    'account_id',
    'holding_id',
    'qty',
    'unit_price',
    'price_currency',
    'evidence_url',
  ];
  static const categoryHeaders = [
    'id',
    'name',
    'type',
    'icon_url',
    'is_default',
    'created_at',
    'updated_at',
  ];
  static const tagHeaders = ['id', 'name', 'created_at', 'updated_at'];
  static const accountHeaders = [
    'account_id',
    'name',
    'base_currency',
    'in_default_boundary',
    'order',
    'archived',
  ];
  static const holdingHeaders = [
    'holding_id',
    'account_id',
    'symbol',
    'name',
    'unit',
    'price_currency',
    'asset_class',
    'archived',
    'track_profit',
  ];
  static const priceHeaders = [
    'date',
    'holding_id',
    'price',
    'price_currency',
    'source',
  ];

  final GoogleAuthService _auth;
  final SpreadsheetStore _store;
  final Uuid _uuid;
  Future<void> _receiptWriteTail = Future<void>.value();

  Future<bool> hasStoredSpreadsheet(String accountId) async =>
      await _store.read(accountId, spreadsheetName: spreadsheetName) != null;

  Future<String?> storedSpreadsheetId(String accountId) =>
      _store.read(accountId, spreadsheetName: spreadsheetName);

  static String spreadsheetUrl(String spreadsheetId) =>
      'https://docs.google.com/spreadsheets/d/$spreadsheetId/edit';

  Future<Map<String, Object?>> schemaInfo() async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheet = await api.spreadsheets.get(id);
      if (!(spreadsheet.sheets?.any(
            (sheet) => sheet.properties?.title == metadataSheet,
          ) ??
          false)) {
        return {
          'version': null,
          'latest': int.parse(schemaVersion),
          'locked': false,
        };
      }
      final values = await api.spreadsheets.values.get(
        id,
        '$metadataSheet!A:B',
      );
      final metadata = <String, String>{};
      String? activeLockAt;
      String? activeLockToken;
      for (final row in values.values ?? const <List<Object?>>[]) {
        if (row.length < 2) continue;
        final key = row[0].toString();
        final value = row[1].toString();
        if (key == 'migration_lock' && value.isNotEmpty) {
          final parts = value.split('|');
          final parsed = DateTime.tryParse(parts.first)?.toUtc();
          if (parsed != null &&
              DateTime.now().toUtc().difference(parsed) <
                  const Duration(minutes: 10)) {
            activeLockAt ??= parsed.toIso8601String();
            activeLockToken ??= parts.length > 1 ? parts[1] : null;
          }
        }
        metadata[key] = value;
      }
      final locked = activeLockAt != null;
      return {
        'version': int.tryParse(metadata['schema_version'] ?? ''),
        'latest': int.parse(schemaVersion),
        'locked': locked,
        if (locked) 'lockedAt': activeLockAt,
        if (activeLockToken != null) 'lockToken': activeLockToken,
      };
    } finally {
      client.close();
    }
  }

  Future<Map<String, Object?>> acquireSchemaLock() async {
    final info = await schemaInfo();
    if (info['locked'] == true) return {'acquired': false};
    final token = _uuid.v4();
    final stamp = DateTime.now().toUtc().toIso8601String();
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      await sheets.SheetsApi(client).spreadsheets.values.append(
        sheets.ValueRange(
          values: [
            ['migration_lock', '$stamp|$token'],
          ],
        ),
        id,
        '$metadataSheet!A:B',
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
      );
    } finally {
      client.close();
    }
    final verify = await schemaInfo();
    if (verify['lockToken'] == token) {
      return {'acquired': true, 'lockToken': token, 'lockedAt': stamp};
    }
    await _releaseSchemaLockRow(token);
    return {'acquired': false};
  }

  Future<void> releaseSchemaLock(String token) => _releaseSchemaLockRow(token);

  Future<void> _releaseSchemaLockRow(String token) async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final rows =
          (await api.spreadsheets.values.get(
            id,
            '$metadataSheet!A:B',
          )).values ??
          const <List<Object?>>[];
      final index = rows.indexWhere(
        (row) =>
            row.length > 1 &&
            row[0].toString() == 'migration_lock' &&
            row[1].toString().endsWith('|$token'),
      );
      if (index >= 0) {
        await api.spreadsheets.values.update(
          sheets.ValueRange(
            values: [
              ['migration_lock', ''],
            ],
          ),
          id,
          '$metadataSheet!A${index + 1}:B${index + 1}',
          valueInputOption: 'RAW',
        );
      }
    } finally {
      client.close();
    }
  }

  Future<void> setSchemaVersion(int version) async {
    if (version < 0 || version > int.parse(schemaVersion)) {
      throw const FormatException('Invalid schema version.');
    }
    await _writeMetadataValue('schema_version', '$version');
  }

  Future<void> _writeMetadataValue(String key, String value) async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final rows =
          (await api.spreadsheets.values.get(
            id,
            '$metadataSheet!A:B',
          )).values ??
          const <List<Object?>>[];
      final index = rows.indexWhere(
        (row) => row.isNotEmpty && row[0].toString() == key,
      );
      final rowNumber = index >= 0 ? index + 1 : rows.length + 1;
      await api.spreadsheets.values.update(
        sheets.ValueRange(
          values: [
            [key, value],
          ],
        ),
        id,
        '$metadataSheet!A$rowNumber:B$rowNumber',
        valueInputOption: 'RAW',
      );
    } finally {
      client.close();
    }
  }

  Future<String> backupCopy(int from, int to) async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final stamp = DateTime.now().toUtc().toIso8601String().replaceAll(
        ':',
        '-',
      );
      final file = await drive.DriveApi(client).files.copy(
        drive.File(name: '$spreadsheetName backup before v$from→v$to $stamp'),
        id,
        $fields: 'id,name,webViewLink',
      );
      return file.webViewLink ?? spreadsheetUrl(file.id ?? id);
    } finally {
      client.close();
    }
  }

  Future<Map<String, List<List<String>>>> readWorkbook(
    List<String> names,
  ) async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final result = <String, List<List<String>>>{};
      for (final name in names) {
        final rows =
            (await api.spreadsheets.values.get(
              id,
              "'${name.replaceAll("'", "''")}'",
            )).values ??
            const <List<Object?>>[];
        result[name] = rows
            .map((row) => row.map((cell) => cell?.toString() ?? '').toList())
            .toList();
      }
      return result;
    } finally {
      client.close();
    }
  }

  Future<List<String>> listTabs() async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final spreadsheet = await sheets.SheetsApi(client).spreadsheets.get(id);
      return spreadsheet.sheets
              ?.map((sheet) => sheet.properties?.title)
              .whereType<String>()
              .toList() ??
          <String>[];
    } finally {
      client.close();
    }
  }

  Future<void> writeWorkbook(Map<String, List<List<String>>> workbook) async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheet = await api.spreadsheets.get(id);
      final titles =
          spreadsheet.sheets
              ?.map((s) => s.properties?.title)
              .whereType<String>()
              .toSet() ??
          <String>{};
      for (final entry in workbook.entries) {
        if (!titles.contains(entry.key)) await _addSheet(api, id, entry.key);
        // A bare sheet name covers the whole grid; A:ZZ fails on 26-column tabs.
        final range = "'${entry.key.replaceAll("'", "''")}'";
        await api.spreadsheets.values.clear(
          sheets.ClearValuesRequest(),
          id,
          range,
        );
        if (entry.value.isNotEmpty) {
          await api.spreadsheets.values.update(
            sheets.ValueRange(values: entry.value),
            id,
            range,
            valueInputOption: 'RAW',
          );
        }
      }
    } finally {
      client.close();
    }
  }

  Future<List<Map<String, dynamic>>> listAccounts() =>
      _listTable('Accounts', accountHeaders);
  Future<List<Map<String, dynamic>>> listHoldings() =>
      _listTable('Holdings', holdingHeaders);
  Future<List<Map<String, dynamic>>> listPrices({
    List<String>? holdingIds,
  }) async {
    final rows = await _listTable('Prices', priceHeaders);
    return rows
        .where(
          (row) => holdingIds == null || holdingIds.contains(row['holding_id']),
        )
        .toList();
  }

  Future<Map<String, dynamic>> createAccount(Map<String, dynamic> input) async {
    final row = Map<String, dynamic>.from(input);
    if (row['accountId'] == null) {
      final base = (row['name']?.toString() ?? 'account')
          .toLowerCase()
          .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
          .replaceAll(RegExp(r'^-|-$'), '');
      final existing = (await listAccounts())
          .map((account) => account['account_id'].toString())
          .toSet();
      var candidate = base.isEmpty ? 'account' : base;
      var suffix = 2;
      while (existing.contains(candidate)) {
        candidate = '${base.isEmpty ? 'account' : base}-$suffix';
        suffix++;
      }
      row['accountId'] = candidate;
    }
    final mapped = <String, Object?>{
      'account_id': row['accountId'],
      'name': row['name'],
      'base_currency': row['baseCurrency'],
      'in_default_boundary': row['inDefaultBoundary'] == true
          ? 'TRUE'
          : 'FALSE',
      'order': row['order'] ?? 0,
      'archived': row['archived'] == true ? 'TRUE' : 'FALSE',
    };
    await _appendTable('Accounts', accountHeaders, mapped);
    return {...row, 'accountId': row['accountId']};
  }

  Future<Map<String, dynamic>> updateAccount(
    String id,
    Map<String, dynamic> input,
  ) => _updateTable('Accounts', accountHeaders, 'account_id', id, {
    if (input.containsKey('name')) 'name': input['name'],
    if (input.containsKey('baseCurrency'))
      'base_currency': input['baseCurrency'],
    if (input.containsKey('inDefaultBoundary'))
      'in_default_boundary': input['inDefaultBoundary'] == true
          ? 'TRUE'
          : 'FALSE',
    if (input.containsKey('order')) 'order': input['order'],
    if (input.containsKey('archived'))
      'archived': input['archived'] == true ? 'TRUE' : 'FALSE',
  });

  Future<Map<String, dynamic>> createHolding(Map<String, dynamic> input) async {
    final row = Map<String, dynamic>.from(input);
    row['holdingId'] ??=
        '${row['accountId'] ?? 'global'}-${row['symbol'] ?? row['name']}'
            .toString()
            .toLowerCase()
            .replaceAll(RegExp(r'[^a-z0-9]+'), '-');
    await _appendTable('Holdings', holdingHeaders, {
      'holding_id': row['holdingId'],
      'account_id': row['accountId'] ?? '',
      'symbol': row['symbol'],
      'name': row['name'],
      'unit': row['unit'] ?? '',
      'price_currency': row['priceCurrency'],
      'asset_class': row['assetClass'],
      'archived': row['archived'] == true ? 'TRUE' : 'FALSE',
      'track_profit': _holdingTrackProfit(row),
    });
    row['trackProfit'] = _holdingTrackProfit(row) == 'TRUE';
    return row;
  }

  Future<Map<String, dynamic>> updateHolding(
    String id,
    Map<String, dynamic> input,
  ) => _updateTable('Holdings', holdingHeaders, 'holding_id', id, {
    if (input.containsKey('accountId')) 'account_id': input['accountId'],
    if (input.containsKey('symbol')) 'symbol': input['symbol'],
    if (input.containsKey('name')) 'name': input['name'],
    if (input.containsKey('unit')) 'unit': input['unit'],
    if (input.containsKey('priceCurrency'))
      'price_currency': input['priceCurrency'],
    if (input.containsKey('assetClass')) 'asset_class': input['assetClass'],
    if (input.containsKey('archived'))
      'archived': input['archived'] == true ? 'TRUE' : 'FALSE',
    if (input.containsKey('trackProfit'))
      'track_profit': input['trackProfit'] == true ? 'TRUE' : 'FALSE',
  });

  Future<void> deleteAccount(String id) async {
    final accountRows = await _readRows(
      'Accounts',
      'A2:F',
      headers: accountHeaders,
    );
    final accountIndex = accountRows.indexWhere(
      (row) => row.isNotEmpty && row[0].toString() == id,
    );
    if (accountIndex < 0) throw const ItemNotFound();
    final holdingRows = await _readRows(
      'Holdings',
      'A2:I',
      headers: holdingHeaders,
    );
    final owned = <({String id, int rowNumber})>[];
    for (var index = 0; index < holdingRows.length; index++) {
      final row = holdingRows[index];
      if (row.length > 1 && row[1].toString() == id) {
        owned.add((id: row[0].toString(), rowNumber: index + 2));
      }
    }
    final holdingIds = owned.map((holding) => holding.id).toSet();
    final references = await _transactionReferences(
      accountId: id,
      holdingIds: holdingIds,
    );
    if (references > 0) throw ItemInUse(references);

    for (final holding in owned.reversed) {
      await _deleteKnownRow('Holdings', holding.rowNumber);
    }
    await _deleteKnownRow('Accounts', accountIndex + 2);
  }

  Future<void> deleteHolding(String id) async {
    final rows = await _readRows('Holdings', 'A2:I', headers: holdingHeaders);
    final index = rows.indexWhere(
      (row) => row.isNotEmpty && row[0].toString() == id,
    );
    if (index < 0) throw const ItemNotFound();
    final references = await _transactionReferences(holdingIds: {id});
    if (references > 0) throw ItemInUse(references);
    await _deleteKnownRow('Holdings', index + 2);
  }

  Future<int> _transactionReferences({
    String? accountId,
    Set<String> holdingIds = const {},
  }) async {
    final tabs = (await listTabs()).where(
      (title) => RegExp(r'^Transactions_\d{4}_\d{2}$').hasMatch(title),
    );
    if (tabs.isEmpty) return 0;
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    var count = 0;
    try {
      final api = sheets.SheetsApi(client);
      for (final title in tabs) {
        final values = (await api.spreadsheets.values.get(
          spreadsheetId,
          "'$title'",
        )).values;
        if (values == null || values.length < 2) continue;
        count += transactionReferenceCount(
          rows: values,
          accountId: accountId,
          holdingIds: holdingIds,
        );
      }
    } finally {
      client.close();
    }
    return count;
  }

  @visibleForTesting
  static int transactionReferenceCount({
    required List<List<Object?>> rows,
    String? accountId,
    Set<String> holdingIds = const {},
  }) {
    if (rows.length < 2) return 0;
    final headers = rows.first.map((value) => value?.toString() ?? '').toList();
    final accountColumn = headers.indexOf('account_id');
    final holdingColumn = headers.indexOf('holding_id');
    return rows.skip(1).where((row) {
      final account = accountColumn >= 0 && accountColumn < row.length
          ? row[accountColumn]?.toString()
          : null;
      final holding = holdingColumn >= 0 && holdingColumn < row.length
          ? row[holdingColumn]?.toString()
          : null;
      return (accountId != null && account == accountId) ||
          (holding != null && holdingIds.contains(holding));
    }).length;
  }

  String _holdingTrackProfit(Map<String, dynamic> row) {
    if (row['trackProfit'] is bool) {
      return row['trackProfit'] == true ? 'TRUE' : 'FALSE';
    }
    final assetClass = row['assetClass']?.toString() ?? '';
    final currency = row['priceCurrency']?.toString().toUpperCase() ?? '';
    return assetClass == 'us_stock' ||
            assetClass == 'gold' ||
            assetClass == 'other' ||
            (assetClass == 'cash' && currency != 'THB')
        ? 'TRUE'
        : 'FALSE';
  }

  Future<int> appendPrices(List<Map<String, dynamic>> input) async {
    if (input.isEmpty) return 0;
    final rows = input
        .map(
          (row) => [
            row['date'],
            row['holdingId'],
            row['price'],
            row['priceCurrency'],
            row['source'] ?? 'manual',
          ],
        )
        .toList();
    await _appendRows('Prices', priceHeaders, rows);
    return rows.length;
  }

  Future<List<Map<String, dynamic>>> createTransactionGroup(
    List<Map<String, dynamic>> legs,
  ) async => _writeTransactionGroup(legs);
  Future<List<Map<String, dynamic>>> updateTransactionGroup(
    String groupId,
    List<Map<String, dynamic>> legs,
  ) async => _writeTransactionGroup(legs, replaceGroupId: groupId);
  Future<void> deleteTransactionGroup(String groupId) async {
    await _writeTransactionGroup(const [], replaceGroupId: groupId);
  }

  Future<List<Map<String, dynamic>>> _writeTransactionGroup(
    List<Map<String, dynamic>> legs, {
    String? replaceGroupId,
  }) async {
    if (legs.isEmpty && replaceGroupId == null) {
      throw const FormatException(
        'A transaction group needs at least one leg.',
      );
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheet = await api.spreadsheets.get(spreadsheetId);
      final titles =
          spreadsheet.sheets
              ?.map((sheet) => sheet.properties?.title)
              .whereType<String>()
              .toSet() ??
          <String>{};
      final transactionTabs = titles
          .where((title) => title.startsWith('Transactions_'))
          .toList();
      final deletesByTab = <String, List<int>>{};
      if (replaceGroupId != null) {
        for (final title in transactionTabs) {
          await _validateHeader(api, spreadsheetId, title, transactionHeaders);
          final values =
              (await api.spreadsheets.values.get(
                spreadsheetId,
                '$title!A2:V',
              )).values ??
              const <List<Object?>>[];
          for (var i = 0; i < values.length; i++) {
            final row = values[i];
            final rowGroupId = row.length > 14 ? row[14].toString() : '';
            // Legacy rows have no group id; their own id stands for the group.
            final legacyMatch =
                rowGroupId.isEmpty &&
                row.isNotEmpty &&
                row[0].toString() == replaceGroupId;
            if (rowGroupId == replaceGroupId || legacyMatch) {
              deletesByTab.putIfAbsent(title, () => []).add(i + 2);
            }
          }
        }
      }
      final groupId = replaceGroupId ?? _uuid.v4();
      final rowsByTab = <String, List<List<Object?>>>{};
      final records = <Map<String, dynamic>>[];
      for (final leg in legs) {
        final date = leg['date']?.toString() ?? '';
        if (DateTime.tryParse(date) == null ||
            leg['direction'] != 'ADD' && leg['direction'] != 'REMOVE' ||
            (leg['qty'] as num?) == null ||
            (leg['qty'] as num) <= 0) {
          throw const FormatException('Invalid transaction leg.');
        }
        final tab = transactionSheet(
          '${date.substring(0, 4)}_${date.substring(5, 7)}',
        );
        if (!titles.contains(tab) && !rowsByTab.containsKey(tab)) {
          await _addSheet(api, spreadsheetId, tab);
          await _writeHeader(api, spreadsheetId, tab, transactionHeaders);
        }
        final id = _uuid.v4();
        final now = DateTime.now().toUtc().toIso8601String();
        final direction = leg['direction'].toString();
        final qty = (leg['qty'] as num).toDouble();
        final record = <String, dynamic>{...leg, 'id': id, 'groupId': groupId};
        records.add(record);
        rowsByTab.putIfAbsent(tab, () => []).add([
          id,
          date,
          (leg['time'] ?? '00:00:00'),
          direction == 'ADD' ? 'income' : 'expense',
          leg['category'] ?? '',
          leg['tag'] ?? '',
          qty * ((leg['unitPrice'] as num?)?.toDouble() ?? 1),
          leg['note'] ?? '',
          leg['destination'] ?? '',
          leg['transactionNumber'] ?? '',
          leg['source'] == 'receipt_ai' ? 'receipt_ai' : 'manual',
          leg['dateInferred'] == true,
          now,
          now,
          groupId,
          direction,
          leg['accountId'] ?? '',
          leg['holdingId'] ?? '',
          qty,
          leg['unitPrice'] ?? 1,
          leg['priceCurrency'] ?? 'THB',
          leg['evidenceUrl'] ?? '',
        ]);
      }
      for (final entry in deletesByTab.entries) {
        entry.value.sort((a, b) => b.compareTo(a));
        for (final rowNumber in entry.value) {
          await _deleteRow(
            api: api,
            spreadsheetId: spreadsheetId,
            sheetTitle: entry.key,
            rowNumber: rowNumber,
          );
        }
      }
      final data = <sheets.ValueRange>[];
      for (final entry in rowsByTab.entries) {
        final existing =
            (await api.spreadsheets.values.get(
              spreadsheetId,
              '${entry.key}!A:A',
            )).values?.length ??
            0;
        data.add(
          sheets.ValueRange(
            range:
                '${entry.key}!A${existing + 1}:V${existing + entry.value.length}',
            values: entry.value,
          ),
        );
      }
      if (data.isNotEmpty) {
        await api.spreadsheets.values.batchUpdate(
          sheets.BatchUpdateValuesRequest(valueInputOption: 'RAW', data: data),
          spreadsheetId,
        );
      }
      return records;
    } finally {
      client.close();
    }
  }

  Future<List<Map<String, dynamic>>> _listTable(
    String title,
    List<String> headers,
  ) async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      await _ensureWorksheet(api, id, title, headers);
      final values =
          (await api.spreadsheets.values.get(
            id,
            '$title!A2:${_columnFor(headers.length)}',
          )).values ??
          const <List<Object?>>[];
      return values
          .map(
            (row) => {
              for (var i = 0; i < headers.length; i++)
                headers[i]: i < row.length ? row[i]?.toString() ?? '' : '',
            },
          )
          .toList();
    } finally {
      client.close();
    }
  }

  Future<void> _appendTable(
    String title,
    List<String> headers,
    Map<String, Object?> values,
  ) => _appendRows(title, headers, [
    headers.map((key) => values[key] ?? '').toList(),
  ]);

  Future<void> _appendRows(
    String title,
    List<String> headers,
    List<List<Object?>> rows,
  ) async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      await _ensureWorksheet(api, id, title, headers);
      await api.spreadsheets.values.append(
        sheets.ValueRange(values: rows),
        id,
        '$title!A:${_columnFor(headers.length)}',
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
      );
    } finally {
      client.close();
    }
  }

  Future<Map<String, dynamic>> _updateTable(
    String title,
    List<String> headers,
    String idHeader,
    String id,
    Map<String, Object?> updates,
  ) async {
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      await _validateHeader(api, spreadsheetId, title, headers);
      final rows =
          (await api.spreadsheets.values.get(
            spreadsheetId,
            '$title!A2:${_columnFor(headers.length)}',
          )).values ??
          const <List<Object?>>[];
      final index = rows.indexWhere(
        (row) =>
            row.isNotEmpty && row[headers.indexOf(idHeader)].toString() == id,
      );
      if (index < 0) throw const ItemNotFound();
      final row = List<Object?>.generate(
        headers.length,
        (i) => i < rows[index].length ? rows[index][i] : '',
      );
      for (final entry in updates.entries) {
        final at = headers.indexOf(entry.key);
        if (at >= 0) row[at] = entry.value;
      }
      await api.spreadsheets.values.update(
        sheets.ValueRange(values: [row]),
        spreadsheetId,
        '$title!A${index + 2}:${_columnFor(headers.length)}${index + 2}',
        valueInputOption: 'RAW',
      );
      return {for (var i = 0; i < headers.length; i++) headers[i]: row[i]};
    } finally {
      client.close();
    }
  }

  Future<String> bootstrap() async {
    final account = _auth.currentAccount ?? await _auth.restoreSession();
    if (account == null) throw const GoogleAuthRequired();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final driveApi = drive.DriveApi(client);
      var spreadsheetId = await _store.read(
        account.id,
        spreadsheetName: spreadsheetName,
      );
      if (spreadsheetId != null) {
        try {
          final file =
              await driveApi.files.get(
                    spreadsheetId,
                    $fields: 'id,name,mimeType,trashed',
                  )
                  as drive.File;
          if (isFileTrashed(file)) throw SpreadsheetTrashed(spreadsheetId);
          await api.spreadsheets.get(spreadsheetId);
        } on SpreadsheetTrashed {
          rethrow;
        } catch (_) {
          await _store.delete(account.id, spreadsheetName: spreadsheetName);
          spreadsheetId = null;
        }
      }
      spreadsheetId ??= await _findSpreadsheet(driveApi);
      final isNew = spreadsheetId == null;
      spreadsheetId ??= await _createSpreadsheet(api);
      await _store.write(
        accountId: account.id,
        spreadsheetId: spreadsheetId,
        spreadsheetName: spreadsheetName,
      );
      await _initializeSchema(api, spreadsheetId, allowReset: isNew);
      return spreadsheetId;
    } finally {
      client.close();
    }
  }

  Future<String> restoreStoredSpreadsheet() async {
    final account = _auth.currentAccount ?? await _auth.restoreSession();
    if (account == null) throw const GoogleAuthRequired();
    final spreadsheetId = await _store.read(
      account.id,
      spreadsheetName: spreadsheetName,
    );
    if (spreadsheetId == null) throw const SheetNotReady();
    final client = await _auth.authenticatedClient();
    try {
      await drive.DriveApi(client).files.update(
        drive.File(trashed: false),
        spreadsheetId,
        $fields: 'id,trashed',
      );
    } finally {
      client.close();
    }
    return bootstrap();
  }

  Future<String> createReplacementSpreadsheet() async {
    final account = _auth.currentAccount ?? await _auth.restoreSession();
    if (account == null) throw const GoogleAuthRequired();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheetId = await _createSpreadsheet(api);
      await _initializeSchema(api, spreadsheetId, allowReset: true);
      await _store.write(
        accountId: account.id,
        spreadsheetId: spreadsheetId,
        spreadsheetName: spreadsheetName,
      );
      return spreadsheetId;
    } finally {
      client.close();
    }
  }

  static bool isFileTrashed(drive.File file) => file.trashed ?? false;

  Future<void> resetTransactionsForSchemaUpgrade() async {
    final info = await schemaInfo();
    final version = info['version'] as int?;
    if (version != null && version >= 3) {
      throw const FormatException(
        'The schema reset is only available for legacy sheets.',
      );
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      await _initializeSchema(
        sheets.SheetsApi(client),
        spreadsheetId,
        allowReset: true,
      );
    } finally {
      client.close();
    }
  }

  Future<TransactionListResult> listTransactions(List<String> utcMonths) async {
    if (utcMonths.isEmpty ||
        utcMonths.length > 12 ||
        utcMonths.any((month) => !_validMonth(month))) {
      throw const FormatException('Invalid month range.');
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheet = await api.spreadsheets.get(spreadsheetId);
      final titles =
          spreadsheet.sheets
              ?.map((sheet) => sheet.properties?.title)
              .whereType<String>()
              .toSet() ??
          <String>{};
      final records = <TransactionRecord>[];
      var skippedRows = 0;
      for (final month in utcMonths.toSet()) {
        final title = transactionSheet(month);
        if (!titles.contains(title)) continue;
        await _validateHeader(api, spreadsheetId, title, transactionHeaders);
        final result = await api.spreadsheets.values.get(
          spreadsheetId,
          '$title!A2:V',
        );
        for (final row in result.values ?? const <List<Object?>>[]) {
          if (row.isEmpty || row.first.toString().isEmpty) continue;
          try {
            records.add(TransactionRecord.fromSheetRow(row));
          } on FormatException {
            skippedRows++;
          }
        }
      }
      records.sort(
        (a, b) => b.input.utcDateTime.compareTo(a.input.utcDateTime),
      );
      return TransactionListResult(records: records, skippedRows: skippedRows);
    } finally {
      client.close();
    }
  }

  /// Appends imported records to their UTC month tabs and skips existing IDs.
  Future<TransactionImportResult> importTransactions(
    List<TransactionRecord> records,
  ) async {
    if (records.isEmpty) {
      return const TransactionImportResult(imported: 0, duplicates: 0);
    }
    final inputIds = records.map((record) => record.id).toList();
    if (inputIds.toSet().length != inputIds.length) {
      throw const FormatException('Imported transaction IDs must be unique.');
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheet = await api.spreadsheets.get(spreadsheetId);
      final titles =
          spreadsheet.sheets
              ?.map((sheet) => sheet.properties?.title)
              .whereType<String>()
              .toSet() ??
          <String>{};
      final transactionTitles = titles
          .where((title) => title.startsWith('Transactions_'))
          .toList(growable: false);
      final existingIds = <String>{};
      if (transactionTitles.isNotEmpty) {
        final response = await api.spreadsheets.values.batchGet(
          spreadsheetId,
          ranges: transactionTitles.map((title) => '$title!A2:A').toList(),
        );
        for (final valueRange in response.valueRanges ?? const []) {
          for (final row in valueRange.values ?? const <List<Object?>>[]) {
            if (row.isNotEmpty && row.first.toString().isNotEmpty) {
              existingIds.add(row.first.toString());
            }
          }
        }
      }

      final pending = records
          .where((record) => !existingIds.contains(record.id))
          .toList(growable: false);
      final grouped = <String, List<TransactionRecord>>{};
      for (final record in pending) {
        grouped
            .putIfAbsent(transactionSheet(record.input.utcMonth), () => [])
            .add(record);
      }

      final existingTargets = grouped.keys.where(titles.contains).toList();
      for (final title in existingTargets) {
        await _validateHeader(api, spreadsheetId, title, transactionHeaders);
      }
      final missingTargets = grouped.keys.where(
        (title) => !titles.contains(title),
      );
      for (final title in missingTargets) {
        await _addSheet(api, spreadsheetId, title);
        await _writeHeader(api, spreadsheetId, title, transactionHeaders);
      }
      for (final entry in grouped.entries) {
        await api.spreadsheets.values.append(
          sheets.ValueRange(
            values: entry.value.map((record) => record.toSheetRow()).toList(),
          ),
          spreadsheetId,
          '${entry.key}!A:V',
          valueInputOption: 'RAW',
          insertDataOption: 'INSERT_ROWS',
        );
      }
      return TransactionImportResult(
        imported: pending.length,
        duplicates: records.length - pending.length,
      );
    } finally {
      client.close();
    }
  }

  Future<TransactionRecord> createTransaction(TransactionInput input) async {
    final spreadsheetId = await _requireSpreadsheetId();
    final now = DateTime.now().toUtc();
    final record = TransactionRecord(
      id: _uuid.v4(),
      input: input,
      createdAt: now,
      updatedAt: now,
    );
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final title = transactionSheet(input.utcMonth);
      await _ensureWorksheet(api, spreadsheetId, title, transactionHeaders);
      await api.spreadsheets.values.append(
        sheets.ValueRange(values: [record.toSheetRow()]),
        spreadsheetId,
        '$title!A:V',
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
      );
      return record;
    } finally {
      client.close();
    }
  }

  Future<ReceiptTransactionCreateResult> createReceiptTransaction(
    TransactionInput input,
  ) {
    if (input.source != TransactionSource.receiptAi ||
        input.type != TransactionType.expense) {
      throw const FormatException('Invalid receipt transaction.');
    }
    final completer = Completer<ReceiptTransactionCreateResult>();
    _receiptWriteTail = _receiptWriteTail.catchError((_) {}).then((_) async {
      try {
        final duplicate = await findReceiptDuplicate(input);
        if (duplicate != null) {
          completer.complete(
            ReceiptTransactionCreateResult(duplicate: duplicate),
          );
          return;
        }
        completer.complete(
          ReceiptTransactionCreateResult(
            record: await createTransaction(input),
          ),
        );
      } catch (error, stackTrace) {
        completer.completeError(error, stackTrace);
      }
    });
    return completer.future;
  }

  Future<TransactionRecord?> findReceiptDuplicate(
    TransactionInput input, {
    String? ignoredId,
  }) async {
    if (normalizeReceiptTransactionNumber(input.transactionNumber) == null ||
        input.dateInferred) {
      return null;
    }
    final result = await listTransactions(
      utcMonthsCoveringLocalReceiptDate(input.utcDateTime),
    );
    for (final record in result.records) {
      if (record.id == ignoredId) continue;
      if (hasSameReceiptFingerprint(input, record.input)) {
        return record;
      }
    }
    return null;
  }

  Future<TransactionRecord> updateTransaction({
    required String id,
    required String sourceUtcMonth,
    required TransactionInput input,
  }) async {
    if (!_validMonth(sourceUtcMonth)) {
      throw const FormatException('Invalid source month.');
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final sourceTitle = transactionSheet(sourceUtcMonth);
      await _validateHeader(
        api,
        spreadsheetId,
        sourceTitle,
        transactionHeaders,
      );
      final rows = await api.spreadsheets.values.get(
        spreadsheetId,
        '$sourceTitle!A2:V',
      );
      final match = _findTransaction(rows.values, id);
      if (input.source != match.record.input.source) {
        throw const FormatException('Transaction source cannot change.');
      }
      final originalInput = match.record.input;
      final persistedInput = TransactionInput(
        date: input.date,
        time: input.time,
        type: input.type,
        category: input.category,
        tag: input.tag,
        amount: input.amount,
        note: input.note,
        destination: input.destination,
        transactionNumber: input.transactionNumber,
        source: input.source,
        dateInferred: input.dateInferred,
        groupId: input.groupId ?? originalInput.groupId ?? id,
        direction:
            input.direction ??
            (input.type == TransactionType.income ? 'ADD' : 'REMOVE'),
        accountId: input.accountId ?? originalInput.accountId ?? 'kbank',
        holdingId:
            input.holdingId ?? originalInput.holdingId ?? 'kbank-cash-thb',
        qty: input.qty ?? input.amount,
        unitPrice: input.unitPrice ?? originalInput.unitPrice ?? 1,
        priceCurrency:
            input.priceCurrency ?? originalInput.priceCurrency ?? 'THB',
        evidenceUrl: input.evidenceUrl ?? originalInput.evidenceUrl,
      );
      final updated = TransactionRecord(
        id: id,
        input: persistedInput,
        createdAt: match.record.createdAt,
        updatedAt: DateTime.now().toUtc(),
      );
      if (input.source == TransactionSource.receiptAi) {
        final duplicate = await findReceiptDuplicate(input, ignoredId: id);
        if (duplicate != null) throw ReceiptDuplicate(duplicate);
      }
      final targetTitle = transactionSheet(input.utcMonth);
      if (sourceTitle == targetTitle) {
        await api.spreadsheets.values.update(
          sheets.ValueRange(values: [updated.toSheetRow()]),
          spreadsheetId,
          '$sourceTitle!A${match.rowNumber}:V${match.rowNumber}',
          valueInputOption: 'RAW',
        );
      } else {
        await _ensureWorksheet(
          api,
          spreadsheetId,
          targetTitle,
          transactionHeaders,
        );
        await api.spreadsheets.values.append(
          sheets.ValueRange(values: [updated.toSheetRow()]),
          spreadsheetId,
          '$targetTitle!A:V',
          valueInputOption: 'RAW',
          insertDataOption: 'INSERT_ROWS',
        );
        await _deleteRow(
          api: api,
          spreadsheetId: spreadsheetId,
          sheetTitle: sourceTitle,
          rowNumber: match.rowNumber,
        );
      }
      return updated;
    } finally {
      client.close();
    }
  }

  Future<void> deleteTransaction({
    required String id,
    required String utcMonth,
  }) async {
    if (!_validMonth(utcMonth)) throw const FormatException('Invalid month.');
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final title = transactionSheet(utcMonth);
      await _validateHeader(api, spreadsheetId, title, transactionHeaders);
      final rows = await api.spreadsheets.values.get(
        spreadsheetId,
        '$title!A2:V',
      );
      final match = _findTransaction(rows.values, id);
      await _deleteRow(
        api: api,
        spreadsheetId: spreadsheetId,
        sheetTitle: title,
        rowNumber: match.rowNumber,
      );
    } finally {
      client.close();
    }
  }

  Future<List<CategoryRecord>> listCategories() async {
    final rows = await _readRows(
      categoriesSheet,
      'A2:G',
      headers: categoryHeaders,
    );
    return rows
        .where((row) => row.isNotEmpty)
        .map(CategoryRecord.fromSheetRow)
        .toList();
  }

  Future<CategoryRecord> createCategory(CategoryInput input) async {
    if (input.type == TransactionType.transfer) {
      throw const FormatException('Transfer category is fixed.');
    }
    final existing = await listCategories();
    _assertUniqueName(name: input.name, type: input.type, categories: existing);
    if (existing
            .where(
              (category) => !category.isDefault && category.type == input.type,
            )
            .length >=
        50) {
      throw const ItemLimitReached();
    }
    final now = DateTime.now().toUtc();
    final category = CategoryRecord(
      id: _uuid.v4(),
      name: input.name,
      type: input.type,
      iconUrl: input.iconUrl,
      isDefault: false,
      createdAt: now,
      updatedAt: now,
    );
    await _appendRow(categoriesSheet, 'A:G', category.toSheetRow());
    return category;
  }

  Future<CategoryRecord> updateCategory({
    required String id,
    required CategoryInput input,
  }) async {
    if (input.type == TransactionType.transfer) {
      throw const FormatException('Transfer category is fixed.');
    }
    final rows = await _readRows(
      categoriesSheet,
      'A2:G',
      headers: categoryHeaders,
    );
    final match = _findCategory(rows, id);
    if (match.record.isDefault) throw const ItemLocked();
    final categories = rows
        .where((row) => row.isNotEmpty)
        .map(CategoryRecord.fromSheetRow)
        .toList();
    _assertUniqueName(
      name: input.name,
      type: input.type,
      categories: categories,
      ignoredId: id,
    );
    final updated = CategoryRecord(
      id: id,
      name: input.name,
      type: input.type,
      iconUrl: input.iconUrl,
      isDefault: false,
      createdAt: match.record.createdAt,
      updatedAt: DateTime.now().toUtc(),
    );
    await _updateRow(
      categoriesSheet,
      'A',
      'G',
      match.rowNumber,
      updated.toSheetRow(),
    );
    return updated;
  }

  Future<void> deleteCategory(String id) async {
    final rows = await _readRows(
      categoriesSheet,
      'A2:G',
      headers: categoryHeaders,
    );
    final match = _findCategory(rows, id);
    if (match.record.isDefault) throw const ItemLocked();
    await _deleteKnownRow(categoriesSheet, match.rowNumber);
  }

  Future<List<TagRecord>> listTags() async {
    final rows = await _readRows(tagsSheet, 'A2:D', headers: tagHeaders);
    return rows
        .where((row) => row.isNotEmpty)
        .map(TagRecord.fromSheetRow)
        .toList();
  }

  Future<TagRecord> createTag(TagInput input) async {
    final existing = await listTags();
    if (existing.length >= 100) throw const ItemLimitReached();
    _assertUniqueTag(input.name, existing);
    final now = DateTime.now().toUtc();
    final tag = TagRecord(
      id: _uuid.v4(),
      name: input.name,
      createdAt: now,
      updatedAt: now,
    );
    await _appendRow(tagsSheet, 'A:D', tag.toSheetRow());
    return tag;
  }

  Future<TagRecord> updateTag({
    required String id,
    required TagInput input,
  }) async {
    final rows = await _readRows(tagsSheet, 'A2:D', headers: tagHeaders);
    final match = _findTag(rows, id);
    final tags = rows
        .where((row) => row.isNotEmpty)
        .map(TagRecord.fromSheetRow)
        .toList();
    _assertUniqueTag(input.name, tags, ignoredId: id);
    final updated = TagRecord(
      id: id,
      name: input.name,
      createdAt: match.record.createdAt,
      updatedAt: DateTime.now().toUtc(),
    );
    await _updateRow(
      tagsSheet,
      'A',
      'D',
      match.rowNumber,
      updated.toSheetRow(),
    );
    return updated;
  }

  Future<void> deleteTag(String id) async {
    final rows = await _readRows(tagsSheet, 'A2:D', headers: tagHeaders);
    final match = _findTag(rows, id);
    await _deleteKnownRow(tagsSheet, match.rowNumber);
  }

  static String transactionSheet(String utcMonth) => 'Transactions_$utcMonth';

  Future<void> _initializeSchema(
    sheets.SheetsApi api,
    String spreadsheetId, {
    required bool allowReset,
  }) async {
    final spreadsheet = await api.spreadsheets.get(spreadsheetId);
    final hasMetadata =
        spreadsheet.sheets?.any(
          (sheet) => sheet.properties?.title == metadataSheet,
        ) ??
        false;
    String? version;
    if (hasMetadata) {
      final values = await api.spreadsheets.values.get(
        spreadsheetId,
        '$metadataSheet!A1:B3',
      );
      for (final row in values.values ?? const <List<Object?>>[]) {
        if (row.length >= 2 && row[0].toString() == 'schema_version') {
          version = row[1].toString();
        }
      }
    }
    final parsedVersion = int.tryParse(version ?? '');
    if (version == null || (parsedVersion != null && parsedVersion < 3)) {
      if (!allowReset) throw SchemaUpgradeRequired(version);
      await _resetSchema(api, spreadsheetId, hasMetadata: hasMetadata);
      return;
    }
    if (parsedVersion != null && parsedVersion > int.parse(schemaVersion)) {
      return;
    }
    await _ensureWorksheet(
      api,
      spreadsheetId,
      categoriesSheet,
      categoryHeaders,
    );
    await _reconcileDefaultCategoryRows(api, spreadsheetId);
    await _ensureWorksheet(api, spreadsheetId, tagsSheet, tagHeaders);
    await _ensureWorksheet(
      api,
      spreadsheetId,
      transactionSheet(_currentUtcMonth()),
      parsedVersion != null && parsedVersion >= 4
          ? transactionHeaders
          : legacyTransactionHeaders,
    );
    if (parsedVersion != null && parsedVersion >= 4) {
      await _ensureAccountsWorksheets(api, spreadsheetId);
    }
  }

  Future<void> _ensureAccountsWorksheets(
    sheets.SheetsApi api,
    String spreadsheetId,
  ) async {
    await _ensureSeededWorksheet(
      api,
      spreadsheetId,
      'Accounts',
      accountHeaders,
      _defaultAccountRows,
    );
    await _ensureSeededWorksheet(
      api,
      spreadsheetId,
      'Holdings',
      holdingHeaders,
      _defaultHoldingRows,
    );
    await _ensureSeededWorksheet(
      api,
      spreadsheetId,
      'Prices',
      priceHeaders,
      const [],
    );
  }

  Future<void> _ensureSeededWorksheet(
    sheets.SheetsApi api,
    String spreadsheetId,
    String title,
    List<String> headers,
    List<List<String>> seeds,
  ) async {
    final spreadsheet = await api.spreadsheets.get(spreadsheetId);
    final exists =
        spreadsheet.sheets?.any((sheet) => sheet.properties?.title == title) ??
        false;
    if (!exists) await _addSheet(api, spreadsheetId, title);

    final headerRange = '$title!A1:${_columnFor(headers.length)}1';
    final result = await api.spreadsheets.values.get(
      spreadsheetId,
      headerRange,
    );
    final found =
        result.values?.firstOrNull?.map((value) => value.toString()).toList() ??
        <String>[];
    if (title == 'Holdings' && found.join(',') == headers.take(8).join(',')) {
      await _upgradeHoldingsHeader(api, spreadsheetId);
    } else if (found.isNotEmpty && found.any((cell) => cell.isNotEmpty)) {
      if (found.join(',') != headers.join(',')) throw SheetFormatInvalid(title);
    } else {
      final allValues = await api.spreadsheets.values.get(
        spreadsheetId,
        "'${title.replaceAll("'", "''")}'",
      );
      if ((allValues.values ?? const <List<Object?>>[]).isNotEmpty) {
        throw SheetFormatInvalid(title);
      }
      await _writeHeader(api, spreadsheetId, title, headers);
    }

    if (seeds.isNotEmpty) {
      final rows = await api.spreadsheets.values.get(
        spreadsheetId,
        '$title!A2:${_columnFor(headers.length)}',
      );
      if (rows.values == null || rows.values!.isEmpty) {
        await api.spreadsheets.values.update(
          sheets.ValueRange(values: seeds),
          spreadsheetId,
          '$title!A2:${_columnFor(headers.length)}',
          valueInputOption: 'RAW',
        );
      }
    }
  }

  static const _defaultAccountRows = [
    ['kbank', 'KBank', 'THB', 'TRUE', '1', 'FALSE'],
    ['truemoney', 'TrueMoney', 'THB', 'TRUE', '2', 'FALSE'],
    ['paotang', 'Pao Tang', 'THB', 'TRUE', '3', 'FALSE'],
    ['cash', 'Cash', 'THB', 'TRUE', '4', 'FALSE'],
  ];

  static const _defaultHoldingRows = [
    [
      'kbank-cash-thb',
      'kbank',
      'THB',
      'Cash',
      '',
      'THB',
      'cash',
      'FALSE',
      'FALSE',
    ],
    [
      'truemoney-cash-thb',
      'truemoney',
      'THB',
      'Cash',
      '',
      'THB',
      'cash',
      'FALSE',
      'FALSE',
    ],
    [
      'paotang-cash-thb',
      'paotang',
      'THB',
      'Cash',
      '',
      'THB',
      'cash',
      'FALSE',
      'FALSE',
    ],
    [
      'cash-cash-thb',
      'cash',
      'THB',
      'Cash',
      '',
      'THB',
      'cash',
      'FALSE',
      'FALSE',
    ],
    ['fx-usdthb', '', 'USDTHB', 'USD/THB', '', 'THB', 'fx', 'FALSE', 'FALSE'],
  ];

  Future<void> _reconcileDefaultCategoryRows(
    sheets.SheetsApi api,
    String spreadsheetId,
  ) async {
    final rows =
        (await api.spreadsheets.values.get(
          spreadsheetId,
          '$categoriesSheet!A2:G',
        )).values ??
        <List<Object?>>[];
    final records = <CategoryRecord>[];
    final rowNumbers = <int>[];
    for (var index = 0; index < rows.length; index++) {
      if (rows[index].isEmpty) continue;
      records.add(CategoryRecord.fromSheetRow(rows[index]));
      rowNumbers.add(index + 2);
    }
    final reconciliation = reconcileDefaultCategories(
      existing: records,
      updatedAt: DateTime.now().toUtc(),
    );
    final appendedRows = <List<Object?>>[];
    for (final index in reconciliation.changedIndexes) {
      final record = reconciliation.records[index];
      if (index >= rowNumbers.length) {
        appendedRows.add(record.toSheetRow());
        continue;
      }
      final rowNumber = rowNumbers[index];
      await api.spreadsheets.values.update(
        sheets.ValueRange(values: [record.toSheetRow()]),
        spreadsheetId,
        '$categoriesSheet!A$rowNumber:G$rowNumber',
        valueInputOption: 'RAW',
      );
    }
    if (appendedRows.isEmpty) return;
    await api.spreadsheets.values.append(
      sheets.ValueRange(values: appendedRows),
      spreadsheetId,
      '$categoriesSheet!A:G',
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
    );
  }

  Future<void> _resetSchema(
    sheets.SheetsApi api,
    String spreadsheetId, {
    required bool hasMetadata,
  }) async {
    if (!hasMetadata) {
      await _addSheet(api, spreadsheetId, metadataSheet);
    }
    await _setSheetHidden(api, spreadsheetId, metadataSheet, hidden: false);
    final spreadsheet = await api.spreadsheets.get(spreadsheetId);
    final obsolete =
        spreadsheet.sheets
            ?.where((sheet) {
              final title = sheet.properties?.title ?? '';
              return title == 'Transactions' ||
                  title.startsWith('Transactions_');
            })
            .map((sheet) => sheet.properties?.sheetId)
            .whereType<int>()
            .toList() ??
        <int>[];
    if (obsolete.isNotEmpty) {
      await api.spreadsheets.batchUpdate(
        sheets.BatchUpdateSpreadsheetRequest(
          requests: obsolete
              .map(
                (id) => sheets.Request(
                  deleteSheet: sheets.DeleteSheetRequest(sheetId: id),
                ),
              )
              .toList(),
        ),
        spreadsheetId,
      );
    }
    await api.spreadsheets.values.clear(
      sheets.ClearValuesRequest(),
      spreadsheetId,
      '$metadataSheet!A:B',
    );
    await api.spreadsheets.values.update(
      sheets.ValueRange(
        values: [
          ['key', 'value'],
          ['initialized_at', DateTime.now().toUtc().toIso8601String()],
        ],
      ),
      spreadsheetId,
      '$metadataSheet!A1:B2',
      valueInputOption: 'RAW',
    );
    final remaining = await api.spreadsheets.get(spreadsheetId);
    final titles =
        remaining.sheets
            ?.map((sheet) => sheet.properties?.title)
            .whereType<String>()
            .toSet() ??
        <String>{};
    final categoriesExist = titles.contains(categoriesSheet);
    final tagsExist = titles.contains(tagsSheet);
    if (!categoriesExist) await _addSheet(api, spreadsheetId, categoriesSheet);
    if (!tagsExist) await _addSheet(api, spreadsheetId, tagsSheet);
    await _addSheet(api, spreadsheetId, transactionSheet(_currentUtcMonth()));
    if (categoriesExist) {
      await _validateHeader(
        api,
        spreadsheetId,
        categoriesSheet,
        categoryHeaders,
      );
    } else {
      await _writeHeader(api, spreadsheetId, categoriesSheet, categoryHeaders);
    }
    if (tagsExist) {
      await _validateHeader(api, spreadsheetId, tagsSheet, tagHeaders);
    } else {
      await _writeHeader(api, spreadsheetId, tagsSheet, tagHeaders);
    }
    await _writeHeader(
      api,
      spreadsheetId,
      transactionSheet(_currentUtcMonth()),
      transactionHeaders,
    );
    await _ensureAccountsWorksheets(api, spreadsheetId);
    if (categoriesExist) {
      await _reconcileDefaultCategoryRows(api, spreadsheetId);
    } else {
      await api.spreadsheets.values.update(
        sheets.ValueRange(
          values: createDefaultCategories(
            DateTime.now().toUtc(),
          ).map((category) => category.toSheetRow()).toList(),
        ),
        spreadsheetId,
        '$categoriesSheet!A2:G',
        valueInputOption: 'RAW',
      );
    }
    await api.spreadsheets.values.update(
      sheets.ValueRange(
        values: [
          ['key', 'value'],
          ['schema_version', schemaVersion],
          ['initialized_at', DateTime.now().toUtc().toIso8601String()],
        ],
      ),
      spreadsheetId,
      '$metadataSheet!A1:B3',
      valueInputOption: 'RAW',
    );
    await _setSheetHidden(api, spreadsheetId, metadataSheet, hidden: true);
  }

  Future<String?> _findSpreadsheet(drive.DriveApi driveApi) async {
    final result = await driveApi.files.list(
      q: "name = '$spreadsheetName' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
      spaces: 'drive',
      $fields: 'files(id,name)',
      pageSize: 10,
    );
    return result.files?.where((file) => file.id != null).firstOrNull?.id;
  }

  Future<String> _createSpreadsheet(sheets.SheetsApi api) async {
    final spreadsheet = await api.spreadsheets.create(
      sheets.Spreadsheet(
        properties: sheets.SpreadsheetProperties(title: spreadsheetName),
        sheets: [
          sheets.Sheet(
            properties: sheets.SheetProperties(
              title: metadataSheet,
              hidden: false,
            ),
          ),
        ],
      ),
      $fields: 'spreadsheetId',
    );
    final id = spreadsheet.spreadsheetId;
    if (id == null) throw const SheetNotReady();
    return id;
  }

  Future<void> _ensureWorksheet(
    sheets.SheetsApi api,
    String spreadsheetId,
    String title,
    List<String> headers,
  ) async {
    final spreadsheet = await api.spreadsheets.get(spreadsheetId);
    final exists =
        spreadsheet.sheets?.any((sheet) => sheet.properties?.title == title) ??
        false;
    if (!exists) {
      await _addSheet(api, spreadsheetId, title);
      await _writeHeader(api, spreadsheetId, title, headers);
      return;
    }
    if (title == 'Holdings') {
      await _upgradeHoldingsHeader(api, spreadsheetId);
    }
    await _validateHeader(api, spreadsheetId, title, headers);
  }

  Future<void> _upgradeHoldingsHeader(
    sheets.SheetsApi api,
    String spreadsheetId,
  ) async {
    final header =
        (await api.spreadsheets.values.get(
          spreadsheetId,
          'Holdings!A1:H1',
        )).values?.firstOrNull?.map((value) => value.toString()).toList() ??
        [];
    if (header.join(',') != holdingHeaders.take(8).join(',')) return;
    await api.spreadsheets.values.update(
      sheets.ValueRange(values: [holdingHeaders]),
      spreadsheetId,
      'Holdings!A1:I1',
      valueInputOption: 'RAW',
    );
    final rows =
        (await api.spreadsheets.values.get(
          spreadsheetId,
          'Holdings!A2:H',
        )).values ??
        const <List<Object?>>[];
    for (var index = 0; index < rows.length; index++) {
      final row = rows[index];
      final assetClass = row.length > 6 ? row[6].toString() : '';
      final currency = row.length > 5 ? row[5].toString() : '';
      final track =
          assetClass == 'us_stock' ||
          assetClass == 'gold' ||
          assetClass == 'other' ||
          (assetClass == 'cash' && currency.toUpperCase() != 'THB');
      await api.spreadsheets.values.update(
        sheets.ValueRange(
          values: [
            [...row, track ? 'TRUE' : 'FALSE'],
          ],
        ),
        spreadsheetId,
        'Holdings!A${index + 2}:I${index + 2}',
        valueInputOption: 'RAW',
      );
    }
  }

  Future<void> _validateHeader(
    sheets.SheetsApi api,
    String spreadsheetId,
    String title,
    List<String> headers,
  ) async {
    final end = _columnFor(headers.length);
    final result = await api.spreadsheets.values.get(
      spreadsheetId,
      '$title!A1:${title.startsWith('Transactions_') ? 'N' : end}1',
    );
    final found =
        result.values?.firstOrNull?.map((value) => value.toString()).toList() ??
        [];
    var valid =
        found.join(',') ==
        headers.take(legacyTransactionHeaders.length).join(',');
    if (valid && headers.length > legacyTransactionHeaders.length) {
      final extra = await api.spreadsheets.values.get(
        spreadsheetId,
        '$title!O1:V1',
      );
      final appended =
          extra.values?.firstOrNull
              ?.map((value) => value.toString())
              .toList() ??
          [];
      valid =
          appended.isEmpty ||
          appended.join(',') ==
              headers.skip(legacyTransactionHeaders.length).join(',');
    }
    if (!valid) {
      throw SheetFormatInvalid(title);
    }
  }

  Future<void> _addSheet(
    sheets.SheetsApi api,
    String spreadsheetId,
    String title, {
    bool hidden = false,
  }) async {
    await api.spreadsheets.batchUpdate(
      sheets.BatchUpdateSpreadsheetRequest(
        requests: [
          sheets.Request(
            addSheet: sheets.AddSheetRequest(
              properties: sheets.SheetProperties(title: title, hidden: hidden),
            ),
          ),
        ],
      ),
      spreadsheetId,
    );
  }

  Future<void> _setSheetHidden(
    sheets.SheetsApi api,
    String spreadsheetId,
    String title, {
    required bool hidden,
  }) async {
    final spreadsheet = await api.spreadsheets.get(spreadsheetId);
    final sheetId = spreadsheet.sheets
        ?.where((sheet) => sheet.properties?.title == title)
        .firstOrNull
        ?.properties
        ?.sheetId;
    if (sheetId == null) throw const SheetNotReady();
    await api.spreadsheets.batchUpdate(
      sheets.BatchUpdateSpreadsheetRequest(
        requests: [
          sheets.Request(
            updateSheetProperties: sheets.UpdateSheetPropertiesRequest(
              fields: 'hidden',
              properties: sheets.SheetProperties(
                sheetId: sheetId,
                hidden: hidden,
              ),
            ),
          ),
        ],
      ),
      spreadsheetId,
    );
  }

  Future<void> _writeHeader(
    sheets.SheetsApi api,
    String spreadsheetId,
    String title,
    List<String> headers,
  ) async {
    await api.spreadsheets.values.update(
      sheets.ValueRange(values: [headers]),
      spreadsheetId,
      '$title!A1:${_columnFor(headers.length)}1',
      valueInputOption: 'RAW',
    );
  }

  Future<List<List<Object?>>> _readRows(
    String sheet,
    String range, {
    required List<String> headers,
  }) async {
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      await _validateHeader(api, spreadsheetId, sheet, headers);
      return (await api.spreadsheets.values.get(
            spreadsheetId,
            '$sheet!$range',
          )).values ??
          <List<Object?>>[];
    } finally {
      client.close();
    }
  }

  Future<void> _appendRow(String sheet, String range, List<Object?> row) async {
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      await sheets.SheetsApi(client).spreadsheets.values.append(
        sheets.ValueRange(values: [row]),
        spreadsheetId,
        '$sheet!$range',
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
      );
    } finally {
      client.close();
    }
  }

  Future<void> _updateRow(
    String sheet,
    String firstColumn,
    String lastColumn,
    int rowNumber,
    List<Object?> row,
  ) async {
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      await sheets.SheetsApi(client).spreadsheets.values.update(
        sheets.ValueRange(values: [row]),
        spreadsheetId,
        '$sheet!$firstColumn$rowNumber:$lastColumn$rowNumber',
        valueInputOption: 'RAW',
      );
    } finally {
      client.close();
    }
  }

  Future<void> _deleteKnownRow(String sheet, int rowNumber) async {
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      await _deleteRow(
        api: sheets.SheetsApi(client),
        spreadsheetId: spreadsheetId,
        sheetTitle: sheet,
        rowNumber: rowNumber,
      );
    } finally {
      client.close();
    }
  }

  Future<void> _deleteRow({
    required sheets.SheetsApi api,
    required String spreadsheetId,
    required String sheetTitle,
    required int rowNumber,
  }) async {
    final spreadsheet = await api.spreadsheets.get(spreadsheetId);
    final sheetId = spreadsheet.sheets
        ?.where((sheet) => sheet.properties?.title == sheetTitle)
        .firstOrNull
        ?.properties
        ?.sheetId;
    if (sheetId == null) throw const SheetNotReady();
    await api.spreadsheets.batchUpdate(
      sheets.BatchUpdateSpreadsheetRequest(
        requests: [
          sheets.Request(
            deleteDimension: sheets.DeleteDimensionRequest(
              range: sheets.DimensionRange(
                dimension: 'ROWS',
                sheetId: sheetId,
                startIndex: rowNumber - 1,
                endIndex: rowNumber,
              ),
            ),
          ),
        ],
      ),
      spreadsheetId,
    );
  }

  Future<String> _requireSpreadsheetId() async {
    final account = _auth.currentAccount ?? await _auth.restoreSession();
    if (account == null) throw const GoogleAuthRequired();
    final id = await _store.read(account.id, spreadsheetName: spreadsheetName);
    if (id == null) throw const SheetNotReady();
    return id;
  }

  _TransactionRow _findTransaction(List<List<Object?>>? rows, String id) {
    for (
      var index = 0;
      index < (rows ?? const <List<Object?>>[]).length;
      index++
    ) {
      final row = rows![index];
      if (row.isNotEmpty && row.first.toString() == id) {
        return _TransactionRow(
          record: TransactionRecord.fromSheetRow(row),
          rowNumber: index + 2,
        );
      }
    }
    throw const TransactionNotFound();
  }

  _CategoryRow _findCategory(List<List<Object?>> rows, String id) {
    for (var index = 0; index < rows.length; index++) {
      if (rows[index].isNotEmpty && rows[index].first.toString() == id) {
        return _CategoryRow(
          record: CategoryRecord.fromSheetRow(rows[index]),
          rowNumber: index + 2,
        );
      }
    }
    throw const ItemNotFound();
  }

  _TagRow _findTag(List<List<Object?>> rows, String id) {
    for (var index = 0; index < rows.length; index++) {
      if (rows[index].isNotEmpty && rows[index].first.toString() == id) {
        return _TagRow(
          record: TagRecord.fromSheetRow(rows[index]),
          rowNumber: index + 2,
        );
      }
    }
    throw const ItemNotFound();
  }

  void _assertUniqueName({
    required String name,
    required TransactionType type,
    required List<CategoryRecord> categories,
    String? ignoredId,
  }) {
    if (categories.any(
      (category) =>
          category.id != ignoredId &&
          category.type == type &&
          category.name.toLowerCase() == name.toLowerCase(),
    )) {
      throw const DuplicateName();
    }
  }

  void _assertUniqueTag(
    String name,
    List<TagRecord> tags, {
    String? ignoredId,
  }) {
    if (tags.any(
      (tag) =>
          tag.id != ignoredId && tag.name.toLowerCase() == name.toLowerCase(),
    )) {
      throw const DuplicateName();
    }
  }

  static bool _validMonth(String value) =>
      RegExp(r'^\d{4}_(0[1-9]|1[0-2])$').hasMatch(value);
  static String _currentUtcMonth() {
    final now = DateTime.now().toUtc();
    return '${now.year.toString().padLeft(4, '0')}_${now.month.toString().padLeft(2, '0')}';
  }

  static String _columnFor(int length) => columnLetter(length);

  /// A1-notation letter for the [count]th column (1 → A, 26 → Z, 27 → AA).
  @visibleForTesting
  static String columnLetter(int count) {
    if (count < 1) throw ArgumentError.value(count, 'count');
    var n = count;
    var letters = '';
    while (n > 0) {
      final rem = (n - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      n = (n - 1) ~/ 26;
    }
    return letters;
  }
}

class _TransactionRow {
  const _TransactionRow({required this.record, required this.rowNumber});
  final TransactionRecord record;
  final int rowNumber;
}

class _CategoryRow {
  const _CategoryRow({required this.record, required this.rowNumber});
  final CategoryRecord record;
  final int rowNumber;
}

class _TagRow {
  const _TagRow({required this.record, required this.rowNumber});
  final TagRecord record;
  final int rowNumber;
}

class SheetNotReady implements Exception {
  const SheetNotReady();
}

class SpreadsheetTrashed implements Exception {
  const SpreadsheetTrashed(this.spreadsheetId);
  final String spreadsheetId;
}

class TransactionNotFound implements Exception {
  const TransactionNotFound();
}

class ItemNotFound implements Exception {
  const ItemNotFound();
}

class ItemInUse implements Exception {
  const ItemInUse(this.count);

  final int count;
}

class ItemLocked implements Exception {
  const ItemLocked();
}

class ItemLimitReached implements Exception {
  const ItemLimitReached();
}

class DuplicateName implements Exception {
  const DuplicateName();
}

class SheetFormatInvalid implements Exception {
  const SheetFormatInvalid(this.sheetName);
  final String sheetName;
}

class SchemaUpgradeRequired implements Exception {
  const SchemaUpgradeRequired(this.currentVersion);
  final String? currentVersion;
}

class ReceiptDuplicate implements Exception {
  const ReceiptDuplicate(this.record);
  final TransactionRecord record;
}

class ReceiptTransactionCreateResult {
  const ReceiptTransactionCreateResult({this.record, this.duplicate});
  final TransactionRecord? record;
  final TransactionRecord? duplicate;
}

class TransactionListResult {
  const TransactionListResult({
    required this.records,
    required this.skippedRows,
  });
  final List<TransactionRecord> records;
  final int skippedRows;
}

class TransactionImportResult {
  const TransactionImportResult({
    required this.imported,
    required this.duplicates,
  });

  final int duplicates;
  final int imported;
}
