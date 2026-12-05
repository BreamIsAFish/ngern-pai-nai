import 'package:flutter_test/flutter_test.dart';
import 'package:ngern_pai_nai/sheets/sheets_gateway.dart';

void main() {
  test('column letters follow A1 notation', () {
    expect(SheetsGateway.columnLetter(1), 'A');
    expect(SheetsGateway.columnLetter(6), 'F');
    expect(SheetsGateway.columnLetter(26), 'Z');
    expect(SheetsGateway.columnLetter(27), 'AA');
    expect(SheetsGateway.columnLetter(52), 'AZ');
  });

  test('header ranges span every header column', () {
    for (final headers in [
      SheetsGateway.accountHeaders,
      SheetsGateway.holdingHeaders,
      SheetsGateway.priceHeaders,
      SheetsGateway.categoryHeaders,
      SheetsGateway.tagHeaders,
      SheetsGateway.transactionHeaders,
      SheetsGateway.legacyTransactionHeaders,
    ]) {
      final last = SheetsGateway.columnLetter(headers.length);
      var width = 0;
      for (final unit in last.codeUnits) {
        width = width * 26 + (unit - 64);
      }
      expect(width, headers.length);
    }
  });
}
