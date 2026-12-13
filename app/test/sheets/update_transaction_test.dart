import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:google_sign_in/google_sign_in.dart';
import 'package:googleapis_auth/googleapis_auth.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ngern_pai_nai/auth/google_auth_service.dart';
import 'package:ngern_pai_nai/sheets/sheets_gateway.dart';
import 'package:ngern_pai_nai/storage/spreadsheet_store.dart';
import 'package:ngern_pai_nai/transactions/transaction.dart';

TransactionInput _input(
  String source, {
  bool transfer = false,
  bool move = false,
}) => TransactionInput.fromJson({
  'date': move ? '2025-10-01' : '2025-09-17',
  'time': '05:30:00',
  'type': transfer ? 'transfer' : 'expense',
  'category': transfer ? 'Transfer' : 'Food',
  'tag': transfer ? null : 'Trip',
  'amount': 120.5,
  'note': 'Lunch',
  'destination': transfer ? 'Savings' : 'Restaurant',
  'transactionNumber': source == 'receipt_ai' ? 'TX-123' : null,
  'source': source,
  'dateInferred': false,
});

TransactionRecord _record(String id, TransactionInput input) =>
    TransactionRecord(
      id: id,
      input: input,
      createdAt: DateTime.utc(2025, 9, 17),
      updatedAt: DateTime.utc(2025, 9, 17),
    );

List<Object?> _groupRow(String id, String groupId) => [
  id,
  '2026-12-12',
  '05:00:00',
  'expense',
  'Food',
  '',
  10,
  'Lunch',
  '',
  '',
  'manual',
  false,
  '',
  '',
  groupId,
  'REMOVE',
  'kbank',
  'kbank-cash-thb',
  10,
  1,
  'THB',
  '',
];

Map<String, dynamic> _leg() => {
  'date': '2026-12-13',
  'direction': 'REMOVE',
  'qty': 3,
  'unitPrice': 1,
  'accountId': 'kbank',
  'holdingId': 'kbank-cash-thb',
  'priceCurrency': 'THB',
};

