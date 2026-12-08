import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { peso, dateTimeFmt } from '@/lib/format';
import PrintButton from './PrintButton';

export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();

  const { data: p, error: paymentError } = await supabase
    .from('payments')
    .select('*, profiles(full_name), job_orders(id, jo_number, total_amount, balance, customers(name, customer_no))')
    .eq('id', id)
    .maybeSingle();
  if (paymentError) throw new Error(`Could not load receipt: ${paymentError.message}`);
  if (!p) notFound();

  const jo: any = p.job_orders;
  const staff: any = p.profiles;

  return (
    <>
      <div className="row noprint">
        <Link href={`/job-orders/${jo?.id}`}>← Back to {jo?.jo_number}</Link>
        <PrintButton />
      </div>
      <div className="receipt">
        <header className="receipt-header">
          <div className="receipt-logo">
            <Image src="/ej-grphx-logo.jpg" alt="EJ GRPHX logo" width={106} height={142} priority />
          </div>
          <h1>{process.env.NEXT_PUBLIC_BUSINESS_NAME || 'EJ GRPHX Digital Printing Services'}</h1>
          {process.env.NEXT_PUBLIC_BUSINESS_CONTACT && <p>{process.env.NEXT_PUBLIC_BUSINESS_CONTACT}</p>}
          <div className="receipt-title">
            <strong>OFFICIAL PAYMENT RECEIPT</strong>
            <span>Receipt no. {p.receipt_no}</span>
          </div>
        </header>

        <section className="receipt-customer" aria-label="Receipt details">
          <div><span>DATE</span><strong>{dateTimeFmt(p.paid_at)}</strong></div>
          <div><span>RECEIVED FROM</span><strong>{jo?.customers?.name || '—'}</strong></div>
          <div><span>JOB ORDER</span><strong>{jo?.jo_number || '—'}</strong></div>
        </section>

        <section className="receipt-amount" aria-label="Amount received">
          <span>AMOUNT RECEIVED</span>
          <strong>{peso(p.amount)}</strong>
        </section>

        <dl className="receipt-breakdown">
          <dt>Payment method</dt><dd>{p.method}</dd>
          {p.reference && (<><dt>Reference</dt><dd>{p.reference}</dd></>)}
          <dt>Order total</dt><dd>{peso(jo?.total_amount)}</dd>
          <dt>Balance remaining</dt><dd>{peso(jo?.balance)}</dd>
        </dl>
        <div className="receipt-signatures">
          <div>
            <span className="receipt-signature-line" aria-hidden="true" />
            <strong>{staff?.full_name || 'Staff'}</strong>
            <small>Received by</small>
          </div>
          <div>
            <span className="receipt-signature-line" aria-hidden="true" />
            <strong>{jo?.customers?.name || ' '}</strong>
            <small>Customer signature</small>
          </div>
        </div>
        <p className="receipt-thanks">Thank you for your business!</p>
      </div>
    </>
  );
}
