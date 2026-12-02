# Accounts & investments: change plan (agreed with Beam, 2026-11-29)

Ngern Pai Nai grows from an income-expense journal into one ledger for every account Beam owns. Data stays in the same Google Sheet.

## Decisions
- Accounts hold holdings. Account = place money sits (KBank, TrueMoney, Cash, Dime, Gold). Holding = thing inside it (cash-THB, cash-USD, NVDA, gold bar).
- Every transaction row is one LEG: ADD or REMOVE a quantity of one holding at a unit price. Legs of one event share a `group_id`.
- Income / expense / transfer are NOT stored; they are derived from the boundary (set of selected accounts):
  - A REMOVE with no matching ADD = expense (its category says what for).
  - An ADD with no matching REMOVE = income. A single leg from the Holding form has NO category: it is an adjustment, never income or expense.
  - Both legs inside boundary = transfer. One leg outside = moved out / moved in.
- The Holding form's Transfer mode (also does buy and sell) always writes all legs together.
- Prices are typed by hand. Buy/sell prices count as price points. Profit page has a field to update current prices; each update saved with its date.
- Profit uses average cost, shown in THB. USD/THB is a price Beam updates. Dime account also has a USD view.
- In scope: Dime, gold, Thai bonds, deposits, funds, cash wallets. Planner later.

## Sheet data model
New tab `Accounts`: account_id (stable key, e.g. dime), name (Dime), base_currency (THB/USD, currency of its cash holding), in_default_boundary (TRUE for KBank, TrueMoney, Cash), order, archived. (No "kind" column.)
New tab `Holdings`: holding_id (dime-nvda), account_id (dime), symbol / name (NVDA), unit (optional free text, display only: share, baht-weight, g), price_currency (USD), asset_class (cash, us_stock, gold, th_bond, th_fund, deposit), archived.
USD/THB is a holding too (`fx-usdthb`, no account), so its rate lives in the same price history.
New tab `Prices`: date, holding_id, price, price_currency, source (`trade` or `manual`). Profit page appends a `manual` row on each price update.

`Transactions_YYYY_MM` (one row = one leg). Existing columns stay: id, date, time (UTC), type, category, tag, amount, note, destination, transaction_number, source, date_inferred, created_at, updated_at. New columns appended after column N:
| column | example | notes |
| group_id | g-2026-11-29-01 | shared by legs of one event |
| direction | REMOVE | ADD or REMOVE |
| account_id | dime | |
| holding_id | dime-cash-usd | |
| qty | 100 | always positive |
| unit_price | 1 | in price_currency |
| price_currency | USD | |
| evidence_url | link | optional, for tax proof |
(No "role" column: fee and tax legs use category Fees or Tax.) The old `type` and `amount` columns are kept read-only during the switch, then dropped. For a cash-THB leg, amount = qty.

## Derived logic (computed in the app, nothing derived written back)
Classifying a group against boundary B:
| legs | shown as |
| One REMOVE, account in B | Expense (by category) |
| One ADD, account in B | Income (by category) |
| REMOVE in B, ADD in B | Transfer (hidden from totals) |
| REMOVE in B, ADD outside B | Moved out (e.g. to investments) |
| REMOVE outside B, ADD in B | Moved in (e.g. cash back from Dime) |
| All legs outside B | Not shown |
| Fee or tax legs | Expense, category Fees or Tax |
| Single leg with no category | Adjustment (never income/expense) |

Examples:
- Lunch 120: REMOVE kbank cash-THB 120 @ 1, category Food.
- Top up Dime: REMOVE kbank cash-THB 3,500 @ 1 + ADD dime cash-USD 100 @ 35.00 THB (rate recorded automatically).
- Buy NVDA: REMOVE dime cash-USD 100 @ 1 + ADD dime NVDA 0.5 @ 200 + REMOVE dime cash-USD 0.15, category Fees.
- Dividend: ADD dime cash-USD 2, category Dividend + REMOVE dime cash-USD 0.30, category Tax.
- Gold: REMOVE kbank cash-THB 2,505 + ADD gold bar 0.04 baht-weight @ 62,625.

