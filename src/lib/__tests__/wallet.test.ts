import { describe, expect, it } from 'vitest';
import type { Expense, Household } from '../../types';
import {
  buildMonthWallet,
  findNewExpenses,
  monthKeyOf,
  sortExpensesNewestFirst,
} from '../wallet';

function bill(id: string, date: string, amountCents: number, createdAt?: string): Expense {
  return {
    id,
    title: id,
    category: 'Other',
    amountCents,
    paidById: 'm1',
    date,
    splitMode: 'equal',
    shares: [{ memberId: 'm1', amountCents }],
    ...(createdAt ? { createdAt } : {}),
  };
}

function household(expenses: Expense[], monthlyBudgetCents?: number): Household {
  return {
    id: 'h1',
    name: 'Flat',
    currency: 'LKR',
    members: [{ id: 'm1', name: 'A' }],
    expenses,
    repayments: [],
    updatedAt: '2026-12-01',
    ...(monthlyBudgetCents === undefined ? {} : { monthlyBudgetCents }),
  };
}

describe('sortExpensesNewestFirst', () => {
  it('orders by date, then by time added, then by list position', () => {
    const sorted = sortExpensesNewestFirst([
      bill('old', '2026-12-01', 100),
      bill('same-day-early', '2026-12-05', 100, '2026-12-05T08:00:00Z'),
      bill('legacy-a', '2026-12-05', 100),
      bill('same-day-late', '2026-12-05', 100, '2026-12-05T09:00:00Z'),
      bill('legacy-b', '2026-12-05', 100),
    ]);
    expect(sorted.map((e) => e.id)).toEqual([
      'same-day-late', 'same-day-early', 'legacy-a', 'legacy-b', 'old',
    ]);
  });

  it('does not depend on the stored array order', () => {
    const a = bill('a', '2026-12-02', 100, '2026-12-02T10:00:00Z');
    const b = bill('b', '2026-12-03', 100, '2026-12-03T10:00:00Z');
    expect(sortExpensesNewestFirst([a, b])).toEqual(sortExpensesNewestFirst([b, a]));
  });
});

describe('buildMonthWallet', () => {
  it('returns null without a monthly budget', () => {
    expect(buildMonthWallet(household([bill('a', '2026-12-02', 500)]), '2026-12')).toBeNull();
    expect(buildMonthWallet(household([], 0), '2026-12')).toBeNull();
  });

  it('takes each bill this month out of the budget in the order they happened', () => {
    const wallet = buildMonthWallet(household([
      bill('rent', '2026-12-01', 30_000_00, '2026-12-01T09:00:00Z'),
      bill('last-month', '2026-11-30', 9_999_00),
      bill('food', '2026-12-04', 5_000_00, '2026-12-04T09:00:00Z'),
    ], 50_000_00), '2026-12');
    expect(wallet).not.toBeNull();
    expect(wallet?.spentCents).toBe(35_000_00);
    expect(wallet?.remainingCents).toBe(15_000_00);
    expect(wallet?.entries.map((e) => [e.expense.id, e.balanceAfterCents])).toEqual([
      ['food', 15_000_00],
      ['rent', 20_000_00],
    ]);
  });

  it('goes negative when the month is over budget', () => {
    const wallet = buildMonthWallet(household([bill('a', '2026-12-02', 700)], 500), '2026-12');
    expect(wallet?.remainingCents).toBe(-200);
  });
});

describe('findNewExpenses', () => {
  it('finds bills that were added, newest first, and ignores edits and deletions', () => {
    const a = bill('a', '2026-12-01', 100);
    const b = bill('b', '2026-12-02', 100);
    const c = bill('c', '2026-12-03', 100);
    const edited = { ...a, amountCents: 999 };
    expect(findNewExpenses([a, b], [edited, c, b]).map((e) => e.id)).toEqual(['c']);
    expect(findNewExpenses([a, b], [a])).toEqual([]);
    expect(findNewExpenses([], [a, c]).map((e) => e.id)).toEqual(['c', 'a']);
  });
});

describe('monthKeyOf', () => {
  it('formats a local date as YYYY-MM', () => {
    expect(monthKeyOf(new Date(2026, 0, 31))).toBe('2026-01');
  });
});
