'use client';

import { useCallback, useState } from 'react';
import { MAX_JOB_ORDER_LINES } from '@/lib/format';
import ProductLineFields from './ProductLineFields';

const formatPeso = (amountCents: number) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(amountCents / 100);

export default function ProductLinesEditor({ products }: { products: string[] }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [lineTotals, setLineTotals] = useState<Record<string, number | null>>({});
  const [filterText, setFilterText] = useState('');

  function setProductSelected(product: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) {
        if (next.size < MAX_JOB_ORDER_LINES) next.add(product);
      } else {
        next.delete(product);
      }
      return next;
    });
  }

  const updateLineTotal = useCallback((product: string, lineTotalCents: number | null) => {
    setLineTotals((current) => current[product] === lineTotalCents
      ? current
      : { ...current, [product]: lineTotalCents });
  }, []);

  const selectedProducts = products.filter((product) => selected.has(product));
  const visibleProducts = products.filter((product) => product.toLowerCase().includes(filterText.trim().toLowerCase()));
  const subtotalCents = selectedProducts.reduce((total, product) => total + (lineTotals[product] ?? 0), 0);
  const allLinesValid = selectedProducts.length > 0
    && selectedProducts.every((product) => lineTotals[product] !== undefined && lineTotals[product] !== null);

  return (
    <>
      <input type="hidden" name="product_line_count" value={selectedProducts.length} />
      {products.length ? (
        <details className="product-picker">
          <summary className="product-picker-trigger">
            <span className="product-picker-copy">
              <span className="product-picker-kicker">PRODUCT CATEGORIES</span>
              <strong>{selectedProducts.length ? `${selectedProducts.length} ${selectedProducts.length === 1 ? 'product' : 'products'} selected` : 'Choose products'}</strong>
              <span>Choose up to {MAX_JOB_ORDER_LINES} products for this order</span>
            </span>
            <span className="product-picker-count">{selectedProducts.length} / {MAX_JOB_ORDER_LINES}</span>
            <span className="product-picker-chevron" aria-hidden="true">⌄</span>
          </summary>
          <div className="product-picker-options">
            <input
              className="product-picker-search"
              type="search"
              value={filterText}
              onChange={(event) => setFilterText(event.currentTarget.value)}
              placeholder="Search products..."
              aria-label="Search product categories"
            />
            {visibleProducts.map((product) => (
              <label key={product} className={`product-picker-option${selected.has(product) ? ' is-selected' : ''}`}>
                <input
                  type="checkbox"
                  checked={selected.has(product)}
                  disabled={!selected.has(product) && selectedProducts.length >= MAX_JOB_ORDER_LINES}
                  onChange={(event) => setProductSelected(product, event.currentTarget.checked)}
                />
                <span>{product}</span>
              </label>
            ))}
            {!visibleProducts.length && <p className="product-picker-no-results">No matching product categories.</p>}
          </div>
        </details>
      ) : (
        <p className="muted">No active products are configured. Ask the admin to add products in Settings.</p>
      )}
      {selectedProducts.length > 0 ? (
        <table className="job-order-product-lines">
          <thead><tr><th>Product / notes</th><th>Quantity</th><th>Unit price</th><th>Line total</th></tr></thead>
          <tbody>
            {selectedProducts.map((product, index) => (
              <ProductLineFields
                key={product}
                index={index}
                product={product}
                fixedProduct
                required
                onLineTotalChange={(_, lineTotalCents) => updateLineTotal(product, lineTotalCents)}
              />
            ))}
          </tbody>
        </table>
      ) : products.length ? (
        <p className="muted">Select at least one product to add an order line.</p>
      ) : null}
      {selectedProducts.length > 0 && (
        <div className="product-order-subtotal" aria-live="polite">
          <span>Subtotal (before discount)</span>
          <strong>{allLinesValid ? formatPeso(subtotalCents) : 'Enter valid quantities and unit prices'}</strong>
        </div>
      )}
    </>
  );
}
