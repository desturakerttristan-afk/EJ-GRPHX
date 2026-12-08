'use client';

import { useEffect, useState } from 'react';
import { encodeItemBreakdownDescription, getItemDescriptionNotes, parseItemBreakdownDescription } from '@/lib/item-breakdown';

type InitialItem = {
  id?: string;
  product_category: string;
  description: string | null;
  quantity: number;
  unit_price: number;
  delivered_quantity?: number;
};

const formatPeso = (amount: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(amount);

export default function ProductLineFields({
  index,
  product: initialProduct = '',
  initialItem,
  required = false,
  fixedProduct = false,
  productCategories = [],
  onLineTotalChange,
}: {
  index: number;
  product?: string;
  initialItem?: InitialItem;
  required?: boolean;
  fixedProduct?: boolean;
  productCategories?: string[];
  onLineTotalChange?: (index: number, lineTotalCents: number | null) => void;
}) {
  const [product, setProduct] = useState(initialItem?.product_category || initialProduct);
  const [notes, setNotes] = useState(() => {
    return getItemDescriptionNotes(initialItem?.description || null);
  });
  const initialBreakdown = parseItemBreakdownDescription(initialItem?.description || null);
  const [quantity, setQuantity] = useState(initialItem ? String(initialItem.quantity) : '');
  const [unitPrice, setUnitPrice] = useState(initialItem ? String(initialItem.unit_price) : '');
  const deliveredQuantity = initialItem?.delivered_quantity || 0;
  const quantityNumber = Number(quantity);
  const unitPriceNumber = Number(unitPrice);
  const lineTotal = quantity.trim() !== ''
    && unitPrice.trim() !== ''
    && Number.isSafeInteger(quantityNumber)
    && quantityNumber > 0
    && Number.isFinite(unitPriceNumber)
    && unitPriceNumber >= 0
    ? Math.round(quantityNumber * unitPriceNumber * 100) / 100
    : null;
  const lineRequired = required || Boolean(product);

  useEffect(() => {
    onLineTotalChange?.(index, lineTotal === null ? null : Math.round(lineTotal * 100));
  }, [index, lineTotal, onLineTotalChange]);

  return (
    <tr>
      <td>
        <input type="hidden" name={`item_id_${index}`} value={initialItem?.id || ''} />
        {initialBreakdown && (
          <input
            type="hidden"
            name={`breakdown_${index}`}
            value={JSON.stringify(initialBreakdown.entries)}
          />
        )}
        {fixedProduct ? (
          <>
            <input type="hidden" name={`product_${index}`} value={product} />
            <div className="product-line-category">
              <span>Product category</span>
              <strong>{product}</strong>
            </div>
          </>
        ) : (
          <>
            <label htmlFor={`product_${index}`}>Product category</label>
            <select
              id={`product_${index}`}
              name={`product_${index}`}
              value={product}
              onChange={(event) => setProduct(event.currentTarget.value)}
              aria-label={`Product category ${index + 1}`}
              required={required || deliveredQuantity > 0}
            >
              <option value="" disabled>Select a product</option>
              {productCategories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </>
        )}
        {product && (
          <div className="product-line-notes">
            <label htmlFor={`desc_${index}`}>Order notes (optional)</label>
            <input
              id={`desc_${index}`}
              name={`desc_${index}`}
              value={notes}
              onChange={(event) => setNotes(event.currentTarget.value)}
              placeholder="Colors, design, or other notes"
            />
          </div>
        )}
      </td>
      <td>
        <label htmlFor={`qty_${index}`}>Quantity</label>
        <input
          id={`qty_${index}`}
          name={`qty_${index}`}
          type="number"
          min={Math.max(1, deliveredQuantity)}
          step="1"
          value={quantity}
          onChange={(event) => setQuantity(event.currentTarget.value)}
          required={lineRequired}
        />
        {deliveredQuantity > 0 && (
          <span className="muted">Already delivered: {deliveredQuantity} pcs.</span>
        )}
      </td>
      <td>
        <label htmlFor={`price_${index}`}>Unit price (PHP)</label>
        <input
          id={`price_${index}`}
          name={`price_${index}`}
          type="number"
          min="0"
          step="0.000001"
          value={unitPrice}
          onChange={(event) => setUnitPrice(event.currentTarget.value)}
          required={lineRequired}
        />
      </td>
      <td>
        <div className="product-line-total-display">
          <span className="muted">Line total</span>
          <output aria-live="polite">{lineTotal === null ? '—' : formatPeso(lineTotal)}</output>
        </div>
      </td>
    </tr>
  );
}
