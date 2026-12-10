import type { Expense, Household } from '../types';

/**
 * Newest bill first: by bill date, then by when it was added (bills from
 * older versions have no `createdAt` and sort after those that do), then by
 * their position in the list. Room merges can reorder the stored array, so
 * screens must not rely on array order to mean "most recent".
 */
export function sortExpensesNewestFirst(expenses: Expense[]): Expense[] {
  return expenses
    .map((expense, index) => ({ expense, index }))
    .sort((a, b) => (
      b.expense.date.localeCompare(a.expense.date) ||
      (b.expense.createdAt ?? '').localeCompare(a.expense.createdAt ?? '') ||
      a.index - b.index
    ))
    .map(({ expense }) => expense);
}

export type WalletEntry = {
  expense: Expense;
  /** What is left in the month's wallet right after this bill. */
  balanceAfterCents: number;
};

export type MonthWallet = {
  budgetCents: number;
  spentCents: number;
  remainingCents: number;
  /** This month's bills, newest first, each with the wallet left after it. */
  entries: WalletEntry[];
};

/** `YYYY-MM` for a local date. */
export function monthKeyOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * The shared monthly wallet: the household's monthly budget, with every bill
 * dated in `month` taken out of it in the order the bills happened.
 * Returns null when the household has no monthly budget.
 */
export function buildMonthWallet(household: Household, month: string): MonthWallet | null {
  const budgetCents = household.monthlyBudgetCents ?? 0;
  if (budgetCents <= 0) return null;
  const newestFirst = sortExpensesNewestFirst(
    household.expenses.filter((expense) => expense.date.startsWith(month)),
  );
  let balance = budgetCents;
  const entries: WalletEntry[] = [];
  for (const expense of [...newestFirst].reverse()) {
    balance -= expense.amountCents;
    entries.push({ expense, balanceAfterCents: balance });
  }
  entries.reverse();
  return {
    budgetCents,
    spentCents: budgetCents - balance,
    remainingCents: balance,
    entries,
  };
}

/** Bills in `next` that were not in `previous` (added here or by a housemate). */
export function findNewExpenses(previous: Expense[], next: Expense[]): Expense[] {
  const known = new Set(previous.map((expense) => expense.id));
  return sortExpensesNewestFirst(next.filter((expense) => !known.has(expense.id)));
}
