'use client';

import { useState } from 'react';
import { CUSTOMER_CATEGORIES } from '@/lib/format';
import { saveCustomer } from './actions';
import SubmitButton from '@/app/SubmitButton';

export default function CustomerForm({ customer, error }: { customer?: any; error?: string }) {
  const c = customer || {};
  const initialCategory = typeof c.category === 'string' ? c.category : '';
  const isPresetCategory = CUSTOMER_CATEGORIES.includes(initialCategory) && initialCategory !== 'Manual';
  const [categoryChoice, setCategoryChoice] = useState(
    isPresetCategory ? initialCategory : initialCategory ? 'Manual' : 'Walk-in Customer',
  );
  const [manualCategory, setManualCategory] = useState(
    initialCategory && !isPresetCategory && initialCategory !== 'Manual' ? initialCategory : '',
  );

  return (
    <form action={saveCustomer} className="card">
      {error && <div className="error">{error}</div>}
      {c.id && <input type="hidden" name="id" value={c.id} />}
      <div className="form-grid">
        {c.customer_no && (
          <div><label>Customer ID</label><input value={c.customer_no} disabled /></div>
        )}
        <div><label>Customer name *</label><input name="name" defaultValue={c.name || ''} required /></div>
        <div><label>Company or organization</label><input name="organization" defaultValue={c.organization || ''} /></div>
        <div><label>Contact number</label><input name="contact_number" defaultValue={c.contact_number || ''} /></div>
        <div><label>Email address</label><input name="email" type="email" defaultValue={c.email || ''} /></div>
        <div><label>Facebook account</label><input name="facebook_account" defaultValue={c.facebook_account || ''} placeholder="Name or profile link" maxLength={255} /></div>
        <div>
          <label>Customer category</label>
          <select name="category" value={categoryChoice} onChange={(event) => setCategoryChoice(event.currentTarget.value)}>
            {CUSTOMER_CATEGORIES.map((x) => <option key={x}>{x}</option>)}
          </select>
        </div>
        {categoryChoice === 'Manual' && (
          <div>
            <label htmlFor="custom_customer_category">Custom customer category *</label>
            <input
              id="custom_customer_category"
              name="custom_category"
              value={manualCategory}
              onChange={(event) => setManualCategory(event.currentTarget.value)}
              placeholder="Type a customer category"
              required
            />
          </div>
        )}
        <div className="span-all"><label>Complete address</label><textarea name="address" defaultValue={c.address || ''} /></div>
        <div className="span-all"><label>Notes</label><textarea name="notes" defaultValue={c.notes || ''} /></div>
      </div>
      <SubmitButton pendingText="Saving customer…">Save customer</SubmitButton>
    </form>
  );
}
