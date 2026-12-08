'use server';

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { fail } from '@/lib/format';

export async function setPassword(fd: FormData) {
  await getProfile();
  const password = String(fd.get('password') || '');
  const confirmPassword = String(fd.get('confirm_password') || '');
  if (password.length < 8) fail('/set-password', 'Use a password with at least 8 characters.');
  if (password !== confirmPassword) fail('/set-password', 'The passwords do not match.');

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) fail('/set-password', error.message);
  redirect('/');
}
