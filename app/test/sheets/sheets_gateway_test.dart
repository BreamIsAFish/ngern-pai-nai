import 'package:flutter_test/flutter_test.dart';
import 'package:googleapis/drive/v3.dart' as drive;
import 'package:ngern_pai_nai/auth/google_auth_service.dart';
import 'package:ngern_pai_nai/sheets/sheets_gateway.dart';
import 'package:ngern_pai_nai/storage/spreadsheet_store.dart';
import 'package:ngern_pai_nai/transactions/transaction.dart';

void main() {
  test('uses the expected name when finding or creating the spreadsheet', () {
    expect(SheetsGateway.spreadsheetName, 'NgernPaiNai_data');
  });

  test('builds production backup names with UTC seconds and local date', () {
    expect(
      SheetsGateway.backupCopyName(DateTime.utc(2026, 12, 24, 12)),
      '1798113600-backup-2026-12-24',
    );
  });

  test('plans Drive parent changes only when the folder is missing', () {
    expect(SheetsGateway.driveParentMove('app-folder', ['app-folder']), isNull);
    final move = SheetsGateway.driveParentMove('app-folder', [
      'root-parent',
      'other',
    ]);
    expect(move?.addParent, 'app-folder');
    expect(move?.removeParents, ['root-parent', 'other']);
  });

  test(
    'rejects receipt writes without an explicitly selected account and holding',
    () {
      final gateway = SheetsGateway(
        auth: GoogleAuthService(),
        store: SpreadsheetStore(),
      );
      final input = TransactionInput(
        date: '2026-12-12',
        time: '05:00:00',
        type: TransactionType.expense,
        category: null,
        tag: null,
        amount: 25,
        note: '',
        destination: 'Shop',
        source: TransactionSource.receiptAi,
      );
      expect(
        () => gateway.createReceiptTransaction(input),
        throwsFormatException,
      );
    },
  );

  test(
    'refuses clearing unless active name exactly matches configured TEST name',
    () {
      expect(
        () => SheetsGateway.requireTestSpreadsheet(
          'NgernPaiNai_data',
          'NgernPaiNai_data',
        ),
        throwsStateError,
      );
      expect(
        () => SheetsGateway.requireTestSpreadsheet(
          'NgernPaiNai_data TEST',
          'NgernPaiNai_data',
        ),
        throwsStateError,
      );
      expect(
        () => SheetsGateway.requireTestSpreadsheet(
          'NgernPaiNai_data TEST',
          'NgernPaiNai_data TEST',
        ),
        returnsNormally,
      );
    },
  );

  test(
    'plans clearing data rows while keeping headers and category and tag tabs',
    () {
      expect(
        SheetsGateway.testDataClearRanges([
          'Transactions_2026_11',
          'Transactions_2026_12',
          'Accounts',
          'Holdings',
          'Prices',
          'Categories',
          'Tags',
        ]),
        [
          "'Transactions_2026_11'!A2:ZZ",
          "'Transactions_2026_12'!A2:ZZ",
          "'Accounts'!A2:ZZ",
          "'Holdings'!A2:ZZ",
          "'Prices'!A2:ZZ",
        ],
      );
    },
  );

  test('builds the user-facing Google Sheets URL', () {
    expect(
      SheetsGateway.spreadsheetUrl('sheet-123'),
      'https://docs.google.com/spreadsheets/d/sheet-123/edit',
    );
  });

  test('detects a Drive file that is in the trash', () {
    expect(SheetsGateway.isFileTrashed(drive.File(trashed: true)), isTrue);
    expect(SheetsGateway.isFileTrashed(drive.File(trashed: false)), isFalse);
    expect(SheetsGateway.isFileTrashed(drive.File()), isFalse);
  });

  test('builds one batchGet range per saved transaction tab', () {
    expect(
      SheetsGateway.transactionBatchRanges([
        'Transactions_2026_01',
        'Transactions_2026_02',
      ]),
      ["'Transactions_2026_01'!A:T", "'Transactions_2026_02'!A:T"],
    );
  });

  test(
    'maps an ordered account id list to its existing Accounts row numbers',
    () {
      expect(
        SheetsGateway.accountOrderUpdates(
          [
            ['a'],
            ['b'],
            ['c'],
          ],
          ['c', 'a', 'b'],
        ),
        {4: 1, 2: 2, 3: 3},
      );
    },
  );

  test(
    'retries a 429 read after one second and returns its successful result',
    () async {
      var calls = 0;
      final waits = <Duration>[];
      final value = await SheetsGateway.retryRead(
        () async {
          calls++;
          if (calls == 1) throw Exception('429 Quota exceeded');
          return 'read';
        },
        wait: (duration) async {
          waits.add(duration);
        },
      );
      expect(value, 'read');
      expect(calls, 2);
      expect(waits.single.inSeconds, 1);
      expect(waits.single.inMilliseconds, inInclusiveRange(1000, 1250));
    },
  );

  test('stops after three retries and reports a rate-limit failure', () async {
    var calls = 0;
    await expectLater(
      SheetsGateway.retryRead(() async {
        calls++;
        throw Exception('429 Quota exceeded');
      }, wait: (_) async {}),
      throwsA(isA<SheetRateLimited>()),
    );
    expect(calls, 4);
  });

  test(
    'counts transaction references using headers in any saved tab shape',
    () {
      final currentRows = <List<Object?>>[
        ['id', 'account_id', 'holding_id'],
        ['tx-1', 'kbank', 'cash-thb'],
        ['tx-2', 'dime', 'nvda'],
        ['tx-3', 'kbank', 'nvda'],
      ];
      final legacyRows = <List<Object?>>[
        ['id', 'note', 'holding_id', 'account_id'],
        ['old-1', 'Buy', 'nvda', 'dime'],
      ];

      expect(
        SheetsGateway.transactionReferenceCount(
          rows: currentRows,
          accountId: 'kbank',
        ),
        2,
      );
      expect(
        SheetsGateway.transactionReferenceCount(
          rows: currentRows,
          holdingIds: {'nvda'},
        ),
        2,
      );
      expect(
        SheetsGateway.transactionReferenceCount(
          rows: legacyRows,
          holdingIds: {'nvda'},
        ),
        1,
      );
      expect(
        SheetsGateway.transactionReferenceCount(rows: [currentRows.first]),
        0,
      );
    },
  );
}
