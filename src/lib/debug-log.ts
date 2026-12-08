// Routine progress logging for browser pages.
//
// Pages such as the dashboard log every step of a load (per circle, per
// field): thousands of console messages for an organizer with a few dozen
// circles. On a phone that is real CPU, and Sentry keeps console output as
// breadcrumbs, so the useful ones drown. These logs print in development
// only, unless someone turns them on for a browser from its console:
//
//   localStorage.setItem('njangi.debug', '1')   // then reload
//   localStorage.removeItem('njangi.debug')     // off again, then reload
//
// The switch is read once per page load (isDebugLogging), so setting or
// clearing it changes nothing until the page is reloaded.
//
// Warnings and errors never go through here: keep them on console.warn and
// console.error so they always show.

export const DEBUG_LOG_STORAGE_KEY = 'njangi.debug';

type FlagStorage = Pick<Storage, 'getItem'>;

/** Whether routine logs print, for this environment and browser storage. */
export function readDebugLogFlag(nodeEnv: string | undefined, storage: FlagStorage | undefined): boolean {
  if (nodeEnv === 'development') return true;
  if (!storage) return false;
  try {
    return storage.getItem(DEBUG_LOG_STORAGE_KEY) === '1';
  } catch {
    // Storage can refuse (private mode, blocked cookies): logs stay off.
    return false;
  }
}

function browserStorage(): FlagStorage | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

// Read once per page load: a load can log thousands of times.
let enabled: boolean | undefined;

export function isDebugLogging(): boolean {
  if (enabled === undefined) enabled = readDebugLogFlag(process.env.NODE_ENV, browserStorage());
  return enabled;
}

/** console.log when debug logging is on; nothing otherwise. */
export function debugLog(...args: unknown[]): void {
  if (isDebugLogging()) console.log(...args);
}
