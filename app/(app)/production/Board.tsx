'use client';

import { useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { moveStage } from './actions';
import { canApproveProductionStage, nextProductionStage, productionStageApproverLabel } from '@/lib/format';

export type Card = {
  id: string;
  jo_number: string;
  customer: string;
  qty: number;
  deadline: string;
  stage: string;
  status: string;
  payment: string;
  delayed: boolean;
  staff: string;
};

export default function Board({ columns, cards, role }: { columns: string[]; cards: Card[]; role: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  const [openingId, setOpeningId] = useState<string | null>(null);

  useEffect(() => {
    if (!openingId) return;
    const timeout = window.setTimeout(() => {
      setOpeningId(null);
      setError('Production details are taking longer than expected. Please try again.');
    }, 60_000);
    return () => window.clearTimeout(timeout);
  }, [openingId]);

  const move = (id: string, stage: string) =>
    start(async () => {
      const res = await moveStage(id, stage);
      setError(res.error || '');
    });

  return (
    <>
      {error && <div className="error">{error}</div>}
      {openingId && <div className="route-progress" role="status" aria-label="Opening production details" />}
      <div className="board" style={{ opacity: pending ? 0.6 : 1 }}>
        {columns.map((col) => {
          const inCol = cards.filter((c) => c.stage === col);
          return (
            <div key={col} className={`col${col === 'Pending' ? ' pending' : col === 'Completed' ? ' completed' : ''}`}>
              <div className="col-head"><b>{col}</b><span className="badge">{inCol.length}</span></div>
              <div className="col-cards" tabIndex={0} aria-label={`${col} jobs`}>
                {inCol.map((c) => {
                  const nextStage = nextProductionStage(c.stage);
                  const canApprove = canApproveProductionStage(role, c.stage);
                  const downpaymentPending = c.stage === 'Pending' && ['Pending', 'Awaiting Downpayment'].includes(c.status);
                  return (
                    <div key={c.id} className={`kcard${c.delayed ? ' delayed' : ''}`}>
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
                        <div>{c.customer}</div>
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
                            {pending ? 'Approving…' : `Approve & advance to ${nextStage}`}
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