void main() {
  test(
    'initial tables and transaction tabs use three Sheets reads total',
    () async {
      final transport = _SheetTransport([]);
      final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
      await gateway.listTabs();
      await gateway.listInitialTables();
      await gateway.listTransactions(['2025_09']);
      expect(transport.readCalls, 3);
    },
  );

  test('reorders cached accounts with zero reads and one write', () async {
    final transport = _SheetTransport([]);
    transport.tabs['Accounts'] = [
      ['a', 'A', 'THB', 'TRUE', 1, 'FALSE'],
      ['b', 'B', 'THB', 'TRUE', 2, 'FALSE'],
    ];
    final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
    await gateway.listInitialTables();
    transport.readCalls = 0;
    transport.writeCalls = 0;
    await gateway.reorderAccounts(['b', 'a']);
    expect(transport.readCalls, 0);
    expect(transport.writeCalls, 1);
    expect(transport.writtenValues, [
      [2],
      [1],
    ]);
  });

  test(
    'updates the holding row found by ID after a delete and later create',
    () async {
      final transport = _SheetTransport([]);
      for (final title in [
        'Accounts',
        'Holdings',
        'Prices',
        'Categories',
        'Tags',
      ]) {
        transport.tabs[title] = [];
      }
      final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
      await gateway.listInitialTables();
      for (final entry in [
        ('remove-me', 'OLD', 'Old holding'),
        ('nvda', 'NVDA', 'NVDA'),
        ('usd-cash', 'USD', 'USD cash'),
      ]) {
        await gateway.createHolding({
          'holdingId': entry.$1,
          'accountId': 'dime',
          'symbol': entry.$2,
          'name': entry.$3,
          'unit': entry.$1 == 'nvda' ? 'share' : '',
          'priceCurrency': 'USD',
          'assetClass': entry.$1 == 'nvda' ? 'us_stock' : 'cash',
          'archived': false,
          'trackProfit': true,
        });
      }

      await gateway.deleteHolding('remove-me');
      await gateway.updateHolding('nvda', {'unit': 'shares'});

      expect(transport.tabs['Holdings']!.map((row) => row[0]), [
        'nvda',
        'usd-cash',
      ]);
      expect(transport.tabs['Holdings']!.first[3], 'NVDA');
      expect(transport.tabs['Holdings']!.first[4], 'shares');
      expect(transport.tabs['Holdings']!.last[3], 'USD cash');
      expect(transport.tabs['Holdings']!.last[4], '');
    },
  );

  for (final source in ['manual', 'receipt_ai']) {
    for (final move in [false, true]) {
      test(
        'changes a $source expense to transfer ${move ? 'in a new month' : 'in place'}',
        () async {
          final original = _record('tx-1', _input(source));
          final transport = _SheetTransport([original]);
          final gateway = SheetsGateway(
            auth: _Auth(transport),
            store: _Store(),
          );
          final input = _input(source, transfer: true, move: move);
          final result = await gateway.updateTransaction(
            id: 'tx-1',
            sourceUtcMonth: '2025_09',
            input: input,
          );
          expect(result.id, original.id);
          expect(result.createdAt, original.createdAt);
          expect(result.updatedAt.isAfter(original.updatedAt), isTrue);
          final target = move ? 'Transactions_2025_10' : 'Transactions_2025_09';
          final row = transport.tabs[target]!.single;
          expect(TransactionRecord.fromSheetRow(row).input.toJson(), {
            ...input.toJson(),
            'groupId': 'tx-1',
            'direction': 'REMOVE',
            'accountId': 'kbank',
            'holdingId': 'kbank-cash-thb',
            'qty': 120.5,
            'unitPrice': 1,
            'priceCurrency': 'THB',
          });
          expect(
            [row[3], row[4], row[5], row[8], row[9], row[10], row[11]],
            [
              'transfer',
              'Transfer',
              '',
              'Savings',
              source == 'receipt_ai' ? 'TX-123' : '',
              source,
              false,
            ],
          );
          if (move) {
            expect(transport.tabs['Transactions_2025_09'], isEmpty);
            expect(transport.mutations, [
              'add Transactions_2025_10',
              'header Transactions_2025_10',
              'append Transactions_2025_10',
              'delete Transactions_2025_09 2',
            ]);
          } else {
            expect(transport.mutations, ['update Transactions_2025_09 2']);
          }
        },
      );
    }
  }

  test(
    'rejects changing receipt provenance to bypass the installed parser',
    () async {
      final transport = _SheetTransport([
        _record('tx-1', _input('receipt_ai')),
      ]);
      final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
      await expectLater(
        gateway.updateTransaction(
          id: 'tx-1',
          sourceUtcMonth: '2025_09',
          input: _input('manual', transfer: true),
        ),
        throwsA(
          isA<FormatException>().having(
            (error) => error.message,
            'message',
            'Transaction source cannot change.',
          ),
        ),
      );
      expect(transport.mutations, isEmpty);
    },
  );

  test(
    'group replacement uses one atomic batch and appends after concurrent rows',
    () async {
      final transport = _SheetTransport([]);
      transport.tabs['Transactions_2026_12'] = [
        _groupRow('old-1', 'group-a'),
        _groupRow('other', 'other-group'),
      ];
      transport.appendAfterNextRead = _groupRow('device-row', 'device-group');
      final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
      await gateway.updateTransactionGroup('group-a', [_leg()]);
      final rows = transport.tabs['Transactions_2026_12']!;
      expect(rows.map((row) => row[0]), [
        'other',
        'device-row',
        isNot('old-1'),
      ]);
      expect(transport.atomicBatches, 1);
    },
  );

  test('a failed group batch leaves the old rows intact', () async {
    final transport = _SheetTransport([])..failNextBatch = true;
    transport.tabs['Transactions_2026_12'] = [_groupRow('old-1', 'group-a')];
    final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
    await expectLater(
      gateway.updateTransactionGroup('group-a', [_leg()]),
      throwsException,
    );
    expect(transport.tabs['Transactions_2026_12'], [
      _groupRow('old-1', 'group-a'),
    ]);
    expect(transport.atomicBatches, 1);
  });

  test('group replacement finds shifted rows from fresh ids', () async {
    final transport = _SheetTransport([]);
    transport.tabs['Transactions_2026_12'] = [
      _groupRow('new-first', 'other'),
      _groupRow('target', 'group-a'),
    ];
    final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
    await gateway.updateTransactionGroup('group-a', [_leg()]);
    expect(transport.tabs['Transactions_2026_12']!.first[0], 'new-first');
    expect(
      transport.tabs['Transactions_2026_12']!.any((row) => row[0] == 'target'),
      isFalse,
    );
  });

  test(
    'appends the optional price row in the same batch as the transaction',
    () async {
      final transport = _SheetTransport([]);
      transport.tabs['Transactions_2026_12'] = [];
      transport.tabs['Prices'] = [];
      final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
      await gateway.createTransactionGroup(
        [_leg()],
        prices: [
          {
            'date': '2026-12-13',
            'holdingId': 'fx-usdthb',
            'price': 35,
            'priceCurrency': 'THB',
            'source': 'manual',
          },
        ],
      );
      expect(transport.tabs['Prices'], [
        ['2026-12-13', 'fx-usdthb', 35, 'THB', 'manual'],
      ]);
      expect(
        transport.lastBatchRequestTypes,
        containsAll(['appendCells', 'appendCells']),
      );
    },
  );

  test(
    'checks receipt duplicates before updating even when the new type is transfer',
    () async {
      final transport = _SheetTransport([
        _record('tx-1', _input('receipt_ai')),
        _record('duplicate', _input('receipt_ai')),
      ]);
      final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
      await expectLater(
        gateway.updateTransaction(
          id: 'tx-1',
          sourceUtcMonth: '2025_09',
          input: _input('receipt_ai', transfer: true),
        ),
        throwsA(
          isA<ReceiptDuplicate>().having(
            (error) => error.record.id,
            'duplicate ID',
            'duplicate',
          ),
        ),
      );
      expect(transport.mutations, isEmpty);
    },
  );

  test('looks for the ID only in the supplied source month', () async {
    final transport = _SheetTransport([_record('tx-1', _input('manual'))]);
    transport.tabs['Transactions_2025_08'] = [];
    final gateway = SheetsGateway(auth: _Auth(transport), store: _Store());
    await expectLater(
      gateway.updateTransaction(
        id: 'tx-1',
        sourceUtcMonth: '2025_08',
        input: _input('manual', transfer: true),
      ),
      throwsA(isA<TransactionNotFound>()),
    );
    expect(transport.mutations, isEmpty);
  });
}

