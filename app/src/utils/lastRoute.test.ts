import test from 'node:test';
import assert from 'node:assert/strict';
import { LAST_ROUTE_STORAGE_KEY, saveLastRoute, readLastRoute, clearLastRoute, resolveLastRoute } from './lastRoute';
import { getDefaultPermissionsForRole } from './rbac';
import type { User } from '../types';

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); },
    map,
  };
};

const doctor = { id: 'u1', username: 'doc', name: 'طبيب', role: 'doctor', isActive: true, permissions: getDefaultPermissionsForRole('doctor') } as unknown as User;
const secretary = { id: 'u2', username: 'ran', name: 'استقبال', role: 'secretary', isActive: true, permissions: { ...getDefaultPermissionsForRole('secretary'), lab: false, access_control_panel: false } } as unknown as User;

test('a stored screen survives a reload and a patient file keeps its patient', () => {
  const storage = memory();
  saveLastRoute({ view: 'patient-file', patientId: '12' }, storage);
  const stored = readLastRoute(storage);
  assert.deepEqual(stored, { view: 'patient-file', patientId: '12' });
  assert.deepEqual(resolveLastRoute(stored, doctor, [{ id: '12' }]), { view: 'patient-file', patientId: '12' });
});

test('a patient that no longer exists, or a screen the role cannot open, falls back to the dashboard', () => {
  const storage = memory();
  saveLastRoute({ view: 'patient-file', patientId: '99' }, storage);
  assert.deepEqual(resolveLastRoute(readLastRoute(storage), doctor, [{ id: '12' }]), { view: 'home', patientId: null });
  assert.deepEqual(resolveLastRoute({ view: 'settings', patientId: null }, secretary, []), { view: 'home', patientId: null });
  assert.deepEqual(resolveLastRoute({ view: 'patient-file', patientId: '12' }, secretary, [{ id: '12' }]), { view: 'patient-file', patientId: '12' });
});

test('garbage, removed screens and a signed-out user never resurrect anything', () => {
  const storage = memory();
  storage.setItem(LAST_ROUTE_STORAGE_KEY, '{"view":"lab-detail","patientId":"1"}');
  assert.deepEqual(resolveLastRoute(readLastRoute(storage), doctor, []), { view: 'home', patientId: null });
  storage.setItem(LAST_ROUTE_STORAGE_KEY, 'not json');
  assert.equal(readLastRoute(storage), null);
  assert.deepEqual(resolveLastRoute({ view: 'patients', patientId: null }, null, []), { view: 'home', patientId: null });
  saveLastRoute({ view: 'patients', patientId: 'ignored' }, storage);
  assert.deepEqual(readLastRoute(storage), { view: 'patients', patientId: null });
  clearLastRoute(storage);
  assert.equal(readLastRoute(storage), null);
});
