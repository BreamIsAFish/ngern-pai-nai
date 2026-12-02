# Google Sheet data structure

The app stores schema version 4 in a private spreadsheet named `NgernPaiNai_data` by default. A build can target an isolated spreadsheet with `--dart-define=SPREADSHEET_NAME="NgernPaiNai_data TEST"`; its cached spreadsheet ID is stored under a name-specific key.

| Worksheet | Columns | Purpose |
| --- | --- | --- |
| `Transactions_YYYY_MM` | v3 columns plus `group_id`, `direction`, `account_id`, `holding_id`, `qty`, `unit_price`, `price_currency`, `evidence_url` | One row per ledger leg, grouped by event. Legacy `type` and `amount` remain for compatibility. |
| `Accounts` | `account_id`, `name`, `base_currency`, `in_default_boundary`, `order`, `archived` | Places where cash or assets are held. |
| `Holdings` | `holding_id`, `account_id`, `symbol`, `name`, `unit`, `price_currency`, `asset_class`, `archived` | Cash and investment positions; `fx-usdthb` is the exchange-rate holding. |
| `Prices` | `date`, `holding_id`, `price`, `price_currency`, `source` | Manual and trade price history. |
| `Categories` | `id`, `name`, `type`, `icon_url`, `is_default`, `created_at`, `updated_at` | Default and custom categories. |
| `Tags` | `id`, `name`, `created_at`, `updated_at` | Tags shared by income and expense entries. |
| `_Metadata` | `key`, `value` | Hidden sheet containing `schema_version` and `initialized_at`. |

## Field rules

- Dates use `YYYY-MM-DD`. Dates, times, and audit timestamps use UTC.
- `type` is `expense`, `income`, or `transfer`.
- `amount` is a positive THB value. Transfers do not change income, expense, or balance totals.
- `category` may be empty only for an AI-imported receipt. Manual income and expense entries require a category.
- `tag`, `icon_url`, `destination`, and `transaction_number` are optional and stored as empty cells when absent.
- `source` is `manual` or `receipt_ai`. `date_inferred` records that a receipt had no readable date and the import time was used.
- Receipt duplicates are detected by normalized transaction number, extracted receipt date, and amount. Detection is skipped when the transaction number or extracted date is missing.
- IDs are UUIDs. `created_at` and `updated_at` are ISO 8601 timestamps.
- MeowJot CSV imports use deterministic UUIDs so the same exported rows can be imported safely more than once.
- Category names are case-insensitively unique within each type. Tag names are unique across all types. Both are limited to 20 characters.
- Custom categories are capped at 50 per type. Tags are capped at 100.
- A transaction can have one category and at most one tag. Notes are limited to 160 characters.

## Version 3 legacy reset

Only unversioned or pre-v3 legacy workbooks use the old reset flow. A v3 to v4 upgrade is an ordered, backed-up migration that preserves transaction tabs. An app older than a sheet's schema opens it read-only and asks the user to update.
