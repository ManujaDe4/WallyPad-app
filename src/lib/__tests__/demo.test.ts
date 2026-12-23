import { describe, expect, test } from 'vitest';
import { calculateTotalSpending } from '../balances';
import { validateBackupJson } from '../backup';
import { createDemoHousehold } from '../demo';
import { isEqualSplit } from '../split';
import type { Expense } from '../../types';

describe('demo household', () => {
  test.each([new Date(2026, 11, 23), new Date(2027, 0, 1)])('is valid and stays in the month of %s', (today) => {
    const demo = createDemoHousehold(today);
    const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

    expect(calculateTotalSpending(demo)).toBe(510000);
    expect(demo.expenses.every((expense) => expense.date.startsWith(month))).toBe(true);
    expect(validateBackupJson(JSON.stringify({
      app: 'WallyPad', schemaVersion: 1, exportedAt: today.toISOString(), household: demo,
    })).ok).toBe(true);
  });
});

describe('isEqualSplit', () => {
  const bill = (splitMode: Expense['splitMode'], ...amounts: number[]): Expense => ({
    id: 'e', title: 'Keells', category: 'Groceries', paidById: 'a', date: '2026-12-01',
    amountCents: amounts.reduce((sum, amount) => sum + amount, 0),
    splitMode,
    shares: amounts.map((amountCents, index) => ({ memberId: `m${index}`, amountCents })),
  });

  test('accepts an even split with a leftover cent', () => {
    expect(isEqualSplit(bill('equal', 3334, 3333, 3333))).toBe(true);
  });

  test('spots older bills with personal items that were saved as equal', () => {
    expect(isEqualSplit(bill('equal', 70000, 30000))).toBe(false);
    expect(isEqualSplit(bill('custom', 5000, 5000))).toBe(false);
  });
});
