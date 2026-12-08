'use client';

import { useState } from 'react';
import ProductLineFields from '../../new/ProductLineFields';

type ExistingItem = {
  id: string;
  product_category: string;
  description: string | null;
  quantity: number;
  unit_price: number;
  delivered_quantity: number;
};

export default function EditProductLinesEditor({
  items,
  maxLines,
  productCategories,
}: {
  items: ExistingItem[];
  maxLines: number;
  productCategories: string[];
}) {
  const [visibleCount, setVisibleCount] = useState(
    Math.max(items.length, Math.min(Math.max(maxLines, 1), items.length + 1)),
  );

  return (
    <>
      <div className="product-lines-toolbar">
        <p className="muted">
          {items.length} existing product {items.length === 1 ? 'line' : 'lines'}
        </p>
        <button
          type="button"
          className="btn secondary"
          onClick={() => setVisibleCount((count) => Math.min(count + 1, maxLines))}
          disabled={visibleCount >= maxLines}
        >
          Add another product
        </button>
      </div>
      <table className="job-order-product-lines">
        <thead><tr><th>Product / notes</th><th>Quantity</th><th>Unit price</th><th>Line total</th></tr></thead>
        <tbody>
          {Array.from({ length: visibleCount }, (_, index) => {
            const item = items[index];
            return (
              <ProductLineFields
                key={index}
                index={index}
                initialItem={item}
                productCategories={productCategories}
                required={index === 0}
              />
            );
          })}
        </tbody>
      </table>
    </>
  );
}
