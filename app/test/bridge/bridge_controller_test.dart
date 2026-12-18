import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:ngern_pai_nai/auth/google_auth_service.dart';
import 'package:ngern_pai_nai/bridge/bridge_controller.dart';
import 'package:ngern_pai_nai/sheets/sheets_gateway.dart';
import 'package:ngern_pai_nai/storage/spreadsheet_store.dart';
import 'package:ngern_pai_nai/transactions/transaction.dart';

Map<String, dynamic> transferPayload(String source) => {
  'date': '2025-09-17',
  'time': '05:30:00',
  'type': 'transfer',
  'category': 'Transfer',
  'tag': null,
  'amount': 120.5,
  'note': 'Lunch',
  'destination': 'Savings',
  'transactionNumber': source == 'receipt_ai' ? 'TX-123' : null,
  'source': source,
  'dateInferred': false,
  'accountId': 'kbank',
  'holdingId': 'kbank-cash-thb',
};

void main() {
  test('reports ledger v2 native capabilities', () async {
    final controller = BridgeController(
      auth: GoogleAuthService(),
      sheets: _RecordingSheets(),
    );
    final response = await controller.handleMessage(
      jsonEncode({
        'id': 'capabilities',
        'operation': 'app.capabilities',
        'payload': <String, Object?>{},
      }),
    );

    expect(response.toJson()['data'], {
      'ledgerVersion': 2,
      'configuredSheetTitle': SheetsGateway.spreadsheetName,
    });
  });

  for (final source in ['manual', 'receipt_ai']) {
    test(
      'saves a $source expense changed to transfer through the bridge',
      () async {
        final sheets = _RecordingSheets();
        final controller = BridgeController(
          auth: GoogleAuthService(),
          sheets: sheets,
        );
        final response = await controller.handleMessage(
          jsonEncode({
            'id': 'request-1',
            'operation': 'transactions.update',
            'payload': {
              'id': 'tx-1',
              'sourceUtcMonth': '2025_09',
              'transaction': transferPayload(source),
            },
          }),
        );

        expect(response.toJson()['error'], isNull);
        expect(response.toJson()['ok'], isTrue);
        expect(sheets.receivedId, 'tx-1');
        expect(sheets.receivedMonth, '2025_09');
        final saved = TransactionRecord.fromSheetRow(
          sheets.saved!.toSheetRow(),
        );
        expect(saved.input.toJson(), {
          ...transferPayload(source),
          'groupId': 'tx-1',
          'direction': 'REMOVE',
          'accountId': 'kbank',
          'holdingId': 'kbank-cash-thb',
          'qty': 120.5,
          'unitPrice': 1,
          'priceCurrency': 'THB',
          'merchant': 'Savings',
        });
        expect(saved.id, 'tx-1');
      },
    );
  }

  test(
    'includes the native validation exception behind a short error message',
    () async {
      final sheets = _RecordingSheets();
      final controller = BridgeController(
        auth: GoogleAuthService(),
        sheets: sheets,
      );
      final response = await controller.handleMessage(
        jsonEncode({
          'id': 'request-invalid',
          'operation': 'transactions.update',
          'payload': {
            'id': 'tx-1',
            'sourceUtcMonth': '2025_09',
            'transaction': {...transferPayload('manual'), 'amount': 0},
          },
        }),
      );

      expect(response.toJson(), {
        'id': 'request-invalid',
        'ok': false,
        'error': {
          'code': 'INVALID_REQUEST',
          'message': 'Check the details and try again.',
          'data': {
            'type': 'FormatException',
            'message': 'FormatException: Invalid transaction fields.',
          },
        },
      });
      expect(sheets.saved, isNull);
    },
  );

  test(
    'carries an unexpected service exception without lengthening the toast',
    () async {
      final sheets = _RecordingSheets()
        ..failure = StateError('Sheet update failed.');
      final controller = BridgeController(
        auth: GoogleAuthService(),
        sheets: sheets,
      );
      final response = await controller.handleMessage(
        jsonEncode({
          'id': 'request-failed',
          'operation': 'transactions.update',
          'payload': {
            'id': 'tx-1',
            'sourceUtcMonth': '2025_09',
            'transaction': transferPayload('manual'),
          },
        }),
      );
      expect(response.toJson()['error'], {
        'code': 'UNEXPECTED',
        'message': 'Something went wrong. Please try again.',
        'data': {
          'type': 'StateError',
          'message': 'Bad state: Sheet update failed.',
        },
      });
    },
  );

  for (final entry in [
    ('accounts.delete', 'accountId', 'bank-1'),
    ('holdings.delete', 'holdingId', 'holding-1'),
  ]) {
    test('routes ${entry.$1} as a write and returns the deleted id', () async {
      final sheets = _RecordingSheets();
      final controller = BridgeController(
        auth: GoogleAuthService(),
        sheets: sheets,
      );
      final response = await controller.handleMessage(
        jsonEncode({
          'id': 'delete-request',
          'operation': entry.$1,
          'payload': {entry.$2: entry.$3},
        }),
      );

      expect(response.toJson()['ok'], isTrue);
      expect(response.toJson()['data'], {entry.$2: entry.$3});
      expect(sheets.deletedId, entry.$3);
    });
  }

  test('returns IN_USE when a ledger item has transaction history', () async {
    final sheets = _RecordingSheets()..failure = const ItemInUse(3);
    final controller = BridgeController(
      auth: GoogleAuthService(),
      sheets: sheets,
    );
    final response = await controller.handleMessage(
      jsonEncode({
        'id': 'delete-in-use',
        'operation': 'holdings.delete',
        'payload': {'holdingId': 'nvda'},
      }),
    );

    expect(response.toJson()['error'], {
      'code': 'IN_USE',
      'message':
          'This item has 3 transactions and cannot be deleted. Archive it to keep history.',
    });
  });

  test(
    'blocks delete operations when the sheet requires an app update',
    () async {
      final sheets = _RecordingSheets()..schemaVersion = 5;
      final controller = BridgeController(
        auth: GoogleAuthService(),
        sheets: sheets,
      );
      final response = await controller.handleMessage(
        jsonEncode({
          'id': 'delete-readonly',
          'operation': 'accounts.delete',
          'payload': {'accountId': 'bank-1'},
        }),
      );

      expect(response.toJson()['error'], {
        'code': 'UPDATE_REQUIRED',
        'message':
            'This sheet uses a newer schema. Update the app to make changes.',
      });
      expect(sheets.deletedId, isNull);
    },
  );
}

class _RecordingSheets extends SheetsGateway {
  _RecordingSheets()
    : super(auth: GoogleAuthService(), store: SpreadsheetStore());

  String? receivedId;
  String? receivedMonth;
  TransactionRecord? saved;
  Object? failure;
  String? deletedId;
  int schemaVersion = 4;

  @override
  Future<Map<String, Object?>> schemaInfo({bool forceRefresh = false}) async => {
    'version': schemaVersion,
    'latest': 4,
  };

  @override
  Future<TransactionRecord> updateTransaction({
    required String id,
    required String sourceUtcMonth,
    required TransactionInput input,
  }) async {
    if (failure != null) throw failure!;
    receivedId = id;
    receivedMonth = sourceUtcMonth;
    return saved = TransactionRecord(
      id: id,
      input: input,
      createdAt: DateTime.utc(2025, 9, 17),
      updatedAt: DateTime.utc(2025, 9, 18),
    );
  }

  @override
  Future<void> deleteAccount(String id) async {
    if (failure != null) throw failure!;
    deletedId = id;
  }

  @override
  Future<void> deleteHolding(String id) async {
    if (failure != null) throw failure!;
    deletedId = id;
  }
}
