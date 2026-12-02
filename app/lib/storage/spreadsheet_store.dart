import 'package:shared_preferences/shared_preferences.dart';

class SpreadsheetStore {
  static const _prefix = 'spreadsheet_id_';

  static String cacheKey(String accountId, String spreadsheetName) =>
      '$_prefix${Uri.encodeComponent(spreadsheetName)}_$accountId';

  Future<String?> read(
    String accountId, {
    required String spreadsheetName,
  }) async {
    final preferences = await SharedPreferences.getInstance();
    return preferences.getString(cacheKey(accountId, spreadsheetName));
  }

  Future<void> write({
    required String accountId,
    required String spreadsheetId,
    required String spreadsheetName,
  }) async {
    final preferences = await SharedPreferences.getInstance();
    await preferences.setString(
      cacheKey(accountId, spreadsheetName),
      spreadsheetId,
    );
  }

  Future<void> delete(
    String accountId, {
    required String spreadsheetName,
  }) async {
    final preferences = await SharedPreferences.getInstance();
    await preferences.remove(cacheKey(accountId, spreadsheetName));
  }
}
