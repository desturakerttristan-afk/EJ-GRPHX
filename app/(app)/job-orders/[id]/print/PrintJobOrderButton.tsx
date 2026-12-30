'use client';

export default function PrintJobOrderButton() {
  return (
    <button className="btn noprint" type="button" onClick={() => window.print()}>
      Print Job Order
    </button>
  );
}
