import test from 'node:test';
import assert from 'node:assert/strict';
import type { LabCase, Patient } from '../types';
import { getProstheticCoverageHint } from './prostheticCoverage';

const session = { id: 's1', type: 'تركيبات - ثابتة · زيركون', amount: 3700, paid: 1500,
  paymentsLog: [{ id: 'r1', amount: 1500, date: '2026-12-01' }], date: '2026-12-01' };
const patient = { id: 'p1', name: 'مريض أول', sessions: [session], payments: [] } as unknown as Patient;

const labCase = { id: 'c1', labId: 'lab', labName: 'معمل طارق السوري', patientId: 'p1', patientName: 'مريض أول',
  fileNo: '1', linkedSessionId: 's1', labTotal: 1650, labPaid: 0, type: 'ثابت', subType: 'زيركون', units: 3,
  unitLabel: 'وحدة', date: '2026-12-01', status: 'pending' } as LabCase;

test('a prosthetic case short of its lab cost is named with the exact gap', () => {
  const hint = getProstheticCoverageHint(patient, [labCase]);
  assert.ok(hint);
  assert.equal(hint.caseId, 'c1');
  assert.equal(hint.gap, 150);
  assert.equal(hint.sessionId, 's1');
  assert.match(hint.serviceName, /زيركون/);
  assert.equal(hint.labName, 'معمل طارق السوري');
});

test('a covered case says nothing, and so does a patient without one', () => {
  assert.equal(getProstheticCoverageHint(patient, [{ ...labCase, labTotal: 1000 }]), null);
  assert.equal(getProstheticCoverageHint(patient, [{ ...labCase, patientId: 'other' }]), null);
  assert.equal(getProstheticCoverageHint(patient, []), null);
  assert.equal(getProstheticCoverageHint(null, [labCase]), null);
});

test('an unlinked case is not named, because there is no visit to move the payment to', () => {
  assert.equal(getProstheticCoverageHint(patient, [{ ...labCase, linkedSessionId: undefined }]), null);
});

test('a prosthetic visit that cannot take more money is skipped', () => {
  const paidUp = { ...patient, sessions: [{ ...session, amount: 1500, paid: 1500, paymentsLog: [{ id: 'r', amount: 1500, date: '2026-12-01' }] }] } as unknown as Patient;
  assert.equal(getProstheticCoverageHint(paidUp, [labCase]), null);
});

test('the oldest open prosthetic is named first', () => {
  const older = { ...labCase, id: 'c0', date: '2026-11-02' };
  const hint = getProstheticCoverageHint(patient, [labCase, older]);
  assert.equal(hint?.caseId, 'c0');
});

test('reading the hint never changes the patient or the cases', () => {
  const cases = [labCase];
  const before = structuredClone({ patient, cases });
  getProstheticCoverageHint(patient, cases);
  assert.deepEqual({ patient, cases }, before);
});
