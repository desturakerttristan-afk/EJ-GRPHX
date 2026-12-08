'use client';

import { useEffect } from 'react';

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Application route failed:', error);
  }, [error]);

  return (
    <main>
      <div className="card">
        <h1>Unable to open the system</h1>
        <p>The sign-in completed, but the page could not load. Check the terminal running the Next.js server for the full error.</p>
        {error.message && <p className="error">{error.message}</p>}
        {error.digest && <p className="muted">Error reference: <code>{error.digest}</code></p>}
        <button className="btn" type="button" onClick={() => reset()}>Try again</button>
      </div>
    </main>
  );
}
