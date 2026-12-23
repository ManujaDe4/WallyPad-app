import { useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import type { Household } from '../types';
import { centsToInputString, parseMoney } from '../lib/money';
import { exportCsvReport, exportPdfReport } from '../lib/reports';
import { getLocalMemberId } from '../lib/identity';
import Avatar from './Avatar';
import {
  enableRoomSync,
  isCloudConfigured,
  joinRoomSync,
} from '../lib/cloudSync';

type Props = {
  household: Household;
  profileName: string;
  profileAvatar?: string;
  theme: 'light' | 'dark';
  setTheme: (theme: 'light' | 'dark') => void;
  onSwitchProfile: () => void;
  onDeleteProfile: () => Promise<void>;
  onUpdateHousehold: (next: Household) => Promise<boolean>;
  onLoadDemo: () => Promise<boolean>;
  onResetEmpty: () => Promise<boolean>;
  onJoinHousehold: (household: Household) => Promise<void>;
  onSyncNow: () => Promise<boolean>;
  isSaving: boolean;
};

const MAX_NAME_LENGTH = 80;
type ReplacementAction = 'empty' | 'demo';
const BUDGET_CATEGORIES = ['Groceries', 'Rent', 'Utilities', 'Other'];

function getBudgetInputs(household: Household): Record<string, string> {
  return Object.fromEntries(BUDGET_CATEGORIES.map((category) => [
    category,
    household.categoryBudgetsCents?.[category] === undefined
      ? ''
      : centsToInputString(household.categoryBudgetsCents[category]),
  ]));
}

export default function HouseholdSettings({
  household,
  profileName,
  profileAvatar,
  theme,
  setTheme,
  onSwitchProfile,
  onDeleteProfile,
  onUpdateHousehold,
  onLoadDemo,
  onResetEmpty,
  onJoinHousehold,
  onSyncNow,
  isSaving,
}: Props) {
  const [householdNameInput, setHouseholdNameInput] = useState(household.name);
  const [lastHouseholdName, setLastHouseholdName] = useState(household.name);
  const [monthlyBudgetInput, setMonthlyBudgetInput] = useState(
    () => household.monthlyBudgetCents === undefined
      ? ''
      : centsToInputString(household.monthlyBudgetCents),
  );
  const [householdError, setHouseholdError] = useState('');
  const [householdSavedMsg, setHouseholdSavedMsg] = useState('');

  const [newMemberName, setNewMemberName] = useState('');
  const [addMemberError, setAddMemberError] = useState('');

  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editError, setEditError] = useState('');
  const [budgetError, setBudgetError] = useState('');
  const [reportError, setReportError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [isDeletingProfile, setIsDeletingProfile] = useState(false);
  const [confirmDeleteProfile, setConfirmDeleteProfile] = useState(false);
  const [pendingReplacement, setPendingReplacement] =
    useState<ReplacementAction | null>(null);
  const [budgetInputs, setBudgetInputs] = useState<Record<string, string>>(
    () => getBudgetInputs(household),
  );
  const [lastMonthlyBudget, setLastMonthlyBudget] = useState(household.monthlyBudgetCents);
  const [lastBudgets, setLastBudgets] = useState(() => JSON.stringify(getBudgetInputs(household)));
  const [budgetSavedMsg, setBudgetSavedMsg] = useState('');
  const [roomMode, setRoomMode] = useState<'create' | 'join'>('create');
  const [roomPin, setRoomPin] = useState('');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [cloudError, setCloudError] = useState('');
  const [cloudMessage, setCloudMessage] = useState('');
  const [cloudBusy, setCloudBusy] = useState(false);
  const cloudConfigured = isCloudConfigured();
  const myMemberId = getLocalMemberId(household.id);
  const isAdmin = household.adminId === undefined || myMemberId === household.adminId;

  const handleDeleteProfile = async () => {
    setProfileError('');
    setIsDeletingProfile(true);
    try {
      await onDeleteProfile();
    } catch (error) {
      setProfileError(
        error instanceof Error ? error.message : 'Could not delete this profile.',
      );
      setIsDeletingProfile(false);
    }
  };

  // Follow budget changes made elsewhere (a housemate, a reset or the demo), so
  // saving this form never puts an old amount back.
  if (lastMonthlyBudget !== household.monthlyBudgetCents) {
    setLastMonthlyBudget(household.monthlyBudgetCents);
    setMonthlyBudgetInput(household.monthlyBudgetCents === undefined
      ? ''
      : centsToInputString(household.monthlyBudgetCents));
  }
  const savedBudgets = JSON.stringify(getBudgetInputs(household));
  if (lastBudgets !== savedBudgets) {
    setLastBudgets(savedBudgets);
    setBudgetInputs(getBudgetInputs(household));
  }

  if (lastHouseholdName !== household.name) {
    setLastHouseholdName(household.name);
    setHouseholdNameInput(household.name);
  }

  const isMemberReferenced = (memberId: string): boolean => {
    const inExpenses = household.expenses.some(
      (exp) =>
        exp.paidById === memberId ||
        exp.shares.some((share) => share.memberId === memberId),
    );
    const inRepayments = household.repayments.some(
      (rep) => rep.fromId === memberId || rep.toId === memberId,
    );
    return inExpenses || inRepayments;
  };

  const validateMemberName = (
    rawName: string,
    ignoreMemberId?: string,
  ): string | null => {
    const trimmed = rawName.trim();
    if (!trimmed) {
      return 'Member name cannot be empty.';
    }
    if (trimmed.length > MAX_NAME_LENGTH) {
      return `Member name must be ${MAX_NAME_LENGTH} characters or fewer.`;
    }
    const duplicate = household.members.some(
      (m) =>
        m.id !== ignoreMemberId &&
        m.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      return `"${trimmed}" is already in this household.`;
    }
    return null;
  };

  const handleHouseholdSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setHouseholdSavedMsg('');
    const trimmed = householdNameInput.trim();

    if (!trimmed) {
      setHouseholdError('Household name is required.');
      return;
    }
    if (trimmed.length > MAX_NAME_LENGTH) {
      setHouseholdError(
        `Household name must be ${MAX_NAME_LENGTH} characters or fewer.`,
      );
      return;
    }
    const rawBudget = monthlyBudgetInput.trim();
    let monthlyBudgetCents: number | undefined;
    if (rawBudget) {
      const parsedBudget = parseMoney(rawBudget, { allowZero: true });
      if (parsedBudget.ok === false) {
        setHouseholdError(`Monthly household budget: ${parsedBudget.error}`);
        return;
      }
      if (parsedBudget.cents > 0) monthlyBudgetCents = parsedBudget.cents;
    }

    setHouseholdError('');
    setHouseholdNameInput(trimmed);
    const nextHousehold: Household = {
      ...household,
      name: trimmed,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    if (monthlyBudgetCents === undefined) {
      delete nextHousehold.monthlyBudgetCents;
    } else {
      nextHousehold.monthlyBudgetCents = monthlyBudgetCents;
    }
    const saved = await onUpdateHousehold(nextHousehold);
    if (saved) {
      setMonthlyBudgetInput(monthlyBudgetCents === undefined
        ? ''
        : centsToInputString(monthlyBudgetCents));
      setHouseholdSavedMsg('Household profile updated.');
    }
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    const error = validateMemberName(newMemberName);
    if (error) {
      setAddMemberError(error);
      return;
    }

    const trimmed = newMemberName.trim();
    const saved = await onUpdateHousehold({
      ...household,
      members: [
        ...household.members,
        { id: crypto.randomUUID(), name: trimmed },
      ],
      updatedAt: new Date().toISOString().slice(0, 10),
    });
    if (saved) {
      setAddMemberError('');
      setNewMemberName('');
    }
  };

  const startEditingMember = (id: string, currentName: string) => {
    setEditingMemberId(id);
    setEditingName(currentName);
    setEditError('');
  };

  const handleSaveRename = async (e: FormEvent, memberId: string) => {
    e.preventDefault();
    const error = validateMemberName(editingName, memberId);
    if (error) {
      setEditError(error);
      return;
    }

    const trimmed = editingName.trim();
    const saved = await onUpdateHousehold({
      ...household,
      members: household.members.map((m) =>
        m.id === memberId ? { ...m, name: trimmed } : m,
      ),
      updatedAt: new Date().toISOString().slice(0, 10),
    });
    if (!saved) return;
    setEditingMemberId(null);
    setEditingName('');
    setEditError('');
  };

  const handleDeleteMember = async (memberId: string) => {
    if (isMemberReferenced(memberId)) return;

    await onUpdateHousehold({
      ...household,
      members: household.members.filter((m) => m.id !== memberId),
      deletedIds: [...new Set([...(household.deletedIds ?? []), memberId])],
      updatedAt: new Date().toISOString().slice(0, 10),
    });
  };

  const handleEnableRoomSync = async (event: FormEvent) => {
    event.preventDefault();
    setCloudError('');
    setCloudMessage('');
    if (!/^\d{4}$/.test(roomPin.trim())) {
      setCloudError('Enter a 4-digit room PIN.');
      return;
    }
    setCloudBusy(true);
    try {
      const connected = await enableRoomSync(household, roomPin);
      if (await onUpdateHousehold(connected)) {
        setCloudMessage('Room sync is ready. Share the room code with your housemates.');
      }
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : 'Could not create a cloud room.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleJoinRoom = async (event: FormEvent) => {
    event.preventDefault();
    setCloudError('');
    setCloudMessage('');
    if (!/^\d{4}$/.test(roomPin.trim())) {
      setCloudError('Enter a 4-digit room PIN.');
      return;
    }
    setCloudBusy(true);
    try {
      const joined = await joinRoomSync(roomCodeInput, roomPin);
      await onJoinHousehold(joined);
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : 'Could not join this room.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleDisconnectRoom = async () => {
    setCloudError('');
    setCloudMessage('');
    const saved = await onUpdateHousehold({
      ...household,
      syncRoomCode: undefined,
      syncPinHash: undefined,
      pendingSync: false,
      lastSyncedAt: undefined,
    });
    if (saved) setCloudMessage('Cloud sync disconnected on this device.');
  };

  const handleCopyInvite = async () => {
    const inviteUrl = new URL(window.location.origin);
    inviteUrl.searchParams.set('join', household.syncRoomCode ?? '');
    const hasInvitePin = /^\d{4}$/.test(roomPin.trim());
    if (hasInvitePin) inviteUrl.searchParams.set('pin', roomPin.trim());
    const message = hasInvitePin
      ? `Join ${household.name} on WallyPad: ${inviteUrl.toString()}`
      : `Join ${household.name} on WallyPad: ${inviteUrl.toString()}\nAsk me for the 4-digit room PIN.`;
    try {
      await navigator.clipboard.writeText(message);
      setCloudError('');
      setCloudMessage('WhatsApp invite copied to clipboard.');
    } catch (error) {
      setCloudError(error instanceof Error ? error.message : 'Could not copy the invite.');
      setCloudMessage('');
    }
  };

  const runReplacement = (action: ReplacementAction) => {
    setPendingReplacement(action);
  };

  const confirmReplacement = async () => {
    if (!pendingReplacement) return;
    const saved =
      pendingReplacement === 'empty'
        ? await onResetEmpty()
        : await onLoadDemo();
    if (saved) {
      setPendingReplacement(null);
    }
  };

  const saveBudgets = async () => {
    setBudgetSavedMsg('');
    const budgets: Record<string, number> = {};
    for (const category of BUDGET_CATEGORIES) {
      const rawValue = budgetInputs[category]?.trim();
      if (!rawValue) continue;
      const parsed = parseMoney(rawValue, { allowZero: true });
      if (parsed.ok === false) {
        setBudgetError(`${category} budget: ${parsed.error}`);
        return;
      }
      if (parsed.cents > 0) budgets[category] = parsed.cents;
    }
    setBudgetError('');
    const saved = await onUpdateHousehold({
      ...household,
      categoryBudgetsCents: budgets,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
    if (saved) setBudgetSavedMsg('Category budgets saved.');
  };

  return (
    <div>
      <section className="card settings-profile" aria-label="User profile">
        <Avatar avatar={profileAvatar} name={profileName} className="avatar-circle avatar-lg" />
        <div>
          <h2>{profileName}</h2>
          <p className="tx-sub">Guest profile, saved on this device</p>
        </div>
      </section>

      <section className="card">
        <div>
          <h2>App Theme</h2>
          <p className="tx-sub">Choose a comfortable appearance for WallyPad.</p>
        </div>
        <div
          className="segmented"
          role="group"
          aria-label="App theme"
          style={{ '--n': 2, '--i': theme === 'light' ? 0 : 1 } as CSSProperties}
        >
          <span className="seg-thumb" aria-hidden="true" />
          <button
            type="button"
            className={`seg-btn ${theme === 'light' ? 'active' : ''}`}
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
          >
            🌞 Light Mode
          </button>
          <button
            type="button"
            className={`seg-btn ${theme === 'dark' ? 'active' : ''}`}
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
          >
            🌙 Dark Mode
          </button>
        </div>
      </section>

      <section className="card">
        <h2>Live Multi-Device Sync (Room Code)</h2>
        {!cloudConfigured && (
          <p className="tx-sub">
            Cloud sync is unavailable in this installation. Your household remains saved offline.
          </p>
        )}
        {household.syncRoomCode && household.syncPinHash ? (
          <>
            <div className="row-between">
              <span>Room Code</span>
              <strong className="pill">{household.syncRoomCode}</strong>
            </div>
            <p className="tx-sub">
              {household.pendingSync
                ? 'Changes are waiting to sync.'
                : 'This Space is connected to its shared room.'}
            </p>
            <div className="form-group">
              <label htmlFor="invite-room-pin">PIN to include in invite (optional)</label>
              <input
                id="invite-room-pin"
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={4}
                value={roomPin}
                onChange={(event) => setRoomPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="Enter PIN or ask friends to request it"
              />
            </div>
            <div className="export-actions">
              <button type="button" className="ghost" disabled={!cloudConfigured} onClick={() => void handleCopyInvite()}>
                📋 Copy WhatsApp Invite Link
              </button>
              <button type="button" className="ghost" disabled={!cloudConfigured || cloudBusy} onClick={() => {
                setCloudBusy(true);
                void onSyncNow().then((synced) => {
                  setCloudMessage(synced ? 'Room synced.' : '');
                  setCloudError(synced ? '' : 'Room sync is still pending.');
                }).catch((error: unknown) => {
                  setCloudError(error instanceof Error ? error.message : 'Could not sync this room.');
                }).finally(() => setCloudBusy(false));
              }}>
                🔄 Sync Now
              </button>
              <button type="button" className="ghost" disabled={isSaving || cloudBusy} onClick={() => void handleDisconnectRoom()}>
                Disconnect Cloud Sync
              </button>
            </div>
          </>
        ) : (
          <>
            <div
              className="segmented"
              role="group"
              aria-label="Room sync setup"
              style={{ '--n': 2, '--i': roomMode === 'create' ? 0 : 1 } as CSSProperties}
            >
              <span className="seg-thumb" aria-hidden="true" />
              <button
                type="button"
                className={`seg-btn ${roomMode === 'create' ? 'active' : ''}`}
                aria-pressed={roomMode === 'create'}
                onClick={() => setRoomMode('create')}
              >
                Create a Room
              </button>
              <button
                type="button"
                className={`seg-btn ${roomMode === 'join' ? 'active' : ''}`}
                aria-pressed={roomMode === 'join'}
                onClick={() => setRoomMode('join')}
              >
                🔗 Join a Friend's Room
              </button>
            </div>
            {roomMode === 'create' ? (
              <form onSubmit={(event) => void handleEnableRoomSync(event)} noValidate>
                <div className="form-group">
                  <label htmlFor="create-room-pin">Choose a 4-digit room PIN</label>
                  <input
                    id="create-room-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    maxLength={4}
                    value={roomPin}
                    onChange={(event) => setRoomPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="4 digits"
                  />
                </div>
                <button type="submit" className="primary" disabled={!cloudConfigured || cloudBusy || isSaving}>
                  🚀 Go Live &amp; Generate Room Code
                </button>
              </form>
            ) : (
              <form onSubmit={(event) => void handleJoinRoom(event)} noValidate>
                <div className="form-group">
                  <label htmlFor="join-room-code">Room Code</label>
                  <input
                    id="join-room-code"
                    type="text"
                    autoCapitalize="characters"
                    value={roomCodeInput}
                    onChange={(event) => setRoomCodeInput(event.target.value.toUpperCase())}
                    placeholder="e.g., FLAT-4829"
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="join-room-pin">4-digit room PIN</label>
                  <input
                    id="join-room-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={4}
                    value={roomPin}
                    onChange={(event) => setRoomPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="4 digits"
                  />
                </div>
                <button type="submit" className="primary" disabled={!cloudConfigured || cloudBusy}>
                  Join Shared Household
                </button>
              </form>
            )}
          </>
        )}
        {cloudError && <p className="amount-neg" role="alert">{cloudError}</p>}
        {cloudMessage && <p className="amount-pos" role="status">{cloudMessage}</p>}
      </section>

      <section className="card">
        <h2>Household Profile</h2>
        <form onSubmit={handleHouseholdSubmit} noValidate>
          <div className="form-group">
            <label htmlFor="household-name">Household Name</label>
            <input
              id="household-name"
              type="text"
              value={householdNameInput}
              disabled={!isAdmin}
              onChange={(e) => {
                setHouseholdNameInput(e.target.value);
                setHouseholdError('');
                setHouseholdSavedMsg('');
              }}
              placeholder="e.g., Colombo Student Flat"
            />
            {householdError && (
              <small className="amount-neg" role="alert">
                {householdError}
              </small>
            )}
            {householdSavedMsg && (
              <small className="amount-pos" role="status">
                {householdSavedMsg}
              </small>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="monthly-household-budget">
              Monthly Household Budget (Optional)
            </label>
            <input
              id="monthly-household-budget"
              type="text"
              inputMode="decimal"
              value={monthlyBudgetInput}
              disabled={!isAdmin}
              onChange={(event) => {
                setMonthlyBudgetInput(event.target.value);
                setHouseholdError('');
                setHouseholdSavedMsg('');
              }}
              placeholder="e.g., 50000.00"
              aria-describedby="monthly-household-budget-help"
            />
            <small id="monthly-household-budget-help" className="tx-sub">
              Enter an amount in LKR, or leave blank to remove the budget.
            </small>
          </div>

          <div className="form-group">
            <label htmlFor="household-currency">Ledger Currency</label>
            <input
              id="household-currency"
              type="text"
              value="LKR — Sri Lankan Rupee"
              disabled
            />
          </div>

          {isAdmin && (
            <button type="submit" className="primary" disabled={isSaving}>
              Save Profile
            </button>
          )}
        </form>
      </section>

      <section className="card">
        <h2>Add Housemate</h2>
        <p className="tx-sub">Everyone you split bills with. They don’t need the app themselves.</p>
        <form onSubmit={handleAddMember} noValidate>
          <div className="form-group">
            <label htmlFor="new-member-name">Member Name</label>
            <input
              id="new-member-name"
              type="text"
              value={newMemberName}
              onChange={(e) => {
                setNewMemberName(e.target.value);
                setAddMemberError('');
              }}
              placeholder="e.g., Manuja, Nimal, Kavindu"
            />
            {addMemberError && (
              <small className="amount-neg" role="alert">
                {addMemberError}
              </small>
            )}
          </div>
          <button type="submit" className="primary" disabled={isSaving}>
            + Add Housemate
          </button>
        </form>
      </section>

      <div className="section-head">
        <h2>Housemates ({household.members.length})</h2>
      </div>

      {household.members.length === 0 ? (
        <div className="empty-state">
          <p>No housemates yet. Add your first housemate above.</p>
        </div>
      ) : (
        <div className="tx-list">
          {household.members.map((member, index) => {
            const referenced = isMemberReferenced(member.id);
            const isEditing = editingMemberId === member.id;

            return (
              <div
                key={member.id}
                className="tx-row"
                style={{ '--i': Math.min(index, 7) } as CSSProperties}
              >
                {isEditing ? (
                  <form
                    onSubmit={(e) => handleSaveRename(e, member.id)}
                    className="tx-left"
                    style={{ width: '100%' }}
                    noValidate
                  >
                    <div className="tx-info">
                      <div className="form-group">
                        <label htmlFor={`rename-${member.id}`}>
                          Rename {member.name}
                        </label>
                        <input
                          id={`rename-${member.id}`}
                          type="text"
                          value={editingName}
                          onChange={(e) => {
                            setEditingName(e.target.value);
                            setEditError('');
                          }}
                        />
                        {editError && (
                          <small className="amount-neg" role="alert">
                            {editError}
                          </small>
                        )}
                      </div>
                    </div>
                    <div className="tx-right">
                      <button type="submit" className="primary" disabled={isSaving}>
                        Save
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        disabled={isSaving}
                        onClick={() => {
                          setEditingMemberId(null);
                          setEditError('');
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    <div className="tx-left">
                      <Avatar avatar={member.avatar} name={member.name} className="tx-avatar" />
                      <div className="tx-info">
                        <p className="tx-title">{member.name}</p>
                        <div className="tx-sub">
                          {referenced
                            ? 'Has bills or repayments, so can’t be deleted'
                            : 'No linked records'}
                        </div>
                      </div>
                    </div>

                    <div className="tx-right">
                      <button
                        type="button"
                        className="ghost"
                        disabled={isSaving}
                        onClick={() =>
                          startEditingMember(member.id, member.name)
                        }
                      >
                        Rename
                      </button>
                      {(isAdmin || myMemberId === member.id) && (
                        <button
                          type="button"
                          className="ghost"
                          disabled={isSaving || referenced}
                          onClick={() => void handleDeleteMember(member.id)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      <section className="card">
        <h2>Monthly Category Budgets <span className="tx-sub">(Optional)</span></h2>
        <p className="tx-sub">Set monthly spending caps to track category utilization on Home.</p>
        <div>
          {BUDGET_CATEGORIES.map((category) => (
            <div className="form-group" key={category}>
              <label htmlFor={`budget-${category}`}>{category} (LKR)</label>
              <input
                id={`budget-${category}`}
                type="text"
                inputMode="decimal"
                placeholder="No limit"
                value={budgetInputs[category] ?? ''}
                onChange={(event) => {
                  setBudgetInputs((previous) => ({
                    ...previous,
                    [category]: event.target.value,
                  }));
                  setBudgetError('');
                  setBudgetSavedMsg('');
                }}
              />
            </div>
          ))}
        </div>
        <button type="button" className="primary" disabled={isSaving} onClick={() => void saveBudgets()}>
          Save Monthly Budgets
        </button>
        {budgetError && (
          <p className="amount-neg" role="alert">
            {budgetError}
          </p>
        )}
        {budgetSavedMsg && <p className="amount-pos" role="status">{budgetSavedMsg}</p>}
      </section>

      <section className="card">
        <h2>Export Reports</h2>
        <p className="tx-sub">A printable summary, or every bill and repayment as a spreadsheet.</p>
        <div className="export-actions">
          <button type="button" className="ghost" onClick={() => {
            setReportError('');
            try {
              exportPdfReport(household);
            } catch (error) {
              setReportError(error instanceof Error ? error.message : 'Could not open PDF report.');
            }
          }}>📄 Export Weekly &amp; Monthly PDF Report</button>
          <button type="button" className="ghost" onClick={() => exportCsvReport(household)}>
            📊 Export CSV Spreadsheet
          </button>
        </div>
        {reportError && (
          <p className="amount-neg" role="alert">
            {reportError}
          </p>
        )}
      </section>

      {isAdmin && (
        <section className="card">
          <h2>Demo &amp; Reset Presets</h2>
          <p className="tx-sub">
            Try WallyPad with a sample flat, or clear this Space and start again with just you in it.
          </p>
            <div className="export-actions">
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void runReplacement('empty')}
            >
              Start Empty Ledger
            </button>
            <button
              type="button"
              disabled={isSaving}
              onClick={() => void runReplacement('demo')}
            >
              Restore Demo Ledger
            </button>
          </div>
          {pendingReplacement && (
            <div className="card" role="alert">
              <p>
                {pendingReplacement === 'empty'
                  ? 'Start Empty Ledger'
                  : 'Restore Demo Ledger'}{' '}
                will replace the current household and its records. Continue?
              </p>
              <div className="export-actions">
                <button
                  type="button"
                  className="primary"
                  disabled={isSaving}
                  onClick={() => void confirmReplacement()}
                >
                  Confirm Replace
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={isSaving}
                  onClick={() => setPendingReplacement(null)}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="card" aria-labelledby="profile-account-title">
        <h2 id="profile-account-title">Profile</h2>
        <p className="tx-sub">
          Everything in this profile is saved only in this browser on this device.
          Clearing site data, or uninstalling the app, deletes it. Use Export
          Reports or a shared room to keep a copy elsewhere.
        </p>
        {profileError && (
          <p className="amount-neg" role="alert">
            {profileError}
          </p>
        )}
        <div className="export-actions">
          <button
            type="button"
            className="ghost"
            disabled={isDeletingProfile}
            onClick={onSwitchProfile}
          >
            Switch profile
          </button>
          {!confirmDeleteProfile && (
            <button
              type="button"
              className="ghost amount-neg"
              disabled={isDeletingProfile}
              onClick={() => {
                setProfileError('');
                setConfirmDeleteProfile(true);
              }}
            >
              Delete this profile
            </button>
          )}
        </div>
        {confirmDeleteProfile && (
          <div role="alertdialog" aria-labelledby="delete-profile-warning">
            <p className="amount-neg" id="delete-profile-warning">
              Delete {profileName} and all of its Spaces, bills and lists from this
              device? This cannot be undone. Shared rooms keep their own copy.
            </p>
            <div className="export-actions">
              <button
                type="button"
                className="primary"
                disabled={isDeletingProfile}
                onClick={() => void handleDeleteProfile()}
              >
                {isDeletingProfile ? 'Deleting…' : 'Yes, delete profile'}
              </button>
              <button
                type="button"
                disabled={isDeletingProfile}
                onClick={() => setConfirmDeleteProfile(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
