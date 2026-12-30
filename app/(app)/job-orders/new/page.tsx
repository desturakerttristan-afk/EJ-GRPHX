import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { redirect } from 'next/navigation';
import CreateJobOrderForm from './CreateJobOrderForm';
import ProductLinesEditor from './ProductLinesEditor';
import { METHODS, MAX_PRODUCT_CATEGORIES, SELL_ROLES } from '@/lib/format';
import StaffAssignmentFields from '../StaffAssignmentFields';
import CustomerPicker from './CustomerPicker';

export default async function NewJobOrder({ searchParams }: { searchParams: Promise<{ error?: string; customer?: string }> }) {
  const profile = await getProfile();
  if (!SELL_ROLES.includes(profile.role)) redirect('/job-orders');
  const { error, customer } = await searchParams;
  const supabase = await createClient();
  const [
    { data: customers, error: customersError },
    { data: productCategories, error: productCategoriesError },
    { data: staff, error: staffError },
  ] = await Promise.all([
    supabase
      .from('customers')
      .select('customer_no, name, organization')
      .order('name')
      .limit(1000),
    supabase
      .from('product_categories')
      .select('name')
      .eq('branch_id', profile.branch_id)
      .eq('active', true)
      .order('name')
      .limit(MAX_PRODUCT_CATEGORIES),
    supabase
      .from('profiles')
      .select('id, full_name')
      .eq('branch_id', profile.branch_id)
      .order('full_name'),
  ]);
  if (staffError) throw new Error(`Could not load staff accounts: ${staffError.message}`);
  if (productCategoriesError) {
    throw new Error(`Could not load product categories. Confirm supabase/phase26.sql has been applied: ${productCategoriesError.message}`);
  }

  const preset = customers?.find((c) => c.customer_no === customer);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });

  return (
    <>
      <h1>New Job Order</h1>
      {customersError && <div className="error" role="alert">Could not load the customer list: {customersError.message}</div>}
      <CreateJobOrderForm initialError={error}>

        <div className="card">
          <h2>Customer and dates</h2>
          <div className="form-grid customer-dates-grid">
            <div className="span-all">
              <label>Customer * (search and pick from the list)</label>
              <CustomerPicker customers={customers || []} initialCustomer={preset || undefined} />
            </div>
            <div><label>Order date</label><input type="date" name="order_date" defaultValue={today} /></div>
            <div><label>Production deadline</label><input type="date" name="deadline" /></div>
            <div><label>Team/Organization name</label><input name="organization_name" maxLength={200} defaultValue={preset?.organization || ''} /></div>
          </div>
        </div>

        <div className="card">
          <h2>Products</h2>
          <p className="muted">Production material costing is calculated automatically for new orders with recipes configured in Settings.</p>
          <ProductLinesEditor products={(productCategories || []).map(({ name }) => name)} />
        </div>

        <div className="card">
          <h2>Payment</h2>
          <div className="form-grid">
            <div><label>Discount (PHP)</label><input name="discount" type="number" min="0" step="0.01" defaultValue="0" /></div>
            <div><label>Downpayment (PHP)</label><input name="downpayment" type="number" min="0" step="0.01" defaultValue="0" /></div>
            <div>
              <label>Payment method</label>
              <select name="method">{METHODS.map((m) => <option key={m}>{m}</option>)}</select>
            </div>
            <div><label>Reference no. (GCash / Maya / bank)</label><input name="reference" /></div>
          </div>
        </div>

        <div className="card">
          <h2>Production</h2>
          <div className="form-grid">
            <StaffAssignmentFields staffOptions={staff || []} />
            <div className="span-all"><label>Production notes</label><textarea name="production_notes" /></div>
          </div>
        </div>

      </CreateJobOrderForm>
    </>
  );
}
