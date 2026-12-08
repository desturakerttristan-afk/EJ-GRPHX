import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile, MANAGER_ROLES } from '@/lib/auth';
import { SELL_ROLES } from '@/lib/format';
import AttachmentPanel from '../../attachments/AttachmentPanel';

function profileName(value: { full_name?: string } | { full_name?: string }[] | null) {
  return Array.isArray(value) ? value[0]?.full_name : value?.full_name;
}

export default async function ExpenseDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { id } = await params;
  const { error, ok } = await searchParams;
  const profile = await getProfile();
  if (!SELL_ROLES.includes(profile.role)) redirect('/');

  const supabase = await createClient();
  const [{ data: expense, error: expenseError }, { data: attachments, error: attachmentsError }] = await Promise.all([
    supabase.from('expenses')
      .select('id, expense_no, expense_date, category, description, amount, method, reference, payee, is_sensitive, status, reject_reason, last_edit_reason, submitted_by, approved_by, sub:profiles!expenses_submitted_by_fkey(full_name), app:profiles!expenses_approved_by_fkey(full_name)')
      .eq('id', id)
      .maybeSingle(),
    supabase.from('record_attachments')
      .select('id, file_name, mime_type, size_bytes, created_at, profiles(full_name)')
      .eq('expense_id', id)
      .order('created_at', { ascending: false }),
  ]);
  if (expenseError) throw new Error(`Could not load expense: ${expenseError.message}`);
  if (attachmentsError) throw new Error(`Could not load receipt attachments: ${attachmentsError.message}`);
  if (!expense) notFound();

  return (
    <>
      <div className="row">
        <h1 className="grow">Expense {expense.expense_no}</h1>
        <span className={`badge ${String(expense.status).replace(' ', '-')}`}>{expense.status}</span>
        {MANAGER_ROLES.includes(profile.role) && expense.status !== 'Voided' && (
          <Link className="btn secondary" href={`/expenses/${id}/edit`}>Correct expense</Link>
        )}
        <Link className="btn secondary" href="/expenses">Back to expenses</Link>
      </div>
      {error && <div className="error">{error}</div>}
      {ok && <div className="note">{ok}</div>}

      <div className="card">
        <table>
          <tbody>
            <tr><th>Date</th><td>{expense.expense_date}</td></tr>
            <tr><th>Category</th><td>{expense.category}</td></tr>
            <tr><th>Description</th><td>{expense.description}</td></tr>
            <tr><th>Amount</th><td>{Number(expense.amount).toLocaleString('en-PH', { style: 'currency', currency: 'PHP' })}</td></tr>
            <tr><th>Paid by</th><td>{expense.method}</td></tr>
            <tr><th>Supplier / Payee</th><td>{expense.payee || '—'}</td></tr>
            <tr><th>Reference</th><td>{expense.reference || '—'}</td></tr>
            <tr><th>Submitted by</th><td>{profileName(expense.sub) || '—'}</td></tr>
            <tr><th>Approved by</th><td>{profileName(expense.app) || '—'}</td></tr>
            <tr><th>Correction reason</th><td>{expense.last_edit_reason || '—'}</td></tr>
            {(expense.status === 'Rejected' || expense.status === 'Voided') && <tr><th>Decision reason</th><td>{expense.reject_reason || '—'}</td></tr>}
          </tbody>
        </table>
      </div>

      <AttachmentPanel attachments={attachments || []} recordId={id} recordType="expense" canUpload={SELL_ROLES.includes(profile.role)} />
    </>
  );
}
