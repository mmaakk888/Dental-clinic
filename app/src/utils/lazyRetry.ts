import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

const RELOAD_STAMP_KEY = 'clinic-chunk-reload-at';
const RELOAD_WINDOW_MS = 45_000;
const RETRY_DELAYS_MS = [600, 1500];

function messageOf(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error ?? '');
}

export function isChunkLoadError(error: unknown): boolean {
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|chunkloaderror|loading chunk \d+ failed|unable to preload css/i.test(messageOf(error));
}

/**
 * The hosting layer can answer a script request with its anti-bot page
 * (HTTP 200 + HTML) instead of the bundle. That page sets its own cookie, so a
 * short retry usually passes, and one page reload clears it for certain.
 * Returns false when a reload already happened recently, to avoid a loop.
 */
export function reloadPageOnce(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(RELOAD_STAMP_KEY) || 0);
    if (Number.isFinite(last) && Date.now() - last < RELOAD_WINDOW_MS) return false;
    window.sessionStorage.setItem(RELOAD_STAMP_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}

const sleep = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));

export function loadChunkWithRetry<T>(factory: () => Promise<T>): Promise<T> {
  return (async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        return await factory();
      } catch (error) {
        if (!isChunkLoadError(error)) throw error;
        lastError = error;
        if (attempt < RETRY_DELAYS_MS.length) await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
    if (reloadPageOnce()) return await new Promise<T>(() => {});
    throw lastError;
  })();
}

export function lazyWithRetry<T extends ComponentType<any>>(factory: () => Promise<{ default: T }>): LazyExoticComponent<T> {
  return lazy(() => loadChunkWithRetry(factory));
}
