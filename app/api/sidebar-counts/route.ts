import { NextResponse } from 'next/server';
import { getStaffContext } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export async function GET() {
  const { profile } = await getStaffContext();
  if (!profile) return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });

  const supabase = await createClient();
  const { data, error } = await supabase.rpc('sidebar_counts').abortSignal(AbortSignal.timeout(5_000));
  if (error) {
    console.error('Could not load sidebar counts:', error);
    return NextResponse.json({ error: 'Could not load sidebar counts.' }, { status: 500 });
  }

  return NextResponse.json(data, { headers: { 'Cache-Control': 'private, no-store, max-age=0' } });
}
