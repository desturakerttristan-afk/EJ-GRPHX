'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { fail, METHODS, CASH_IN_SOURCES, isYmd, todayPH } from '@/lib/format';

const str = (v: FormDataEntryValue | null) => String(v ?? '').trim();
const num = (v: FormDataEntryValue | null) => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export async function addCashIn(fd: FormData) {
  const date = str(fd.get('received_on')) || todayPH();
  const back = `/cash-flow?d=${isYmd(date) ? date : todayPH()}`;
  const amount = num(fd.get('amount'));
  const source = str(fd.get('source'));
  const method = str(fd.get('method'));

  if (!isYmd(date) || date > todayPH()) fail(back, 'The date cannot be in the future.');
  if (amount <= 0) fail(back, 'Enter an amount above 0.');
  if (!CASH_IN_SOURCES.includes(source)) fail(back, 'Choose the source of the money.');
  if (!METHODS.includes(method)) fail(back, 'Choose how it was received.');
  if (source === 'Other' && !str(fd.get('description'))) fail(back, 'Describe where this money came from.');

  const supabase = await createClient();
  const { error } = await supabase.from('other_cash_in').insert({
    received_on: date,
    source,
    amount,
    method,
    description: str(fd.get('description')) || null,
    reference: str(fd.get('reference')) || null,
  });
  if (error) fail(back, error.message);

  revalidatePath('/cash-flow');
  redirect(`/cash-flow?d=${date}&ok=${encodeURIComponent('Cash-in recorded.')}`);
}
