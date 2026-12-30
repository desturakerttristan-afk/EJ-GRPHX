'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getProfile } from '@/lib/auth';
import { fail, EXPENSE_CATEGORIES, MAX_PRODUCT_CATEGORIES, PRODUCT_CATEGORY_MAX_LENGTH, roleForDepartments, STAFF_DEPARTMENTS } from '@/lib/format';

const str = (v: FormDataEntryValue | null) => String(v ?? '').trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MATERIAL_PRICE = 9999999999.99;
const MAX_RECIPE_QUANTITY = 99999999.9999;

async function requireOwner() {
  const profile = await getProfile();
  if (profile.role !== 'owner') fail('/settings', 'Only the admin can change production costing settings.');
  return profile;
}

function parseNonnegativeAmount(value: FormDataEntryValue | null, max: number, fractionDigits: number) {
  const raw = str(value).replace(/,/g, '');
  if (!/^\d{1,10}(?:\.\d+)?$/.test(raw) || (raw.split('.')[1]?.length || 0) > fractionDigits) return Number.NaN;
  const amount = Number(raw);
  return Number.isFinite(amount) && amount <= max ? amount : Number.NaN;
}

export async function addProductionMaterial(fd: FormData) {
  const profile = await requireOwner();
  const name = str(fd.get('name'));
  const category = str(fd.get('category')) || 'Production Material';
  const unit = str(fd.get('unit'));
  const unitCost = parseNonnegativeAmount(fd.get('unit_cost'), MAX_MATERIAL_PRICE, 2);

  if (!name || name.length > 100) fail('/settings', 'Enter a material name (100 characters or fewer).');
  if (!category || category.length > 100) fail('/settings', 'Enter a category (100 characters or fewer).');
  if (!unit || unit.length > 30) fail('/settings', 'Enter a unit (30 characters or fewer).');
  if (!Number.isFinite(unitCost)) fail('/settings', 'Enter a valid nonnegative material price.');

  const supabase = await createClient();
  const { data: item, error } = await supabase
    .from('inventory_items')
    .insert({
      branch_id: profile.branch_id,
      name,
      category,
      unit,
      unit_cost: unitCost,
    })
    .select('id')
    .single();
  if (error || !item) {
    fail('/settings', error?.code === '23505'
      ? 'A material with this name already exists in your branch.'
      : error?.message || 'Could not add the production material.');
  }

  revalidatePath('/settings');
  revalidatePath('/inventory');
  redirect(`/settings?ok=${encodeURIComponent('Production material added. It is now available for pricing and product recipes.')}`);
}

