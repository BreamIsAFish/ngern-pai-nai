import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:googleapis_auth/googleapis_auth.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ngern_pai_nai/auth/google_auth_service.dart';
import 'package:ngern_pai_nai/sheets/sheets_gateway.dart';
import 'package:ngern_pai_nai/storage/spreadsheet_store.dart';

void main() {
  test(
    'reports test-only schema versions as unsupported without translating them',
    () async {
      final transport = _SchemaTransport();
      transport.tabs['_Metadata']![1] = ['schema_version', '5'];
      final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());

      final info = await gateway.schemaInfo();

      expect(info['version'], isNull);
      expect(
        info['unsupportedMessage'],
        "This sheet was made by a test build and can't be upgraded",
      );
    },
  );

  test(
    'keeps a v1 workbook intact until the web migration and writes format v2',
    () async {
      final transport = _SchemaTransport();
      final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());

      transport.tabs['_Metadata']![1] = ['schema_version', '3'];
      await gateway.bootstrap();
      final info = await gateway.schemaInfo();
      expect(info['version'], 1);
      final lock = await gateway.acquireSchemaLock();
      expect(lock['acquired'], isTrue);
      final lockToken = lock['lockToken'] as String;
      final lockedInfo = await gateway.schemaInfo();
      final backup = await gateway.backupCopy(
        lockedInfo['version'] as int,
        lockedInfo['latest'] as int,
      );
      expect(backup, contains('backup'));
      final names = await gateway.listTabs();
      final before = await gateway.readWorkbook(names);
      expect(
        before['Transactions_2026_12']!.first,
        SheetsGateway.legacyTransactionHeaders,
      );

      // Hand-built v2 workbook shape after the web migration.
      final migrated = <String, List<List<String>>>{
        for (final name in names) name: before[name]!,
        'Transactions_2026_12': [
          _v6TransactionHeaders,
          [
            'txn-1',
            'group-1',
            '2026-12-01',
            '09:00:00',
            'expense',
            'cash',
            '',
            '',
            '',
            'THB',
            'Food',
            '',
            'Lunch',
            'Cafe',
            '',
            '',
            'manual',
            'false',
            '2026-12-01T09:00:00Z',
            '2026-12-01T09:00:00Z',
          ],
        ],
        'Accounts': [
          SheetsGateway.accountHeaders,
          ['cash', 'Cash', 'THB', 'true', '0', 'false'],
        ],
        'Holdings': [SheetsGateway.holdingHeaders],
      };
      await gateway.writeWorkbook(migrated);
      await gateway.setSchemaVersion(2);
      await gateway.releaseSchemaLock(lockToken);

      expect(transport.tabs['_Metadata']!.last, ['format_version', '2']);
      for (final entry in migrated.entries) {
        if (entry.key == '_Metadata') continue;
        expect(transport.tabs[entry.key], entry.value);
        expect(
          transport.tabs[entry.key]!.every(
            (row) => row.length <= entry.value.first.length,
          ),
          isTrue,
        );
      }
      expect(
        transport.tabs['Transactions_2026_12']!.first,
        _v6TransactionHeaders,
      );
    },
  );
}

