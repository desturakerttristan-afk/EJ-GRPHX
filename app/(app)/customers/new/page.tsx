import CustomerForm from '../CustomerForm';
import { getProfile } from '@/lib/auth';
import { redirect } from 'next/navigation';

export default async function NewCustomer({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const profile = await getProfile();
  if (profile.role === 'production') redirect('/customers');
  const { error } = await searchParams;
  return (
    <>
      <h1>Add Customer</h1>
      <CustomerForm error={error} />
    </>
  );
}
