'use client';

import { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Application root failed:', error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', background: '#0c1118', color: '#edf2f7', fontFamily: 'system-ui, sans-serif' }}>
        <main style={{ maxWidth: 720, margin: '12vh auto', padding: 24 }}>
          <section role="alert" style={{ padding: 24, border: '1px solid #6b3138', borderRadius: 14, background: '#151d27' }}>
            <h1>Unable to load EJ GRPHX</h1>
            <p>The app encountered an unexpected error. Try again. If it continues, share the error reference with support.</p>
            {error.digest && <p>Error reference: <code>{error.digest}</code></p>}
            <button type="button" onClick={() => reset()}>Try again</button>
          </section>
        </main>
      </body>
    </html>
  );
}