const _v4TransactionHeaders = [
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
const _v4AccountHeaders = [
  'account_id',
  'name',
  'base_currency',
  'in_default_boundary',
  'order',
  'archived',
];
const _v6TransactionHeaders = [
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

class _SchemaTransport {
  final tabs = <String, List<List<Object?>>>{
    '_Metadata': [
      ['key', 'value'],
      ['schema_version', '4'],
    ],
    'Categories': [SheetsGateway.categoryHeaders],
    'Tags': [SheetsGateway.tagHeaders],
    'Transactions_2026_12': [
      _v4TransactionHeaders,
      [
        'txn-1',
        '2026-12-01',
        '09:00:00',
        'expense',
        'Food',
        '',
        '250',
        'Lunch',
        'Cafe',
        '',
        'manual',
        'false',
        '2026-12-01T09:00:00Z',
        '2026-12-01T09:00:00Z',
      ],
    ],
    'Accounts': [
      _v4AccountHeaders,
      ['cash', 'Cash', 'THB', 'true', '0', 'false'],
    ],
    'Holdings': [
      [
        'holding_id',
        'account_id',
        'symbol',
        'name',
        'unit',
        'price_currency',
        'asset_class',
        'archived',
        'track_profit',
      ],
    ],
    'Prices': [SheetsGateway.priceHeaders],
  };

  Future<http.Response> handle(http.Request request) async {
    final path = request.url.path;
    if (path.endsWith('/files/sheet-1/copy')) {
      return _json({'id': 'backup-1', 'webViewLink': 'https://backup'});
    }
    if (path.contains('/drive/v3/files/')) {
      return _json({
        'id': 'sheet-1',
        'name': 'NgernPaiNai_data',
        'mimeType': 'application/vnd.google-apps.spreadsheet',
        'trashed': false,
      });
    }
    if (path.endsWith('/sheet-1')) {
      return _json({
        'sheets': [
          for (var index = 0; index < tabs.length; index++)
            {
              'properties': {
                'title': tabs.keys.elementAt(index),
                'sheetId': index,
                'gridProperties': {'rowCount': 1000, 'columnCount': 26},
              },
            },
        ],
      });
    }
    if (path.endsWith('/values:batchGet')) {
      final ranges =
          request.url.queryParametersAll['ranges'] ?? const <String>[];
      return _json({
        'valueRanges': [
          for (final requested in ranges)
            {
              'values':
                  tabs[Uri.decodeComponent(
                    requested,
                  ).split('!').first.replaceAll("'", '')] ??
                  [],
            },
        ],
      });
    }
    if (path.endsWith(':batchUpdate')) {
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      for (final item in body['requests'] as List) {
        final change = item as Map<String, dynamic>;
        final add = change['addSheet'] as Map<String, dynamic>?;
        if (add != null) tabs[add['properties']['title'] as String] = [];
        final update = change['updateCells'] as Map<String, dynamic>?;
        if (update != null) {
          final sheetId =
              (update['range'] as Map<String, dynamic>)['sheetId'] as int;
          final title = tabs.keys.elementAt(sheetId);
          tabs[title] = [
            for (final row in update['rows'] as List)
              [
                for (final cell
                    in (row as Map<String, dynamic>)['values'] as List)
                  ((cell as Map<String, dynamic>)['userEnteredValue']
                          as Map<String, dynamic>?)?['stringValue'] ??
                      '',
              ],
          ];
        }
      }
      return _json({});
    }
    if (path.contains('/values/')) {
      final range = Uri.decodeComponent(path.split('/values/').last);
      final title = range.split('!').first.replaceAll("'", '');
      if (request.method == 'GET') {
        final startRow =
            int.tryParse(
              RegExp(r'!A(\d+)').firstMatch(range)?.group(1) ?? '',
            ) ??
            1;
        final endRow =
            int.tryParse(
              RegExp(r':\w+(\d+)').firstMatch(range)?.group(1) ?? '',
            ) ??
            (tabs[title]?.length ?? 0);
        final startColumn = _columnNumber(
          RegExp(r'!([A-Z]+)').firstMatch(range)?.group(1) ?? 'A',
        );
        final endColumn = _columnNumber(
          RegExp(r':([A-Z]+)').firstMatch(range)?.group(1) ?? 'ZZ',
        );
        return _json({
          'values': (tabs[title] ?? [])
              .skip(startRow - 1)
              .take(endRow - startRow + 1)
              .map(
                (row) => row
                    .skip(startColumn - 1)
                    .take(endColumn - startColumn + 1)
                    .toList(),
              )
              .toList(),
        });
      }
      if (request.method == 'POST' && path.endsWith(':clear')) {
        tabs[title] = [];
        return _json({});
      }
      final body = jsonDecode(request.body) as Map<String, dynamic>;
      final values = (body['values'] as List)
          .map((row) => List<Object?>.from(row as List))
          .toList();
      if (path.endsWith(':append')) {
        tabs[title]!.addAll(values);
      } else {
        final start = RegExp(r'!A(\d+)').firstMatch(range)?.group(1);
        final rowIndex = start == null ? 0 : int.parse(start) - 1;
        while (tabs[title]!.length < rowIndex + values.length) {
          tabs[title]!.add([]);
        }
        for (var index = 0; index < values.length; index++) {
          tabs[title]![rowIndex + index] = values[index];
        }
      }
      return _json({});
    }
    throw StateError('Unexpected request: ${request.method} ${request.url}');
  }

  http.Response _json(Object value) => http.Response(
    jsonEncode(value),
    200,
    headers: {'content-type': 'application/json'},
  );

  int _columnNumber(String letters) => letters
      .split('')
      .fold<int>(0, (value, letter) => value * 26 + letter.codeUnitAt(0) - 64);
}

class _Client extends MockClient implements AuthClient {
  _Client(super.handler);
  @override
  AccessCredentials get credentials => throw UnimplementedError();
}

class _Auth extends GoogleAuthService {
  _Auth(this.transport);
  final _SchemaTransport transport;
  @override
  GoogleSignInAccount get currentAccount => _Account();
  @override
  Future<AuthClient> authenticatedClient() async => _Client(transport.handle);
}

class _Account implements GoogleSignInAccount {
  @override
  String get id => 'account-1';
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Store extends SpreadsheetStore {
  @override
  Future<String?> read(
    String accountId, {
    required String spreadsheetName,
  }) async => 'sheet-1';
  @override
  Future<void> write({
    required String accountId,
    required String spreadsheetId,
    required String spreadsheetName,
  }) async {}
}
