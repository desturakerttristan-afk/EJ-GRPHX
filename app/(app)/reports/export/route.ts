import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { fetchAll, toCsv } from '@/lib/data';
import { isYmd, stockQty, todayPH, wholeQty } from '@/lib/format';

const PH = (iso: string) => (iso ? new Date(iso).toLocaleString('en-CA', { timeZone: 'Asia/Manila', hour12: false }).replace(',', '') : '');

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return new NextResponse('Sign in first.', { status: 401 });
  const { data: me } = await supabase.from('profiles').select('role, branch_id').eq('id', user.id).maybeSingle();
  if (!me || !['owner', 'manager'].includes(me.role)) return new NextResponse('Only admins and managers can export reports.', { status: 403 });

  const p = req.nextUrl.searchParams;
  const type = p.get('type') || '';
  const today = todayPH();
  const to = isYmd(p.get('to')) && p.get('to')! <= today ? p.get('to')! : today;
  const from = isYmd(p.get('from')) ? p.get('from')! : `${today.slice(0, 7)}-01`;
  const b = me.role === 'owner' ? me.branch_id : null;
  const startTs = `${from}T00:00:00+08:00`;
  const endTs = `${new Date(new Date(`${to}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10)}T00:00:00+08:00`;
  const br = (q: any, col = 'branch_id') => (b ? q.eq(col, b) : q);

  let csv = '';
  if (type === 'orders') {
    const rows = await fetchAll((x, y) => br(supabase.from('job_orders').select('jo_number, order_date, status, payment_status, deadline, subtotal, discount, total_amount, amount_paid, balance, customers(name)').gte('order_date', from).lte('order_date', to).order('order_date')).range(x, y));
    csv = toCsv(['Job Order', 'Order date', 'Customer', 'Status', 'Payment status', 'Deadline', 'Subtotal', 'Discount', 'Total', 'Paid', 'Balance'],
      rows.map((r: any) => [r.jo_number, r.order_date, r.customers?.name, r.status, r.payment_status, r.deadline, r.subtotal, r.discount, r.total_amount, r.amount_paid, r.balance]));
  } else if (type === 'payments') {
    const rows = await fetchAll((x, y) => br(supabase.from('payments').select('receipt_no, paid_at, amount, method, reference, remarks, job_orders(jo_number, customers(name))').gte('paid_at', startTs).lt('paid_at', endTs).order('paid_at')).range(x, y));
    csv = toCsv(['Receipt', 'Paid (PH time)', 'Job Order', 'Customer', 'Method', 'Amount', 'Reference', 'Remarks'],
      rows.map((r: any) => [r.receipt_no, PH(r.paid_at), r.job_orders?.jo_number, r.job_orders?.customers?.name, r.method, r.amount, r.reference, r.remarks]));
  } else if (type === 'expenses') {
    const rows = await fetchAll((x, y) => br(supabase.from('expenses').select('expense_no, expense_date, category, description, amount, method, payee, reference, status, is_sensitive, reject_reason, last_edit_reason').gte('expense_date', from).lte('expense_date', to).order('expense_date')).range(x, y));
    csv = toCsv(['Expense no.', 'Date', 'Category', 'Description', 'Amount', 'Method', 'Payee', 'Reference', 'Status', 'Needed approval', 'Reject / void reason', 'Last correction reason'],
      rows.map((r: any) => [r.expense_no, r.expense_date, r.category, r.description, r.amount, r.method, r.payee, r.reference, r.status, r.is_sensitive ? 'Yes' : 'No', r.reject_reason, r.last_edit_reason]));
  } else if (type === 'inventory') {
    const rows = await fetchAll((x, y) => br(supabase.from('inventory_items').select('name, category, unit, stock_qty, reorder_level, unit_cost, active').order('name')).range(x, y));
    csv = toCsv(['Item', 'Category', 'Unit', 'On hand', 'Reorder level', 'Unit cost', 'Stock value', 'Active'],
      rows.map((r: any) => [r.name, r.category, r.unit, stockQty(r.stock_qty), wholeQty(r.reorder_level), r.unit_cost, (Number(r.stock_qty) * Number(r.unit_cost)).toFixed(2), r.active ? 'Yes' : 'No']));
  } else if (type === 'product-sales') {
    const rows = await fetchAll((x, y) => br(
      supabase.from('job_order_items')
        .select('product_category, description, quantity, unit_price, line_total, job_orders!inner(jo_number, order_date, status, branch_id)')
        .gte('job_orders.order_date', from)
        .lte('job_orders.order_date', to)
        .neq('job_orders.status', 'Cancelled')
        .order('job_order_id'),
      'job_orders.branch_id',
    ).range(x, y));
    csv = toCsv(['Order date', 'Job Order', 'Product category', 'Description', 'Quantity', 'Unit price', 'Line total before order discount'],
      rows.map((r: any) => [r.job_orders?.order_date, r.job_orders?.jo_number, r.product_category, r.description, r.quantity, r.unit_price, r.line_total]));
  } else if (type === 'production') {
    const rows = await fetchAll((x, y) => br(
      supabase.from('production_logs')
        .select('stage, completed_qty, rejected_qty, minutes, notes, created_at, profiles(full_name), job_orders!inner(jo_number, branch_id)')
        .gte('created_at', startTs)
        .lt('created_at', endTs)
        .order('created_at'),
      'job_orders.branch_id',
    ).range(x, y));
    csv = toCsv(['Logged (PH time)', 'Job Order', 'Stage', 'Employee', 'Completed', 'Rejected', 'Minutes', 'Notes'],
      rows.map((r: any) => [PH(r.created_at), r.job_orders?.jo_number, r.stage, r.profiles?.full_name || 'Unassigned', r.completed_qty, r.rejected_qty, r.minutes, r.notes]));
  } else if (type === 'inventory-movements') {
    const rows = await fetchAll((x, y) => br(
      supabase.from('inventory_moves')
        .select('kind, qty_change, reason, created_at, inventory_items(name, unit), job_orders(jo_number)')
        .gte('created_at', startTs)
        .lt('created_at', endTs)
        .order('created_at'),
    ).range(x, y));
    csv = toCsv(['Moved (PH time)', 'Item', 'Type', 'Quantity change', 'Unit', 'Job Order', 'Reason'],
      rows.map((r: any) => [PH(r.created_at), r.inventory_items?.name, r.kind, stockQty(r.qty_change), r.inventory_items?.unit, r.job_orders?.jo_number, r.reason]));
  } else {
    return new NextResponse('Unknown report.', { status: 400 });
  }

  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="ej-grphx-${type}-${from}-to-${to}.csv"`,
    },
  });
}
