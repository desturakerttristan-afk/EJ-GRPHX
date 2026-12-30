import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dateFmt, dateTimeFmt, peso } from '@/lib/format';
import { formatItemDescription } from '@/lib/item-breakdown';
import PrintButton from './PrintButton';

function InvoiceCopy({
  copyLabel,
  payment,
  order,
  customer,
  staff,
  branch,
  businessName,
  items,
  rowCount,
}: any) {
  return (
    <section className="invoice-copy">
      <header className="invoice-header">
        <div className="invoice-business">
          <h1>{businessName}</h1>
          {branch?.address && <p>{branch.address}</p>}
          {branch?.contact && <p>Phone: {branch.contact}</p>}
          <p className="invoice-business-caption">CUSTOM PRINTING SERVICES</p>
        </div>
        <img className="invoice-logo" src={branch?.receipt_logo_url || '/ej-grphx-logo.jpg'} alt={`${businessName} logo`} />
      </header>

      <div className="invoice-title-row">
        <strong>SERVICE INVOICE</strong>
        <dl>
          <dt>Service invoice #:</dt><dd>{payment.receipt_no}</dd>
          <dt>Date:</dt><dd>{dateFmt(payment.paid_at)}</dd>
        </dl>
      </div>

      <div className="invoice-customer-grid">
        <section>
          <h2>Bill to:</h2>
          <dl>
            <dt>Customer name:</dt><dd>{customer?.name || '—'}</dd>
            {order.organization_name && <><dt>Team / organization:</dt><dd>{order.organization_name}</dd></>}
            <dt>Address:</dt><dd>{customer?.address || '—'}</dd>
            <dt>Contact no.:</dt><dd>{customer?.contact_number || '—'}</dd>
          </dl>
        </section>
        <section className="invoice-order-ref">
          <h2>Service / order details</h2>
          <dl>
            <dt>Job order:</dt><dd>{order.jo_number}</dd>
            <dt>Order date:</dt><dd>{dateFmt(order.order_date)}</dd>
            <dt>Target date:</dt><dd>{order.deadline ? dateFmt(order.deadline) : '—'}</dd>
          </dl>
        </section>
      </div>

      <table className="service-invoice-items">
        <thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead>
        <tbody>
          {Array.from({ length: rowCount }, (_, index) => {
            const item = items[index];
            return (
              <tr key={item?.id || `empty-${index}`}>
                <td>{item ? index + 1 : ''}</td>
                <td>{item ? <><strong>{item.product_category}</strong>{item.description && <small>{formatItemDescription(item.description)}</small>}</> : ''}</td>
                <td>{item?.quantity ?? ''}</td>
                <td>{item ? peso(item.unit_price) : ''}</td>
                <td>{item ? peso(item.line_total) : ''}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr><th colSpan={3}></th><th>Subtotal</th><td>{peso(order.subtotal)}</td></tr>
          <tr><th colSpan={3}></th><th>Discount</th><td>{peso(order.discount)}</td></tr>
          <tr className="invoice-total"><th colSpan={3}></th><th>Total amount</th><td>{peso(order.total_amount)}</td></tr>
        </tfoot>
      </table>

      <section className="invoice-payment">
        <h2>Payment details</h2>
        <div><strong>Amount paid:</strong><span>{peso(payment.amount)}</span></div>
        <div><strong>Balance due:</strong><span>{peso(order.balance)}</span></div>
        <div><strong>Payment method:</strong><span>{payment.method}{payment.reference ? ` · Ref: ${payment.reference}` : ''}</span></div>
        <div><strong>Payment status:</strong><span>{order.payment_status}</span></div>
      </section>

      <p className="invoice-notice">This document is a temporary record of a confirmed service order only. It is not an official or BIR-registered service invoice.</p>

      <footer className="invoice-footer">
        <div><strong>{staff?.full_name || ' '}</strong><span>Received by</span></div>
        <div><strong>{customer?.name || ' '}</strong><span>Customer signature</span></div>
        <em>Thank you for your business!</em>
        <small>{copyLabel}</small>
      </footer>
    </section>
  );
}

export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: payment, error: paymentError } = await supabase.from('payments')
    .select('*, profiles(full_name), job_orders(id, jo_number, order_date, deadline, subtotal, discount, total_amount, balance, payment_status, organization_name, branch_id, branches(name, address, contact, business_name, receipt_heading, receipt_logo_url), customers(name, customer_no, address, contact_number, organization))')
    .eq('id', id)
    .maybeSingle();
  if (paymentError) throw new Error(`Could not load receipt: ${paymentError.message}`);
  if (!payment) notFound();
  const { data: items, error: itemsError } = await supabase.from('job_order_items')
    .select('id, product_category, description, quantity, unit_price, line_total')
    .eq('job_order_id', payment.job_order_id)
    .order('product_category');
  if (itemsError) throw new Error(`Could not load invoice items: ${itemsError.message}`);

  const order: any = payment.job_orders;
  const customer: any = order?.customers;
  const branch: any = Array.isArray(order?.branches) ? order.branches[0] : order?.branches;
  const staff: any = payment.profiles;
  const businessName = branch?.business_name || process.env.NEXT_PUBLIC_BUSINESS_NAME || 'EJ GRPHX Digital Printing Services';
  const invoiceItems = items || [];
  const rowCount = Math.max(6, invoiceItems.length);

  return (
    <div className="receipt-print-page">
      <div className="row noprint receipt-toolbar">
        <Link href={`/job-orders/${order?.id}`}>← Back to {order?.jo_number}</Link>
        <PrintButton />
      </div>
      <main className="service-invoice-sheet">
        <InvoiceCopy copyLabel="OFFICE COPY" payment={payment} order={order} customer={customer} staff={staff} branch={branch} businessName={businessName} items={invoiceItems} rowCount={rowCount} />
        <div className="invoice-cutline"><span>✂</span></div>
        <InvoiceCopy copyLabel="CUSTOMER COPY" payment={payment} order={order} customer={customer} staff={staff} branch={branch} businessName={businessName} items={invoiceItems} rowCount={rowCount} />
      </main>
    </div>
  );
}
