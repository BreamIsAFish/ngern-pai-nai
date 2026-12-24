# Sheet format migrations

A migration converts a workbook in the web app on startup, under a sheet lock, after a Drive backup, then saves it with one atomic write.

The production app stores its sheet in `ngern-pai-nai/` and creates Drive backups in `ngern-pai-nai/backup/`.

| Format | Released with | Stored as | What changes (per tab) | Undo |
| --- | --- | --- | --- | --- |
| v1 | git tag v1 | `schema_version=3` | — | — |
| v2 | this release | `format_version=2` | Accounts, Holdings and Prices added. Income, expense and transfer history uses KBank / Cash; each old transfer has an outgoing leg on KBank and an incoming leg on the hidden archived “Contra (old transfers)” account. The Contra account remains in the default summary boundary, so the transfer is classified as a transfer rather than spending or income. The All balance excludes archived accounts. Transactions use 20 columns (`id`, `group_id`, `date`, `time`, `direction`, `account_id`, `holding_id`, `qty`, `unit_price`, `price_currency`, `category`, `tag`, `note`, `merchant`, `transaction_number`, `evidence_url`, `source`, `date_inferred`, `created_at`, `updated_at`); empty Transactions tabs get the header. | `v2.down` |

## Adding v3

1. Copy the `v2/` folder pattern into `v3/`.
2. Set the migration to `from: 2, to: 3`.
3. Bump `LATEST_FORMAT_VERSION` on web and `latestFormatVersion` in Dart.
4. Test with a realistic workbook.
5. Add a row to this table.

## Rules

- One folder per production release.
- Migrations are pure functions: workbook in, workbook out.
- Never call the bridge from a migration.
