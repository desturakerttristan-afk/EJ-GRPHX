import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

export type Profile = {
  id: string;
  full_name: string;
  role: string;
  position: string | null;
  departments: string[];
  branch_id: string;
  branches?: { name: string }[] | null;
};

export const PRODUCTION_ROLES = ['owner', 'manager', 'designer', 'production'];
export const MANAGER_ROLES = ['owner', 'manager'];

export const getStaffContext = cache(async () => {
  const supabase = await createClient();
  const { data: { claims }, error: claimsError } = await supabase.auth.getClaims();
  if (claimsError) throw new Error(`Could not verify staff session: ${claimsError.message}`);
  const userId = typeof claims?.sub === 'string' ? claims.sub : null;
  if (!userId) return { user: null, profile: null };

  const { data, error } = await supabase
    .from('profiles')
    .select('id, full_name, role, position, departments, branch_id, branches(name)')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load staff profile: ${error.message}`);

  return {
    user: { id: userId, email: typeof claims?.email === 'string' ? claims.email : null },
    profile: data ? { ...data, departments: data.departments || [] } as Profile : null,
  };
});

export async function getProfile(): Promise<Profile> {
  const { profile } = await getStaffContext();
  if (!profile) redirect('/login');
  return profile;
}
