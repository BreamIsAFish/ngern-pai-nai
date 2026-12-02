import 'package:flutter_test/flutter_test.dart';
import 'package:ngern_pai_nai/storage/spreadsheet_store.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test(
    'spreadsheet cache is isolated by name for the same Google account',
    () async {
      SharedPreferences.setMockInitialValues({});
      final store = SpreadsheetStore();
      await store.write(
        accountId: 'beam@example.com',
        spreadsheetName: 'NgernPaiNai_data',
        spreadsheetId: 'real-id',
      );
      await store.write(
        accountId: 'beam@example.com',
        spreadsheetName: 'NgernPaiNai_data TEST',
        spreadsheetId: 'test-id',
      );
      expect(
        await store.read(
          'beam@example.com',
          spreadsheetName: 'NgernPaiNai_data',
        ),
        'real-id',
      );
      expect(
        await store.read(
          'beam@example.com',
          spreadsheetName: 'NgernPaiNai_data TEST',
        ),
        'test-id',
      );
      expect(
        SpreadsheetStore.cacheKey('beam@example.com', 'NgernPaiNai_data'),
        isNot(
          SpreadsheetStore.cacheKey(
            'beam@example.com',
            'NgernPaiNai_data TEST',
          ),
        ),
      );
    },
  );
}
