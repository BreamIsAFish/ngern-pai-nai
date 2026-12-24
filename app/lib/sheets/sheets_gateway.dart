import 'dart:async';
import 'dart:developer' as developer;
import 'dart:math';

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

class SheetRateLimited implements Exception {}

class DriveParentMove {
  const DriveParentMove({required this.addParent, required this.removeParents});

  final String addParent;
  final List<String> removeParents;
}

class SheetsGateway {
  SheetsGateway({
    required GoogleAuthService auth,
    required SpreadsheetStore store,
    Uuid uuid = const Uuid(),
  }) : _auth = auth,
       _store = store,
       _uuid = uuid;

  String? _appFolderId;
  String? _backupFolderId;

  static const defaultSpreadsheetName = 'NgernPaiNai_data';
  static const spreadsheetName = String.fromEnvironment(
    'SPREADSHEET_NAME',
    defaultValue: defaultSpreadsheetName,
  );
  static const categoriesSheet = 'Categories';
  static const tagsSheet = 'Tags';
  static const metadataSheet = '_Metadata';
  static const latestFormatVersion = 2;
  static const schemaVersion = '$latestFormatVersion';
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
    'id',
    'group_id',
    'date',
    'time',
    'direction',
    'account_id',
    'holding_id',
    'qty',
    'unit_price',
    'price_currency',
    'category',
    'tag',
    'note',
    'merchant',
    'transaction_number',
    'evidence_url',
    'source',
    'date_inferred',
    'created_at',
    'updated_at',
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
    'name',
    'unit',
    'price_currency',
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
  final Map<String, int> _cachedSheetIds = {};
  final Map<String, List<List<Object?>>> _cachedTables = {};
  final Map<String, Future<Object?>> _inFlightReads = {};
  final Set<String> _validatedHeaders = {};
  Set<String>? _cachedTabTitles;
  int? _cachedSchemaVersion;
  bool _cachedUnsupportedTestSchema = false;
  String? _cachedSpreadsheetTitle;

  @visibleForTesting
  static Future<T> retryRead<T>(
    Future<T> Function() read, {
    Future<void> Function(Duration)? wait,
  }) async {
    var delay = const Duration(seconds: 1);
    for (var attempt = 0; ; attempt++) {
      try {
        return await read();
      } catch (error) {
        if (!_isQuotaError(error)) rethrow;
        if (attempt == 3) throw SheetRateLimited();
        final retryAfter = _retryAfter(error);
        final jitter = Random().nextInt(251);
        await (wait ?? Future<void>.delayed)(
          retryAfter ?? delay + Duration(milliseconds: jitter),
        );
        delay *= 2;
      }
    }
  }

  static bool _isQuotaError(Object error) =>
      error.toString().contains('429') ||
      error.toString().contains('Quota exceeded');

  static Duration? _retryAfter(Object error) {
    final text = error.toString();
    final match = RegExp(
      r'Retry-After\s*[:=]\s*(\d+)',
      caseSensitive: false,
    ).firstMatch(text);
    if (match != null) return Duration(seconds: int.parse(match.group(1)!));
    if (error is sheets.DetailedApiRequestError) {
      final seconds = error.jsonResponse?['retryAfter'];
      if (seconds is num) {
        return Duration(milliseconds: (seconds * 1000).round());
      }
    }
    return null;
  }

  Future<T> _dedupeRead<T>(String key, Future<T> Function() read) async {
    final existing = _inFlightReads[key];
    if (existing != null) return await existing as T;
    final future = read();
    _inFlightReads[key] = future;
    try {
      return await future;
    } finally {
      if (identical(_inFlightReads[key], future)) _inFlightReads.remove(key);
    }
  }

  @visibleForTesting
  static List<String> transactionBatchRanges(List<String> titles) =>
      titles.map((title) => "'$title'!A:T").toList();

  @visibleForTesting
  static Map<int, int> accountOrderUpdates(
    List<List<Object?>> rows,
    List<String> accountIds,
  ) {
    final rowNumbers = <String, int>{
      for (var index = 0; index < rows.length; index++)
        if (rows[index].isNotEmpty) rows[index][0].toString(): index + 2,
    };
    return {
      for (var index = 0; index < accountIds.length; index++)
        if (rowNumbers[accountIds[index]] != null)
          rowNumbers[accountIds[index]]!: index + 1,
    };
  }

  Future<sheets.Spreadsheet> _spreadsheetMetadata(
    sheets.SheetsApi api,
    String id,
  ) async {
    if (_cachedTabTitles != null) {
      return sheets.Spreadsheet(
        properties: sheets.SpreadsheetProperties(
          title: _cachedSpreadsheetTitle,
        ),
        sheets: [
          for (final entry in _cachedSheetIds.entries)
            sheets.Sheet(
              properties: sheets.SheetProperties(
                title: entry.key,
                sheetId: entry.value,
              ),
            ),
          for (final title in _cachedTabTitles!)
            if (!_cachedSheetIds.containsKey(title))
              sheets.Sheet(properties: sheets.SheetProperties(title: title)),
        ],
      );
    }
    final metadata = await _dedupeRead(
      'metadata:$id',
      () => retryRead(() => api.spreadsheets.get(id)),
    );
    _cacheMetadata(metadata);
    return metadata;
  }

  void _cacheMetadata(sheets.Spreadsheet metadata) {
    _cachedSpreadsheetTitle = metadata.properties?.title;
    _cachedTabTitles =
        metadata.sheets
            ?.map((sheet) => sheet.properties?.title)
            .whereType<String>()
            .toSet() ??
        <String>{};
    _cachedSheetIds
      ..clear()
      ..addEntries(
        (metadata.sheets ?? const <sheets.Sheet>[])
            .where(
              (sheet) =>
                  sheet.properties?.title != null &&
                  sheet.properties?.sheetId != null,
            )
            .map(
              (sheet) => MapEntry(
                sheet.properties!.title!,
                sheet.properties!.sheetId!,
              ),
            ),
      );
  }

  void _invalidateMetadata() {
    _cachedTabTitles = null;
    _cachedSheetIds.clear();
  }

  Future<bool> hasStoredSpreadsheet(String accountId) async =>
      await _store.read(accountId, spreadsheetName: spreadsheetName) != null;

  Future<String?> storedSpreadsheetId(String accountId) =>
      _store.read(accountId, spreadsheetName: spreadsheetName);

