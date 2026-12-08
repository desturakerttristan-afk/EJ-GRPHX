'use client';

export default function PrintReport() {
  return (
    <button className="btn secondary noprint" type="button" onClick={() => window.print()}>
      Print report
    </button>
  );
}
