import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:ngern_pai_nai/transactions/transaction.dart';

void main() {
  test('unknown transaction sources fall back to manual', () {
    expect(TransactionSource.parse('migration_v4'), TransactionSource.manual);
  });

  test('reads all migrated fixture transaction rows without format errors', () {
    final fixture = jsonDecode(
      File('test/fixtures/v2_migration_output.json').readAsStringSync(),
    ) as Map<String, dynamic>;
    final sheets = fixture['sheets'] as Map<String, dynamic>;
    for (final entry in sheets.entries.where(
      (entry) => entry.key.startsWith('Transactions_'),
    )) {
      final rows = entry.value as List<dynamic>;
      for (final row in rows.skip(1).whereType<List<dynamic>>()) {
        expect(() => TransactionRecord.fromSheetRow(row), returnsNormally);
      }
    }
    final accounts = sheets['Accounts'] as List<dynamic>;
    final holdings = sheets['Holdings'] as List<dynamic>;
    expect(accounts.skip(1).every((row) => (row as List).length == accounts.first.length), isTrue);
    expect(holdings.skip(1).every((row) => (row as List).length == holdings.first.length), isTrue);
  });

  group('TransactionInput', () {
    test('maps a valid bridge payload to a typed transaction', () {
      final transaction = TransactionInput.fromJson({
        'date': '2025-09-17',
        'time': '05:30:00',
        'type': 'expense',
        'amount': 120.5,
        'category': 'Food',
        'tag': '',
        'note': 'Lunch',
        'destination': '',
      });

      expect(transaction.amount, 120.5);
      expect(transaction.type, TransactionType.expense);
      expect(transaction.tag, isNull);
      expect(transaction.destination, isNull);
      expect(transaction.source, TransactionSource.manual);
      expect(transaction.dateInferred, isFalse);
    });

    test('allows a receipt import to have no category', () {
      final transaction = TransactionInput.fromJson({
        'date': '2025-09-17',
        'time': '05:30:00',
        'type': 'expense',
        'amount': 120.5,
        'category': null,
        'source': 'receipt_ai',
        'transactionNumber': 'TX-123',
        'dateInferred': true,
      });

      expect(transaction.category, isNull);
      expect(transaction.source, TransactionSource.receiptAi);
      expect(transaction.transactionNumber, 'TX-123');
      expect(transaction.dateInferred, isTrue);
    });

    for (final type in ['income', 'transfer']) {
      test('allows an existing receipt to become $type', () {
        final transaction = TransactionInput.fromJson({
          'date': '2025-09-17',
          'time': '05:30:00',
          'type': type,
          'amount': 120.5,
          'category': type == 'income' ? 'Refunds' : 'Transfer',
          'source': 'receipt_ai',
          'transactionNumber': 'TX-123',
        });

        expect(transaction.type.name, type);
        expect(transaction.amount, 120.5);
        expect(transaction.source, TransactionSource.receiptAi);
        expect(transaction.transactionNumber, 'TX-123');
        final record = TransactionRecord(
          id: 'receipt-1',
          input: transaction,
          createdAt: DateTime.utc(2025, 9, 17),
          updatedAt: DateTime.utc(2025, 9, 18),
        );
        final persisted = TransactionRecord.fromSheetRow(record.toSheetRow());
        expect(persisted.id, 'receipt-1');
        expect(persisted.input.type.name, type);
        expect(persisted.input.source, TransactionSource.receiptAi);
      });
    }

    test('rejects zero amounts and missing categories', () {
      expect(
        () => TransactionInput.fromJson({
          'date': '2025-09-17',
          'time': '05:30:00',
          'type': 'expense',
          'amount': 0,
          'category': '',
        }),
        throwsFormatException,
      );
    });

    test('accepts an empty category for a ledger leg and preserves it', () {
      final transaction = TransactionInput.fromJson({
        'date': DateTime.now().toUtc().toIso8601String().substring(0, 10),
        'time': '00:00:00',
        'type': 'expense',
        'amount': 25,
        'category': '',
        'groupId': 'group-1',
        'direction': 'REMOVE',
      });
      expect(transaction.category, isNull);
    });

    test('preserves Thai category, tag, and note text', () {
      final transaction = TransactionInput.fromJson({
        'date': '2025-09-17',
        'time': '05:30:00',
        'type': 'expense',
        'amount': 120.5,
        'category': 'อาหาร',
        'tag': 'รายเดือน',
        'note': 'ข้าวกลางวันกับแม่',
        'destination': '',
      });

      expect(transaction.category, 'อาหาร');
      expect(transaction.tag, 'รายเดือน');
      expect(transaction.note, 'ข้าวกลางวันกับแม่');
      expect(transaction.toJson(), containsPair('note', 'ข้าวกลางวันกับแม่'));
    });
  });

  group('TransactionRecord', () {
    test('maps a sheet row to the safe web response shape', () {
      final record = TransactionRecord.fromSheetRow([
        'tx-1',
        'tx-1',
        '2025-09-17',
        '05:30:00',
        'ADD',
        'kbank',
        'kbank-cash-thb',
        '500',
        '1',
        'THB',
        'Gift',
        '',
        'Birthday',
        '',
        '',
        '',
        'manual',
        false,
        '2025-09-17T01:00:00.000Z',
        '2025-09-17T02:00:00.000Z',
      ]);

      expect(record.toJson(), containsPair('id', 'tx-1'));
      expect(record.toJson(), containsPair('amount', 500.0));
      expect(record.toJson(), containsPair('type', 'income'));
    });

    test(
      'preserves v4 leg fields while reading and writing a transaction row',
      () {
        final record = TransactionRecord.fromSheetRow([
          'tx-2',
          'group-1',
          '2025-09-17',
          '05:30:00',
          'REMOVE',
          'truemoney',
          'truemoney-cash-thb',
          '250',
          '1',
          'THB',
          'Food',
          '',
          'Lunch',
          '',
          '',
          'https://example.test/receipt',
          'manual',
          false,
          '2025-09-17T01:00:00.000Z',
          '2025-09-17T02:00:00.000Z',
        ]);
        expect(record.input.groupId, 'group-1');
        expect(record.input.accountId, 'truemoney');
        expect(record.input.direction, 'REMOVE');
        expect(record.toSheetRow(), [
          'tx-2',
          'group-1',
          '2025-09-17',
          '05:30:00',
          'REMOVE',
          'truemoney',
          'truemoney-cash-thb',
          250,
          1,
          'THB',
          'Food',
          '',
          'Lunch',
          '',
          '',
          'https://example.test/receipt',
          'manual',
          false,
          '2025-09-17T01:00:00.000Z',
          '2025-09-17T02:00:00.000Z',
        ]);
      },
    );
  });
}
