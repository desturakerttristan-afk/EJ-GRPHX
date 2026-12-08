export const SUPABASE_FETCH_TIMEOUT_MS = 30_000;

const responseBodyMethods = new Set(['arrayBuffer', 'blob', 'formData', 'json', 'text']);

function trackResponseBody(response: Response, cleanup: () => void): Response {
  if (!response.body) {
    cleanup();
    return response;
  }

  return new Proxy(response, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== 'function') return value;
      if (typeof property === 'string' && responseBodyMethods.has(property)) {
        return (...args: unknown[]) => Promise.resolve(Reflect.apply(value, target, args)).finally(cleanup);
      }
      return value.bind(target);
    },
  });
}

export const fetchWithTimeout: typeof fetch = (input, init) => {
  const controller = new AbortController();
  const callerSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    clearTimeout(timeout);
    callerSignal?.removeEventListener('abort', abortForCaller);
  };
  const abortForCaller = () => {
    controller.abort(callerSignal?.reason);
    cleanup();
  };
  const timeout = setTimeout(() => {
    controller.abort();
    cleanup();
  }, SUPABASE_FETCH_TIMEOUT_MS);

  if (callerSignal?.aborted) abortForCaller();
  else callerSignal?.addEventListener('abort', abortForCaller, { once: true });

  return fetch(input, { ...(init ?? {}), signal: controller.signal }).then(
    (response) => trackResponseBody(response, cleanup),
    (error: unknown) => {
      cleanup();
      throw error;
    },
  );
};
