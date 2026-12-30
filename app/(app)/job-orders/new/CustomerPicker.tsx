'use client';

import { useEffect, useRef, useState } from 'react';

type CustomerOption = {
  customer_no: string;
  name: string;
  organization: string | null;
};

export default function CustomerPicker({
  customers,
  initialCustomer,
}: {
  customers: CustomerOption[];
  initialCustomer?: CustomerOption;
}) {
  const [query, setQuery] = useState(initialCustomer ? `${initialCustomer.customer_no} | ${initialCustomer.name}` : '');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const normalized = query.trim().toLowerCase();
  const matches = customers.filter((customer) =>
    `${customer.customer_no} ${customer.name} ${customer.organization || ''}`.toLowerCase().includes(normalized),
  ).slice(0, 100);

  function choose(customer: CustomerOption) {
    setQuery(`${customer.customer_no} | ${customer.name}`);
    setOpen(false);
    const organizationInput = rootRef.current?.closest('form')?.querySelector<HTMLInputElement>('input[name="organization_name"]');
    if (organizationInput) {
      organizationInput.value = customer.organization || '';
      organizationInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  return (
    <div className={`customer-picker${open ? ' is-open' : ''}`} ref={rootRef}>
      <input
        name="customer"
        role="combobox"
        aria-expanded={open}
        aria-controls="customer-picker-options"
        aria-autocomplete="list"
        autoComplete="off"
        required
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => { setQuery(event.currentTarget.value); setOpen(true); }}
        onKeyDown={(event) => { if (event.key === 'Escape') setOpen(false); }}
        placeholder="Type a name or customer ID"
      />
      <button
        type="button"
        className="customer-picker-toggle"
        aria-label={open ? 'Close customer list' : 'Open customer list'}
        onClick={() => setOpen((current) => !current)}
      >{open ? '^' : 'v'}</button>
      {open && (
        <div className="customer-picker-options" id="customer-picker-options" role="listbox">
          {matches.map((customer) => (
            <button
              type="button"
              className="customer-picker-option"
              role="option"
              aria-selected={query === `${customer.customer_no} | ${customer.name}`}
              key={customer.customer_no}
              onClick={() => choose(customer)}
            >
              <strong>{customer.customer_no} | {customer.name}</strong>
              {customer.organization && <span>{customer.organization}</span>}
            </button>
          ))}
          {!matches.length && <p className="customer-picker-empty">No matching customers.</p>}
        </div>
      )}
    </div>
  );
}
