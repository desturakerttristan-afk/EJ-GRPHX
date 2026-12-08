import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { updateStaffAccount } from '../../../settings/actions';
import SubmitButton from '@/app/SubmitButton';

const STAFF_ROLES = ['owner', 'manager', 'cashier', 'designer', 'production', 'inventory'] as const;

export default async function EditStaffAccount({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ id }, { error }, profile] = await Promise.all([params, searchParams, getProfile()]);
  if (profile.role !== 'owner') redirect('/');
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return (
      <>
        <h1>Edit staff account</h1>
        <div className="error">Editing staff accounts requires the server-only SUPABASE_SERVICE_ROLE_KEY.</div>
        <Link className="btn secondary" href="/staff">Back to Staff</Link>
      </>
    );
  }

  const supabase = await createClient();
  const [{ data: staff, error: staffError }, { data: branches, error: branchesError }, { data: authResult, error: authError }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, role, branch_id').eq('id', id).maybeSingle(),
    supabase.from('branches').select('id, name').order('name'),
    createAdminClient().auth.admin.getUserById(id),
  ]);
  if (staffError) throw new Error(`Could not load staff profile: ${staffError.message}`);
  if (branchesError) throw new Error(`Could not load branches: ${branchesError.message}`);
  if (authError) throw new Error(`Could not load staff login: ${authError.message}`);
  if (!staff || !authResult.user) notFound();

  return (
    <>
      <div className="row">
        <h1 className="grow">Edit staff account</h1>
        <Link className="btn secondary" href="/staff">Back to Staff</Link>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="card staff-account-form">
        <p className="muted">Update account details. Leave the password blank to keep the current password.</p>
        <form action={updateStaffAccount}>
          <input type="hidden" name="id" value={staff.id} />
          <div className="form-grid">
            <div><label>Full name</label><input name="full_name" maxLength={100} defaultValue={staff.full_name} required /></div>
            <div><label>Login email</label><input name="email" type="email" autoComplete="username" defaultValue={authResult.user.email || ''} required /></div>
            <div>
              <label>Role</label>
              <select name="role" defaultValue={staff.role} required>
                {STAFF_ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role === 'owner' ? 'Admin' : role.charAt(0).toUpperCase() + role.slice(1)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label>Branch</label>
              <select name="branch_id" defaultValue={staff.branch_id} required>
                {branches?.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
              </select>
            </div>
            <div><label>New password (optional)</label><input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} /><span className="muted" style={{ fontSize: 12 }}>Use 8-72 characters. Leave blank to keep the current password.</span></div>
            <div><label>Confirm new password</label><input name="password_confirmation" type="password" autoComplete="new-password" minLength={8} maxLength={72} /></div>
          </div>
          <p><SubmitButton pendingText="Saving account…">Save changes</SubmitButton></p>
        </form>
      </div>
    </>
  );
}
