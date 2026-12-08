import { redirect } from 'next/navigation';

export default async function LegacyStaffEditRoute({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/staff/${id}/edit`);
}
