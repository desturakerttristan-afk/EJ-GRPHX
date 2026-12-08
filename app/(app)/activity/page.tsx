import Link from 'next/link';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { dateTimeFmt, peso } from '@/lib/format';

const TABLE_FILTERS = [
  { value: 'all', label: 'All activity' },
  { value: 'job_orders', label: 'Job orders' },
  { value: 'deliveries', label: 'Deliveries' },
  { value: 'payments', label: 'Payments' },
  { value: 'expenses', label: 'Expenses' },
  { value: 'other_cash_in', label: 'Other cash in' },
  { value: 'inventory_items', label: 'Stock items' },
  { value: 'inventory_moves', label: 'Stock movements' },
  { value: 'customers', label: 'Customers' },
  { value: 'production_logs', label: 'Production updates' },
  { value: 'production_costs', label: 'Production costs' },
] as const;

type ActivityRow = {
  id: string;
  user_id: string | null;
  action: string;
  table_name: string;
  record_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
};

type ChangeEntry = { label: string; value: string };
type ActivityEvent = { row: ActivityRow; combinedBalance?: ChangeEntry };

const TABLE_LABELS: Record<string, string> = {
  job_orders: 'Job order',
  payments: 'Payment',
  expenses: 'Expense',
  other_cash_in: 'Other cash received',
  inventory_items: 'Stock item',
  inventory_moves: 'Stock movement',
  customers: 'Customer',
  production_logs: 'Production update',
  production_costs: 'Production cost',
  job_order_deliveries: 'Delivery',
  job_order_delivery_items: 'Delivered item',
  record_attachments: 'Attachment',
};

const FIELD_LABELS: Record<string, string> = {
  active: 'Availability',
  amount: 'Amount',
  amount_paid: 'Paid so far',
  category: 'Category',
  completed_qty: 'Units completed',
  contact_number: 'Contact number',
  deadline: 'Deadline',
  delivery_date: 'Delivery date',
  description: 'Details',
  discount: 'Discount',
  expense_date: 'Expense date',
  fabric: 'Fabric cost',
  file_name: 'File name',
  ink: 'Ink cost',
  job_order_id: 'Job order',
  kind: 'Movement',
  method: 'Payment method',
  minutes: 'Minutes worked',
  name: 'Name',
  note: 'Note',
  notes: 'Notes',
  organization: 'Organization',
  paid_at: 'Payment date',
  payment_status: 'Payment status',
  payee: 'Payee',
  qty_change: 'Quantity changed',
  quantity: 'Quantity',
  reason: 'Reason',
  receipt_no: 'Receipt',
  reference: 'Reference',
  rejected_qty: 'Units rejected',
  reorder_level: 'Low-stock alert',
  source: 'Source',
  stage: 'Production stage',
  status: 'Status',
  stock_qty: 'Stock on hand',
  total_amount: 'Order total',
  total_cost: 'Additional production costs',
  materials_cost: 'Automatic material cost',
  unit: 'Unit',
  unit_cost: 'Unit cost',
};

const SUMMARY_FIELDS: Record<string, string[]> = {
  job_orders: ['status', 'stage', 'payment_status', 'total_amount', 'balance', 'deadline'],
  payments: ['amount', 'method', 'reference', 'remarks'],
  expenses: ['category', 'amount', 'status', 'description', 'payee', 'method'],
  other_cash_in: ['source', 'amount', 'method', 'description'],
  inventory_items: ['name', 'category', 'stock_qty', 'unit', 'reorder_level', 'active'],
  inventory_moves: ['kind', 'qty_change', 'reason', 'job_order_id'],
  customers: ['name', 'organization', 'contact_number', 'category'],
  production_logs: ['stage', 'completed_qty', 'rejected_qty', 'minutes', 'notes'],
  production_costs: ['total_cost', 'materials_cost', 'materials_cost_status', 'fabric', 'ink'],
  job_order_deliveries: ['delivery_date', 'note'],
  job_order_delivery_items: ['quantity'],
  record_attachments: ['file_name', 'mime_type'],
};

