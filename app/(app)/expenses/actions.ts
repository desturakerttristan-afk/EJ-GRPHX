'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { fail, METHODS, EXPENSE_CATEGORIES, isYmd, todayPH } from '@/lib/format';
import { getProfile } from '@/lib/auth';

const str = (v: FormDataEntryValue | null) => String(v ?? '').trim();
const num = (v: FormDataEntryValue | null) => {
  const n = Number(str(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
};

function refresh() {
  revalidatePath('/expenses');
  revalidatePath('/cash-flow');
  revalidatePath('/');
}

export async function addExpense(fd: FormData) {
  const back = '/expenses';
  const profile = await getProfile();
  if (profile.role !== 'cashier') fail(back, 'Only cashiers can record expenses.');

  const category = str(fd.get('category'));
  const description = str(fd.get('description'));
  const amount = num(fd.get('amount'));
  const method = str(fd.get('method'));
  const date = str(fd.get('expense_date'));
  const payee = str(fd.get('payee'));

  if (!EXPENSE_CATEGORIES.includes(category)) fail(back, 'Choose a category.');
  if (!description) fail(back, 'Describe what the expense was for.');
  if (amount <= 0) fail(back, 'Enter an amount above 0.');
  if (!METHODS.includes(method)) fail(back, 'Choose how it was paid.');
  if (date && (!isYmd(date) || date > todayPH())) fail(back, 'The expense date cannot be in the future.');
  if (payee.length > 120) fail(back, 'Supplier / payee must be 120 characters or fewer.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expenses')
    .insert({
      category,
      description,
      amount,
      method,
      reference: str(fd.get('reference')) || null,
      payee: payee || null,
      expense_date: date || undefined,
    })
    .select('expense_no, status')
    .single();
  if (error || !data) fail(back, error?.message || 'Could not save the expense.');

  refresh();
  const msg = data!.status === 'Pending Approval'
    ? `${data!.expense_no} saved. It needs approval before it counts in cash flow.`
    : `${data!.expense_no} saved and approved.`;
  redirect(`${back}?ok=${encodeURIComponent(msg)}`);
}

export async function editExpense(fd: FormData) {
  const id = str(fd.get('id'));
  const back = `/expenses/${id}/edit`;
  const category = str(fd.get('category'));
  const description = str(fd.get('description'));
  const amount = num(fd.get('amount'));
  const method = str(fd.get('method'));
  const date = str(fd.get('expense_date'));
  const reason = str(fd.get('edit_reason'));
  const payee = str(fd.get('payee'));

  if (!id) fail('/expenses', 'Choose an expense to edit.');
  if (!EXPENSE_CATEGORIES.includes(category)) fail(back, 'Choose a category.');
  if (!description) fail(back, 'Describe what the expense was for.');
  if (amount <= 0) fail(back, 'Enter an amount above 0.');
  if (!METHODS.includes(method)) fail(back, 'Choose how it was paid.');
  if (!isYmd(date) || date > todayPH()) fail(back, 'Choose a valid expense date that is not in the future.');
  if (!reason) fail(back, 'Enter a reason for this audited correction.');
  if (payee.length > 120) fail(back, 'Supplier / payee must be 120 characters or fewer.');

  const supabase = await createClient();
  const { error } = await supabase.rpc('edit_expense', {
    expense_id: id,
    new_category: category,
    new_description: description,
    new_amount: amount,
    new_method: method,
    new_reference: str(fd.get('reference')) || null,
    new_expense_date: date,
    new_payee: payee || null,
    edit_reason: reason,
  });
  if (error) fail(back, error.message);
  refresh();
  redirect(`/expenses?ok=${encodeURIComponent('Expense corrected and saved in the audit history.')}`);
}

export async function approveExpense(fd: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.rpc('approve_expense', { exp: str(fd.get('id')) });
  if (error) fail('/expenses?f=pending', error.message);
  refresh();
  redirect('/expenses?f=pending&ok=' + encodeURIComponent('Expense approved.'));
}

export async function rejectExpense(fd: FormData) {
  const reason = str(fd.get('reason'));
  if (!reason) fail('/expenses?f=pending', 'Type a reason before rejecting.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('reject_expense', { exp: str(fd.get('id')), reason });
  if (error) fail('/expenses?f=pending', error.message);
  refresh();
  redirect('/expenses?f=pending&ok=' + encodeURIComponent('Expense rejected.'));
}

export async function voidExpense(fd: FormData) {
  const reason = str(fd.get('reason'));
  if (!reason) fail('/expenses', 'Type a reason before voiding.');
  const supabase = await createClient();
  const { error } = await supabase.rpc('void_expense', { exp: str(fd.get('id')), reason });
  if (error) fail('/expenses', error.message);
  refresh();
  redirect('/expenses?ok=' + encodeURIComponent('Expense voided. It no longer counts in cash flow.'));
}
