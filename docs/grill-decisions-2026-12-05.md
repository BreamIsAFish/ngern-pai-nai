# Test-build grilling decisions (2026-12-05)

Bug list: https://claude.ai/artifact/ETzYcs4oudTMpAy1xnFUdy

1. Card balance in a past month: show the balance at the END of the viewed month; "this month" = change during that month. (Beam: "Past month")
2. Account going below zero: (a) show the negative balance (e.g. −฿250, in red) and save it. No warning, no blocking. Never clamp negatives to 0.
3. Profit scope: (a) only the selected account card; "All" card = whole portfolio. Price list shows only that account's holdings.
4. Currency change in a transfer: show an editable exchange-rate field, prefilled with the latest rate; the other amount is prefilled from rate × amount. (Assumed unless Beam objects: editing the other amount recalculates the rate; editing the rate recalculates the other amount; the saved rate is the one used.)
   Same for stock buys: unit-price field prefilled from the last saved price, editable.

## Redesign proposed by Beam (2026-12-06), spec pending
- One "Activity" tab per account (merges Income-Expense + Investments); category optional, shown if set.
- One "Add transaction" form: Remove / Add / Move (Move = between holdings, same or other account).
  Per side: holding, amount, price per unit. Per transaction: note, optional category (Remove = expense cats, Add = income cats, Move = all).
- Each holding has a "track profit" toggle (off for cash).
- Q5 (bank cash in Investments) is superseded.
- "Fee" becomes a general "Additional cost" (fees, tax, shipping…): optional extra REMOVE leg on the transaction; it can carry its own category.
6. Blank category (Beam agreed, 6 Dec): a one-sided Remove/Add with no category counts as "Uncategorized" spending/income. A built-in "Adjustment" category (opening balance, split, correction) never counts as income/expense.
