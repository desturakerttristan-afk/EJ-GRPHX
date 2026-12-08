'use client';

import { useActionState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { issueMaterialToJob } from '../../inventory/actions';
import SubmitButton from '@/app/SubmitButton';

type StockItemOption = {
  id: string;
  label: string;
};

export default function IssueMaterialForm({
  jobOrderId,
  stockItems,
}: {
  jobOrderId: string;
  stockItems: StockItemOption[];
}) {
  const [state, formAction, pending] = useActionState(issueMaterialToJob, {});
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!state.success) return;
    formRef.current?.reset();
    router.refresh();
  }, [router, state]);

  return (
    <>
      {!pending && state.success && <div className="note" role="status">{state.success}</div>}
      {!pending && state.error && <div className="error" role="alert">{state.error}</div>}
      {stockItems.length ? (
        <form action={formAction} ref={formRef} style={{ marginTop: 16 }}>
          <input type="hidden" name="job_order_id" value={jobOrderId} />
          <div className="form-grid">
            <div>
              <label htmlFor="material-item">Material</label>
              <select id="material-item" name="item_id" required defaultValue="">
                <option value="" disabled>Choose an in-stock item</option>
                {stockItems.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="material-quantity">Quantity issued (up to 4 decimals)</label>
              <input id="material-quantity" name="qty" type="number" min="0.0001" max="99999999.9999" step="0.0001" required />
            </div>
            <div>
              <label htmlFor="material-reason">Note (optional)</label>
              <input id="material-reason" name="reason" maxLength={250} placeholder="Used for this order" />
            </div>
          </div>
          <p><SubmitButton disabled={pending} pendingText="Issuing material…">Issue to this Job Order</SubmitButton></p>
        </form>
      ) : (
        <p className="muted">No active inventory items with stock are available in this branch.</p>
      )}
    </>
  );
}
