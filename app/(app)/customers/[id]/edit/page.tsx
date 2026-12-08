import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import CustomerForm from '../../CustomerForm';

export default async function EditCustomer({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const [profile, supabase] = await Promise.all([getProfile(), createClient()]);
  if (profile.role === 'production') redirect(`/customers/${id}`);
  const { data: customer, error: customerError } = await supabase.from('customers').select('*').eq('id', id).maybeSingle();
  if (customerError) throw new Error(`Could not load customer: ${customerError.message}`);
  if (!customer) notFound();
  return (
    <>
      <h1>Edit Customer</h1>
      <CustomerForm customer={customer} error={error} />
    </>
  );
}
