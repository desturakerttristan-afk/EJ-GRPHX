'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { moveStage } from './actions';
import { canApproveProductionStage, nextProductionStage, productionStageApproverLabel } from '@/lib/format';

export type Card = {
  id: string;
  jo_number: string;
  organization: string;
  qty: number;
  deadline: string;
  stage: string;
  status: string;
  payment: string;
  delayed: boolean;
  staff: string;
};

export type StockShortage = {
  job_order_id: string;
  jo_number: string;
  item_name: string;
  unit: string;
  available: number;
  needed: number;
};

export default function Board({
  columns,
  cards,
  role,
  stockShortages = [],
  stockWarningError,
}: {
  columns: string[];
  cards: Card[];
  role: string;
  stockShortages?: StockShortage[];
  stockWarningError?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropStage, setDropStage] = useState<string | null>(null);

  useEffect(() => {
    if (!openingId) return;
    const timeout = window.setTimeout(() => {
      setOpeningId(null);
      setError('Production details are taking longer than expected. Please try again.');
    }, 60_000);
    return () => window.clearTimeout(timeout);
  }, [openingId]);

  const move = (id: string, stage: string) => {
    setDraggedId(null);
    setDropStage(null);
    start(async () => {
      const res = await moveStage(id, stage);
      setError(res.error || '');
    });
  };

  const canDropCard = (id: string, stage: string) => {
    const card = cards.find((candidate) => candidate.id === id);
    return !!card
      && nextProductionStage(card.stage) === stage
      && canApproveProductionStage(role, card.stage)
      && !(card.stage === 'Pending' && ['Pending', 'Awaiting Downpayment'].includes(card.status));
  };

  return (
    <>
      {error && <div className="error">{error}</div>}
      {stockWarningError && <div className="error" role="alert">Material stock warnings could not be checked. Apply supabase/phase38.sql to enable them.</div>}
      {!!stockShortages.length && (
        <div className="error stock-shortage-alert" role="alert">
          <strong>Production is proceeding with material shortages. Restock to clear these notices:</strong>
          <ul>
            {stockShortages.map((shortage) => (
              <li key={`${shortage.job_order_id}-${shortage.item_name}`}>
                {shortage.jo_number}: {shortage.item_name} needs {Number(shortage.needed).toFixed(4)} {shortage.unit}; {Number(shortage.available).toFixed(4)} {shortage.unit} on hand.
              </li>
            ))}
          </ul>
        </div>
      )}
      {openingId && <div className="route-progress" role="status" aria-label="Opening production details" />}
      <div className="board" style={{ opacity: pending ? 0.6 : 1 }}>
        {columns.map((col) => {
          const inCol = cards.filter((c) => c.stage === col);
          return (
            <div
              key={col}
              className={`col${col === 'Pending' ? ' pending' : col === 'Completed' ? ' completed' : ''}${dropStage === col ? ' drop-ready' : ''}`}
              onDragOver={(event) => {
                if (draggedId && canDropCard(draggedId, col)) {
                  event.preventDefault();
                  if (dropStage !== col) setDropStage(col);
                }
              }}
              onDragLeave={(event) => {
                const target = event.relatedTarget;
                if (!(target instanceof Node) || !event.currentTarget.contains(target)) setDropStage(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                const id = event.dataTransfer.getData('text/plain') || draggedId;
                if (id && canDropCard(id, col)) move(id, col);
                else { setDraggedId(null); setDropStage(null); }
              }}
            >
              <div className="col-head"><b>{col}</b><span className="badge">{inCol.length}</span></div>
              <div className="col-cards" tabIndex={0} aria-label={`${col} jobs`}>
                {inCol.map((c) => {
                  const nextStage = nextProductionStage(c.stage);
                  const canApprove = canApproveProductionStage(role, c.stage);
                  const downpaymentPending = c.stage === 'Pending' && ['Pending', 'Awaiting Downpayment'].includes(c.status);
                  const hasStockShortage = nextStage === 'Printing Preparation'
                    && stockShortages.some((shortage) => shortage.job_order_id === c.id);
                  return (
                    <div
                      key={c.id}
                      className={`kcard${c.delayed ? ' delayed' : ''}${draggedId === c.id ? ' is-dragging' : ''}`}
                      draggable={!!nextStage && canApprove && !downpaymentPending && !pending}
                      onDragStart={(event) => {
                        if (!nextStage || !canApprove || downpaymentPending) { event.preventDefault(); return; }
                        event.dataTransfer.effectAllowed = 'move';
                        event.dataTransfer.setData('text/plain', c.id);
                        setDraggedId(c.id);
                      }}
                      onDragEnd={() => { setDraggedId(null); setDropStage(null); }}
                    >
                      <Link
                        className="kcard-details"
                        href={`/production/${c.id}`}
                        prefetch
                        aria-label={`View production details for ${c.jo_number}`}
                        aria-busy={openingId === c.id}
                        onClick={(event) => {
                          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                          setError('');
                          setOpeningId(c.id);
                        }}
                      >
                        <b>{c.jo_number}</b>
                        <div>{c.organization}</div>
                        <div className="muted">{c.qty} pcs · due {c.deadline}</div>
                        {c.staff && <div className="muted">{c.staff}</div>}
                        <div className="row" style={{ margin: '6px 0 0', gap: 6 }}>
                          <span className={`badge ${c.payment}`}>{c.payment}</span>
                          {c.delayed && <span className="badge Cancelled">Delayed</span>}
                        </div>
                        <span className="kcard-details-action">
                          {openingId === c.id ? 'Opening details…' : 'View production details →'}
                        </span>
                      </Link>
                      {nextStage && canApprove && (
                        <div>
                          <button
                            className="btn small"
                            type="button"
                            disabled={pending || downpaymentPending}
                            onClick={() => move(c.id, nextStage)}
                            style={{ marginTop: 6, width: '100%' }}
                          >
                            {pending ? 'Approving…' : hasStockShortage ? `Proceed anyway to ${nextStage}` : `Approve & advance to ${nextStage}`}
                          </button>
                          {downpaymentPending && <div className="muted" style={{ marginTop: 4, fontSize: 12 }}>Confirm the downpayment first.</div>}
                        </div>
                      )}
                      {nextStage && !canApprove && (
                        <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>
                          Waiting for {productionStageApproverLabel(c.stage)} approval.
                        </div>
                      )}
                      {!nextStage && c.stage === 'Delivery / Release' && (
                        <div className="muted" style={{ marginTop: 6, fontSize: 12 }}>Admin or manager records delivery from job details.</div>
                      )}
                    </div>
                  );
                })}
                {!inCol.length && <div className="muted" style={{ fontSize: 13 }}>No jobs</div>}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