Balances: qty of a holding = Σ ADD − Σ REMOVE across all months.
Average cost (THB, per holding): each ADD from a trade or transfer raises total cost by what was paid. Each REMOVE lowers it by qty × current average (average unchanged). cash-USD carries its own THB average from top-ups. NVDA bought with that cash gets THB cost = USD spent × cash-USD average. (Cost basis for the Dime tax plan.)
Profit:
- Realized (any period) = Σ over SELL groups (proceeds − qty × avg cost) + dividends + interest − fees − tax.
- Unrealized (now) = Σ holdings (qty × latest price − qty × avg cost).
- Total return (period) = value at end − value at start − net money moved in. Value uses last price on/before each date from Prices.
- Periods: this month, last month, 3M, YTD, 1Y, all time, custom.
Currency: everything shown in THB using the latest fx-usdthb price on/before the date. Dime can switch to USD view.

## UI
Home is account-first (see mockup ui-v2-mockup.html): big account cards in a horizontal scroll-snap carousel; snapped card = selected account (first card "All" = net worth); a sleeping hamster on the selected card. Under it tabs: Income-Expense | Investments | Profit.
- Income-Expense: same day-grouped list using the classification; in-boundary transfers greyed and excluded from totals; a separate "Moved to investments" line; Summary donut uses the same boundary.
- Investments (selected account): holdings list (name, qty, avg cost, latest price with date, value THB, unrealized THB and %); investment log, one card per group ("Buy NVDA 0.5 @ $200, fee $0.15"), newest first, tap to edit the whole group; Dime has THB/USD switch.
- Profit: period chips 1M, 3M, YTD, 1Y, All, Custom; Realized, Unrealized, Total return + dividends and fees small lines; Update prices list (each held holding: last price+date, input for today's price; saving appends Prices rows; USD/THB at top); simple value-over-time line.
- Add entry (+): type selector Income-Expense · Holding.
  - Income-Expense form: account, holding, amount, category, note. Category Dividend or Interest adds optional tax-withheld field (2nd leg, category Tax). 1–2 legs.
  - Holding form, Transfer mode: from account+holding+qty, to account+holding+qty, optional fee (rate shown). Moves between accounts or between holdings in one account. Cost basis carries over. Cash↔stock/gold/fund is labelled Buy or Sell in the log automatically. 2 legs (+fee leg).
  - Holding form, Add / Remove mode: account, holding, qty, unit price (optional), note. Single leg, no category. Opening balances, splits, corrections. Never income/expense.
  Receipt scan stays on Expense. Account field defaults to the selected card.
- Settings: Accounts and holdings manager (add, rename, reorder, archive, set default boundary). Planner placeholder.

## Migration of existing rows (becomes schema migration "accounts-v1")
1. Back up the whole spreadsheet first.
2. Create Accounts (KBank, TrueMoney, Pao Tang; Beam creates Cash, Dime, Gold in the app) and Holdings (a cash holding per account).
3. Fill new columns on every old row: expense → REMOVE kbank cash-THB qty=amount unit_price 1; income → ADD kbank cash-THB; transfer KBank → TrueMoney or Pao Tang → keep the row as REMOVE leg and add matching ADD leg on that wallet; ATM cash withdrawal → REMOVE kbank + ADD cash; TrueMoney/Pao Tang spends → REMOVE on that wallet; gold purchase rows (Savings & Investments, note "gold") → transfer REMOVE kbank + ADD gold bar.
4. Opening-balance ADD rows (category Opening balance) so balances match reality on the switch date.
5. Dime history backfill later (Beam provides data).

## Schema versioning (runs on app start)
- `_Metadata` stores `schema_version`. Code holds LATEST_SCHEMA_VERSION and an ordered list of migrations, each with up() and down().
- On start, if the sheet is behind: take a `migration_lock` cell (with timestamp, so two phones can't migrate at once), copy the whole spreadsheet in Drive as a backup, run each up() in order, bump schema_version after each succeeds, release lock.
- If a step fails: run its down(), stop, show an error with a link to the backup.
- If the sheet is ahead of the code (old build): open read-only and ask to update.
- Rollback: Settings "Roll back to vN" runs down() steps in reverse. Drive backup is last resort.

## Open questions
Gold unit (baht-weight or grams?); Dime backfill scope; Cash account vs ATM as moved out; Planner requirements.
