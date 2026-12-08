'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getProfile } from '@/lib/auth';
import { dashboardRangeCookieName, isCalendarDate } from '@/lib/dashboard-preferences';
import { todayPH } from '@/lib/format';

export async function saveDashboardRange(formData: FormData) {
  const from = formData.get('from');
  const to = formData.get('to');
  const today = todayPH();

  if (!isCalendarDate(from) || !isCalendarDate(to) || from > to || to > today) {
    redirect('/?error=' + encodeURIComponent('Choose a valid date range that ends today or earlier.'));
  }

  const profile = await getProfile();
  const cookieStore = await cookies();
  cookieStore.set(dashboardRangeCookieName(profile.id), `${from},${to}`, {
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 365,
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  });

  redirect(`/?period=custom&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
}
