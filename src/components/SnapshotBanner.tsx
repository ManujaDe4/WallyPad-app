import { formatMoney } from '../lib/money';
import type { ShareSnapshot } from '../lib/reports';

type Props = {
  snapshot: ShareSnapshot;
  actionLabel: string;
  onAction: () => void;
};

/** The read-only settlement view behind a shared link. */
export default function SnapshotBanner({ snapshot, actionLabel, onAction }: Props) {
  return (
    <section className="snapshot-banner card" aria-label="Shared Settlement Snapshot">
      <div className="row-between">
        <div>
          <h2>Shared Settlement Snapshot</h2>
          <p className="tx-sub">{snapshot.name} · Read-only</p>
        </div>
        <button type="button" onClick={onAction}>{actionLabel}</button>
      </div>
      {snapshot.transfers.length ? snapshot.transfers.map((transfer) => (
        <div className="row-between snapshot-transfer" key={`${transfer.fromId}-${transfer.toId}`}>
          <span>{transfer.fromName} → {transfer.toName}</span>
          <strong>{formatMoney(transfer.amountCents)}</strong>
        </div>
      )) : <p className="empty-state">Everyone is settled up.</p>}
      <div className="snapshot-balances">
        {snapshot.balances.map((balance) => (
          <div className="row-between" key={balance.memberId}>
            <span>{balance.name}</span>
            <strong className={balance.balanceCents > 0 ? 'amount-pos' : balance.balanceCents < 0 ? 'amount-neg' : ''}>
              {balance.balanceCents > 0 ? '+' : ''}{formatMoney(balance.balanceCents)}
            </strong>
          </div>
        ))}
      </div>
      <p className="tx-sub">Total spend: {formatMoney(snapshot.totalSpendingCents)}</p>
    </section>
  );
}
