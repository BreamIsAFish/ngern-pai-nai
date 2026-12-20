import 'package:flutter_test/flutter_test.dart';
import 'package:googleapis/sheets/v4.dart' as sheets;
import 'package:ngern_pai_nai/sheets/sheets_gateway.dart';

void main() {
  test(
    'builds one atomic workbook batch with add, grow, and whole sheet writes',
    () {
      final spreadsheet = sheets.Spreadsheet.fromJson({
        'sheets': [
          {
            'properties': {
              'sheetId': 7,
              'title': 'Existing',
              'gridProperties': {'rowCount': 1000, 'columnCount': 26},
            },
          },
          {
            'properties': {
              'sheetId': 9,
              'title': 'NeedsGrowth',
              'gridProperties': {'rowCount': 500, 'columnCount': 14},
            },
          },
        ],
      });

      final requests = SheetsGateway.buildWorkbookWriteRequests(spreadsheet, {
        'Existing': [
          ['raw text', ''],
          ['second row', 'value'],
        ],
        'NeedsGrowth': [List.filled(20, 'column')],
        'Missing': [
          ['header', 'column'],
          ['data', ''],
        ],
      });

      expect(
        requests.where((request) => request.addSheet != null),
        hasLength(1),
      );
      expect(
        requests.where((request) => request.updateSheetProperties != null),
        hasLength(1),
      );
      expect(
        requests.where((request) => request.updateCells != null),
        hasLength(3),
      );

      final added = requests
          .singleWhere((request) => request.addSheet != null)
          .addSheet!;
      expect(added.properties?.title, 'Missing');
      expect(added.properties?.sheetId, 10);
      expect(added.properties?.gridProperties?.rowCount, 2);
      expect(added.properties?.gridProperties?.columnCount, 2);

      final growth = requests
          .singleWhere((request) => request.updateSheetProperties != null)
          .updateSheetProperties!;
      expect(growth.properties?.sheetId, 9);
      expect(growth.properties?.gridProperties?.rowCount, 500);
      expect(growth.properties?.gridProperties?.columnCount, 20);
      expect(
        growth.fields,
        'gridProperties.rowCount,gridProperties.columnCount',
      );

      expect(
        requests.where((request) => request.updateSheetProperties != null),
        hasLength(1),
      );
      final existingWrite = requests
          .where((request) => request.updateCells?.range?.sheetId == 7)
          .single
          .updateCells!;
      expect(existingWrite.range?.startRowIndex, isNull);
      expect(existingWrite.range?.endRowIndex, isNull);
      expect(existingWrite.fields, 'userEnteredValue');
      expect(
        existingWrite.rows![0].values![0].userEnteredValue?.stringValue,
        'raw text',
      );
      expect(existingWrite.rows![0].values![1].userEnteredValue, isNull);
    },
  );
}
