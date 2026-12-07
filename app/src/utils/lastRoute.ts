import type { ActiveView, Patient, User } from '../types';
import { canAccessView } from './rbac';

/**
 * Remembers the screen the user was on so a refresh, a manual reload or the
 * automatic chunk reload lands back where they were instead of the dashboard.
 * Stored in this browser only; no patient data goes into the URL.
 */
export const LAST_ROUTE_STORAGE_KEY = 'clinic:last-route:v1';

/** Screens that are safe to reopen on boot. Detail screens that need extra state are excluded. */
const RESTORABLE_VIEWS: readonly ActiveView[] = ['home', 'patients', 'contacts', 'appointments', 'lab', 'summary', 'settings', 'patient-file'];

export interface LastRoute {
  view: ActiveView;
  patientId: string | null;
}

export function saveLastRoute(route: LastRoute, storage: Pick<Storage, 'setItem'> = window.localStorage): void {
  try {
    const view = RESTORABLE_VIEWS.includes(route.view) ? route.view : 'home';
    const patientId = view === 'patient-file' && typeof route.patientId === 'string' && route.patientId ? route.patientId : null;
    storage.setItem(LAST_ROUTE_STORAGE_KEY, JSON.stringify({ view, patientId }));
  } catch {
    // A browser that refuses storage just loses the convenience, never the work.
  }
}

export function readLastRoute(storage: Pick<Storage, 'getItem'> = window.localStorage): LastRoute | null {
  try {
    const raw = storage.getItem(LAST_ROUTE_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.view !== 'string' || !RESTORABLE_VIEWS.includes(record.view as ActiveView)) return null;
    const patientId = typeof record.patientId === 'string' && record.patientId ? record.patientId : null;
    return { view: record.view as ActiveView, patientId };
  } catch {
    return null;
  }
}

export function clearLastRoute(storage: Pick<Storage, 'removeItem'> = window.localStorage): void {
  try { storage.removeItem(LAST_ROUTE_STORAGE_KEY); } catch { /* nothing to clear */ }
}

/**
 * The screen to reopen for this user. Anything the role cannot open, or a
 * patient that no longer exists, falls back to the dashboard silently.
 */
export function resolveLastRoute(stored: LastRoute | null, user: User | null, patients: readonly Pick<Patient, 'id'>[]): LastRoute {
  const home: LastRoute = { view: 'home', patientId: null };
  if (!stored || !user) return home;
  if (!RESTORABLE_VIEWS.includes(stored.view) || !canAccessView(user, stored.view)) return home;
  if (stored.view !== 'patient-file') return { view: stored.view, patientId: null };
  if (!stored.patientId || !patients.some(patient => patient.id === stored.patientId)) return home;
  return { view: 'patient-file', patientId: stored.patientId };
}
