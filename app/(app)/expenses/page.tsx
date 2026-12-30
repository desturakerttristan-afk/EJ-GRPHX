import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile, MANAGER_ROLES } from '@/lib/auth';
import { peso, dateFmt, EXPENSE_CATEGORIES, METHODS, SELL_ROLES, todayPH } from '@/lib/format';
import { addExpense, approveExpense, rejectExpense, voidExpense } from './actions';
import SubmitButton from '@/app/SubmitButton';

const FILTERS: [string, string][] = [['all', 'All'], ['pending', 'Needs approval'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['voided', 'Voided']];

export default async function Expenses({ searchParams }: { searchParams: Promise<{ f?: string; error?: string; ok?: string }> }) {
  const { f = 'all', error, ok } = await searchParams;
  const profile = await getProfile();
  if (!SELL_ROLES.includes(profile.role)) redirect('/');
  const canRecord = profile.role === 'cashier';
  const canApprove = MANAGER_ROLES.includes(profile.role);
  const canCorrect = MANAGER_ROLES.includes(profile.role);

  const supabase = await createClient();
  let q = supabase
    .from('expenses')
    .select('id, expense_no, expense_date, category, description, amount, method, reference, payee, last_edit_reason, is_sensitive, status, reject_reason, submitted_by, sub:profiles!expenses_submitted_by_fkey(full_name), app:profiles!expenses_approved_by_fkey(full_name)')
    .order('created_at', { ascending: false })
    .limit(200);
  if (f === 'pending') q = q.eq('status', 'Pending Approval');
  if (f === 'approved') q = q.eq('status', 'Approved');
  if (f === 'rejected') q = q.eq('status', 'Rejected');
  if (f === 'voided') q = q.eq('status', 'Voided');

  const [{ data: rows }, { data: rules }, { count: pendingCount }] = await Promise.all([
    q,
    supabase.from('expense_rules').select('sensitive_amount, sensitive_categories').maybeSingle(),
    supabase.from('expenses').select('id', { count: 'exact', head: true }).eq('status', 'Pending Approval'),
  ]);

  const threshold = Number(rules?.sensitive_amount ?? 5000);
  const cats: string[] = (rules?.sensitive_categories as string[]) || ['Salaries', 'Rent', 'Equipment'];

  return (
    <>
      <h1>Expenses</h1>
      {error && <div className="error">{error}</div>}
      {ok && <div className="note">{ok}</div>}
      <div className="note">
        Approval required: <b>{peso(threshold)} or more</b>, or category <b>{cats.join(', ')}</b>. Pending expenses are not included in Cash Flow.
      </div>

      {canRecord ? (
        <div className="card">
          <h2>Record an expense</h2>
          <form action={addExpense}>
            <div className="form-grid">
              <div><label>Date</label><input name="expense_date" type="date" defaultValue={todayPH()} max={todayPH()} /></div>
              <div>
                <label>Category</label>
                <select name="category" defaultValue="">
                  <option value="" disabled>Choose…</option>
                  {EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div><label>Amount (PHP)</label><input name="amount" type="number" min="0.01" step="0.01" required /></div>
              <div><label>Paid by</label><select name="method">{METHODS.map((m) => <option key={m}>{m}</option>)}</select></div>
              <div><label>Supplier / Payee (optional)</label><input name="payee" maxLength={120} /></div>
              <div className="span-all"><label>What was it for?</label><input name="description" required /></div>
              <div className="span-all"><label>Reference (optional)</label><input name="reference" placeholder="Supplier receipt no., GCash ref…" /></div>
            </div>
            <p><SubmitButton pendingText="Saving expense…">Save expense</SubmitButton></p>
          </form>
        </div>
      ) : (
        <div className="note">Only cashiers can record expenses.</div>
      )}

      <div className="row chips">
        {FILTERS.map(([key, label]) => (
          <Link key={key} className={f === key ? 'on' : ''} href={`/expenses?f=${key}`}>
            {label}{key === 'pending' && pendingCount ? ` (${pendingCount})` : ''}
          </Link>
        ))}
      </div>

      <div className="card">
        <table className="expenses-table">
          <thead><tr><th>No.</th><th>Date</th><th>Category</th><th>Details</th><th>Status</th><th className="num">Amount</th>{(canApprove || canCorrect) && <th>Action</th>}</tr></thead>
          <tbody>
            {(rows || []).map((r: any) => (
              <tr key={r.id}>
                <td><Link href={`/expenses/${r.id}`}>{r.expense_no}</Link></td>
                <td>{dateFmt(r.expense_date)}</td>
                <td>{r.category}</td>
                <td>
                  {r.description}
                  <div className="muted" style={{ fontSize: 12 }}>
                    {r.method} · by {r.sub?.full_name || '—'}
                    {r.payee ? ` · payee: ${r.payee}` : ''}
                    {r.reference ? ` · ref: ${r.reference}` : ''}
                    {r.status === 'Approved' && r.is_sensitive && r.app?.full_name ? ` · approved by ${r.app.full_name}` : ''}
                    {r.status === 'Rejected' || r.status === 'Voided' ? ` · ${r.status === 'Voided' ? 'voided: ' : ''}${r.reject_reason || ''}` : ''}
                    {r.last_edit_reason ? ` · correction: ${r.last_edit_reason}` : ''}
                  </div>
                </td>
                <td><span className={`badge ${String(r.status).replace(' ', '-')}`}>{r.status}</span></td>
                <td className="num">{peso(r.amount)}</td>
                {(canApprove || canCorrect) && (
                  <td className="expense-actions-cell">
                    <div className="expense-actions">
                    <div className="expense-action-buttons">
                    {canCorrect && r.status !== 'Voided' && <Link className="btn small secondary" href={`/expenses/${r.id}/edit`}>Edit</Link>}
                    {canApprove && r.status === 'Pending Approval' && (profile.role === 'owner' || r.submitted_by !== profile.id) && (
                      <form action={approveExpense}>
                        <input type="hidden" name="id" value={r.id} />
                        <SubmitButton className="btn small" pendingText="Approving…">Approve</SubmitButton>
                      </form>
                    )}
                    </div>
                    {r.status === 'Approved' && profile.role === 'owner' && (
                      <form action={voidExpense} className="expense-reason-action">
                        <input type="hidden" name="id" value={r.id} />
                        <input name="reason" placeholder="Reason to void" aria-label={`Reason to void ${r.expense_no}`} required />
                        <SubmitButton className="btn small danger" pendingText="Voiding…">Void</SubmitButton>
                      </form>
                    )}
                    {canApprove && r.status === 'Pending Approval' && (profile.role === 'owner' || r.submitted_by !== profile.id) && (
                      <form action={rejectExpense} className="expense-reason-action">
                        <input type="hidden" name="id" value={r.id} />
                        <input name="reason" placeholder="Reason to reject" aria-label={`Reason to reject ${r.expense_no}`} required />
                        <SubmitButton className="btn small danger" pendingText="Rejecting…">Reject</SubmitButton>
                      </form>
                    )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
            {!rows?.length && <tr><td colSpan={canApprove || canCorrect ? 7 : 6} className="muted">No expenses found.</td></tr>}
          </tbody>
        </table>
        <p className="muted">Only admins and managers can correct expenses. Changes are logged; voided expenses stay locked.</p>
      </div>
    </>
  );
}
