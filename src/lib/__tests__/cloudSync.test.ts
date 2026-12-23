import { describe, expect, test } from 'vitest';
import { mergeHouseholds, reconcileSync, sameSharedContent, stampChanges } from '../cloudSync';
import type { Household } from '../../types';

const T1 = '2026-12-01T10:00:00.000Z';
const T2 = '2026-12-01T11:00:00.000Z';

function room(): Household {
  return {
    id: 'h1',
    name: 'Flat 9',
    currency: 'LKR',
    updatedAt: '2026-12-01',
    members: [{ id: 'a', name: 'Asha' }, { id: 'b', name: 'Bimal' }],
    expenses: [{
      id: 'rice',
      title: 'Rice',
      category: 'Groceries',
      amountCents: 30000,
      paidById: 'a',
      date: '2026-12-01',
      splitMode: 'equal',
      shares: [{ memberId: 'a', amountCents: 15000 }, { memberId: 'b', amountCents: 15000 }],
    }],
    repayments: [],
    monthlyBudgetCents: 500000,
    syncRoomCode: 'FLAT-1234',
  };
}

function withRiceAmount(household: Household, amountCents: number): Household {
  return {
    ...household,
    expenses: household.expenses.map((expense) => ({ ...expense, amountCents })),
  };
}

describe('room sync convergence', () => {
  test('an edited bill replaces the older copy on both sides', () => {
    const stale = room();
    const edited = stampChanges(stale, withRiceAmount(stale, 90000), T1);

    expect(mergeHouseholds(stale, edited, []).expenses[0].amountCents).toBe(90000);
    expect(mergeHouseholds(edited, stale, []).expenses[0].amountCents).toBe(90000);
  });

  test('the later of two edits wins whichever device merges', () => {
    const first = stampChanges(room(), withRiceAmount(room(), 40000), T1);
    const second = stampChanges(room(), withRiceAmount(room(), 50000), T2);

    expect(mergeHouseholds(first, second, []).expenses[0].amountCents).toBe(50000);
    expect(mergeHouseholds(second, first, []).expenses[0].amountCents).toBe(50000);
  });

  test('an edit is always stamped later than the version it replaces', () => {
    const ahead = stampChanges(room(), withRiceAmount(room(), 40000), T2);
    const next = stampChanges(ahead, withRiceAmount(ahead, 60000), T1);

    expect(mergeHouseholds(ahead, next, []).expenses[0].amountCents).toBe(60000);
  });

  test('renaming a member, renaming the household and removing the budget all propagate', () => {
    const stale = room();
    const changed: Household = {
      ...stale,
      name: 'Flat 10',
      members: [stale.members[0], { ...stale.members[1], name: 'Bim' }],
    };
    delete changed.monthlyBudgetCents;
    const stamped = stampChanges(stale, changed, T1);

    for (const merged of [mergeHouseholds(stale, stamped, []), mergeHouseholds(stamped, stale, [])]) {
      expect(merged.name).toBe('Flat 10');
      expect(merged.monthlyBudgetCents).toBeUndefined();
      expect(merged.members.map((member) => member.name)).toEqual(['Asha', 'Bim']);
    }
  });

  test('unstamped conflicts resolve the same way on both devices', () => {
    const left = withRiceAmount(room(), 10000);
    const right = withRiceAmount(room(), 20000);

    expect(sameSharedContent(
      mergeHouseholds(left, right, []),
      mergeHouseholds(right, left, []),
    )).toBe(true);
  });

  test('a member removed on one device is kept while a bill still refers to them', () => {
    const local: Household = { ...room(), members: [{ id: 'a', name: 'Asha' }], deletedIds: ['b'] };

    expect(mergeHouseholds(local, room(), []).members.map((member) => member.id).sort())
      .toEqual(['a', 'b']);
  });

  test('receiving a housemate\'s update does not ask for another push', () => {
    const local = room();
    const remote = {
      ...stampChanges(room(), withRiceAmount(room(), 90000), T1),
      lastSyncedAt: T2,
      themeAccent: 'amber' as const,
    };

    const next = reconcileSync(local, remote);
    expect(next.expenses[0].amountCents).toBe(90000);
    expect(next.pendingSync).toBe(false);
  });

  test('a push is still needed when this device has something the room lacks', () => {
    const local = stampChanges(room(), withRiceAmount(room(), 90000), T1);

    expect(reconcileSync(local, { ...room(), lastSyncedAt: T2 }).pendingSync).toBe(true);
  });

  test('content comparison ignores key order, record order and sync bookkeeping', () => {
    const left = room();
    const right = {
      ...Object.fromEntries(Object.entries(room()).reverse()),
      members: [...room().members].reverse(),
      lastSyncedAt: T2,
      pendingSync: true,
      deletedIds: [],
      needsLedger: [],
    } as unknown as Household;

    expect(sameSharedContent(left, right)).toBe(true);
  });
});
