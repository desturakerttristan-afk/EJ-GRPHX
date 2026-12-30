import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getProfile } from '@/lib/auth';
import { createStaffAccount } from '../settings/actions';
import SubmitButton from '../../SubmitButton';
import StaffAccountStatusAction from './StaffAccountStatusAction';
import DepartmentDropdown from './DepartmentDropdown';
import { STAFF_DEPARTMENTS } from '@/lib/format';

export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const [{ error, ok }, profile] = await Promise.all([searchParams, getProfile()]);
  if (profile.role !== 'owner') redirect('/');

  const supabase = await createClient();
  const [{ data: staff, error: staffError }, { data: branches, error: branchesError }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, position, departments, branch_id, branches(name)').order('full_name'),
    supabase.from('branches').select('id, name').order('name'),
  ]);
  if (staffError) throw new Error(`Could not load staff accounts: ${staffError.message}`);
  if (branchesError) throw new Error(`Could not load branches: ${branchesError.message}`);

  const staffAccountsConfigured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const authUsers = new Map<string, { email: string; active: boolean }>();
  if (staffAccountsConfigured) {
    const admin = createAdminClient();
    const perPage = 1000;
    for (let page = 1; ; page++) {
      const { data, error: usersError } = await admin.auth.admin.listUsers({ page, perPage });
      if (usersError) throw new Error(`Could not load staff login accounts: ${usersError.message}`);
      for (const user of data.users) {
        const bannedUntil = user.banned_until;
        authUsers.set(user.id, {
          email: user.email || '',
          active: !bannedUntil || Date.parse(bannedUntil) <= Date.now(),
        });
      }
      if (data.users.length < perPage) break;
    }
  }

  return (
    <>
      <h1>Staff</h1>
      {error && <div className="error" role="alert">{error}</div>}
      {ok && <div className="note" role="status">{ok}</div>}

      <div className="card">
        <h2>Staff accounts</h2>
        <div className="staff-table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Login email</th><th>Position</th><th>Department</th><th>Branch</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {(staff || []).map((person) => {
                const account = authUsers.get(person.id);
                const branch = Array.isArray(person.branches) ? person.branches[0] : person.branches;
                return (
                  <tr key={person.id}>
                    <td>{person.full_name}</td>
                    <td>{account?.email || '—'}</td>
                    <td>{person.position || '—'}</td>
                    <td>{person.departments?.join(', ') || '—'}</td>
                    <td>{branch?.name || '—'}</td>
                    <td>
                      {account
                        ? <span className={`badge ${account.active ? 'Approved' : 'Voided'}`}>{account.active ? 'Active' : 'Disabled'}</span>
                        : 'Unavailable'}
                    </td>
                    <td>
                      {staffAccountsConfigured && account ? (
                        <div className="staff-account-actions">
                          <Link className="btn small secondary" href={`/staff/${person.id}/edit`}>Edit</Link>
                          <StaffAccountStatusAction id={person.id} fullName={person.full_name} active={account.active} />
                        </div>
                      ) : '—'}
                    </td>
                  </tr>
                );
              })}
              {!staff?.length && <tr><td colSpan={7} className="muted">No staff accounts found.</td></tr>}
            </tbody>
          </table>
        </div>
        {!staffAccountsConfigured && <p className="muted">Editing and disabling accounts require the server-only SUPABASE_SERVICE_ROLE_KEY.</p>}
      </div>

      <div className="card">
        <h2>Create staff account</h2>
        <p className="muted">Save the initial password before creating the account; it will not be shown again.</p>
        {!staffAccountsConfigured && <p className="muted">Account creation needs SUPABASE_SERVICE_ROLE_KEY on the server. Never expose it in the browser.</p>}
        {branches?.length ? (
          <form action={createStaffAccount}>
            <div className="form-grid staff-create-grid">
              <div><label>Full name</label><input name="full_name" maxLength={100} required disabled={!staffAccountsConfigured} /></div>
              <div><label>Login email</label><input name="email" type="email" autoComplete="username" required disabled={!staffAccountsConfigured} /></div>
              <div>
                <label>Initial password</label>
                <input name="password" type="password" minLength={8} maxLength={72} autoComplete="new-password" required disabled={!staffAccountsConfigured} />
                <span className="muted" style={{ fontSize: 12 }}>Use 8-72 characters.</span>
              </div>
              <div>
                <label>Confirm password</label>
                <input name="password_confirmation" type="password" minLength={8} maxLength={72} autoComplete="new-password" required disabled={!staffAccountsConfigured} />
              </div>
              <div>
                <label>Position</label>
                <input name="position" maxLength={100} placeholder="Enter position" required disabled={!staffAccountsConfigured} />
              </div>
              <div>
                <label>Department</label>
                <DepartmentDropdown options={STAFF_DEPARTMENTS} disabled={!staffAccountsConfigured} />
              </div>
              <div>
                <label>Branch</label>
                <select name="branch_id" required defaultValue="" disabled={!staffAccountsConfigured}>
                  <option value="" disabled>Choose branch</option>
                  {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
                </select>
              </div>
            </div>
            <p><SubmitButton className="btn secondary" pendingText="Creating account…" disabled={!staffAccountsConfigured}>Create staff account</SubmitButton></p>
          </form>
        ) : <p className="muted">Add a branch in Settings before creating staff accounts.</p>}
      </div>
    </>
  );
}
