import { redirect } from 'next/navigation';
import { getStaffContext } from '@/lib/auth';
import { setPassword } from './actions';
import SubmitButton from '../SubmitButton';

export default async function SetPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const [{ user, profile }, { error }] = await Promise.all([getStaffContext(), searchParams]);
  if (!user || !profile) redirect('/login');

  return (
    <div className="login card">
      <h1>Set your password</h1>
      <p className="muted">Choose a password with at least 8 characters for your staff account.</p>
      {error && <div className="error">{error}</div>}
      <form action={setPassword}>
        <div className="row"><div className="grow"><label>New password</label><input name="password" type="password" minLength={8} autoComplete="new-password" required /></div></div>
        <div className="row"><div className="grow"><label>Confirm password</label><input name="confirm_password" type="password" minLength={8} autoComplete="new-password" required /></div></div>
        <SubmitButton pendingText="Saving password…">Save password</SubmitButton>
      </form>
    </div>
  );
}
