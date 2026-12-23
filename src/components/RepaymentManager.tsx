import { useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import type { Household, Repayment } from '../types';
import { calculateBalances, suggestRepayments } from '../lib/balances';
import { centsToInputString, formatMoney, parseMoney } from '../lib/money';
import { buildWhatsAppSummary, encodeShareSnapshot } from '../lib/reports';

type Props = {
  household: Household;
  onUpdateHousehold: (next: Household) => Promise<boolean>;
  isSaving: boolean;
};

function getLocalTodayDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export default function RepaymentManager({
  household,
  onUpdateHousehold,
  isSaving,
}: Props) {
  const balances = calculateBalances(household);
  const repaymentHistory = [...household.repayments].sort(
    (a, b) => b.date.localeCompare(a.date),
  );
  const suggestions = suggestRepayments(balances);
  const amountInputRef = useRef<HTMLInputElement | null>(null);
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [date, setDate] = useState(getLocalTodayDate);
  const [formError, setFormError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copyState, setCopyState] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [shareError, setShareError] = useState('');

  const getMemberName = (id: string) =>
    household.members.find((member) => member.id === id)?.name ?? 'Unknown';

  const handleQuickFill = (suggestion: (typeof suggestions)[number]) => {
    setFromId(suggestion.fromId);
    setToId(suggestion.toId);
    setAmountInput(centsToInputString(suggestion.amountCents));
    setFormError('');
    // Bring the filled-in form into view so it can be checked and saved.
    amountInputRef.current?.closest('.card')?.scrollIntoView({
      block: 'center',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');

    if (!fromId || !toId || fromId === toId) {
      setFormError('Choose two different housemates.');
      return;
    }
    const debtor = balances.find((balance) => balance.memberId === fromId);
    const creditor = balances.find((balance) => balance.memberId === toId);
    if (!debtor || debtor.balanceCents >= 0) {
      setFormError('The sender must currently have a negative balance.');
      return;
    }
    if (!creditor || creditor.balanceCents <= 0) {
      setFormError('The receiver must currently have a positive balance.');
      return;
    }

    const parsedAmount = parseMoney(amountInput);
    if (parsedAmount.ok === false) {
      setFormError(parsedAmount.error);
      return;
    }
    const maximumAmount = Math.min(
      Math.abs(debtor.balanceCents),
      creditor.balanceCents,
    );
    if (parsedAmount.cents > maximumAmount) {
      setFormError(
        `Amount cannot exceed the current settlement limit of ${formatMoney(maximumAmount)}.`,
      );
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError('Please select a valid date (YYYY-MM-DD).');
      return;
    }
    const parsedDate = new Date(`${date}T00:00:00.000Z`);
    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== date
    ) {
      setFormError('Please select a valid date (YYYY-MM-DD).');
      return;
    }

    const repayment: Repayment = {
      id: crypto.randomUUID(),
      fromId,
      toId,
      amountCents: parsedAmount.cents,
      date,
    };
    const saved = await onUpdateHousehold({
      ...household,
      repayments: [repayment, ...household.repayments],
      updatedAt: getLocalTodayDate(),
    });
    if (saved) {
      setFromId('');
      setToId('');
      setAmountInput('');
      setDate(getLocalTodayDate());
    }
  };

  const handleDelete = async (repaymentId: string) => {
    const saved = await onUpdateHousehold({
      ...household,
      repayments: household.repayments.filter(
        (repayment) => repayment.id !== repaymentId,
      ),
      deletedIds: [...new Set([...(household.deletedIds ?? []), repaymentId])],
      updatedAt: getLocalTodayDate(),
    });
    if (saved) setConfirmDeleteId(null);
  };

  const copyWhatsAppSummary = async () => {
    try {
      await navigator.clipboard.writeText(buildWhatsAppSummary(household));
      setCopyState('Settlement summary copied.');
      setShareError('');
    } catch (error) {
      setCopyState('');
      setShareError(error instanceof Error ? error.message : 'Could not copy the WhatsApp summary.');
    }
  };

  const snapshotLink = `${window.location.origin}${window.location.pathname}?snapshot=${encodeShareSnapshot(household)}`;

  const copySnapshotLink = async () => {
    try {
      await navigator.clipboard.writeText(snapshotLink);
      setCopyState('Read-only snapshot link copied.');
      setShareError('');
    } catch (error) {
      setCopyState('');
      setShareError(error instanceof Error ? error.message : 'Could not copy the snapshot link.');
    }
  };

  return (
    <section>
      {/* Share / Settlement actions */}
      <div className="card">
        <div className="row-between">
          <button type="button" className="ghost" onClick={() => void copyWhatsAppSummary()}>
            📋 Copy for WhatsApp
          </button>
          <button type="button" className="primary" onClick={() => {
            setShareOpen((open) => !open);
            setCopyState('');
            setShareError('');
          }}>
            🔗 {shareOpen ? 'Hide Snapshot' : 'Share Snapshot'}
          </button>
        </div>
        {copyState && <p className="amount-pos" role="status">{copyState}</p>}
        {shareError && <p className="amount-neg" role="alert">{shareError}</p>}
        {shareOpen && (
          <div className="share-snapshot">
            <div className="row-between">
              <svg viewBox="0 0 96 96" role="img" aria-label="WallyPad settlement share badge" style={{ width: 64, height: 64, flexShrink: 0 }}>
                <rect width="96" height="96" rx="18" fill="#e8f7f7" />
                <path d="M25 31h22a10 10 0 0 1 0 20H39m10 14H27a10 10 0 0 1 0-20h8m10-7 7 7-7 7m-1 6-7 7 7 7" fill="none" stroke="#007d7b" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
                <circle cx="70" cy="27" r="7" fill="#0099cc" />
                <circle cx="70" cy="69" r="7" fill="#059669" />
              </svg>
              <div>
                <strong>{household.name}</strong>
                <small style={{ display: 'block', color: 'var(--muted)' }}>Read-only settlement snapshot</small>
                <small style={{ display: 'block', color: 'var(--muted)' }}>{suggestions.length} suggested {suggestions.length === 1 ? 'transfer' : 'transfers'}</small>
              </div>
            </div>
            <div className="form-group" style={{ marginTop: '1rem' }}>
              <label htmlFor="snapshot-url">Snapshot link</label>
              <input id="snapshot-url" type="url" readOnly value={snapshotLink} onFocus={(event) => event.currentTarget.select()} />
            </div>
            <button type="button" className="primary" onClick={() => void copySnapshotLink()}>Copy snapshot link</button>
            <p className="tx-sub">Anyone with this link can view the shared ledger snapshot. It does not grant edit access.</p>
          </div>
        )}
      </div>

      {/* Suggested Settlements */}
      <div className="card">
        <h2>Suggested Settlements</h2>
        {suggestions.length === 0 ? (
          <div className="empty-state">{household.expenses.length === 0
              ? 'Add a bill first. WallyPad then works out who should pay whom.'
              : 'No repayments needed right now.'}</div>
        ) : (
          <div className="tx-list">
            {suggestions.map((suggestion, index) => (
              <div
                key={`${suggestion.fromId}-${suggestion.toId}`}
                className="tx-row"
                style={{ '--i': Math.min(index, 7) } as CSSProperties}
              >
                <div className="tx-left">
                  <div className="tx-avatar" aria-hidden="true">
                    ↗
                  </div>
                  <div className="tx-info">
                    <p className="tx-title">
                      {suggestion.fromName} pays {suggestion.toName}
                    </p>
                    <div className="tx-sub">Suggested</div>
                  </div>
                </div>
                <div className="tx-right">
                  <strong className="tx-amount money amount-pos">
                    {formatMoney(suggestion.amountCents)}
                  </strong>
                  <div>
                    <button
                      type="button"
                      className="primary"
                      disabled={isSaving}
                      onClick={() => handleQuickFill(suggestion)}
                    >
                      Quick Fill
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Record Repayment form */}
      <div className="card">
        <h2>Record Repayment</h2>
        {household.members.length < 2 ? (
          <p className="empty-state">
            Repayments need at least two housemates. Add them in Settings.
          </p>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <div className="form-group">
              <label htmlFor="repayment-from">From (Debtor)</label>
              <select
                id="repayment-from"
                value={fromId}
                onChange={(event) => {
                  setFromId(event.target.value);
                  setFormError('');
                }}
              >
                <option value="">Select debtor</option>
                {household.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="repayment-to">To (Creditor)</label>
              <select
                id="repayment-to"
                value={toId}
                onChange={(event) => {
                  setToId(event.target.value);
                  setFormError('');
                }}
              >
                <option value="">Select creditor</option>
                {household.members.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="row-between">
              <div className="form-group" style={{ flex: 1 }}>
                <label htmlFor="repayment-amount">Amount (LKR)</label>
                <input
                  id="repayment-amount"
                  ref={amountInputRef}
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(event) => {
                    setAmountInput(event.target.value);
                    setFormError('');
                  }}
                  placeholder="0.00"
                />
              </div>
              <div className="form-group" style={{ flex: 1 }}>
                <label htmlFor="repayment-date">Date</label>
                <input
                  id="repayment-date"
                  type="date"
                  value={date}
                  onChange={(event) => {
                    setDate(event.target.value);
                    setFormError('');
                  }}
                />
              </div>
            </div>

            {formError && (
              <p className="amount-neg" role="alert">
                {formError}
              </p>
            )}
            <button type="submit" className="primary" disabled={isSaving}>
              Record Repayment
            </button>
          </form>
        )}
      </div>

      {/* Repayment History */}
      <div className="card">
        <h2>Repayment History</h2>
        {household.repayments.length === 0 ? (
          <div className="empty-state">No repayments yet. Record one here after someone pays a housemate back.</div>
        ) : (
          <div className="tx-list">
            {repaymentHistory.map((repayment, index) => (
              <div
                key={repayment.id}
                className="tx-row"
                style={{ '--i': Math.min(index, 7) } as CSSProperties}
              >
                <div className="tx-left">
                  <div className="tx-avatar" aria-hidden="true">
                    ⇄
                  </div>
                  <div className="tx-info">
                    <p className="tx-title">
                      {getMemberName(repayment.fromId)} paid{' '}
                      {getMemberName(repayment.toId)}
                    </p>
                    <div className="tx-sub">{repayment.date}</div>
                  </div>
                </div>
                <div className="tx-right">
                  <strong className="tx-amount money">{formatMoney(repayment.amountCents)}</strong>
                  <div>
                    {confirmDeleteId === repayment.id ? (
                      <>
                        <button
                          type="button"
                          className="btn-danger"
                          disabled={isSaving}
                          onClick={() => void handleDelete(repayment.id)}
                        >
                          Confirm Delete
                        </button>{' '}
                        <button
                          type="button"
                          className="ghost"
                          disabled={isSaving}
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isSaving}
                        onClick={() => setConfirmDeleteId(repayment.id)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
