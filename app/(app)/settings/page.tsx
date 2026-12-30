import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/lib/auth';
import { peso, EXPENSE_CATEGORIES, MAX_PRODUCT_CATEGORIES, PRODUCT_CATEGORY_MAX_LENGTH } from '@/lib/format';
import {
  saveExpenseRule,
  addBranch,
  updateBranch,
  addProductionMaterial,
  saveProductionMaterialPrice,
  editProductionMaterial,
  deleteProductionMaterial,
  addProductCategory,
  renameProductCategory,
  setProductCategoryActive,
  addProductionRecipe,
  updateProductionRecipe,
  deleteProductionRecipe,
} from './actions';
import DeleteProductCategoryAction from './DeleteProductCategoryAction';
import SubmitButton from '../../SubmitButton';

async function logSlowSettingsQuery<T>(name: string, query: PromiseLike<T>): Promise<T> {
  const startedAt = performance.now();
  const result = await query;
  const elapsedMs = Math.round(performance.now() - startedAt);
  if (elapsedMs >= 1000) console.warn(`[settings] ${name} took ${elapsedMs}ms`);
  return result;
}

export default async function Settings({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const { error, ok } = await searchParams;
  const profileStartedAt = performance.now();
  const profile = await getProfile();
  const profileElapsedMs = Math.round(performance.now() - profileStartedAt);
  if (profileElapsedMs >= 1000) console.warn(`[settings] profile lookup took ${profileElapsedMs}ms`);
  if (profile.role !== 'owner') redirect('/');

  const supabase = await createClient();
  const [
    { data: rule },
    { data: branches, error: branchesError },
    { data: materials, error: materialsError },
    { data: recipes, error: recipesError },
    { data: productCategories, error: productCategoriesError },
    { data: activeProductCategories, error: activeProductCategoriesError },
  ] = await Promise.all([
    logSlowSettingsQuery('expense rule query', supabase.from('expense_rules').select('sensitive_amount, sensitive_categories').maybeSingle()),
    logSlowSettingsQuery('branches query', supabase.from('branches').select('id, name, address, contact, business_name, receipt_heading, receipt_logo_url').order('name')),
    logSlowSettingsQuery('materials query', supabase.from('inventory_items').select('id, name, unit, unit_cost').eq('active', true).order('name').limit(500)),
    logSlowSettingsQuery('recipes query', supabase
      .from('production_cost_recipes')
      .select('id, product_category, inventory_item_id, quantity_per_product, inventory_items(name, unit, active)')
      .eq('branch_id', profile.branch_id)
      .order('product_category')
      .limit(1000)),
    logSlowSettingsQuery('product categories query', supabase
      .from('product_categories')
      .select('id, name, active')
      .eq('branch_id', profile.branch_id)
      .order('name')
      .limit(MAX_PRODUCT_CATEGORIES * 2)),
    logSlowSettingsQuery('active product categories query', supabase
      .from('product_categories')
      .select('name')
      .eq('branch_id', profile.branch_id)
      .eq('active', true)
      .order('name')
      .limit(MAX_PRODUCT_CATEGORIES)),
  ]);
  let visibleBranches = branches;
  let branchBrandingAvailable = !branchesError;
  if (branchesError) {
    // Keep existing branches visible if the receipt-branding migration has not
    // been applied to this database yet.
    const { data: legacyBranches, error: legacyBranchesError } = await supabase
      .from('branches')
      .select('id, name, address, contact')
      .order('name');
    if (legacyBranchesError) throw new Error(`Could not load branches: ${legacyBranchesError.message}`);
    visibleBranches = legacyBranches.map((branch) => ({
      ...branch,
      business_name: null,
      receipt_heading: null,
      receipt_logo_url: null,
    }));
    branchBrandingAvailable = false;
  }
  if (materialsError) throw new Error(`Could not load inventory material prices: ${materialsError.message}`);
  if (recipesError) throw new Error(`Could not load production recipes. Confirm supabase/phase23.sql has been applied: ${recipesError.message}`);
  if (productCategoriesError) {
    throw new Error(`Could not load product categories. Confirm supabase/phase26.sql has been applied: ${productCategoriesError.message}`);
  }
  if (activeProductCategoriesError) {
    throw new Error(`Could not load active product categories for recipes: ${activeProductCategoriesError.message}`);
  }
  const picked: string[] = (rule?.sensitive_categories as string[]) || [];
  return (
    <>
      <h1>Settings</h1>
      {error && <div className="error">{error}</div>}
      {ok && <div className="note">{ok}</div>}

      <div className="card">
        <h2>Expense approval rule</h2>
        <p className="muted">Approval is required at the amount threshold or for selected categories. Applies to new expenses only.</p>
        <form action={saveExpenseRule}>
          <div className="form-grid">
            <div>
              <label>Needs approval from this amount (PHP)</label>
              <input name="sensitive_amount" type="number" min="0" step="0.01" defaultValue={Number(rule?.sensitive_amount ?? 5000)} />
              <div className="muted" style={{ fontSize: 12 }}>Currently {peso(rule?.sensitive_amount ?? 5000)}. Use 0 to require approval for every expense.</div>
            </div>
            <div className="span-all">
              <label>Always needs approval, whatever the amount</label>
              <div className="row" style={{ gap: 18 }}>
                {EXPENSE_CATEGORIES.map((c) => (
                  <label key={c} style={{ display: 'flex', gap: 6, alignItems: 'center', margin: 0, color: 'var(--ink)' }}>
                    <input type="checkbox" name="cat" value={c} defaultChecked={picked.includes(c)} style={{ width: 'auto' }} /> {c}
                  </label>
                ))}
              </div>
            </div>
          </div>
          <p><SubmitButton pendingText="Saving rule…">Save rule</SubmitButton></p>
        </form>
      </div>

      <div className="card settings-cost-card settings-material-prices">
        <div className="settings-section-heading">
          <div>
            <span className="settings-section-kicker">Cost management</span>
            <h2>Production material prices</h2>
          </div>
          <span className="settings-section-tag">PRICE BOOK</span>
        </div>
        <p className="muted settings-section-copy">
          Update each active inventory item’s unit cost here. Saved prices are used for new Job Orders only;
          existing production-cost snapshots do not change.
        </p>
        <h3>Add production material</h3>
        <form action={addProductionMaterial} className="settings-entry-form">
          <div className="form-grid settings-material-form-grid">
            <div><label>Material name</label><input name="name" maxLength={100} required /></div>
            <div><label>Category</label><input name="category" maxLength={100} defaultValue="Production Material" /></div>
            <div><label>Unit</label><input name="unit" maxLength={30} placeholder="pcs, meters, rolls" required /></div>
            <div><label>Current unit price (PHP)</label><input name="unit_cost" type="number" min="0" max="9999999999.99" step="0.01" required /></div>
          </div>
          <div className="settings-entry-actions">
            <SubmitButton className="btn secondary" pendingText="Adding material…">Add production material</SubmitButton>
          </div>
        </form>
        <div className="settings-table-wrap">
          <table className="settings-cost-table">
            <thead><tr><th>Material</th><th>Unit</th><th>Current price (PHP)</th><th>Actions</th></tr></thead>
            <tbody>
              {(materials || []).map((item) => (
                <tr key={item.id}>
                  <td className="settings-material-name">{item.name}</td>
                  <td><span className="settings-unit-tag">{item.unit}</span></td>
                  <td>
                    <form action={saveProductionMaterialPrice} className="settings-price-form">
                      <input type="hidden" name="id" value={item.id} />
                      <input
                        name="unit_cost"
                        type="number"
                        min="0"
                        max="9999999999.99"
                        step="0.01"
                        defaultValue={item.unit_cost}
                        aria-label={`${item.name} unit price`}
                        required
                      />
                      <span className="settings-per-unit">per {item.unit}</span>
                      <SubmitButton className="btn small secondary" pendingText="Saving…">Save price</SubmitButton>
                    </form>
                  </td>
                  <td>
                    <div className="settings-material-actions">
                      <details className="settings-material-edit">
                        <summary className="btn small secondary">Edit</summary>
                        <form action={editProductionMaterial} className="settings-material-edit-form">
                          <input type="hidden" name="id" value={item.id} />
                          <label>Name<input name="name" defaultValue={item.name} maxLength={100} required /></label>
                          <label>Unit<input name="unit" defaultValue={item.unit} maxLength={30} required /></label>
                          <SubmitButton className="btn small secondary" pendingText="Saving…">Save changes</SubmitButton>
                        </form>
                      </details>
                      <form action={deleteProductionMaterial}>
                        <input type="hidden" name="id" value={item.id} />
                        <SubmitButton className="btn small danger" pendingText="Deleting…">Delete</SubmitButton>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
              {!materials?.length && <tr><td colSpan={4} className="muted settings-empty-cell">No active production materials yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card settings-cost-card settings-product-recipes" id="product-recipes">
        <div className="settings-section-heading">
          <div>
            <span className="settings-section-kicker">Production setup</span>
            <h2>Product material recipes</h2>
          </div>
          <span className="settings-section-tag settings-section-tag-alt">AUTO COSTING</span>
        </div>
        <p className="muted settings-section-copy">
          Set the quantity of each material needed for one finished product. Automatic costing uses these recipes
          and current prices when a new Job Order is created; inventory is deducted when production starts.
        </p>
        <div className="settings-table-wrap">
          <table className="settings-recipe-table">
            <thead><tr><th>Product category</th><th>Material</th><th>Quantity per product</th><th>Action</th></tr></thead>
            <tbody>
              {(recipes || []).map((recipe: any) => {
                const material = Array.isArray(recipe.inventory_items) ? recipe.inventory_items[0] : recipe.inventory_items;
                return (
                  <tr key={recipe.id}>
                    <td><span className="settings-category-name">{recipe.product_category}</span></td>
                    <td>
                      <span className="settings-material-name">{material?.name || 'Unavailable'}</span>
                      {material?.active === false && <span className="settings-retired-tag">Retired</span>}
                    </td>
                    <td>
                      <form action={updateProductionRecipe} className="settings-recipe-form">
                        <input type="hidden" name="id" value={recipe.id} />
                        <input
                          name="quantity_per_product"
                          type="number"
                          min="0.0001"
                          max="99999999.9999"
                          step="0.0001"
                          defaultValue={recipe.quantity_per_product}
                          aria-label={`Quantity of ${material?.name || 'material'} per ${recipe.product_category}`}
                          required
                        />
                        <span className="settings-per-unit">{material?.unit || ''} per product</span>
                        <SubmitButton className="btn small secondary" pendingText="Saving…">Save recipe</SubmitButton>
                      </form>
                    </td>
                    <td>
                      <form action={deleteProductionRecipe}>
                        <input type="hidden" name="id" value={recipe.id} />
                        <SubmitButton className="btn small danger" pendingText="Removing…">Remove</SubmitButton>
                      </form>
                    </td>
                  </tr>
                );
              })}
              {!recipes?.length && <tr><td colSpan={4} className="muted settings-empty-cell">No product recipes configured yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <h3>Add material to a product recipe</h3>
        {materials?.length && activeProductCategories?.length ? (
          <form action={addProductionRecipe}>
            <div className="form-grid">
              <div>
                <label>Product category</label>
                <select name="product_category" required defaultValue="">
                  <option value="" disabled>Choose a product</option>
                  {activeProductCategories.map(({ name }) => <option key={name} value={name}>{name}</option>)}
                </select>
              </div>
              <div>
                <label>Material</label>
                <select name="inventory_item_id" required defaultValue="">
                  <option value="" disabled>Choose a material</option>
                  {materials.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>)}
                </select>
              </div>
              <div>
                <label>Quantity per product</label>
                <input name="quantity_per_product" type="number" min="0.0001" max="99999999.9999" step="0.0001" required />
              </div>
            </div>
            <p><SubmitButton className="btn secondary" pendingText="Saving recipe…">Add recipe material</SubmitButton></p>
          </form>
        ) : materials?.length
          ? <p className="muted">Add a product category below before configuring product recipes.</p>
          : <p className="muted">Add active inventory items before configuring product recipes.</p>}
      </div>

      <div className="card">
        <h2>Product categories</h2>
        <p className="muted">Add up to {MAX_PRODUCT_CATEGORIES} active products for staff to choose when creating Job Orders. Archived products stay on existing orders but are hidden from new ones.</p>
        <form action={addProductCategory}>
          <div className="form-grid">
            <div>
              <label>Product name</label>
              <input name="name" maxLength={PRODUCT_CATEGORY_MAX_LENGTH} placeholder="e.g. Custom Hoodie" required />
            </div>
          </div>
          <p><SubmitButton className="btn secondary" pendingText="Adding product…">Add product</SubmitButton></p>
        </form>
        <table>
          <thead><tr><th>Product</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {(productCategories || []).map((category) => (
              <tr key={category.id}>
                <td>{category.name}</td>
                <td>{category.active ? 'Active' : 'Archived'}</td>
                <td>
                  <div className="product-category-actions">
                    <details className="product-category-edit">
                      <summary className="btn small secondary">Edit</summary>
                      <form action={renameProductCategory} className="product-category-edit-form">
                        <input type="hidden" name="id" value={category.id} />
                        <input
                          name="name"
                          aria-label={`Edit ${category.name}`}
                          maxLength={PRODUCT_CATEGORY_MAX_LENGTH}
                          defaultValue={category.name}
                          required
                        />
                        <SubmitButton className="btn small secondary" pendingText="Saving…">Save</SubmitButton>
                      </form>
                    </details>
                    <form action={setProductCategoryActive}>
                      <input type="hidden" name="id" value={category.id} />
                      <input type="hidden" name="active" value={category.active ? 'false' : 'true'} />
                      <SubmitButton
                        className={`btn small ${category.active ? 'danger' : 'secondary'}`}
                        pendingText={category.active ? 'Archiving…' : 'Restoring…'}
                      >
                        {category.active ? 'Archive' : 'Restore'}
                      </SubmitButton>
                    </form>
                    {!category.active && <DeleteProductCategoryAction id={category.id} name={category.name} />}
                  </div>
                </td>
              </tr>
            ))}
            {!productCategories?.length && <tr><td colSpan={3} className="muted">No product categories configured yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="settings-management">
        <div className="card">
          <h2>Branches</h2>
          <table>
            <thead><tr><th>Name</th><th>Address / contact</th></tr></thead>
            <tbody>
              {(visibleBranches || []).map((b: any) => <tr key={b.id}><td>{b.name}</td><td>{[b.address, b.contact].filter(Boolean).join(' · ') || '—'}</td></tr>)}
            </tbody>
          </table>
          <h3 className="branch-receipt-heading">Business / branch receipt details</h3>
          <p className="muted">These details appear on receipts for payments from the selected branch.</p>
          {!branchBrandingAvailable ? (
            <div className="note">Existing branches are still available. Run <code>supabase/phase40.sql</code> in the Supabase SQL Editor to enable receipt heading and logo settings.</div>
          ) : <div className="branch-receipt-list">
            {(visibleBranches || []).map((branch: any) => (
              <details className="branch-receipt-settings" key={branch.id}>
                <summary>{branch.name}</summary>
                <form action={updateBranch} encType="multipart/form-data">
                  <input type="hidden" name="branch_id" value={branch.id} />
                  <div className="form-grid">
                    <div><label>Branch name</label><input name="name" defaultValue={branch.name} maxLength={120} required /></div>
                    <div><label>Business name on receipt</label><input name="business_name" defaultValue={branch.business_name || ''} maxLength={160} placeholder="EJ GRPHX Digital Printing Services" /></div>
                    <div><label>Receipt heading</label><input name="receipt_heading" defaultValue={branch.receipt_heading || 'OFFICIAL PAYMENT RECEIPT'} maxLength={100} required /></div>
                    <div><label>Address</label><input name="address" defaultValue={branch.address || ''} maxLength={250} /></div>
                    <div><label>Contact details</label><input name="contact" defaultValue={branch.contact || ''} maxLength={80} /></div>
                    <div>
                      <label>Replace receipt logo (JPG, PNG, WebP; max 5 MB)</label>
                      <input name="receipt_logo" type="file" accept="image/jpeg,image/png,image/webp" />
                    </div>
                    {branch.receipt_logo_url && (
                      <div className="branch-receipt-current-logo">
                        <label>Current receipt logo</label>
                        <img src={branch.receipt_logo_url} alt={`${branch.name} receipt logo`} />
                      </div>
                    )}
                  </div>
                  <p><SubmitButton className="btn secondary" pendingText="Saving branch details…">Save branch details</SubmitButton></p>
                </form>
              </details>
            ))}
          </div>}
          <form action={addBranch} style={{ marginTop: 12 }}>
            <div className="form-grid">
              <div><label>New branch name</label><input name="name" required /></div>
              <div><label>Address</label><input name="address" /></div>
              <div><label>Contact number</label><input name="contact" /></div>
            </div>
            <p><SubmitButton className="btn secondary" pendingText="Adding branch…">Add branch</SubmitButton></p>
          </form>
        </div>


      </div>
    </>
  );
}
