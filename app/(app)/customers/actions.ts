'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { fail } from '@/lib/format';

const text = (fd: FormData, k: string) => {
  const v = String(fd.get(k) ?? '').trim();
  return v === '' ? null : v;
};

export async function saveCustomer(fd: FormData) {
  const profile = await getProfile();
  if (profile.role === 'production') redirect('/customers');
  const supabase = await createClient();
  const id = text(fd, 'id');
  const back = id ? `/customers/${id}/edit` : '/customers/new';
  const categoryChoice = text(fd, 'category') ?? 'Walk-in Customer';
  const category = categoryChoice === 'Manual' ? text(fd, 'custom_category') : categoryChoice;
  if (!category) fail(back, 'Enter a custom customer category.');

  const row = {
    name: text(fd, 'name'),
    organization: text(fd, 'organization'),
    contact_number: text(fd, 'contact_number'),
    email: text(fd, 'email'),
    facebook_account: text(fd, 'facebook_account'),
    address: text(fd, 'address'),
    category,
    notes: text(fd, 'notes'),
  };
  if (!row.name) fail(back, 'Customer name is required.');

  if (id) {
    const { error } = await supabase.from('customers').update(row).eq('id', id);
    if (error) fail(back, error.message);
    revalidatePath('/customers');
    redirect(`/customers/${id}`);
  }

  const { data, error } = await supabase.from('customers').insert(row).select('id').single();
  if (error || !data) fail(back, error?.message || 'Could not save the customer.');
  revalidatePath('/customers');
  redirect(`/customers/${data!.id}`);
}
