import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile, MANAGER_ROLES } from '@/lib/auth';
import { EXPENSE_CATEGORIES, METHODS, peso, todayPH } from '@/lib/format';
import { editExpense } from '../../actions';
import SubmitButton from '@/app/SubmitButton';

export default async function EditExpense({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const profile = await getProfile();
  if (!MANAGER_ROLES.includes(profile.role)) redirect('/expenses');

  const supabase = await createClient();
  const { data: expense, error: loadError } = await supabase
    .from('expenses')
    .select('id, expense_no, expense_date, category, description, amount, method, reference, payee, status')
    .eq('id', id)
    .maybeSingle();
  if (loadError) throw new Error(`Could not load expense: ${loadError.message}`);
  if (!expense) notFound();

  return (
    <>
      <div className="row">
        <h1 className="grow">Correct expense {expense.expense_no}</h1>
        <Link className="btn secondary" href="/expenses">Back to expenses</Link>
      </div>
      {error && <div className="error">{error}</div>}
      {expense.status === 'Voided' ? (
        <div className="note">Voided expenses are locked and cannot be edited.</div>
      ) : (
        <>
          <div className="note">
            This is an audited correction. Enter a reason; the database records the before-and-after values.
            If the corrected expense meets an approval rule, it returns to Pending Approval and is excluded from cash flow until approved.
          </div>
          <div className="card">
            <form action={editExpense}>
              <input type="hidden" name="id" value={expense.id} />
              <div className="form-grid">
                <div><label>Date</label><input name="expense_date" type="date" defaultValue={expense.expense_date} max={todayPH()} required /></div>
                <div>
                  <label>Category</label>
                  <select name="category" defaultValue={expense.category} required>
                    {EXPENSE_CATEGORIES.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </div>
                <div><label>Amount (PHP)</label><input name="amount" type="number" min="0.01" step="0.01" defaultValue={Number(expense.amount)} required /></div>
                <div>
                  <label>Paid by</label>
                  <select name="method" defaultValue={expense.method} required>
                    {METHODS.map((method) => <option key={method}>{method}</option>)}
                  </select>
                </div>
                <div><label>Supplier / Payee</label><input name="payee" maxLength={120} defaultValue={expense.payee || ''} /></div>
                <div><label>Reference</label><input name="reference" defaultValue={expense.reference || ''} /></div>
                <div className="span-all"><label>What was it for?</label><input name="description" defaultValue={expense.description} required /></div>
                <div className="span-all"><label>Correction reason (required)</label><textarea name="edit_reason" maxLength={500} required /></div>
              </div>
              <p className="muted">Current amount: {peso(expense.amount)} · Current status: {expense.status}</p>
              <SubmitButton pendingText="Saving audited correction…">Save correction</SubmitButton>
            </form>
          </div>
        </>
      )}
    </>
  );
}