  static String spreadsheetUrl(String spreadsheetId) =>
      'https://docs.google.com/spreadsheets/d/$spreadsheetId/edit';

  @visibleForTesting
  static void requireTestSpreadsheet(String configuredName, String activeName) {
    if (!configuredName.contains('TEST') || activeName != configuredName) {
      throw StateError(
        'Clearing data is only allowed on the configured TEST sheet.',
      );
    }
  }

  @visibleForTesting
  static List<String> testDataClearRanges(Iterable<String> tabs) => [
    for (final tab in tabs.where(
      (title) => RegExp(r'^Transactions_\d{4}_\d{2}$').hasMatch(title),
    ))
      "'$tab'!A2:ZZ",
    for (final tab in const ['Accounts', 'Holdings', 'Prices'])
      if (tabs.contains(tab)) "'$tab'!A2:ZZ",
  ];

  Future<Map<String, Object?>> schemaInfo({bool forceRefresh = false}) =>
      _schemaInfo(forceRefresh: forceRefresh);

  Future<Map<String, Object?>> _schemaInfo({required bool forceRefresh}) async {
    if (!forceRefresh && _cachedSchemaVersion != null) {
      return {
        'version': _cachedSchemaVersion,
        'latest': int.parse(schemaVersion),
        if (_cachedSpreadsheetTitle != null) 'title': _cachedSpreadsheetTitle,
        'locked': false,
      };
    }
    if (forceRefresh) {
      _cachedTabTitles = null;
      _cachedSheetIds.clear();
      _cachedSpreadsheetTitle = null;
    }
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheet = await _spreadsheetMetadata(api, id);
      if (!(spreadsheet.sheets?.any(
            (sheet) => sheet.properties?.title == metadataSheet,
          ) ??
          false)) {
        return {
          'version': null,
          'latest': int.parse(schemaVersion),
          if (spreadsheet.properties?.title != null)
            'title': spreadsheet.properties!.title,
          'locked': false,
        };
      }
      final values = await retryRead(
        () => api.spreadsheets.values.get(id, '$metadataSheet!A:B'),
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
      final formatVersion = int.tryParse(metadata['format_version'] ?? '');
      final legacyVersion = int.tryParse(metadata['schema_version'] ?? '');
      _cachedUnsupportedTestSchema =
          formatVersion == null &&
          legacyVersion != null &&
          legacyVersion >= 4 &&
          legacyVersion <= 6;
      _cachedSchemaVersion = formatVersion ?? (legacyVersion == 3 ? 1 : null);
      return {
        'version': _cachedSchemaVersion,
        if (_cachedUnsupportedTestSchema)
          'unsupportedMessage':
              "This sheet was made by a test build and can't be upgraded",
        'latest': int.parse(schemaVersion),
        if (spreadsheet.properties?.title != null)
          'title': spreadsheet.properties!.title,
        'locked': locked,
        if (locked) 'lockedAt': activeLockAt,
        if (activeLockToken != null) 'lockToken': activeLockToken,
      };
    } finally {
      client.close();
    }
  }

  Future<Map<String, Object?>> acquireSchemaLock() async {
    final info = await _schemaInfo(forceRefresh: true);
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
    final verify = await _schemaInfo(forceRefresh: true);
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
    await _writeMetadataValue('format_version', '$version');
    _cachedSchemaVersion = version;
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
      final now = DateTime.now();
      final isProduction = spreadsheetName == defaultSpreadsheetName;
      final backupFolderId = isProduction
          ? await _tryGetBackupFolderId(drive.DriveApi(client))
          : null;
      final stamp = now.toUtc().toIso8601String().replaceAll(':', '-');
      final file = await drive.DriveApi(client).files.copy(
        drive.File(
          name: isProduction
              ? backupCopyName(now)
              : '$spreadsheetName backup before v$from→v$to $stamp',
          parents: backupFolderId == null ? null : [backupFolderId],
        ),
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

  Future<List<String>> listTabs({bool force = false}) async {
    if (force) _invalidateMetadata();
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final spreadsheet = await _spreadsheetMetadata(
        sheets.SheetsApi(client),
        id,
      );
      return spreadsheet.sheets
              ?.map((sheet) => sheet.properties?.title)
              .whereType<String>()
              .toList() ??
          <String>[];
    } finally {
      client.close();
    }
  }

  Future<void> clearTestData() async {
    requireTestSpreadsheet(spreadsheetName, spreadsheetName);
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      // The cached metadata has no spreadsheet title, so read it fresh for the guard.
      _invalidateMetadata();
      final metadata = await _spreadsheetMetadata(api, id);
      requireTestSpreadsheet(spreadsheetName, metadata.properties?.title ?? '');
      final tabs =
          metadata.sheets
              ?.map((sheet) => sheet.properties?.title)
              .whereType<String>()
              .toList() ??
          <String>[];
      for (final range in testDataClearRanges(tabs)) {
        await api.spreadsheets.values.clear(
          sheets.ClearValuesRequest(),
          id,
          range,
        );
      }
      _cachedTables.clear();
      _inFlightReads.clear();
      _invalidateMetadata();
      _validatedHeaders.clear();
    } finally {
      client.close();
    }
  }