export async function saveProductionMaterialPrice(fd: FormData) {
  const profile = await requireOwner();
  const id = str(fd.get('id'));
  const unitCost = parseNonnegativeAmount(fd.get('unit_cost'), MAX_MATERIAL_PRICE, 2);
  if (!UUID.test(id)) fail('/settings', 'Choose a valid inventory material.');
  if (!Number.isFinite(unitCost)) fail('/settings', 'Enter a valid nonnegative material price.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('inventory_items')
    .update({ unit_cost: unitCost })
    .eq('id', id)
    .eq('branch_id', profile.branch_id)
    .eq('active', true)
    .select('id')
    .maybeSingle();
  if (error) fail('/settings', `Could not update the material price: ${error.message}`);
  if (!data) fail('/settings', 'The active material was not found in your branch.');

  revalidatePath('/settings');
  revalidatePath('/inventory');
  redirect(`/settings?ok=${encodeURIComponent('Material price saved. It applies to new Job Orders only.')}`);
}

export async function editProductionMaterial(fd: FormData) {
  const profile = await requireOwner();
  const id = str(fd.get('id'));
  const name = str(fd.get('name'));
  const unit = str(fd.get('unit'));
  if (!UUID.test(id)) fail('/settings', 'Choose a valid inventory material.');
  if (!name || name.length > 100) fail('/settings', 'Enter a material name (100 characters or fewer).');
  if (!unit || unit.length > 30) fail('/settings', 'Enter a unit (30 characters or fewer).');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('inventory_items')
    .update({ name, unit })
    .eq('id', id)
    .eq('branch_id', profile.branch_id)
    .eq('active', true)
    .select('id')
    .maybeSingle();
  if (error) fail('/settings', error.code === '23505' ? 'Another material already has this name.' : `Could not edit the material: ${error.message}`);
  if (!data) fail('/settings', 'The active material was not found in your branch.');

  revalidatePath('/settings');
  revalidatePath('/inventory');
  revalidatePath('/production');
  redirect(`/settings?ok=${encodeURIComponent('Production material updated.')}`);
}

export async function deleteProductionMaterial(fd: FormData) {
  const profile = await requireOwner();
  const id = str(fd.get('id'));
  if (!UUID.test(id)) fail('/settings', 'Choose a valid inventory material.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('inventory_items')
    .update({ active: false })
    .eq('id', id)
    .eq('branch_id', profile.branch_id)
    .eq('active', true)
    .select('id')
    .maybeSingle();
  if (error) fail('/settings', `Could not delete the material: ${error.message}`);
  if (!data) fail('/settings', 'The active material was not found in your branch.');

  revalidatePath('/settings');
  revalidatePath('/inventory');
  revalidatePath('/production');
  redirect(`/settings?ok=${encodeURIComponent('Material removed from active production materials. Existing history and recipes are preserved.')}`);
}

export async function addProductionRecipe(fd: FormData) {
  const profile = await requireOwner();
  const productCategory = str(fd.get('product_category'));
  const itemId = str(fd.get('inventory_item_id'));
  const quantity = parseNonnegativeAmount(fd.get('quantity_per_product'), MAX_RECIPE_QUANTITY, 4);
  if (!productCategory || productCategory.length > 100) fail('/settings', 'Enter a product category (100 characters or fewer).');
  if (!UUID.test(itemId)) fail('/settings', 'Choose a valid inventory material.');
  if (!Number.isFinite(quantity) || quantity <= 0) fail('/settings', 'Enter a material quantity above zero.');

  const supabase = await createClient();
  const { data: category, error: categoryError } = await supabase
    .from('product_categories')
    .select('id')
    .eq('branch_id', profile.branch_id)
    .eq('name', productCategory)
    .eq('active', true)
    .maybeSingle();
  if (categoryError) fail('/settings', `Could not verify the product category: ${categoryError.message}`);
  if (!category) fail('/settings', 'Choose an active product category from the list.');

  const { data: item, error: itemError } = await supabase
    .from('inventory_items')
    .select('id')
    .eq('id', itemId)
    .eq('branch_id', profile.branch_id)
    .eq('active', true)
    .maybeSingle();
  if (itemError) fail('/settings', `Could not verify the material: ${itemError.message}`);
  if (!item) fail('/settings', 'Choose an active material from your branch.');

  const { error } = await supabase
    .from('production_cost_recipes')
    .upsert({
      branch_id: profile.branch_id,
      product_category: productCategory,
      inventory_item_id: itemId,
      quantity_per_product: quantity,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'branch_id,product_category,inventory_item_id' });
  if (error) fail('/settings', `Could not save the product recipe: ${error.message}`);

  revalidatePath('/settings');
  redirect(`/settings?ok=${encodeURIComponent('Product recipe saved. It applies to new Job Orders only.')}`);
}

export async function updateProductionRecipe(fd: FormData) {
  const profile = await requireOwner();
  const id = str(fd.get('id'));
  const quantity = parseNonnegativeAmount(fd.get('quantity_per_product'), MAX_RECIPE_QUANTITY, 4);
  if (!UUID.test(id)) fail('/settings', 'Choose a valid product recipe.');
  if (!Number.isFinite(quantity) || quantity <= 0) fail('/settings', 'Enter a material quantity above zero.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('production_cost_recipes')
    .update({ quantity_per_product: quantity, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('branch_id', profile.branch_id)
    .select('id')
    .maybeSingle();
  if (error) fail('/settings', `Could not update the product recipe: ${error.message}`);
  if (!data) fail('/settings', 'The product recipe was not found in your branch.');

  revalidatePath('/settings');
  redirect(`/settings?ok=${encodeURIComponent('Product recipe updated. It applies to new Job Orders only.')}`);
}

export async function deleteProductionRecipe(fd: FormData) {
  const profile = await requireOwner();
  const id = str(fd.get('id'));
  if (!UUID.test(id)) fail('/settings', 'Choose a valid product recipe.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('production_cost_recipes')
    .delete()
    .eq('id', id)
    .eq('branch_id', profile.branch_id)
    .select('id')
    .maybeSingle();
  if (error) fail('/settings', `Could not remove the product recipe: ${error.message}`);
  if (!data) fail('/settings', 'The product recipe was not found in your branch.');

  revalidatePath('/settings');
  redirect(`/settings?ok=${encodeURIComponent('Product recipe removed. Existing Job Order costs remain unchanged.')}`);
}

export async function addProductCategory(fd: FormData) {
  const profile = await requireOwner();
  const name = str(fd.get('name'));
  if (!name || name.length > PRODUCT_CATEGORY_MAX_LENGTH) {
    fail('/settings', `Enter a product name (1-${PRODUCT_CATEGORY_MAX_LENGTH} characters).`);
  }

  const supabase = await createClient();
  const { count, error: countError } = await supabase
    .from('product_categories')
    .select('id', { count: 'exact', head: true })
    .eq('branch_id', profile.branch_id)
    .eq('active', true);
  if (countError) fail('/settings', `Could not check the product list: ${countError.message}`);
  if ((count || 0) >= MAX_PRODUCT_CATEGORIES) {
    fail('/settings', `A branch can have up to ${MAX_PRODUCT_CATEGORIES} active product categories.`);
  }

  const { error } = await supabase.from('product_categories').insert({
    branch_id: profile.branch_id,
    name,
  });
  if (error) {
    fail('/settings', error.code === '23505'
      ? 'This product category already exists. Restore it if it is archived.'
      : `Could not add the product category: ${error.message}`);
  }

  revalidatePath('/settings');
  revalidatePath('/job-orders');
  revalidatePath('/job-orders/new');
  redirect(`/settings?ok=${encodeURIComponent('Product category added and available for new Job Orders.')}#product-recipes`);
}

export async function renameProductCategory(fd: FormData) {
  await requireOwner();
  const id = str(fd.get('id'));
  const name = str(fd.get('name'));
  if (!UUID.test(id)) fail('/settings', 'Choose a valid product category.');
  if (!name || name.length > PRODUCT_CATEGORY_MAX_LENGTH) {
    fail('/settings', `Enter a product name (1-${PRODUCT_CATEGORY_MAX_LENGTH} characters).`);
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc('rename_product_category', {
    p_id: id,
    p_name: name,
  });
  if (error) {
    fail('/settings', error.code === '23505'
      ? 'A product category or recipe with that name already exists.'
      : `Could not rename the product category: ${error.message}`);
  }

  revalidatePath('/settings');
  revalidatePath('/job-orders');
  revalidatePath('/job-orders/new');
  redirect(`/settings?ok=${encodeURIComponent('Product category renamed. Its material recipes were updated; existing Job Orders remain unchanged.')}`);
}

export async function setProductCategoryActive(fd: FormData) {
  const profile = await requireOwner();
  const id = str(fd.get('id'));
  const activeValue = str(fd.get('active'));
  if (!UUID.test(id)) fail('/settings', 'Choose a valid product category.');
  if (activeValue !== 'true' && activeValue !== 'false') fail('/settings', 'Choose a valid product category status.');
  const active = activeValue === 'true';

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('product_categories')
    .update({ active })
    .eq('id', id)
    .eq('branch_id', profile.branch_id)
    .select('id')
    .maybeSingle();
  if (error) {
    fail('/settings', error.code === '23505'
      ? 'A product with this name is already active.'
      : `Could not update the product category: ${error.message}`);
  }
  if (!data) fail('/settings', 'The product category was not found in your branch.');

  revalidatePath('/settings');
  revalidatePath('/job-orders');
  revalidatePath('/job-orders/new');
  redirect(`/settings?ok=${encodeURIComponent(active
    ? 'Product category restored for new Job Orders.'
    : 'Product category archived. Existing Job Orders were not changed.')}`);
}

export async function deleteProductCategory(fd: FormData) {
  const id = str(fd.get('id'));
  if (!UUID.test(id)) fail('/settings', 'Choose a valid product category.');

  const supabase = await createClient();
  const { error } = await supabase.rpc('delete_product_category', { p_id: id });
  if (error) fail('/settings', `Could not delete the product category: ${error.message}`);

  revalidatePath('/settings');
  revalidatePath('/job-orders');
  revalidatePath('/job-orders/new');
  redirect(`/settings?ok=${encodeURIComponent('Archived product deleted. Existing Job Order history was kept.')}`);
}

async function getStaffProfile(id: string) {
  const supabase = await createClient();
  const { data: staff, error } = await supabase
    .from('profiles')
    .select('id, full_name, role, position, departments, branch_id')
    .eq('id', id)
    .maybeSingle();
  if (error) fail('/staff', error.message);
  if (!staff) fail('/staff', 'Staff account not found.');
  return { supabase, staff };
}

async function ensureAnotherActiveOwner(targetId: string) {
  const supabase = await createClient();
  const { data: owners, error } = await supabase.from('profiles').select('id').eq('role', 'owner');
  if (error) fail('/staff', `Could not verify admin accounts: ${error.message}`);

  const admin = createAdminClient();
  for (const owner of owners || []) {
    if (owner.id === targetId) continue;
    const { data, error: userError } = await admin.auth.admin.getUserById(owner.id);
    if (userError) fail('/staff', `Could not verify another admin account: ${userError.message}`);
    const bannedUntil = data.user?.banned_until;
    if (!bannedUntil || Date.parse(bannedUntil) <= Date.now()) return;
  }
  fail('/staff', 'This is the last active admin account and cannot be demoted or deactivated.');
}

export async function saveExpenseRule(fd: FormData) {
  const back = '/settings';
  const amount = Number(str(fd.get('sensitive_amount')).replace(/,/g, ''));
  const cats = fd.getAll('cat').map(String).filter((c) => EXPENSE_CATEGORIES.includes(c));
  if (!Number.isFinite(amount) || amount < 0) fail(back, 'Enter an amount of 0 or more.');

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('expense_rules')
    .update({ sensitive_amount: amount, sensitive_categories: cats })
    .eq('id', true)
    .select('id');
  if (error) fail(back, error.message);
  if (!data?.length) fail(back, 'Only the admin can change this rule.');
  revalidatePath('/settings');
  revalidatePath('/expenses');
  redirect(`${back}?ok=${encodeURIComponent('Approval rule saved. It applies to expenses recorded from now on.')}`);
}

export async function addBranch(fd: FormData) {
  const back = '/settings';
  const name = str(fd.get('name'));
  if (!name) fail(back, 'Enter the branch name.');
  const supabase = await createClient();
  const { error } = await supabase.from('branches').insert({ name, address: str(fd.get('address')) || null, contact: str(fd.get('contact')) || null });
  if (error) fail(back, error.message);
  revalidatePath('/settings');
  redirect(`${back}?ok=${encodeURIComponent('Branch added.')}`);
}

export async function updateBranch(fd: FormData) {
  const back = '/settings';
  const profile = await getProfile();
  if (profile.role !== 'owner') fail(back, 'Only the admin can update branch details.');

  const id = str(fd.get('branch_id'));
  const name = str(fd.get('name'));
  const businessName = str(fd.get('business_name'));
  const receiptHeading = str(fd.get('receipt_heading'));
  const address = str(fd.get('address'));
  const contact = str(fd.get('contact'));
  const logoEntry = fd.get('receipt_logo');
  const logo = logoEntry instanceof File && logoEntry.size > 0 ? logoEntry : null;

  if (!UUID.test(id)) fail(back, 'Choose a valid branch.');
  if (!name || name.length > 120) fail(back, 'Enter a branch name (120 characters or fewer).');
  if (businessName.length > 160) fail(back, 'Business name must be 160 characters or fewer.');
  if (receiptHeading.length > 100) fail(back, 'Receipt heading must be 100 characters or fewer.');
  if (address.length > 250) fail(back, 'Address must be 250 characters or fewer.');
  if (contact.length > 80) fail(back, 'Contact details must be 80 characters or fewer.');
  if (logo && (!['image/jpeg', 'image/png', 'image/webp'].includes(logo.type) || logo.size > 5 * 1024 * 1024)) {
    fail(back, 'Upload a JPG, PNG, or WebP logo up to 5 MB.');
  }

  const supabase = await createClient();
  let receiptLogoUrl: string | null = null;
  let uploadedLogoPath: string | null = null;
  if (logo) {
    const extension = logo.type === 'image/png' ? 'png' : logo.type === 'image/webp' ? 'webp' : 'jpg';
    uploadedLogoPath = `${id}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage.from('branch-branding').upload(uploadedLogoPath, logo, {
      contentType: logo.type,
      cacheControl: '3600',
      upsert: false,
    });
    if (uploadError) fail(back, `Could not upload the logo: ${uploadError.message}`);
    receiptLogoUrl = supabase.storage.from('branch-branding').getPublicUrl(uploadedLogoPath).data.publicUrl;
  }

  const { error } = await supabase.from('branches').update({
    name,
    business_name: businessName,
    receipt_heading: receiptHeading || 'OFFICIAL PAYMENT RECEIPT',
    address: address || null,
    contact: contact || null,
    ...(receiptLogoUrl ? { receipt_logo_url: receiptLogoUrl } : {}),
  }).eq('id', id);
  if (error) {
    if (uploadedLogoPath) await supabase.storage.from('branch-branding').remove([uploadedLogoPath]);
    fail(back, `Could not update branch details: ${error.message}`);
  }

  revalidatePath('/settings');
  revalidatePath('/receipts/[id]', 'page');
  redirect(`${back}?ok=${encodeURIComponent('Business and branch receipt details saved.')}`);
}

export async function createStaffAccount(fd: FormData) {
  const back = '/staff';
  const profile = await getProfile();
  if (profile.role !== 'owner') fail(back, 'Only the admin can create staff accounts.');

  const fullName = str(fd.get('full_name'));
  const email = str(fd.get('email')).toLowerCase();
  const password = String(fd.get('password') ?? '');
  const passwordConfirmation = String(fd.get('password_confirmation') ?? '');
  const position = str(fd.get('position'));
  const departments = [...new Set(fd.getAll('departments').map(String).filter((department) => STAFF_DEPARTMENTS.includes(department as never)))];
  const role = roleForDepartments(departments);
  const branchId = str(fd.get('branch_id'));

  if (!fullName || fullName.length > 100) fail(back, 'Enter a staff name (100 characters or fewer).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(back, 'Enter a valid email address.');
  if (password.length < 8 || password.length > 72) fail(back, 'Set a password between 8 and 72 characters.');
  if (password !== passwordConfirmation) fail(back, 'The passwords do not match.');
  if (!position || position.length > 100) fail(back, 'Enter a position (100 characters or fewer).');
  if (!departments.length || !role) fail(back, 'Choose at least one valid department.');
  if (!branchId) fail(back, 'Choose a branch.');

  const supabase = await createClient();
  const { data: branch, error: branchError } = await supabase
    .from('branches')
    .select('id')
    .eq('id', branchId)
    .maybeSingle();
  if (branchError) fail(back, branchError.message);
  if (!branch) fail(back, 'Choose an existing branch.');

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    fail(back, 'Staff account creation requires the server-only SUPABASE_SERVICE_ROLE_KEY.');
  }
  const admin = createAdminClient();
  const { data, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (createError) fail(back, createError.message);
  if (!data.user) fail(back, 'Supabase did not return the new user account.');

  const { error: profileError } = await supabase.from('profiles').insert({
    id: data.user.id,
    full_name: fullName,
    position,
    departments,
    role,
    branch_id: branchId,
  });
  if (profileError) {
    const { error: rollbackError } = await admin.auth.admin.deleteUser(data.user.id);
    const detail = rollbackError
      ? ` The auth account could not be removed: ${rollbackError.message}`
      : '';
    fail(back, `Could not create the staff profile: ${profileError.message}.${detail}`);
  }

  revalidatePath('/staff');
  redirect(`${back}?ok=${encodeURIComponent(`Staff account created for ${email}. Share the login details with them privately.`)}`);
}

export async function updateStaffAccount(fd: FormData) {
  const id = str(fd.get('id'));
  const back = `/staff/${id}/edit`;
  const profile = await getProfile();
  if (profile.role !== 'owner') fail('/staff', 'Only the admin can edit staff accounts.');
  if (!UUID.test(id)) fail('/staff', 'Choose a valid staff account.');

  const fullName = str(fd.get('full_name'));
  const email = str(fd.get('email')).toLowerCase();
  const position = str(fd.get('position'));
  const departments = [...new Set(fd.getAll('departments').map(String).filter((department) => STAFF_DEPARTMENTS.includes(department as never)))];
  const role = roleForDepartments(departments);
  const branchId = str(fd.get('branch_id'));
  const password = String(fd.get('password') ?? '');
  const passwordConfirmation = String(fd.get('password_confirmation') ?? '');

  if (!fullName || fullName.length > 100) fail(back, 'Enter a staff name (100 characters or fewer).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(back, 'Enter a valid login email.');
  if (!position || position.length > 100) fail(back, 'Enter a position (100 characters or fewer).');
  if (!departments.length || !role) fail(back, 'Choose at least one valid department.');
  if (!branchId) fail(back, 'Choose a branch.');
  if (password && (password.length < 8 || password.length > 72)) fail(back, 'Set a password between 8 and 72 characters.');
  if (password !== passwordConfirmation) fail(back, 'The passwords do not match.');

  const { supabase, staff } = await getStaffProfile(id);
  const { data: branch, error: branchError } = await supabase.from('branches').select('id').eq('id', branchId).maybeSingle();
  if (branchError) fail(back, branchError.message);
  if (!branch) fail(back, 'Choose an existing branch.');

  if (staff.id === profile.id && role !== 'owner') {
    fail(back, 'You cannot remove your own admin role.');
  }
  if (staff.role === 'owner' && role !== 'owner') await ensureAnotherActiveOwner(id);

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    fail(back, 'Staff account editing requires the server-only SUPABASE_SERVICE_ROLE_KEY.');
  }
  const admin = createAdminClient();
  const { data: currentAuth, error: authLookupError } = await admin.auth.admin.getUserById(id);
  if (authLookupError) fail(back, `Could not load the login account: ${authLookupError.message}`);

  const { error: profileUpdateError } = await supabase
    .from('profiles')
    .update({ full_name: fullName, position, departments, role, branch_id: branchId })
    .eq('id', id);
  if (profileUpdateError) fail(back, `Could not update the staff profile: ${profileUpdateError.message}`);

  const { error: authUpdateError } = await admin.auth.admin.updateUserById(id, {
    email,
    email_confirm: true,
    ...(password ? { password } : {}),
    user_metadata: { ...(currentAuth.user?.user_metadata || {}), full_name: fullName },
  });
  if (authUpdateError) {
    const { error: rollbackError } = await supabase
      .from('profiles')
      .update({ full_name: staff.full_name, position: staff.position, departments: staff.departments, role: staff.role, branch_id: staff.branch_id })
      .eq('id', id);
    const rollbackMessage = rollbackError ? ` Profile rollback also failed: ${rollbackError.message}` : '';
    fail(back, `Could not update the login account: ${authUpdateError.message}.${rollbackMessage}`);
  }

  revalidatePath('/staff');
  revalidatePath(back);
  redirect(`/staff?ok=${encodeURIComponent(`Staff account updated for ${email}.`)}`);
}

export async function setStaffAccountActive(fd: FormData) {
  const id = str(fd.get('id'));
  const active = str(fd.get('active')) === 'true';
  const back = '/staff';
  const profile = await getProfile();
  if (profile.role !== 'owner') fail(back, 'Only the admin can manage staff accounts.');
  if (!UUID.test(id)) fail(back, 'Choose a valid staff account.');
  if (!active && id === profile.id) fail(back, 'You cannot deactivate your own account.');

  const { staff } = await getStaffProfile(id);
  if (!active && staff.role === 'owner') await ensureAnotherActiveOwner(id);
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    fail(back, 'Staff account management requires the server-only SUPABASE_SERVICE_ROLE_KEY.');
  }

  const admin = createAdminClient();
  const { error } = await admin.auth.admin.updateUserById(id, {
    ban_duration: active ? 'none' : '876000h',
  });
  if (error) fail(back, `Could not ${active ? 'reactivate' : 'deactivate'} the login account: ${error.message}`);

  revalidatePath('/staff');
  redirect(`${back}?ok=${encodeURIComponent(active
    ? 'Staff account reactivated.'
    : 'Staff account deactivated. Its profile and transaction history were kept.')}`);
}

