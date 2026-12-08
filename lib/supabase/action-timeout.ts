export function raceTimeout<T>(request: PromiseLike<T>, timeout: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const onTimeout = () => {
      if (settled) return;
      settled = true;
      reject(new Error('Action timed out.'));
    };

    if (timeout.aborted) {
      onTimeout();
      return;
    }

    timeout.addEventListener('abort', onTimeout, { once: true });
    Promise.resolve(request).then(
      (result) => {
        if (settled) return;
        settled = true;
        timeout.removeEventListener('abort', onTimeout);
        resolve(result);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        timeout.removeEventListener('abort', onTimeout);
        reject(error);
      },
    );
  });
}