  Future<void> writeWorkbook(
    Map<String, List<List<String>>> workbook, {
    List<String> deleteSheets = const [],
  }) async {
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheet = await retryRead(() => api.spreadsheets.get(id));
      _cacheMetadata(spreadsheet);
      final requests = buildWorkbookWriteRequests(
        spreadsheet,
        workbook,
        deleteSheets: deleteSheets,
      );
      var delay = const Duration(seconds: 1);
      for (var attempt = 0; ; attempt++) {
        try {
          await api.spreadsheets.batchUpdate(
            sheets.BatchUpdateSpreadsheetRequest(requests: requests),
            id,
          );
          break;
        } catch (error) {
          if (!_isRetryableWorkbookWriteError(error) || attempt == 4) rethrow;
          await Future<void>.delayed(delay);
          delay *= 2;
        }
      }
      for (final title in workbook.keys) {
        _cachedTables.remove(title);
      }
      _invalidateMetadata();
    } finally {
      client.close();
    }
  }

  @visibleForTesting
  static List<sheets.Request> buildWorkbookWriteRequests(
    sheets.Spreadsheet spreadsheet,
    Map<String, List<List<String>>> workbook, {
    List<String> deleteSheets = const [],
  }) {
    final existing = <String, sheets.Sheet>{
      for (final sheet in spreadsheet.sheets ?? const <sheets.Sheet>[])
        if (sheet.properties?.title != null) sheet.properties!.title!: sheet,
    };
    var nextSheetId =
        (spreadsheet.sheets ?? const <sheets.Sheet>[])
            .map((sheet) => sheet.properties?.sheetId ?? 0)
            .fold<int>(0, (left, right) => left > right ? left : right) +
        1;
    final requests = <sheets.Request>[];
    for (final title in deleteSheets) {
      final sheet = existing[title];
      final sheetId = sheet?.properties?.sheetId;
      if (sheet != null && sheetId == null) {
        throw StateError(
          'Fresh spreadsheet metadata has no sheetId for "$title".',
        );
      }
      if (sheetId != null) {
        requests.add(
          sheets.Request(
            deleteSheet: sheets.DeleteSheetRequest(sheetId: sheetId),
          ),
        );
      }
    }
    for (final entry in workbook.entries) {
      final rowCount = entry.value.length > 1 ? entry.value.length : 1;
      final columnCount = entry.value.fold<int>(
        1,
        (max, row) => row.length > max ? row.length : max,
      );
      final current = existing[entry.key];
      final int sheetId;
      if (current == null) {
        sheetId = nextSheetId++;
        requests.add(
          sheets.Request(
            addSheet: sheets.AddSheetRequest(
              properties: sheets.SheetProperties(
                sheetId: sheetId,
                title: entry.key,
                gridProperties: sheets.GridProperties(
                  rowCount: rowCount,
                  columnCount: columnCount,
                ),
              ),
            ),
          ),
        );
      } else {
        final knownSheetId = current.properties?.sheetId;
        if (knownSheetId == null) {
          throw StateError(
            'Fresh spreadsheet metadata has no sheetId for "${entry.key}".',
          );
        }
        sheetId = knownSheetId;
        final grid = current.properties?.gridProperties;
        if (grid?.rowCount == null || grid?.columnCount == null) {
          throw StateError(
            'Fresh spreadsheet metadata has no grid size for "${entry.key}".',
          );
        }
        final oldRows = grid!.rowCount!;
        final oldColumns = grid.columnCount!;
        if (rowCount > oldRows || columnCount > oldColumns) {
          requests.add(
            sheets.Request(
              updateSheetProperties: sheets.UpdateSheetPropertiesRequest(
                properties: sheets.SheetProperties(
                  sheetId: sheetId,
                  gridProperties: sheets.GridProperties(
                    rowCount: rowCount > oldRows ? rowCount : oldRows,
                    columnCount: columnCount > oldColumns
                        ? columnCount
                        : oldColumns,
                  ),
                ),
                fields: 'gridProperties.rowCount,gridProperties.columnCount',
              ),
            ),
          );
        }
      }
      requests.add(
        sheets.Request(
          updateCells: sheets.UpdateCellsRequest(
            range: sheets.GridRange(sheetId: sheetId),
            rows: entry.value
                .map(
                  (row) => sheets.RowData(
                    values: row
                        .map(
                          (value) => value.isEmpty
                              ? sheets.CellData()
                              : sheets.CellData(
                                  userEnteredValue: sheets.ExtendedValue(
                                    stringValue: value,
                                  ),
                                ),
                        )
                        .toList(),
                  ),
                )
                .toList(),
            fields: 'userEnteredValue',
          ),
        ),
      );
    }
    return requests;
  }

  static bool _isRetryableWorkbookWriteError(Object error) {
    final message = error.toString();
    final match = RegExp(r'\b(\d{3})\b').firstMatch(message);
    final status = match == null ? null : int.tryParse(match.group(1)!);
    return status == 429 || (status != null && status >= 500 && status <= 599);
  }

  Future<List<Map<String, dynamic>>> listAccounts() =>
      _listTable('Accounts', accountHeaders);
  Future<List<Map<String, dynamic>>> listHoldings() =>
      _listTable('Holdings', holdingHeaders);

  Future<Map<String, List<Map<String, dynamic>>>> listInitialTables({
    bool force = false,
  }) async {
    const tables = <(String, List<String>)>[
      ('Accounts', accountHeaders),
      ('Holdings', holdingHeaders),
      ('Prices', priceHeaders),
      (categoriesSheet, categoryHeaders),
      (tagsSheet, tagHeaders),
    ];
    if (!force &&
        tables.every((table) => _cachedTables.containsKey(table.$1))) {
      return {
        for (final (title, headers) in tables)
          title: _tableMaps(_cachedTables[title]!, headers),
      };
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final response = await _dedupeRead(
        'initialTables',
        () => retryRead(
          () => api.spreadsheets.values.batchGet(
            spreadsheetId,
            ranges: tables
                .map(
                  (table) => "'${table.$1}'!A:${_columnFor(table.$2.length)}",
                )
                .toList(),
          ),
        ),
      );
      final values = response.valueRanges ?? const <sheets.ValueRange>[];
      final result = <String, List<Map<String, dynamic>>>{};
      for (var index = 0; index < tables.length; index++) {
        final (title, headers) = tables[index];
        final rows = index < values.length
            ? values[index].values ?? const <List<Object?>>[]
            : const <List<Object?>>[];
        if (!_headerMatches(rows.firstOrNull ?? const [], headers)) {
          throw SheetFormatInvalid(title);
        }
        _cachedTables[title] = rows;
        result[title] = _tableMaps(_cachedTables[title]!, headers);
      }
      return result;
    } finally {
      client.close();
    }
  }

  List<Map<String, dynamic>> _tableMaps(
    List<List<Object?>> rows,
    List<String> headers,
  ) => rows
      .skip(1)
      .where((row) => row.isNotEmpty)
      .map(
        (row) => {
          for (var cell = 0; cell < headers.length; cell++)
            headers[cell]: cell < row.length ? row[cell]?.toString() ?? '' : '',
        },
      )
      .toList();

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

  Future<void> reorderAccounts(List<String> accountIds) async {
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final cached = _cachedTables['Accounts'];
      final rows = cached != null
          ? cached.skip(1).toList()
          : (await retryRead(
                  () => api.spreadsheets.values.get(
                    spreadsheetId,
                    'Accounts!A2:F',
                  ),
                )).values ??
                const <List<Object?>>[];
      final orderUpdates = accountOrderUpdates(rows, accountIds);
      if (orderUpdates.length != accountIds.length) {
        throw const ItemNotFound();
      }
      final ordered = List<List<Object?>>.from(rows);
      for (final entry in orderUpdates.entries) {
        final index = entry.key - 2;
        if (ordered[index].length <= 4) {
          ordered[index] = [
            ...ordered[index],
            ...List.filled(5 - ordered[index].length, ''),
          ];
        }
        ordered[index][4] = entry.value;
      }
      if (orderUpdates.isNotEmpty) {
        await api.spreadsheets.values.batchUpdate(
          sheets.BatchUpdateValuesRequest(
            valueInputOption: 'RAW',
            data: [
              sheets.ValueRange(
                range: 'Accounts!E2:E${ordered.length + 1}',
                values: [
                  for (final row in ordered) [row.length > 4 ? row[4] : ''],
                ],
              ),
            ],
          ),
          spreadsheetId,
        );
        _cachedTables['Accounts'] = [accountHeaders, ...ordered];
      }
    } finally {
      client.close();
    }
  }

  Future<Map<String, dynamic>> createHolding(Map<String, dynamic> input) async {
    final row = Map<String, dynamic>.from(input);
    row['holdingId'] ??= '${row['accountId'] ?? 'global'}-${row['name']}'
        .toString()
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9]+'), '-');
    await _appendTable('Holdings', holdingHeaders, {
      'holding_id': row['holdingId'],
      'account_id': row['accountId'] ?? '',
      'name': row['name'],
      'unit': row['unit'] ?? '',
      'price_currency': row['priceCurrency'],
      'archived': row['archived'] == true ? 'TRUE' : 'FALSE',
      'track_profit': _holdingTrackProfit(row),
    });
    row['trackProfit'] = _holdingTrackProfit(row) == 'TRUE';
    return row;
  }

  Future<Map<String, dynamic>> updateHolding(
    String id,
    Map<String, dynamic> input,
  ) async {
    await _refreshTable('Holdings', holdingHeaders);
    return _updateTable('Holdings', holdingHeaders, 'holding_id', id, {
      if (input.containsKey('accountId')) 'account_id': input['accountId'],
      if (input.containsKey('name')) 'name': input['name'],
      if (input.containsKey('unit')) 'unit': input['unit'],
      if (input.containsKey('priceCurrency'))
        'price_currency': input['priceCurrency'],
      if (input.containsKey('archived'))
        'archived': input['archived'] == true ? 'TRUE' : 'FALSE',
      if (input.containsKey('trackProfit'))
        'track_profit': input['trackProfit'] == true ? 'TRUE' : 'FALSE',
    });
  }

  Future<void> deleteAccount(String id) async {
    final accountRows = await _refreshTable('Accounts', accountHeaders);
    final accountIndex = accountRows.indexWhere(
      (row) => row.isNotEmpty && row[0].toString() == id,
    );
    if (accountIndex < 0) throw const ItemNotFound();
    final holdingRows = await _refreshTable('Holdings', holdingHeaders);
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
    final rows = await _refreshTable('Holdings', holdingHeaders);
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
      final response = await retryRead(
        () => api.spreadsheets.values.batchGet(
          spreadsheetId,
          ranges: tabs.map((title) => "'$title'!A:T").toList(),
        ),
      );
      for (final range in response.valueRanges ?? const <sheets.ValueRange>[]) {
        final values = range.values;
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
    return 'FALSE';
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
      _invalidateMetadata();
      final spreadsheet = await retryRead(
        () => api.spreadsheets.get(spreadsheetId),
      );
      _cacheMetadata(spreadsheet);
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
        if (transactionTabs.isNotEmpty) {
          final response = await retryRead(
            () => api.spreadsheets.values.batchGet(
              spreadsheetId,
              ranges: transactionBatchRanges(transactionTabs),
            ),
          );
          final ranges = response.valueRanges ?? const <sheets.ValueRange>[];
          for (var index = 0; index < transactionTabs.length; index++) {
            final title = transactionTabs[index];
            final values = index < ranges.length
                ? ranges[index].values ?? const <List<Object?>>[]
                : const <List<Object?>>[];
            if (!_headerMatches(
              values.firstOrNull ?? const [],
              transactionHeaders,
            )) {
              throw SheetFormatInvalid(title);
            }
            _cachedTables[title] = values;
          }
        }
        for (final title in transactionTabs) {
          final values = _cachedTables[title]!.skip(1).toList();
          for (var i = 0; i < values.length; i++) {
            final row = values[i];
            final rowGroupId = row.length > 1 ? row[1].toString() : '';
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
      final missingTabs = <String>{};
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
        if (!titles.contains(tab)) missingTabs.add(tab);
        final id = _uuid.v4();
        final now = DateTime.now().toUtc().toIso8601String();
        final direction = leg['direction'].toString();
        final qty = (leg['qty'] as num).toDouble();
        final record = <String, dynamic>{...leg, 'id': id, 'groupId': groupId};
        records.add(record);
        final destination = leg['destination']?.toString() ?? '';
        rowsByTab.putIfAbsent(tab, () => []).add([
          id,
          groupId,
          date,
          leg['time'] ?? '00:00:00',
          direction,
          leg['accountId'] ?? '',
          leg['holdingId'] ?? '',
          qty,
          leg['unitPrice'] ?? 1,
          leg['priceCurrency'] ?? 'THB',
          leg['category'] ?? '',
          leg['tag'] ?? '',
          leg['note'] ?? '',
          destination,
          leg['transactionNumber'] ?? '',
          leg['evidenceUrl'] ?? '',
          leg['source'] == 'receipt_ai' ? 'receipt_ai' : 'manual',
          leg['dateInferred'] == true,
          now,
          now,
        ]);
      }
      if (missingTabs.isNotEmpty) {
        final requests = <sheets.Request>[];
        var nextSheetId =
            (spreadsheet.sheets ?? const <sheets.Sheet>[])
                .map((sheet) => sheet.properties?.sheetId ?? 0)
                .fold<int>(0, (left, right) => left > right ? left : right) +
            1;
        for (final title in missingTabs) {
          final headers = title == 'Prices' ? priceHeaders : transactionHeaders;
          final sheetId = nextSheetId++;
          requests.add(
            sheets.Request(
              addSheet: sheets.AddSheetRequest(
                properties: sheets.SheetProperties(
                  sheetId: sheetId,
                  title: title,
                ),
              ),
            ),
          );
          requests.add(
            sheets.Request(
              updateCells: sheets.UpdateCellsRequest(
                range: sheets.GridRange(
                  sheetId: sheetId,
                  startRowIndex: 0,
                  endRowIndex: 1,
                  startColumnIndex: 0,
                  endColumnIndex: headers.length,
                ),
                rows: [
                  sheets.RowData(
                    values: headers
                        .map(
                          (header) => sheets.CellData(
                            userEnteredValue: sheets.ExtendedValue(
                              stringValue: header,
                            ),
                          ),
                        )
                        .toList(),
                  ),
                ],
                fields: 'userEnteredValue',
              ),
            ),
          );
          titles.add(title);
          _cachedTables.remove(title);
        }
        await api.spreadsheets.batchUpdate(
          sheets.BatchUpdateSpreadsheetRequest(requests: requests),
          spreadsheetId,
        );
        _invalidateMetadata();
        _cacheMetadata(
          await retryRead(() => api.spreadsheets.get(spreadsheetId)),
        );
      }
      if (rowsByTab.isNotEmpty || deletesByTab.isNotEmpty) {
        final requests = <sheets.Request>[];
        for (final entry in deletesByTab.entries) {
          final sheetId = _cachedSheetIds[entry.key];
          if (sheetId == null) throw const SheetNotReady();
          entry.value.sort((a, b) => b.compareTo(a));
          for (final rowNumber in entry.value) {
            requests.add(
              sheets.Request(
                deleteDimension: sheets.DeleteDimensionRequest(
                  range: sheets.DimensionRange(
                    sheetId: sheetId,
                    dimension: 'ROWS',
                    startIndex: rowNumber - 1,
                    endIndex: rowNumber,
                  ),
                ),
              ),
            );
          }
        }
        for (final entry in rowsByTab.entries) {
          final sheetId = _cachedSheetIds[entry.key];
          if (sheetId == null) throw const SheetNotReady();
          requests.add(
            sheets.Request(
              appendCells: sheets.AppendCellsRequest(
                sheetId: sheetId,
                rows: entry.value.map(_rowData).toList(),
                fields: 'userEnteredValue',
              ),
            ),
          );
        }
        for (final title in {...deletesByTab.keys, ...rowsByTab.keys}) {
          _cachedTables.remove(title);
        }
        await api.spreadsheets.batchUpdate(
          sheets.BatchUpdateSpreadsheetRequest(requests: requests),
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
    final cached = _cachedTables[title];
    if (cached != null) return _tableMaps(cached, headers);
    final id = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      await _ensureWorksheet(api, id, title, headers);
      final values =
          (await _dedupeRead(
            '$title:A2:${_columnFor(headers.length)}',
            () => retryRead(
              () => api.spreadsheets.values.get(
                id,
                '$title!A2:${_columnFor(headers.length)}',
              ),
            ),
          )).values ??
          const <List<Object?>>[];
      _cachedTables[title] = [headers, ...values];
      return _tableMaps(_cachedTables[title]!, headers);
    } finally {
      client.close();
    }
  }

  Future<List<List<Object?>>> _refreshTable(
    String title,
    List<String> headers,
  ) async {
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      await _validateHeader(api, spreadsheetId, title, headers);
      final values =
          (await retryRead(
            () => api.spreadsheets.values.get(
              spreadsheetId,
              '$title!A2:${_columnFor(headers.length)}',
            ),
          )).values ??
          <List<Object?>>[];
      _cachedTables[title] = [headers, ...values];
      return values;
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
      final cached = _cachedTables[title];
      if (cached != null) {
        cached.addAll(rows.map((row) => List<Object?>.from(row)));
      }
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
    final cached = _cachedTables[title];
    if (cached != null) {
      final index = cached
          .skip(1)
          .toList()
          .indexWhere(
            (row) =>
                row.isNotEmpty &&
                row[headers.indexOf(idHeader)].toString() == id,
          );
      if (index < 0) throw const ItemNotFound();
      final row = List<Object?>.generate(
        headers.length,
        (i) => i < cached[index + 1].length ? cached[index + 1][i] : '',
      );
      for (final entry in updates.entries) {
        final at = headers.indexOf(entry.key);
        if (at >= 0) row[at] = entry.value;
      }
      final spreadsheetId = await _requireSpreadsheetId();
      final client = await _auth.authenticatedClient();
      try {
        await sheets.SheetsApi(client).spreadsheets.values.update(
          sheets.ValueRange(values: [row]),
          spreadsheetId,
          '$title!A${index + 2}:${_columnFor(headers.length)}${index + 2}',
          valueInputOption: 'RAW',
        );
      } finally {
        client.close();
      }
      cached[index + 1] = row;
      return {for (var i = 0; i < headers.length; i++) headers[i]: row[i]};
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      await _validateHeader(api, spreadsheetId, title, headers);
      final rows =
          (await retryRead(
            () => api.spreadsheets.values.get(
              spreadsheetId,
              '$title!A2:${_columnFor(headers.length)}',
            ),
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
    // Bootstrap may be called more than once while this gateway stays alive.
    // Never let a cached version hide an external sheet change from migrations.
    _cachedSchemaVersion = null;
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
          await _spreadsheetMetadata(api, spreadsheetId);
        } on SpreadsheetTrashed {
          rethrow;
        } catch (_) {
          await _store.delete(account.id, spreadsheetName: spreadsheetName);
          spreadsheetId = null;
        }
      }
      spreadsheetId ??= await _findSpreadsheet(driveApi);
      final isNew = spreadsheetId == null;
      String? productionFolderId;
      if (spreadsheetName == defaultSpreadsheetName) {
        productionFolderId = await _tryGetAppFolderId(driveApi);
      }
      spreadsheetId ??= await _createSpreadsheet(api);
      if (spreadsheetName == defaultSpreadsheetName) {
        try {
          final folderId =
              productionFolderId ?? await _getAppFolderId(driveApi);
          final file =
              await driveApi.files.get(spreadsheetId, $fields: 'id,parents')
                  as drive.File;
          final move = driveParentMove(folderId, file.parents ?? const []);
          if (move != null) {
            await driveApi.files.update(
              drive.File(),
              spreadsheetId,
              addParents: move.addParent,
              removeParents: move.removeParents.isEmpty
                  ? null
                  : move.removeParents.join(','),
              $fields: 'id,parents',
            );
          }
        } catch (error) {
          developer.log(
            'Could not place production spreadsheet in Drive folder: $error',
            name: 'SheetsGateway',
          );
        }
      }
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

  Future<TransactionListResult> listTransactions(
    List<String> utcMonths, {
    bool force = false,
  }) async {
    if (utcMonths.isEmpty || utcMonths.any((month) => !_validMonth(month))) {
      throw const FormatException('Invalid month range.');
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheet = await _spreadsheetMetadata(api, spreadsheetId);
      final titles =
          spreadsheet.sheets
              ?.map((sheet) => sheet.properties?.title)
              .whereType<String>()
              .toSet() ??
          <String>{};
      final records = <TransactionRecord>[];
      var skippedRows = 0;
      final existingTitles = utcMonths
          .toSet()
          .map(transactionSheet)
          .where(titles.contains)
          .toList();
      if (force) {
        for (final title in existingTitles) {
          _cachedTables.remove(title);
        }
      }
      if (existingTitles.isEmpty) {
        return const TransactionListResult(records: [], skippedRows: 0);
      }
      final missingTitles = existingTitles
          .where((title) => !_cachedTables.containsKey(title))
          .toList();
      if (missingTitles.isNotEmpty) {
        final response = await _dedupeRead(
          'transactions:${missingTitles.join(',')}',
          () => retryRead(
            () => api.spreadsheets.values.batchGet(
              spreadsheetId,
              ranges: transactionBatchRanges(missingTitles),
            ),
          ),
        );
        final valueRanges = response.valueRanges ?? const <sheets.ValueRange>[];
        for (var index = 0; index < missingTitles.length; index++) {
          final rows = index < valueRanges.length
              ? valueRanges[index].values ?? const <List<Object?>>[]
              : const <List<Object?>>[];
          _cachedTables[missingTitles[index]] = rows;
        }
      }
      for (var tabIndex = 0; tabIndex < existingTitles.length; tabIndex++) {
        final title = existingTitles[tabIndex];
        final rows = _cachedTables[title]!;
        if (!_headerMatches(rows.firstOrNull ?? const [], transactionHeaders)) {
          throw SheetFormatInvalid(title);
        }
        for (final row in rows.skip(1)) {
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
    final firstInput = records.first.input;
    final accountId = firstInput.accountId;
    final holdingId = firstInput.holdingId;
    if (accountId == null ||
        accountId.isEmpty ||
        holdingId == null ||
        holdingId.isEmpty ||
        records.any(
          (record) =>
              record.input.accountId != accountId ||
              record.input.holdingId != holdingId,
        )) {
      throw const FormatException(
        'Choose an account and holding before importing.',
      );
    }
    final holding = (await listHoldings())
        .where(
          (item) =>
              item['holding_id'] == holdingId &&
              item['account_id'] == accountId &&
              item['archived'] != 'TRUE',
        )
        .firstOrNull;
    if (holding == null ||
        records.any(
          (record) => record.input.priceCurrency != holding['price_currency'],
        )) {
      throw const FormatException('Choose an active holding for this account.');
    }
    final inputIds = records.map((record) => record.id).toList();
    if (inputIds.toSet().length != inputIds.length) {
      throw const FormatException('Imported transaction IDs must be unique.');
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      final spreadsheet = await _spreadsheetMetadata(api, spreadsheetId);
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
          '${entry.key}!A:T',
          valueInputOption: 'RAW',
          insertDataOption: 'INSERT_ROWS',
        );
        _cachedTables
            .putIfAbsent(entry.key, () => [transactionHeaders])
            .addAll(entry.value.map((record) => record.toSheetRow()));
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
        '$title!A:T',
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
      );
      _cachedTables
          .putIfAbsent(title, () => [transactionHeaders])
          .add(record.toSheetRow());
      return record;
    } finally {
      client.close();
    }
  }

  Future<ReceiptTransactionCreateResult> createReceiptTransaction(
    TransactionInput input,
  ) {
    if (input.source != TransactionSource.receiptAi ||
        input.type != TransactionType.expense ||
        input.accountId == null ||
        input.accountId!.isEmpty ||
        input.holdingId == null ||
        input.holdingId!.isEmpty) {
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
      var cached = _cachedTables[sourceTitle];
      if (cached == null) {
        final values = await retryRead(
          () => api.spreadsheets.values.get(spreadsheetId, '$sourceTitle!A:T'),
        );
        cached = values.values ?? const <List<Object?>>[];
        if (!_headerMatches(
          cached.firstOrNull ?? const [],
          transactionHeaders,
        )) {
          throw SheetFormatInvalid(sourceTitle);
        }
        _cachedTables[sourceTitle] = cached;
      }
      final match = _findTransaction(cached.skip(1).toList(), id);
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
        accountId: input.accountId ?? originalInput.accountId ?? '',
        holdingId: input.holdingId ?? originalInput.holdingId ?? '',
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
          '$sourceTitle!A${match.rowNumber}:U${match.rowNumber}',
          valueInputOption: 'RAW',
        );
        _cachedTables[sourceTitle]![match.rowNumber - 1] = updated.toSheetRow();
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
          '$targetTitle!A:T',
          valueInputOption: 'RAW',
          insertDataOption: 'INSERT_ROWS',
        );
        _cachedTables
            .putIfAbsent(targetTitle, () => [transactionHeaders])
            .add(updated.toSheetRow());
        await _deleteRow(
          api: api,
          spreadsheetId: spreadsheetId,
          sheetTitle: sourceTitle,
          rowNumber: match.rowNumber,
        );
        _cachedTables[sourceTitle]!.removeAt(match.rowNumber - 1);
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
      var cached = _cachedTables[title];
      if (cached == null) {
        final values = await retryRead(
          () => api.spreadsheets.values.get(spreadsheetId, '$title!A:T'),
        );
        cached = values.values ?? const <List<Object?>>[];
        if (!_headerMatches(
          cached.firstOrNull ?? const [],
          transactionHeaders,
        )) {
          throw SheetFormatInvalid(title);
        }
        _cachedTables[title] = cached;
      }
      final match = _findTransaction(cached.skip(1).toList(), id);
      await _deleteRow(
        api: api,
        spreadsheetId: spreadsheetId,
        sheetTitle: title,
        rowNumber: match.rowNumber,
      );
      _cachedTables[title]!.removeAt(match.rowNumber - 1);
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
    final spreadsheet = await _spreadsheetMetadata(api, spreadsheetId);
    if (await _initializeV4TablesFromBatch(api, spreadsheetId, spreadsheet)) {
      return;
    }
    final hasMetadata =
        spreadsheet.sheets?.any(
          (sheet) => sheet.properties?.title == metadataSheet,
        ) ??
        false;
    String? version;
    String? formatVersion;
    if (hasMetadata) {
      final values = await api.spreadsheets.values.get(
        spreadsheetId,
        '$metadataSheet!A:B',
      );
      for (final row in values.values ?? const <List<Object?>>[]) {
        if (row.length >= 2) {
          if (row[0].toString() == 'schema_version') {
            version = row[1].toString();
          }
          if (row[0].toString() == 'format_version') {
            formatVersion = row[1].toString();
          }
        }
      }
    }
    if (formatVersion != null) {
      // Only the current format gets its tables ensured; other formats are
      // left for the migration runner or reported as unsupported.
      if (int.tryParse(formatVersion) != latestFormatVersion) return;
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
        transactionHeaders,
      );
      await _ensureAccountsWorksheets(api, spreadsheetId);
      return;
    }
    final parsedVersion = int.tryParse(version ?? '');
    if (version == null || (parsedVersion != null && parsedVersion < 3)) {
      if (!allowReset) throw SchemaUpgradeRequired(version);
      await _resetSchema(api, spreadsheetId, hasMetadata: hasMetadata);
      return;
    }
    if (parsedVersion != null && parsedVersion > 3) {
      return;
    }
    // v1 sheets are left untouched for the web migration runner.
    return;
  }

  Future<bool> _initializeV4TablesFromBatch(
    sheets.SheetsApi api,
    String spreadsheetId,
    sheets.Spreadsheet spreadsheet,
  ) async {
    final titles =
        spreadsheet.sheets
            ?.map((sheet) => sheet.properties?.title)
            .whereType<String>()
            .toSet() ??
        <String>{};
    final transactionTitle = transactionSheet(_currentUtcMonth());
    const tables = <(String, List<String>)>[
      (categoriesSheet, categoryHeaders),
      (tagsSheet, tagHeaders),
      ('Accounts', accountHeaders),
      ('Holdings', holdingHeaders),
      ('Prices', priceHeaders),
    ];
    if (!titles.contains(metadataSheet) ||
        !titles.contains(transactionTitle) ||
        tables.any((table) => !titles.contains(table.$1))) {
      return false;
    }
    final ranges = [
      '$metadataSheet!A:B',
      for (final (title, headers) in tables)
        '$title!A:${_columnFor(headers.length)}',
      '$transactionTitle!A:T',
    ];
    final response = await retryRead(
      () => api.spreadsheets.values.batchGet(spreadsheetId, ranges: ranges),
    );
    final valueRanges = response.valueRanges ?? const <sheets.ValueRange>[];
    if (valueRanges.length < ranges.length) return false;
    final metadataRows = valueRanges[0].values ?? const <List<Object?>>[];
    final version = metadataRows
        .where((row) => row.length > 1 && row[0].toString() == 'format_version')
        .map((row) => int.tryParse(row[1].toString()))
        .firstOrNull;
    if (version != latestFormatVersion) return false;

    final dataByTitle = <String, List<List<Object?>>>{};
    for (var index = 0; index < tables.length; index++) {
      final (title, headers) = tables[index];
      final rows = valueRanges[index + 1].values ?? const <List<Object?>>[];
      if (!_headerMatches(rows.firstOrNull ?? const [], headers)) return false;
      dataByTitle[title] = rows;
      _validatedHeaders.add('$title:${headers.join(',')}');
    }
    final transactionRows = valueRanges.last.values ?? const <List<Object?>>[];
    if (!_headerMatches(
      transactionRows.firstOrNull ?? const [],
      transactionHeaders,
    )) {
      return false;
    }
    _validatedHeaders.add('$transactionTitle:${transactionHeaders.join(',')}');
    _cachedTables.addAll(dataByTitle);
    _cachedTables[transactionTitle] = transactionRows;
    _cachedSchemaVersion = version;

    await _reconcileDefaultCategoryRows(
      api,
      spreadsheetId,
      cachedRows: dataByTitle[categoriesSheet]!.skip(1).toList(),
    );
    await _seedCachedRowsIfEmpty(
      api,
      spreadsheetId,
      'Accounts',
      accountHeaders,
      const [],
    );
    await _seedCachedRowsIfEmpty(
      api,
      spreadsheetId,
      'Holdings',
      holdingHeaders,
      const [],
    );
    return true;
  }

  Future<void> _seedCachedRowsIfEmpty(
    sheets.SheetsApi api,
    String spreadsheetId,
    String title,
    List<String> headers,
    List<List<String>> seeds,
  ) async {
    final cached = _cachedTables[title]!;
    if (seeds.isEmpty || cached.length > 1) return;
    await api.spreadsheets.values.update(
      sheets.ValueRange(values: seeds),
      spreadsheetId,
      '$title!A2:${_columnFor(headers.length)}',
      valueInputOption: 'RAW',
    );
    cached.addAll(seeds.map((row) => List<Object?>.from(row)));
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
      const [],
    );
    await _ensureSeededWorksheet(
      api,
      spreadsheetId,
      'Holdings',
      holdingHeaders,
      const [],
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
    final spreadsheet = await _spreadsheetMetadata(api, spreadsheetId);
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
    if (found.isNotEmpty && found.any((cell) => cell.isNotEmpty)) {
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

  Future<void> _reconcileDefaultCategoryRows(
    sheets.SheetsApi api,
    String spreadsheetId, {
    List<List<Object?>>? cachedRows,
  }) async {
    final rows =
        cachedRows ??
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
    if (appendedRows.isNotEmpty) {
      await api.spreadsheets.values.append(
        sheets.ValueRange(values: appendedRows),
        spreadsheetId,
        '$categoriesSheet!A:G',
        valueInputOption: 'RAW',
        insertDataOption: 'INSERT_ROWS',
      );
    }
    if (cachedRows != null) {
      _cachedTables[categoriesSheet] = [
        categoryHeaders,
        ...reconciliation.records.map((record) => record.toSheetRow()),
      ];
    }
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
    final spreadsheet = await _spreadsheetMetadata(api, spreadsheetId);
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
      _invalidateMetadata();
      _validatedHeaders.clear();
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
    final remaining = await _spreadsheetMetadata(api, spreadsheetId);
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
          ['format_version', schemaVersion],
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

  static String backupCopyName(DateTime now) {
    final seconds = now.toUtc().millisecondsSinceEpoch ~/ 1000;
    final date =
        '${now.year.toString().padLeft(4, '0')}'
        '-${now.month.toString().padLeft(2, '0')}'
        '-${now.day.toString().padLeft(2, '0')}';
    return '$seconds-backup-$date';
  }

  static DriveParentMove? driveParentMove(
    String desiredParent,
    List<String> currentParents,
  ) {
    if (currentParents.contains(desiredParent)) return null;
    return DriveParentMove(
      addParent: desiredParent,
      removeParents: List.unmodifiable(currentParents),
    );
  }

  Future<String?> _tryGetAppFolderId(drive.DriveApi api) async {
    try {
      return await _getAppFolderId(api);
    } catch (error) {
      developer.log(
        'Could not prepare production Drive folder: $error',
        name: 'SheetsGateway',
      );
      return null;
    }
  }

  Future<String?> _tryGetBackupFolderId(drive.DriveApi api) async {
    try {
      return await _getBackupFolderId(api);
    } catch (error) {
      developer.log(
        'Could not prepare backup Drive folder: $error',
        name: 'SheetsGateway',
      );
      return null;
    }
  }

  Future<String> _getAppFolderId(drive.DriveApi api) async {
    return _appFolderId ??= await _findOrCreateFolder(
      api,
      'ngern-pai-nai',
      'root',
    );
  }

  Future<String> _getBackupFolderId(drive.DriveApi api) async {
    final appFolderId = await _getAppFolderId(api);
    return _backupFolderId ??= await _findOrCreateFolder(
      api,
      'backup',
      appFolderId,
    );
  }

  Future<String> _findOrCreateFolder(
    drive.DriveApi api,
    String name,
    String parentId,
  ) async {
    final queryParent = parentId == 'root'
        ? "'root' in parents"
        : "'$parentId' in parents";
    final result = await api.files.list(
      q: "name = '$name' and mimeType = 'application/vnd.google-apps.folder' and trashed = false and $queryParent",
      spaces: 'drive',
      orderBy: 'createdTime',
      pageSize: 100,
      $fields: 'files(id,createdTime)',
    );
    final existing = result.files?.where((file) => file.id != null).firstOrNull;
    if (existing?.id != null) return existing!.id!;
    final created = await api.files.create(
      drive.File(
        name: name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: parentId == 'root' ? null : [parentId],
      ),
      $fields: 'id',
    );
    final id = created.id;
    if (id == null) {
      throw StateError('Drive did not return an ID for $name folder');
    }
    return id;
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
    final spreadsheet = await _spreadsheetMetadata(api, spreadsheetId);
    final exists =
        spreadsheet.sheets?.any((sheet) => sheet.properties?.title == title) ??
        false;
    if (!exists) {
      await _addSheet(api, spreadsheetId, title);
      await _writeHeader(api, spreadsheetId, title, headers);
      return;
    }
    await _validateHeader(api, spreadsheetId, title, headers);
  }

  Future<void> _validateHeader(
    sheets.SheetsApi api,
    String spreadsheetId,
    String title,
    List<String> headers,
  ) async {
    final key = '$title:${headers.join(',')}';
    if (_validatedHeaders.contains(key)) return;
    final end = _columnFor(headers.length);
    final result = await retryRead(
      () => api.spreadsheets.values.get(spreadsheetId, '$title!A1:${end}1'),
    );
    final found =
        result.values?.firstOrNull?.map((value) => value.toString()).toList() ??
        [];
    final valid = found.join(',') == headers.join(',');
    if (!valid) {
      throw SheetFormatInvalid(title);
    }
    _validatedHeaders.add(key);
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
    _invalidateMetadata();
  }

  Future<void> _setSheetHidden(
    sheets.SheetsApi api,
    String spreadsheetId,
    String title, {
    required bool hidden,
  }) async {
    final spreadsheet = await _spreadsheetMetadata(api, spreadsheetId);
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
    final cached = _cachedTables[sheet];
    if (cached != null && range.startsWith('A2:')) {
      return cached.skip(1).map((row) => List<Object?>.from(row)).toList();
    }
    final spreadsheetId = await _requireSpreadsheetId();
    final client = await _auth.authenticatedClient();
    try {
      final api = sheets.SheetsApi(client);
      await _validateHeader(api, spreadsheetId, sheet, headers);
      return await _dedupeRead(
        '$sheet:$range',
        () async =>
            (await retryRead(
              () => api.spreadsheets.values.get(spreadsheetId, '$sheet!$range'),
            )).values ??
            <List<Object?>>[],
      );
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
      final cached = _cachedTables[sheet];
      if (cached != null) cached.add(List<Object?>.from(row));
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
      final cached = _cachedTables[sheet];
      if (cached != null && rowNumber - 1 < cached.length) {
        cached[rowNumber - 1] = List<Object?>.from(row);
      }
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
      final cached = _cachedTables[sheet];
      if (cached != null && rowNumber - 1 < cached.length) {
        cached.removeAt(rowNumber - 1);
      }
    } finally {
      client.close();
    }
  }

  sheets.RowData _rowData(List<Object?> values) => sheets.RowData(
    values: values.map((value) {
      final extended = switch (value) {
        null => sheets.ExtendedValue(stringValue: ''),
        bool value => sheets.ExtendedValue(boolValue: value),
        num value => sheets.ExtendedValue(numberValue: value.toDouble()),
        _ => sheets.ExtendedValue(stringValue: value.toString()),
      };
      return sheets.CellData(userEnteredValue: extended);
    }).toList(),
  );

  Future<void> _deleteRow({
    required sheets.SheetsApi api,
    required String spreadsheetId,
    required String sheetTitle,
    required int rowNumber,
  }) async {
    final spreadsheet = await _spreadsheetMetadata(api, spreadsheetId);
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

  bool _headerMatches(List<Object?> row, List<String> headers) {
    final found = row.map((value) => value?.toString() ?? '').toList();
    return found.take(headers.length).join(',') == headers.join(',') &&
        found.skip(headers.length).every((value) => value.isEmpty);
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
