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
  test('repairs empty v4 account tabs with headers and seed rows', () async {
    final transport = _SchemaTransport();
    final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());

    await gateway.bootstrap();

    expect(transport.tabs['Accounts']!.first, SheetsGateway.accountHeaders);
    expect(transport.tabs['Accounts']!.skip(1).map((row) => row.first), [
      'kbank',
      'truemoney',
      'paotang',
      'cash',
    ]);
    expect(transport.tabs['Holdings']!.first, SheetsGateway.holdingHeaders);
    expect(transport.tabs['Holdings']!.skip(1).map((row) => row.first), [
      'kbank-cash-thb',
      'truemoney-cash-thb',
      'paotang-cash-thb',
      'cash-cash-thb',
      'fx-usdthb',
    ]);
    expect(transport.tabs['Prices']!.first, SheetsGateway.priceHeaders);
  });

  test('rejects a non-empty v4 account tab with a different header', () async {
    final transport = _SchemaTransport()
      ..tabs['Accounts'] = [
        ['account_id', 'owner'],
        ['mine', 'Beam'],
      ];
    final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());

    await expectLater(gateway.bootstrap(), throwsA(isA<SheetFormatInvalid>()));
    expect(transport.tabs['Accounts'], [
      ['account_id', 'owner'],
      ['mine', 'Beam'],
    ]);
  });
}

class _SchemaTransport {
  final tabs = <String, List<List<Object?>>>{
    '_Metadata': [
      ['key', 'value'],
      ['schema_version', '4'],
    ],
    'Categories': [SheetsGateway.categoryHeaders],
    'Tags': [SheetsGateway.tagHeaders],
    'Transactions_2026_12': [SheetsGateway.transactionHeaders],
    'Accounts': [],
    'Holdings': [],
    'Prices': [],
  };

  Future<http.Response> handle(http.Request request) async {
    final path = request.url.path;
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
