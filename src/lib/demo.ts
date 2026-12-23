import type { Expense, Household } from '../types';
import { splitEqual } from './split';

function dateText(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * A sample flat: three housemates and LKR 5,100.00 of bills. Dates are counted
 * back from today but stay in this month, so the wallet always has something
 * to show.
 */
export function createDemoHousehold(today: Date = new Date()): Household {
  const memberIds = ['m1', 'm2', 'm3'];
  const daysAgo = (days: number) => dateText(
    new Date(today.getFullYear(), today.getMonth(), Math.max(1, today.getDate() - days)),
  );
  const bill = (
    id: string,
    title: string,
    category: string,
    amountCents: number,
    paidById: string,
    days: number,
  ): Expense => ({
    id,
    title,
    category,
    amountCents,
    paidById,
    date: daysAgo(days),
    splitMode: 'equal',
    shares: splitEqual(amountCents, memberIds).shares ?? [],
  });

  return {
    id: 'demo-house-1',
    name: 'Colombo Student Flat',
    currency: 'LKR',
    updatedAt: dateText(today),
    monthlyBudgetCents: 2500000,
    members: [
      { id: 'm1', name: 'Manuja', avatar: 'np-02' },
      { id: 'm2', name: 'Nimal', avatar: 'np-04' },
      { id: 'm3', name: 'Kavindu', avatar: 'np-05' },
    ],
    expenses: [
      bill('e3', 'Cleaning supplies', 'Other', 60000, 'm3', 0),
      bill('e2', 'Electricity', 'Utilities', 150000, 'm2', 1),
      bill('e1', 'Groceries', 'Groceries', 300000, 'm1', 2),
    ],
    repayments: [],
    needsLedger: [
      { id: 'n1', name: 'Rice 5kg', isChecked: true, lastPriceCents: 145000, lastPurchasedAt: daysAgo(2) },
      { id: 'n2', name: 'Dish soap', isChecked: false, lastPriceCents: 38000 },
      { id: 'n3', name: 'Drinking water', isChecked: false, lastPriceCents: 0 },
    ],
  };
}