class _SheetTransport {
  _SheetTransport(List<TransactionRecord> records)
    : tabs = {
        'Transactions_2025_09': records
            .map((record) => record.toSheetRow())
            .toList(),
      };
  final Map<String, List<List<Object?>>> tabs;
  final List<String> mutations = [];
  int readCalls = 0;
  int writeCalls = 0;
  List<List<Object?>>? writtenValues;
  int atomicBatches = 0;
  bool failNextBatch = false;
  List<Object?>? appendAfterNextRead;
  List<String> lastBatchRequestTypes = [];

  Future<http.Response> handle(http.Request request) async {
    final path = request.url.path;
    final body = request.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(request.body) as Map<String, dynamic>;
    Object response = {};
    if (path.endsWith('/values:batchUpdate')) {
      writeCalls++;
      final updates = body['data'] as List;
      writtenValues = (updates.single['values'] as List)
          .map((row) => List<Object?>.from(row as List))
          .toList();
      return http.Response(
        '{}',
        200,
        headers: {'content-type': 'application/json'},
      );
    }
    if (path.endsWith(':batchUpdate')) {
      atomicBatches++;
      if (failNextBatch) {
        failNextBatch = false;
        return http.Response(
          '{"error":{"message":"failed batch"}}',
          500,
          headers: {'content-type': 'application/json'},
        );
      }
      lastBatchRequestTypes = [];
      for (final change in body['requests'] as List) {
        if (change['addSheet'] != null) {
          final title = change['addSheet']['properties']['title'] as String;
          tabs[title] = [];
          mutations.add('add $title');
        } else if (change['deleteDimension'] != null) {
          final range = change['deleteDimension']['range'];
          final title = tabs.keys.elementAt(range['sheetId'] as int);
          final index = range['startIndex'] as int;
          tabs[title]!.removeAt(index - 1);
          mutations.add('delete $title ${index + 1}');
          lastBatchRequestTypes.add('deleteDimension');
        } else if (change['appendCells'] != null) {
          final append = change['appendCells'];
          final title = tabs.keys.elementAt(append['sheetId'] as int);
          final rows = (append['rows'] as List)
              .map(
                (row) => (row['values'] as List).map((cell) {
                  final value =
                      cell['userEnteredValue'] as Map<String, dynamic>;
                  return value['stringValue'] ??
                      value['numberValue'] ??
                      value['boolValue'];
                }).toList(),
              )
              .toList();
          tabs[title]!.addAll(rows);
          lastBatchRequestTypes.add('appendCells');
        } else if (change['updateCells'] != null) {
          final update = change['updateCells'];
          final title = tabs.keys.elementAt(update['range']['sheetId'] as int);
          tabs[title] = [];
          lastBatchRequestTypes.add('updateCells');
        } else {
          throw StateError('Unexpected Sheets mutation: $body');
        }
      }
    } else if (path.endsWith('/values:batchGet')) {
      readCalls++;
      final ranges =
          request.url.queryParametersAll['ranges'] ?? const <String>[];
      response = {
        'valueRanges': [
          for (final range in ranges)
            {
              'values': [
                _headers(
                  Uri.decodeComponent(
                    range,
                  ).split('!').first.replaceAll("'", ''),
                ),
                ...?tabs[Uri.decodeComponent(
                  range,
                ).split('!').first.replaceAll("'", '')],
              ],
            },
        ],
      };
      if (appendAfterNextRead != null) {
        final title = 'Transactions_2026_12';
        tabs[title]!.add(appendAfterNextRead!);
        appendAfterNextRead = null;
      }
    } else if (path.contains('/values/')) {
      final range = Uri.decodeComponent(path.split('/values/').last);
      final title = range.split('!').first;
      if (request.method == 'GET') {
        readCalls++;
        response = {
          'values': range.endsWith('A1:I1')
              ? [SheetsGateway.holdingHeaders]
              : range.endsWith('A2:I')
              ? tabs[title]!
              : range.endsWith('A:I')
              ? [SheetsGateway.holdingHeaders, ...tabs[title]!]
              : range.endsWith('A1:N1')
              ? [SheetsGateway.legacyTransactionHeaders]
              : range.endsWith('O1:V1')
              ? [SheetsGateway.transactionHeaders.skip(14).toList()]
              : range.endsWith('A:V')
              ? [SheetsGateway.transactionHeaders, ...tabs[title]!]
              : tabs[title]!,
        };
      } else if (path.endsWith(':append')) {
        tabs[title]!.add(List<Object?>.from(body['values'][0]));
        mutations.add('append $title');
      } else if (range.endsWith('A1:N1') || range.endsWith('A1:V1')) {
        expect(body['values'], [
          range.endsWith('A1:V1')
              ? SheetsGateway.transactionHeaders
              : SheetsGateway.legacyTransactionHeaders,
        ]);
        mutations.add('header $title');
      } else if (RegExp(r'!A\d+:I\d+').hasMatch(range)) {
        final rowNumber = int.parse(
          RegExp(r'!A(\d+)').firstMatch(range)!.group(1)!,
        );
        tabs[title]![rowNumber - 2] = List<Object?>.from(body['values'][0]);
        mutations.add('update $title $rowNumber');
      } else {
        final rowNumber =
            int.tryParse(
              RegExp(r'!A(\d+):V').firstMatch(range)?.group(1) ?? '',
            ) ??
            (throw StateError('Unexpected values update: $range'));
        tabs[title]![rowNumber - 2] = List<Object?>.from(body['values'][0]);
        mutations.add('update $title $rowNumber');
      }
    } else if (request.method == 'GET' && path.endsWith('/sheet-1')) {
      readCalls++;
      response = {
        'sheets': [
          for (var index = 0; index < tabs.length; index++)
            {
              'properties': {
                'title': tabs.keys.elementAt(index),
                'sheetId': index,
              },
            },
        ],
      };
    } else {
      throw StateError('Unexpected Sheets request: ${request.method} $path');
    }
    return http.Response(
      jsonEncode(response),
      200,
      headers: {'content-type': 'application/json'},
    );
  }

  List<String> _headers(String title) => switch (title) {
    'Accounts' => SheetsGateway.accountHeaders,
    'Holdings' => SheetsGateway.holdingHeaders,
    'Prices' => SheetsGateway.priceHeaders,
    'Categories' => SheetsGateway.categoryHeaders,
    'Tags' => SheetsGateway.tagHeaders,
    _ => SheetsGateway.transactionHeaders,
  };
}

class _Client extends MockClient implements AuthClient {
  _Client(super.handler);
  @override
  AccessCredentials get credentials => throw UnimplementedError();
}

class _Auth extends GoogleAuthService {
  _Auth(this.transport);
  final _SheetTransport transport;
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
}
