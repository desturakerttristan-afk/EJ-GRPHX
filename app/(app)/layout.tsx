import { redirect } from 'next/navigation';
import { getStaffContext } from '@/lib/auth';
import Sidebar from './Sidebar';
import { logout } from '../login/actions';
import SubmitButton from '../SubmitButton';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, profile } = await getStaffContext();
  if (!user) redirect('/login');

  if (!profile) {
    return (
      <main>
        <div className="card">
          <h1>Account not set up</h1>
          <p>You are signed in as {user.email}, but no staff profile exists yet. Ask the admin to add your profile and branch.</p>
          <form action={logout}><SubmitButton className="btn secondary" pendingText="Signing out…">Sign out</SubmitButton></form>
        </div>
      </main>
    );
  }

  return (
    <div className="shell">
      <Sidebar
        fullName={profile.full_name}
        role={profile.role}
        position={profile.position}
        departments={profile.departments}
        branchName={profile.branches?.[0]?.name}
      />
      <main>{children}</main>
    </div>
  );
}
