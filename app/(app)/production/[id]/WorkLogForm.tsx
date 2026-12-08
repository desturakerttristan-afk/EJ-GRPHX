'use client';

import { useActionState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { addWorkLog } from '../actions';
import SubmitButton from '@/app/SubmitButton';

type WorkLogState = { error?: string; success?: boolean };

export default function WorkLogForm({
  id,
  stages,
  defaultStage,
}: {
  id: string;
  stages: string[];
  defaultStage: string;
}) {
  const [state, formAction, pending] = useActionState(addWorkLog, {});
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!state.success) return;
    formRef.current?.reset();
    router.refresh();
  }, [router, state]);

  return (
    <>
      {state.success && <div className="note" role="status">Work entry saved.</div>}
      {state.error && <div className="error" role="alert">{state.error}</div>}
      <form action={formAction} ref={formRef}>
        <input type="hidden" name="id" value={id} />
        <div className="form-grid">
          <div>
            <label>Stage worked</label>
            <select name="stage" defaultValue={defaultStage}>
              {stages.map((stage) => <option key={stage}>{stage}</option>)}
            </select>
          </div>
          <div><label>Completed quantity</label><input name="completed_qty" type="number" min="0" step="1" placeholder="0" /></div>
          <div><label>Rejected quantity</label><input name="rejected_qty" type="number" min="0" step="1" placeholder="0" /></div>
          <div><label>Time spent (minutes)</label><input name="minutes" type="number" min="0" step="1" placeholder="0" /></div>
          <div className="span-all"><label>Notes</label><input name="notes" /></div>
        </div>
        <p><SubmitButton disabled={pending} pendingText="Adding entry…">Add work entry</SubmitButton></p>
      </form>
    </>
  );
}
