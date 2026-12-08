'use client';

import { useActionState, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { createJobOrder } from '../actions';
import SubmitButton from '@/app/SubmitButton';
import { MAX_JOB_ORDER_LINES } from '@/lib/format';

const amountInCents = (value: FormDataEntryValue | null) => {
  const amount = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
};

const formatPeso = (amount: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(amount / 100);

function getTotals(form: HTMLFormElement) {
  const values = new FormData(form);
  const lineCount = Number(values.get('product_line_count'));
  if (!Number.isSafeInteger(lineCount) || lineCount < 0 || lineCount > MAX_JOB_ORDER_LINES) {
    return {
      subtotal: 0,
      discount: amountInCents(values.get('discount')),
      downpayment: amountInCents(values.get('downpayment')),
    };
  }
  const subtotal = Array.from({ length: lineCount }, (_, index) => {
    if (!values.get(`product_${index}`)) return 0;
    const quantity = Number(values.get(`qty_${index}`));
    const unitPrice = Number(values.get(`price_${index}`));
    if (!Number.isSafeInteger(quantity) || !Number.isFinite(unitPrice)) return 0;
    return Math.round(quantity * unitPrice * 100);
  }).reduce((sum, lineTotal) => sum + lineTotal, 0);

  return {
    subtotal,
    discount: amountInCents(values.get('discount')),
    downpayment: amountInCents(values.get('downpayment')),
  };
}

export default function CreateJobOrderForm({
  children,
  initialError,
}: {
  children: ReactNode;
  initialError?: string;
}) {
  const [state, formAction, pending] = useActionState(createJobOrder, { error: initialError });
  const [clientError, setClientError] = useState<string | null>(null);
  const [edited, setEdited] = useState(false);

  useEffect(() => {
    if (!pending) setEdited(false);
  }, [pending]);

  function validateBeforeSubmit(event: FormEvent<HTMLFormElement>) {
    setEdited(true);
    setClientError(null);
    const { subtotal, discount, downpayment } = getTotals(event.currentTarget);
    const total = subtotal - discount;

    if (discount < 0 || discount > subtotal) {
      event.preventDefault();
      setClientError('Discount cannot be negative or more than the subtotal.');
      return;
    }

    if (downpayment < 0 || downpayment > total) {
      event.preventDefault();
      setClientError(`Downpayment cannot exceed the order total of ${formatPeso(Math.max(total, 0))}.`);
    }
  }

  return (
    <form action={formAction} onInput={() => { setEdited(true); setClientError(null); }} onSubmit={validateBeforeSubmit}>
      {(clientError || (!edited && state.error)) && (
        <div className="error" role="alert">{clientError || state.error}</div>
      )}
      {children}
      <SubmitButton disabled={pending} pendingText="Creating Job Order…">Create Job Order</SubmitButton>
    </form>
  );
}
