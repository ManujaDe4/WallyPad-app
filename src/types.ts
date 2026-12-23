export type Member = {
  id: string;
  name: string;
  avatar?: string;
  /** Last change (ISO time), so the newest version wins in a shared room. */
  updatedAt?: string;
};
export type LocalIdentity = { name: string; avatar: string };
export type Share = { memberId: string; amountCents: number };

export type Expense = {
  id: string;
  title: string;
  category: string;
  amountCents: number;
  paidById: string;
  date: string; // YYYY-MM-DD
  splitMode: 'equal' | 'custom';
  shares: Share[];
  /** When the bill was added (ISO time). Bills from older versions have none. */
  createdAt?: string;
  /** Last edit (ISO time), so the newest version wins in a shared room. */
  updatedAt?: string;
};

export type Repayment = {
  id: string;
  fromId: string;
  toId: string;
  amountCents: number;
  date: string;
};

export type NeedItem = {
  id: string;
  name: string;
  isChecked: boolean;
  lastPriceCents: number;
  updatedAt?: string;
  lastPurchasedAt?: string;
};

export type Household = {
  id: string;
  name: string;
  currency: 'LKR';
  members: Member[];
  expenses: Expense[];
  repayments: Repayment[];
  needsLedger?: NeedItem[];
  updatedAt: string;
  adminId?: string;
  monthlyBudgetCents?: number;
  categoryBudgetsCents?: Record<string, number>;
  /** Last change to the name or budgets (ISO time). */
  settingsUpdatedAt?: string;
  themeAccent?: SpaceAccent;
  syncRoomCode?: string;
  syncPinHash?: string;
  deletedIds?: string[];
  lastSyncedAt?: string;
  pendingSync?: boolean;
};

export type SpaceAccent = 'cyan' | 'emerald' | 'amber' | 'indigo';

export type Space = {
  id: string;
  name: string;
  accent: SpaceAccent;
  household: Household;
};

export type Backup = {
  app: 'WallyPad';
  schemaVersion: 1;
  exportedAt: string;
  household: Household;
};