const HIDDEN_FIELDS = new Set([
  'id', 'branch_id', 'customer_id', 'item_id', 'user_id', 'created_at', 'updated_at',
  'created_by', 'updated_by', 'submitted_by', 'approved_by', 'transacted_by',
]);
const MONEY_FIELDS = new Set([
  'amount', 'amount_paid', 'balance', 'discount', 'fabric', 'ink', 'total_amount', 'total_cost', 'materials_cost', 'unit_cost',
]);
const QUANTITY_FIELDS = new Set([
  'completed_qty', 'qty_change', 'quantity', 'rejected_qty', 'reorder_level', 'stock_qty',
]);

function rowData(row: ActivityRow): Record<string, unknown> {
  return (row.action === 'DELETE' ? row.old_data : row.new_data) || row.old_data || {};
}

function tableLabel(tableName: string): string {
  return TABLE_LABELS[tableName] || tableName.replace(/_/g, ' ');
}

function fieldLabel(field: string): string {
  return FIELD_LABELS[field] || field.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function activityVerb(action: string, tableName: string): string {
  if (action === 'UPDATE') return 'Updated';
  if (action === 'DELETE') return 'Removed';
  if (tableName === 'payments') return 'Payment recorded';
  if (tableName === 'inventory_moves') return 'Stock recorded';
  if (tableName === 'production_logs') return 'Work recorded';
  return 'Added';
}

function changeEntries(row: ActivityRow, orderNumbers: Map<string, string>, itemNames: Map<string, string>, itemUnits: Map<string, string>): ChangeEntry[] {
  const data = rowData(row);
  const previous = row.old_data || {};
  const fields = row.action === 'UPDATE'
    ? Object.keys(data).filter((field) =>
        !HIDDEN_FIELDS.has(field) && JSON.stringify(previous[field]) !== JSON.stringify(data[field])
      )
    : (SUMMARY_FIELDS[row.table_name] || Object.keys(data))
        .filter((field) =>
          Object.prototype.hasOwnProperty.call(data, field)
          && !HIDDEN_FIELDS.has(field)
          && data[field] !== null
          && data[field] !== ''
        );

  return fields.map((field) => {
    const raw = data[field];
    if (field === 'job_order_id' && typeof raw === 'string') {
      return { label: fieldLabel(field), value: orderNumbers.get(raw) || 'Job order' };
    }
    if (field === 'item_id' && typeof raw === 'string') {
      return { label: 'Stock item', value: itemNames.get(raw) || 'Item' };
    }
    if (row.action === 'UPDATE') {
      const oldValue = previous[field];
      return { label: fieldLabel(field), value: `${formatValue(field, oldValue, data, itemUnits, row)} → ${formatValue(field, raw, data, itemUnits, row)}` };
    }
    return { label: fieldLabel(field), value: formatValue(field, raw, data, itemUnits, row) };
  });
}

function formatValue(field: string, value: unknown, data: Record<string, unknown>, itemUnits: Map<string, string>, row: ActivityRow): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Active' : 'Inactive';
  if (typeof value === 'number' && MONEY_FIELDS.has(field)) return peso(value);
  if (typeof value === 'number' && QUANTITY_FIELDS.has(field)) {
    const number = new Intl.NumberFormat('en-PH', { maximumFractionDigits: ['qty_change', 'stock_qty'].includes(field) ? 4 : 2 }).format(value);
    const sign = field === 'qty_change' && value > 0 ? '+' : '';
    const itemId = rowData(row).item_id;
    const unit = typeof data.unit === 'string'
      ? data.unit
      : typeof itemId === 'string' ? itemUnits.get(itemId) : undefined;
    return `${sign}${number}${unit ? ` ${unit}` : ''}`;
  }
  if (typeof value === 'object') return 'Details updated';
  const text = String(value);
  if (/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(text)) return 'Linked record';
  return text.length > 110 ? `${text.slice(0, 107)}…` : text;
}

function recordTitle(
  row: ActivityRow,
  orderNumbers: Map<string, string>,
  itemNames: Map<string, string>,
): string {
  const data = rowData(row);
  const titleField = ['jo_number', 'receipt_no', 'expense_no', 'customer_no', 'name', 'source', 'file_name'];
  for (const field of titleField) {
    if (typeof data[field] === 'string' && data[field]) return data[field] as string;
  }
  if (row.table_name === 'inventory_moves' && row.record_id) {
    return itemNames.get(row.record_id) || 'Stock movement';
  }
  const orderId = typeof data.job_order_id === 'string' ? data.job_order_id : null;
  if (orderId && orderNumbers.has(orderId)) return orderNumbers.get(orderId)!;
  return tableLabel(row.table_name);
}

