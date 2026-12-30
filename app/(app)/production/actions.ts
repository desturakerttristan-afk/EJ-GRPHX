'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { raceTimeout } from '@/lib/supabase/action-timeout';
import { getProfile, MANAGER_ROLES } from '@/lib/auth';
import { fail, isYmd, STAGES, todayPH, PRODUCTION_WORK_STAGES } from '@/lib/format';

const str = (v: FormDataEntryValue | null) => String(v ?? '').trim();
const num = (v: FormDataEntryValue | null) => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const PRODUCTION_ACTION_TIMEOUT_MS = 20_000;

function requestError(error: unknown, timeout: AbortSignal, timeoutMessage: string, fallback: string) {
  if (timeout.aborted) return timeoutMessage;
  if (error instanceof Error) return error.message;
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  return fallback;
}

function refresh(id?: string) {
  revalidatePath('/production');
  revalidatePath('/production/schedule');
  revalidatePath('/calendar');
  revalidatePath('/job-orders');
  if (id) {
    revalidatePath(`/production/${id}`);
    revalidatePath(`/job-orders/${id}`);
  }
}

// Called from the Kanban board (drag and drop or the "Move to" menu).
export async function moveStage(jobOrderId: string, stage: string): Promise<{ error?: string }> {
  if (!STAGES.includes(stage)) return { error: 'Unknown stage.' };
  const timeout = AbortSignal.timeout(PRODUCTION_ACTION_TIMEOUT_MS);
  try {
    const supabase = await raceTimeout(createClient(), timeout);
    const { error } = await raceTimeout(
      supabase.rpc('set_stage_allow_shortage', { jo: jobOrderId, new_stage: stage }).abortSignal(timeout),
      timeout,
    );
    if (error) {
      return {
        error: requestError(
          error,
          timeout,
          'Stage update timed out. Check the current job stage before trying again; it may already have been updated.',
          'Could not update the job stage.',
        ),
      };
    }
  } catch (error) {
    return {
      error: requestError(
        error,
        timeout,
        'Stage update timed out. Check the current job stage before trying again; it may already have been updated.',
        'Could not update the job stage.',
      ),
    };
  }
  refresh(jobOrderId);
  return {};
}

export async function moveStageForm(fd: FormData) {
  const id = str(fd.get('id'));
  const res = await moveStage(id, str(fd.get('stage')));
  if (res.error) fail(`/production/${id}`, res.error);
  redirect(`/production/${id}?ok=${encodeURIComponent('Stage updated.')}`);
}

type WorkLogActionState = { error?: string; success?: boolean };

export async function addWorkLog(_prevState: WorkLogActionState, fd: FormData): Promise<WorkLogActionState> {
  const id = str(fd.get('id'));
  const stage = str(fd.get('stage'));
  const completed = Math.floor(num(fd.get('completed_qty')));
  const rejected = Math.floor(num(fd.get('rejected_qty')));
  const minutes = Math.floor(num(fd.get('minutes')));

  if (!PRODUCTION_WORK_STAGES.includes(stage)) return { error: 'Work entries are only available for production work stages.' };
  if (completed < 0 || rejected < 0 || minutes < 0) return { error: 'Quantities and time cannot be negative.' };
  if (!completed && !rejected && !minutes) return { error: 'Enter a completed quantity, rejected quantity or time before saving.' };

  const saveTimeout = AbortSignal.timeout(PRODUCTION_ACTION_TIMEOUT_MS);
  try {
    const supabase = await raceTimeout(createClient(), saveTimeout);
    const { data: jobOrder, error: jobOrderError } = await raceTimeout(
      supabase.from('job_orders').select('stage').eq('id', id).abortSignal(saveTimeout).maybeSingle(),
      saveTimeout,
    );
    if (jobOrderError) {
      return { error: requestError(jobOrderError, saveTimeout, 'The save timed out. Refresh the Job Order and try again.', 'Could not verify the current production stage.') };
    }
    if (!jobOrder) return { error: 'Job Order not found.' };
    if (jobOrder.stage !== stage) return { error: 'The Job Order stage changed. Refresh the page before adding a work entry.' };

    const { error } = await raceTimeout(
      supabase.from('production_logs').insert({
        job_order_id: id,
        stage,
        completed_qty: completed,
        rejected_qty: rejected,
        minutes,
        notes: str(fd.get('notes')) || null,
      }).abortSignal(saveTimeout),
      saveTimeout,
    );
    if (error) {
      return {
        error: requestError(
          error,
          saveTimeout,
          'The save timed out. Check the latest work entry before trying again; it may already have been saved.',
          'Could not save the work entry.',
        ),
      };
    }
  } catch (error) {
    return {
      error: requestError(
        error,
        saveTimeout,
        'The save timed out. Check the latest work entry before trying again; it may already have been saved.',
        'Could not save the work entry.',
      ),
    };
  }
  return { success: true };
}

export async function recordDelivery(fd: FormData) {
  const id = str(fd.get('id'));
  const back = `/production/${id}`;
  const profile = await getProfile();
  if (!MANAGER_ROLES.includes(profile.role)) fail(back, 'Only admins or managers can record deliveries.');
  const deliveryDate = str(fd.get('delivery_date'));
  const note = str(fd.get('delivery_note'));
  if (!isYmd(deliveryDate) || deliveryDate > todayPH()) fail(back, 'Choose a valid delivery date that is not in the future.');
  if (note.length > 500) fail(back, 'Delivery note must be 500 characters or fewer.');

  const deliveredItems = fd.getAll('item_id').map((value) => {
    const itemId = str(value);
    const rawQuantity = str(fd.get(`delivery_${itemId}`));
    const quantity = Number(rawQuantity);
    if (!Number.isSafeInteger(quantity) || quantity < 0) fail(back, 'Delivered quantities must be whole numbers of zero or more.');
    return { item_id: itemId, quantity };
  }).filter((item) => item.quantity > 0);

  if (!deliveredItems.length) fail(back, 'Enter at least one delivered quantity above zero.');

  const timeout = AbortSignal.timeout(PRODUCTION_ACTION_TIMEOUT_MS);
  let errorMessage: string | undefined;
  try {
    const supabase = await raceTimeout(createClient(), timeout);
    const { error } = await raceTimeout(
      supabase.rpc('record_job_order_delivery', {
        jo: id,
        delivered_items: deliveredItems,
        delivery_date: deliveryDate,
        delivery_note: note || null,
      }).abortSignal(timeout),
      timeout,
    );
    if (error) {
      errorMessage = requestError(
        error,
        timeout,
        'Delivery save timed out. Check delivery history before trying again; it may already have been saved.',
        'Could not save the delivery.',
      );
    }
  } catch (error) {
    errorMessage = requestError(
      error,
      timeout,
      'Delivery save timed out. Check delivery history before trying again; it may already have been saved.',
      'Could not save the delivery.',
    );
  }
  if (errorMessage) fail(back, errorMessage);
  refresh(id);
  redirect(`${back}?ok=${encodeURIComponent('Delivery saved. The job status reflects the quantity delivered.')}`);
}

