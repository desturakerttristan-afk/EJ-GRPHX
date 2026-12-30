import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { dateFmt, peso, displayStaffAssignment } from '@/lib/format';
import { formatItemDescription } from '@/lib/item-breakdown';
import PrintJobOrderButton from './PrintJobOrderButton';

const PRODUCTION_DEPARTMENTS = ['Design', 'Printing', 'Heat Press', 'Cutting', 'Sewing', 'Quality Control', 'Packing', 'Delivery'];

export default async function PrintJobOrder({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: order, error: orderError }, { data: items, error: itemsError }] = await Promise.all([
    supabase.from('job_orders')
      .select('*, customers(name, organization, contact_number, email, facebook_account, address), profiles(full_name)')
      .eq('id', id)
      .maybeSingle(),
    supabase.from('job_order_items')
      .select('id, product_category, description, quantity, unit_price, line_total')
      .eq('job_order_id', id)
      .order('product_category'),
  ]);
  if (orderError) throw new Error(`Could not load Job Order: ${orderError.message}`);
  if (itemsError) throw new Error(`Could not load Job Order items: ${itemsError.message}`);
  if (!order) notFound();

  const customer = Array.isArray(order.customers) ? order.customers[0] : order.customers;
  const preparedBy = Array.isArray(order.profiles) ? order.profiles[0] : order.profiles;
  const assigned = (order.assigned_staff || {}) as Record<string, string>;
  const rows = items || [];
  const totalQty = rows.reduce((total, item) => total + Number(item.quantity || 0), 0);
  const printRows = Math.max(10, rows.length);

  return (
    <div className="job-order-print-page">
      <div className="job-order-print-toolbar noprint">
        <Link className="btn secondary" href={`/job-orders/${id}`}>Back to Job Order</Link>
        <PrintJobOrderButton />
      </div>
      <article className="job-order-print">
        <header className="jop-header">
          <div>
            <h1>EJ GRPHX DIGITAL PRINTING SERVICES</h1>
            <p>P2, Nagas, Liyang, Zamboanga del Norte</p>
            <p>Mobile No: 0935 118 5949</p>
            <p>Email: ejgrphx@gmail.com</p>
          </div>
          <Image src="/ej-grphx-logo.jpg" alt="EJ GRPHX" width={72} height={72} className="jop-logo" />
        </header>

        <div className="jop-title-row">
          <div><strong>JOB ORDER FORM</strong><span>CUSTOM SUBLIMATION PRINTING</span></div>
          <dl>
            <dt>JOB ORDER NO:</dt><dd>{order.jo_number}</dd>
            <dt>DATE RECEIVED:</dt><dd>{dateFmt(order.order_date)}</dd>
            <dt>TARGET DATE:</dt><dd>{dateFmt(order.deadline)}</dd>
          </dl>
        </div>

        <div className="jop-two-col">
          <section>
            <h2>CLIENT INFORMATION</h2>
            <dl className="jop-fields">
              <dt>Name / Company:</dt><dd>{customer?.name || '—'}</dd>
              <dt>Contact Person:</dt><dd>{customer?.name || '—'}</dd>
              <dt>Contact No.:</dt><dd>{customer?.contact_number || '—'}</dd>
              <dt>Facebook / Email:</dt><dd>{[customer?.facebook_account, customer?.email].filter(Boolean).join(' / ') || '—'}</dd>
              <dt>Address:</dt><dd>{customer?.address || '—'}</dd>
            </dl>
          </section>
          <section>
            <h2>ORDER DETAILS</h2>
            <dl className="jop-fields">
              <dt>Event / Purpose:</dt><dd>—</dd>
              <dt>Team Organization:</dt><dd>{order.organization_name || customer?.organization || '—'}</dd>
              <dt>Design Theme:</dt><dd>—</dd>
              <dt>Fabric Type:</dt><dd>{rows.map((item) => item.product_category).filter(Boolean).join(', ') || '—'}</dd>
              <dt>Special Instructions:</dt><dd>{order.production_notes || '—'}</dd>
            </dl>
          </section>
        </div>

        <table className="jop-items">
          <thead><tr><th>ITEM NO.</th><th>DESCRIPTION / ITEM</th><th>QTY</th><th>UNIT PRICE</th><th>AMOUNT</th></tr></thead>
          <tbody>
            {Array.from({ length: printRows }, (_, index) => {
              const item = rows[index];
              return (
                <tr key={item?.id || `blank-${index}`}>
                  <td>{index + 1}</td>
                  <td>{item ? <><b>{item.product_category}</b>{item.description && <span>{formatItemDescription(item.description)}</span>}</> : ''}</td>
                  <td>{item?.quantity ?? ''}</td>
                  <td>{item ? peso(item.unit_price) : ''}</td>
                  <td>{item ? peso(item.line_total) : ''}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><th colSpan={2}>TOTAL QTY</th><td>{totalQty}</td><th>SUB TOTAL</th><td>{peso(order.subtotal)}</td></tr>
            <tr><td colSpan={3}></td><th>DISCOUNT</th><td>{peso(order.discount)}</td></tr>
            <tr><td colSpan={3}></td><th>TOTAL AMOUNT</th><td>{peso(order.total_amount)}</td></tr>
            <tr><td colSpan={3}></td><th>AMOUNT PAID</th><td>{peso(order.amount_paid)}</td></tr>
            <tr><td colSpan={3}></td><th>BALANCE</th><td>{peso(order.balance)}</td></tr>
          </tfoot>
        </table>

        <div className="jop-two-col jop-lower-grid">
          <section>
            <h2>PAYMENT TERMS</h2>
            <p>□ Full Payment</p>
            <p>□ Down Payment Amount: <span className="jop-fill-line">{Number(order.amount_paid) > 0 ? peso(order.amount_paid) : ''}</span></p>
            <p>□ Balance on Delivery Amount: <span className="jop-fill-line">{Number(order.balance) > 0 ? peso(order.balance) : ''}</span></p>
            <p>□ Others: <span className="jop-fill-line"></span></p>
          </section>
          <section>
            <h2>ASSIGNED STAFF &amp; STATUS</h2>
            <div className="jop-assigned-grid">
              {PRODUCTION_DEPARTMENTS.map((department) => (
                <p key={department}>□ {department} <b>{assigned[department] ? `(${displayStaffAssignment(assigned[department])})` : ''}</b></p>
              ))}
            </div>
          </section>
        </div>

        <section className="jop-remarks">
          <h2>REMARKS / NOTES</h2>
          <div></div><div></div><div></div>
        </section>

        <div className="jop-signatures">
          <div>Prepared by:<strong>{preparedBy?.full_name || ''}</strong></div>
          <div>Client's Signature:<strong></strong><em>(Conforme)</em></div>
          <div>Received by:<strong></strong></div>
        </div>

        <section className="jop-notice">
          <h2>IMPORTANT NOTICE:</h2>
          <strong>NO PRODUCTION WITHOUT CUSTOMER DESIGN APPROVAL AND DOWNPAYMENT.</strong>
          <p>Once the customer approves the final design, subsequent changes or revisions may be subject to additional charges and may affect the scheduled release date.</p>
        </section>
        <footer className="jop-footer"><strong>THANK YOU FOR TRUSTING US!</strong><span>CUSTOM SPORTSWEAR AND APPAREL</span></footer>
      </article>
    </div>
  );
}