function combineStockBalanceUpdates(
  rows: ActivityRow[],
  movementById: Map<string, any>,
  itemUnits: Map<string, string>,
  combine: boolean,
): ActivityEvent[] {
  if (!combine) return rows.map((row) => ({ row }));

  const stockUpdates = rows.filter((row) => row.table_name === 'inventory_items' && row.action === 'UPDATE');
  const pairedUpdateIds = new Set<string>();
  const balancesByMovementId = new Map<string, ChangeEntry>();

  rows.filter((row) => row.table_name === 'inventory_moves' && row.record_id).forEach((movementRow) => {
    const movement = movementById.get(movementRow.record_id);
    if (!movement) return;

    const itemId = String(movement.item_id);
    const quantityChange = Number(movement.qty_change);
    const matchingUpdate = stockUpdates.find((update) => {
      if (pairedUpdateIds.has(update.id) || update.record_id !== itemId || update.created_at !== movementRow.created_at) return false;
      const previous = update.old_data || {};
      const current = update.new_data || {};
      const changedFields = Object.keys(current).filter((field) =>
        !HIDDEN_FIELDS.has(field) && JSON.stringify(previous[field]) !== JSON.stringify(current[field])
      );
      const difference = Number(current.stock_qty) - Number(previous.stock_qty);
      return changedFields.length === 1
        && changedFields[0] === 'stock_qty'
        && Number.isFinite(difference)
        && Math.abs(difference - quantityChange) < 0.0001;
    });

    if (!matchingUpdate) return;
    pairedUpdateIds.add(matchingUpdate.id);
    const previous = matchingUpdate.old_data || {};
    const current = matchingUpdate.new_data || {};
    balancesByMovementId.set(movementRow.id, {
      label: 'Stock on hand',
      value: `${formatValue('stock_qty', previous.stock_qty, current, itemUnits, matchingUpdate)} → ${formatValue('stock_qty', current.stock_qty, current, itemUnits, matchingUpdate)}`,
    });
  });

  return rows
    .filter((row) => !pairedUpdateIds.has(row.id))
    .map((row) => ({ row, combinedBalance: balancesByMovementId.get(row.id) }));
}

