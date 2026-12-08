import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile, PRODUCTION_ROLES, MANAGER_ROLES } from '@/lib/auth';
import { peso, dateFmt, dateTimeFmt, WORK_STAGES, PRODUCTION_STATUSES, displayStaffAssignment, isDelayed, todayPH, SELL_ROLES, nextProductionStage, canApproveProductionStage, productionStageApproverLabel } from '@/lib/format';
import { moveStageForm, setProductionStatus, recordDelivery } from '../actions';
import SubmitButton from '@/app/SubmitButton';
import WorkLogForm from './WorkLogForm';
import { formatItemDescription } from '@/lib/item-breakdown';

export default async function ProductionJob({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string; workSaved?: string }>;
}) {
  const { id } = await params;
  const { error, ok, workSaved } = await searchParams;
  const [profile, supabase] = await Promise.all([getProfile(), createClient()]);
  const canWork = PRODUCTION_ROLES.includes(profile.role);
  const canRecordDelivery = MANAGER_ROLES.includes(profile.role);
  const canManage = MANAGER_ROLES.includes(profile.role);

  const { data: jo, error: joError } = await supabase
    .from('job_orders')
    .select('id, jo_number, deadline, status, stage, total_amount, production_notes, assigned_staff, customers(name), job_order_items(id, product_category, description, quantity)')
    .eq('id', id)
    .maybeSingle();
  if (joError) throw new Error(`Could not load production Job Order: ${joError.message}`);
  if (!jo) notFound();
  const [logsRes, costRes, deliveryRes, attachmentsRes] = await Promise.all([
    supabase.from('production_logs').select('stage, worked_by, completed_qty, rejected_qty, minutes, notes, created_at, profiles(full_name)').eq('job_order_id', id).order('created_at', { ascending: false }),
    canManage
      ? supabase.from('production_costs').select('*').eq('job_order_id', id).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    canRecordDelivery
      ? supabase.from('job_order_deliveries')
        .select('id, delivery_date, note, created_at, profiles(full_name), job_order_delivery_items(job_order_item_id, quantity, job_order_items(product_category, description))')
        .eq('job_order_id', id)
        .order('delivery_date', { ascending: false })
      : Promise.resolve({ data: [], error: null }),
    supabase.from('record_attachments')
      .select('id, file_name, mime_type, size_bytes, created_at, profiles(full_name)')
      .eq('job_order_id', id)
      .order('created_at', { ascending: false }),
  ]);
  if (logsRes.error) throw new Error(`Could not load production work history: ${logsRes.error.message}`);
  if (costRes.error) throw new Error(`Could not load production costs: ${costRes.error.message}`);
  if (deliveryRes.error) throw new Error(`Could not load delivery history: ${deliveryRes.error.message}`);
  if (attachmentsRes.error) throw new Error(`Could not load design files: ${attachmentsRes.error.message}`);
  const logs = logsRes.data;
  const cost: any = costRes.data;
  const deliveries = deliveryRes.data || [];

  const items = (jo.job_order_items || []) as any[];
  const qty = items.reduce((t, i) => t + i.quantity, 0);
  const deliveredByItem = new Map<string, number>();
  deliveries.forEach((delivery: any) => delivery.job_order_delivery_items?.forEach((line: any) => {
    deliveredByItem.set(line.job_order_item_id, (deliveredByItem.get(line.job_order_item_id) || 0) + Number(line.quantity));
  }));
  const totalDelivered = [...deliveredByItem.values()].reduce((total, value) => total + value, 0);
  const remainingItems = items.map((item) => ({
    ...item,
    delivered: deliveredByItem.get(item.id) || 0,
    remaining: item.quantity - (deliveredByItem.get(item.id) || 0),
  })).filter((item) => item.remaining > 0);
  const staff = Object.entries((jo.assigned_staff || {}) as Record<string, string>)
    .filter(([, name]) => name.trim());

  const summary = WORK_STAGES.map((stage) => {
    const rows = (logs || []).filter((l) => l.stage === stage);
    return {
      stage,
      completed: rows.reduce((t, l) => t + l.completed_qty, 0),
      rejected: rows.reduce((t, l) => t + l.rejected_qty, 0),
      minutes: rows.reduce((t, l) => t + l.minutes, 0),
    };
  }).filter((s) => s.completed || s.rejected || s.minutes);
  const totalRejected = summary.reduce((t, s) => t + s.rejected, 0);
  const totalMinutes = summary.reduce((t, s) => t + s.minutes, 0);

  const manualCost = Number(cost?.total_cost || 0);
  const materialsCostStatus = cost?.materials_cost_status || 'legacy';
  const materialsCost = cost?.materials_cost == null ? null : Number(cost.materials_cost);
  const incompleteMaterialProducts = (cost?.materials_cost_missing_products || []) as string[];
  const materialCostDetails = (cost?.materials_cost_details || []) as {
    product_category: string;
    material_name: string;
    quantity: number;
    unit: string;
    unit_cost: number;
    total_cost: number;
  }[];
  const totalCost = manualCost + (materialsCostStatus === 'complete' ? Number(materialsCost || 0) : 0);
  const costingIncomplete = materialsCostStatus === 'missing_recipe';
  const delayed = isDelayed(jo.deadline, jo.status, jo.stage);
  const closed = jo.status === 'Completed' || jo.status === 'Cancelled';
  const nextStage = nextProductionStage(jo.stage);
  const canApproveStage = canApproveProductionStage(profile.role, jo.stage);
  const downpaymentPending = jo.stage === 'Pending' && ['Pending', 'Awaiting Downpayment'].includes(jo.status);
  const requiresWorkEntry = WORK_STAGES.includes(jo.stage);
  const hasApproverWorkEntry = (logs || []).some((log: any) =>
    log.stage === jo.stage
    && log.worked_by === profile.id
    && (Number(log.completed_qty) > 0 || Number(log.rejected_qty) > 0 || Number(log.minutes) > 0));
  const workEntryMissing = requiresWorkEntry && !hasApproverWorkEntry;

  return (
    <>
      <div className="row">
        <h1 className="grow">{jo.jo_number}</h1>
        {delayed && <span className="badge Cancelled">Delayed</span>}
        <span className="badge">{jo.stage}</span>
        <span className="badge">{jo.status}</span>
        <Link className="btn secondary" href="/production">Board</Link>
        <Link className="btn secondary" href={`/job-orders/${id}`}>Job Order</Link>
      </div>
      {error && <div className="error">{error}</div>}
      {ok && <div className="note" role="status">{ok}</div>}
      {workSaved && <div className="note" role="status">Work entry saved.</div>}

      <div className="production-overview-grid">
      <div className="card production-overview-details">
        <dl className="job-order-summary production-summary">
          <div className="job-order-field">
            <dt>Customer</dt>
            <dd>{(jo.customers as any)?.name || '—'}</dd>
          </div>
          <div className="job-order-field">
            <dt>Production quantity</dt>
            <dd>
              <strong>{qty} pcs</strong>
              <span className="job-order-detail-secondary">
                {items.length ? items.map((i) => `${i.quantity} ${i.product_category}`).join(', ') : 'No items'}
              </span>
            </dd>
          </div>
          {canRecordDelivery && (
            <div className="job-order-field">
              <dt>Delivery progress</dt>
              <dd className="production-delivery">
                <strong>{totalDelivered} / {qty} pcs</strong>
                <progress
                  aria-label="Delivery progress"
                  max={qty || 1}
                  value={Math.max(0, Math.min(totalDelivered, qty))}
                />
              </dd>
            </div>
          )}
          <div className="job-order-field">
            <dt>Deadline</dt>
            <dd>{dateFmt(jo.deadline)}</dd>
          </div>
          <div className="job-order-field job-order-field-wide">
            <dt>Assigned staff</dt>
            <dd className="job-order-staff">
              {staff.length
                ? staff.map(([department, name]) => (
                  <span className="job-order-staff-chip" key={department}><b>{department}</b>{displayStaffAssignment(name)}</span>
                ))
                : <span className="muted">No staff assigned</span>}
            </dd>
          </div>
          <div className="job-order-field job-order-field-wide">
            <dt>Production notes</dt>
            <dd className="job-order-notes">{jo.production_notes || '—'}</dd>
          </div>
          <div className="job-order-field job-order-field-wide">
            <dt>Rejected / production time</dt>
            <dd>{totalRejected} rejected · {totalMinutes} min logged</dd>
          </div>
        </dl>
      </div>
      <div className="card production-design-preview">
        <h2>Uploaded designs</h2>
        {attachmentsRes.data?.length ? (
          <div className="production-design-list">
            {attachmentsRes.data.map((file: any) => {
              const uploader = Array.isArray(file.profiles) ? file.profiles[0] : file.profiles;
              const isImage = file.mime_type?.startsWith('image/');
              return (
                <div className="production-design-file" key={file.id}>
                  {isImage ? (
                    <a className="production-design-image-link" href={`/attachments/${file.id}`} target="_blank" rel="noopener noreferrer">
                      <Image className="production-design-image" src={`/attachments/${file.id}?inline=1`} alt={`Design for ${jo.jo_number}: ${file.file_name}`} width={1200} height={900} unoptimized />
                    </a>
                  ) : (
                    <p className="muted production-design-unavailable">Preview unavailable for this file type.</p>
                  )}
                  <p className="production-design-caption">
                    <Link href={`/attachments/${file.id}`} target="_blank" rel="noopener noreferrer">{file.file_name}</Link>
                    <span className="muted">{(Number(file.size_bytes) / 1024 / 1024).toFixed(2)} MB{uploader?.full_name ? ` · ${uploader.full_name}` : ''}</span>
                  </p>
                </div>
              );
            })}
          </div>
        ) : <p className="muted">No design uploaded yet.</p>}
      </div>
      </div>

      {canWork && <div className="card" id="work-entries">
        <h2>Work entries</h2>
        <p className="muted">Before approving a work stage, add a completed/rejected quantity or minutes for that stage using your account.</p>
        <WorkLogForm
          id={id}
          stages={WORK_STAGES}
          defaultStage={WORK_STAGES.includes(jo.stage) ? jo.stage : 'Design'}
        />

        {summary.length > 0 && (
          <table>
            <thead><tr><th>Stage</th><th className="num">Completed</th><th className="num">Rejected</th><th className="num">Minutes</th></tr></thead>
            <tbody>
              {summary.map((s) => (
                <tr key={s.stage}><td>{s.stage}</td><td className="num">{s.completed}</td><td className="num">{s.rejected}</td><td className="num">{s.minutes}</td></tr>
              ))}
            </tbody>
          </table>
        )}

        <table style={{ marginTop: 14 }}>
          <thead><tr><th>When</th><th>Stage</th><th>By</th><th className="num">Done</th><th className="num">Rejected</th><th className="num">Min</th><th>Notes</th></tr></thead>
          <tbody>
            {(logs || []).map((l: any, i) => (
              <tr key={i}>
                <td>{dateTimeFmt(l.created_at)}</td><td>{l.stage}</td><td>{l.profiles?.full_name || '—'}</td>
                <td className="num">{l.completed_qty}</td><td className="num">{l.rejected_qty}</td><td className="num">{l.minutes}</td><td>{l.notes || ''}</td>
              </tr>
            ))}
            {!logs?.length && <tr><td colSpan={7} className="muted">No work entries yet.</td></tr>}
          </tbody>
        </table>
        <p className="muted">Entries are permanent. Record a correction if needed.</p>
      </div>}

      <div className="card">
        <h2>Stage approval</h2>
        <p className="muted">
          Only {productionStageApproverLabel(jo.stage)} can approve this stage. Approval advances the job one stage only.
        </p>
        {closed ? (
          <p className="note" role="status">This job order is {jo.status.toLowerCase()}. Stage and status updates are disabled.</p>
        ) : nextStage && canApproveStage ? (
          <>
            <form action={moveStageForm} className="production-control">
              <input type="hidden" name="id" value={id} />
              <input type="hidden" name="stage" value={nextStage} />
              <SubmitButton disabled={downpaymentPending || workEntryMissing} pendingText="Approving…">
                Approve &amp; advance to {nextStage}
              </SubmitButton>
            </form>
            {downpaymentPending && <p className="note">Confirm the downpayment on the Job Order before approving Pending.</p>}
            {workEntryMissing && <p className="note">Add a work entry for {jo.stage} using your account before approving this stage.</p>}
          </>
        ) : nextStage ? (
          <p className="note" role="status">Waiting for {productionStageApproverLabel(jo.stage)} approval.</p>
        ) : (
          <p className="note" role="status">Admin or manager records the delivery or release from this Job Order.</p>
        )}
      </div>

      {canWork && (
        <div className="card">
          <h2>Production status</h2>
          {closed ? (
            <p className="note" role="status">This job order is {jo.status.toLowerCase()}. Status updates are disabled.</p>
          ) : (
            <form action={setProductionStatus} className="production-control">
              <input type="hidden" name="id" value={id} />
              <div>
                <label htmlFor="production-status">Status</label>
                <select id="production-status" name="status" defaultValue={PRODUCTION_STATUSES.includes(jo.status) ? jo.status : 'In Production'}>
                  {PRODUCTION_STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              <SubmitButton className="btn secondary" pendingText="Updating…">Update status</SubmitButton>
            </form>
          )}
        </div>
      )}

      {canRecordDelivery && ['Ready for Pickup', 'Partially Delivered'].includes(jo.status) && remainingItems.length > 0 && (
        <div className="card">
          <h2>Record packing / delivery</h2>
          <form action={recordDelivery}>
            <input type="hidden" name="id" value={id} />
            <div className="form-grid">
              <div><label>Delivery date</label><input name="delivery_date" type="date" defaultValue={todayPH()} max={todayPH()} required /></div>
              <div><label>Release note</label><input name="delivery_note" maxLength={500} placeholder="Courier, pickup, partial release…" /></div>
            </div>
            <table>
              <thead><tr><th>Product</th><th className="num">Ordered</th><th className="num">Delivered</th><th className="num">Remaining</th><th className="num">Deliver now</th></tr></thead>
              <tbody>
                {remainingItems.map((item) => (
                  <tr key={item.id}>
                    <td style={{ whiteSpace: 'pre-line' }}>{item.product_category}{item.description ? ` · ${formatItemDescription(item.description)}` : ''}<input type="hidden" name="item_id" value={item.id} /></td>
                    <td className="num">{item.quantity}</td>
                    <td className="num">{item.delivered}</td>
                    <td className="num">{item.remaining}</td>
                    <td className="num"><input name={`delivery_${item.id}`} type="number" min="0" max={item.remaining} step="1" defaultValue="0" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p><SubmitButton pendingText="Saving delivery…">Save delivery</SubmitButton></p>
          </form>
        </div>
      )}

      {canRecordDelivery && (
        <div className="card">
          <h2>Delivery history</h2>
          <table>
            <thead><tr><th>Date</th><th>Released by</th><th>Items released</th><th>Note</th></tr></thead>
            <tbody>
              {deliveries.map((delivery: any) => (
                <tr key={delivery.id}>
                  <td>{dateFmt(delivery.delivery_date)}</td>
                  <td>{delivery.profiles?.full_name || '—'}</td>
                  <td>{(delivery.job_order_delivery_items || []).map((line: any) =>
                    `${line.quantity} × ${line.job_order_items?.product_category || 'item'}${line.job_order_items?.description ? ` (${formatItemDescription(line.job_order_items.description)})` : ''}`,
                  ).join(', ')}</td>
                  <td>{delivery.note || '—'}</td>
                </tr>
              ))}
              {!deliveries.length && <tr><td colSpan={4} className="muted">No deliveries recorded.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {canManage && (
        <div className="card">
          <h2>Production costing</h2>
          <p className="muted">
            Material cost is calculated from the product recipes and material prices saved in Settings when a new Job Order is created.
            Existing Job Orders keep their saved cost snapshot.
          </p>
          <table>
            <tbody>
              <tr>
                <th>Automatic material cost</th>
                <td className="num">
                  {materialsCostStatus === 'complete'
                    ? peso(Number(materialsCost || 0))
                    : costingIncomplete ? 'Incomplete' : 'Not captured'}
                </td>
              </tr>
              <tr><th>Additional production costs</th><td className="num">{peso(manualCost)}</td></tr>
              <tr>
                <th>Total production cost</th>
                <td className="num">{costingIncomplete ? 'Incomplete' : peso(totalCost)}</td>
              </tr>
              <tr><th>Job order total amount</th><td className="num">{peso(jo.total_amount)}</td></tr>
              <tr>
                <th>Estimated profit</th>
                <td className="num"><b>{costingIncomplete ? 'Incomplete costing' : peso(Number(jo.total_amount) - totalCost)}</b></td>
              </tr>
            </tbody>
          </table>
          {costingIncomplete && (
            <p className="note">
              Add recipes in Settings for: {incompleteMaterialProducts.join(', ') || 'one or more products'}.
              This order’s automatic material cost will remain incomplete; recipe changes affect new orders only.
            </p>
          )}
          {materialsCostStatus === 'legacy' && (
            <p className="muted">This order has no automatic material snapshot. Additional production costs can still be recorded above.</p>
          )}
          {materialCostDetails.length > 0 && (
            <table style={{ marginTop: 14 }}>
              <thead><tr><th>Product</th><th>Material</th><th className="num">Used</th><th className="num">Unit cost</th><th className="num">Cost</th></tr></thead>
              <tbody>
                {materialCostDetails.map((detail, index) => (
                  <tr key={`${detail.product_category}-${detail.material_name}-${index}`}>
                    <td>{detail.product_category}</td>
                    <td>{detail.material_name}</td>
                    <td className="num">{detail.quantity} {detail.unit}</td>
                    <td className="num">{peso(detail.unit_cost)} / {detail.unit}</td>
                    <td className="num">{peso(detail.total_cost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!cost && <p className="muted">No additional production costs recorded yet.</p>}
        </div>
      )}
    </>
  );
}