export default async function Activity({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  const { t = 'all' } = await searchParams;
  const profile = await getProfile();
  if (profile.role !== 'owner') redirect('/');

  const selectedFilter = TABLE_FILTERS.find((filter) => filter.value === t) || TABLE_FILTERS[0];
  const supabase = await createClient();
  let query = supabase
    .from('activity_log')
    .select('id, user_id, action, table_name, record_id, old_data, new_data, created_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (selectedFilter.value === 'job_orders') {
    query = query.eq('table_name', 'job_orders');
  } else if (selectedFilter.value === 'deliveries') {
    query = query.in('table_name', ['job_order_deliveries', 'job_order_delivery_items']);
  } else if (selectedFilter.value !== 'all') {
    query = query.eq('table_name', selectedFilter.value);
  }

  const { data: rawRows, error: rowsError } = await query;
  if (rowsError) throw new Error(`Could not load activity log: ${rowsError.message}`);
  const rows = (rawRows || []) as ActivityRow[];
  const movementIds = [...new Set(rows
    .filter((row) => row.table_name === 'inventory_moves' && row.record_id)
    .map((row) => row.record_id as string))];
  const orderIds = [...new Set(rows.flatMap((row) => {
    const data = rowData(row);
    const id = row.table_name === 'job_orders'
      ? row.record_id || (typeof data.id === 'string' ? data.id : null)
      : typeof data.job_order_id === 'string' ? data.job_order_id : null;
    return id ? [id] : [];
  }))];

  const [peopleResult, movementsResult, ordersResult] = await Promise.all([
    supabase.from('profiles').select('id, full_name'),
    movementIds.length
      ? supabase.from('inventory_moves').select('id, item_id, qty_change, inventory_items(name, unit)').in('id', movementIds)
      : Promise.resolve({ data: [], error: null }),
    orderIds.length
      ? supabase.from('job_orders').select('id, jo_number').in('id', orderIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (peopleResult.error) throw new Error(`Could not load activity staff names: ${peopleResult.error.message}`);
  if (movementsResult.error) throw new Error(`Could not load stock movement details: ${movementsResult.error.message}`);
  if (ordersResult.error) throw new Error(`Could not load activity Job Order names: ${ordersResult.error.message}`);

  const people = new Map((peopleResult.data || []).map((person: any) => [person.id, person.full_name]));
  const orderNumbers = new Map((ordersResult.data || []).map((order: any) => [order.id, order.jo_number]));
  const itemNames = new Map<string, string>();
  const itemUnits = new Map<string, string>();
  const movementById = new Map<string, any>();
  (movementsResult.data || []).forEach((movement: any) => {
    const name = movement.inventory_items?.name;
    const unit = movement.inventory_items?.unit;
    movementById.set(movement.id, movement);
    if (name) itemNames.set(movement.id, name);
    if (unit) itemUnits.set(movement.item_id, unit);
  });
  const events = combineStockBalanceUpdates(rows, movementById, itemUnits, selectedFilter.value === 'all');
  const groupedCount = rows.length - events.length;

  return (
    <section className="activity-page">
      <header className="activity-heading">
        <div>
          <h1>Activity log</h1>
          <p className="muted">A clear history of changes made in your branch.</p>
        </div>
        <span className="activity-readonly">Read only</span>
      </header>

      <nav className="chips activity-filters" aria-label="Filter activity">
        {TABLE_FILTERS.map(({ value, label }) => (
          <Link
            key={value}
            className={selectedFilter.value === value ? 'on' : ''}
            href={`/activity?t=${value}`}
            prefetch={false}
            aria-current={selectedFilter.value === value ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>

      <section className="card activity-log-card" aria-labelledby="activity-log-title">
        <header className="activity-log-header">
          <div>
            <h2 id="activity-log-title">{selectedFilter.label}</h2>
            <p className="muted">
              {events.length} {events.length === 1 ? 'event' : 'events'} shown
              {groupedCount > 0 ? ` · ${groupedCount} stock balance updates combined` : ''} · newest first
            </p>
          </div>
          <span className="activity-log-limit">Latest 200 records</span>
        </header>

        <div className="activity-table-wrap">
          <table className="activity-table">
            <thead>
              <tr><th>When</th><th>Staff</th><th>Action</th><th>Record</th><th>Details</th></tr>
            </thead>
            <tbody>
              {events.map(({ row, combinedBalance }) => {
                const entries = changeEntries(row, orderNumbers, itemNames, itemUnits);
                if (combinedBalance) {
                  const quantityIndex = entries.findIndex((entry) => entry.label === 'Quantity changed');
                  entries.splice(quantityIndex < 0 ? entries.length : quantityIndex + 1, 0, combinedBalance);
                }
                const visibleEntries = entries.slice(0, 4);
                const moreEntries = entries.slice(4);
                const actionClass = row.action.toLowerCase();
                return (
                  <tr key={row.id}>
                    <td className="activity-time" data-label="When">{dateTimeFmt(row.created_at)}</td>
                    <td className="activity-staff" data-label="Staff">{row.user_id ? people.get(row.user_id) || 'Staff member' : 'System'}</td>
                    <td data-label="Action"><span className={`activity-action activity-action-${actionClass}`}>{activityVerb(row.action, row.table_name)}</span></td>
                    <td data-label="Record">
                      <strong className="activity-record-title">{recordTitle(row, orderNumbers, itemNames)}</strong>
                      <span className="activity-record-type">{tableLabel(row.table_name)}</span>
                    </td>
                    <td className="activity-details" data-label="Details">
                      {visibleEntries.length ? (
                        <>
                          <ul className="activity-change-list">
                            {visibleEntries.map((entry, index) => (
                              <li key={`${entry.label}-${index}`}><span>{entry.label}</span><strong>{entry.value}</strong></li>
                            ))}
                          </ul>
                          {moreEntries.length > 0 && (
                            <details className="activity-more">
                              <summary>Show {moreEntries.length} more</summary>
                              <ul className="activity-change-list">
                                {moreEntries.map((entry, index) => (
                                  <li key={`${entry.label}-${index}`}><span>{entry.label}</span><strong>{entry.value}</strong></li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </>
                      ) : <span className="muted">No field details</span>}
                    </td>
                  </tr>
                );
              })}
              {!rows.length && <tr><td className="activity-empty" colSpan={5}>No activity found for this filter.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
