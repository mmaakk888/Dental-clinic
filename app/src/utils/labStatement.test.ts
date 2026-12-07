import test from 'node:test';
import assert from 'node:assert/strict';
import { LabCase, Patient } from '../types';
import { buildLabMonthlyStatement } from './labStatement';

const base = {
  id: 'c1', labId: 'lab', labName: 'معمل طارق السوري', patientId: 'p1', patientName: 'مريض أول', fileNo: '1',
  linkedSessionId: 's1', labTotal: 1650, labPaid: 0, type: 'ثابت', subType: 'زيركون', units: 3, unitLabel: 'وحدة',
  date: '2026-12-01', status: 'pending',
} as LabCase;

const patient = {
  id: 'p1', name: 'مريض أول',
  sessions: [{ id: 's1', amount: 3700, paid: 1500, paymentsLog: [{ id: 'pr1', amount: 1500, date: '2026-12-01' }] }],
} as unknown as Patient;

test('statement rows follow the chosen month and lab only, oldest first', () => {
  const cases = [
    { ...base, id: 'nov', date: '2026-11-30' },
    { ...base, id: 'dec-late', date: '2026-12-20', fileNo: '3' },
    { ...base, id: 'dec-early', date: '2026-12-02', fileNo: '2' },
    { ...base, id: 'other-lab', date: '2026-12-05', labId: 'lab2' },
  ];
  const statement = buildLabMonthlyStatement(cases, [patient], 'lab', '2026-12');
  assert.deepEqual(statement.rows.map(row => row.caseId), ['dec-early', 'dec-late']);
  assert.equal(statement.totals.cases, 2);
  assert.equal(statement.labName, 'معمل طارق السوري');
});

test('totals carry cost, paid, collected and the amount still held for the lab', () => {
  const cases = [{ ...base, labPaid: 650 }];
  const statement = buildLabMonthlyStatement(cases, [patient], 'lab', '2026-12');
  assert.equal(statement.totals.labTotal, 1650);
  assert.equal(statement.totals.labPaid, 650);
  assert.equal(statement.totals.labRemaining, 1000);
  assert.equal(statement.totals.collected, 1500);
  assert.equal(statement.totals.heldForLab, 850);
  assert.equal(statement.rows[0].heldForLab, 850);
  assert.equal(statement.rows[0].covered, false);
  assert.equal(statement.totals.coveredCases, 0);
  assert.equal(statement.rows[0].linked, true);
  assert.equal(statement.rows[0].patientTotal, 3700);
});

test('a case whose patient collection reaches its lab cost is marked covered, without touching the lab balance', () => {
  const cases = [{ ...base, labTotal: 1000, labPaid: 0 }];
  const statement = buildLabMonthlyStatement(cases, [patient], 'lab', '2026-12');
  assert.equal(statement.rows[0].covered, true);
  assert.equal(statement.totals.coveredCases, 1);
  assert.equal(statement.totals.labPaid, 0);
  assert.equal(statement.totals.labRemaining, 1000);
  assert.equal(cases[0].labPaid, 0);
});

test('a case with no linked patient session keeps its patient name and is disclosed, not counted as zero collection', () => {
  const cases = [{ ...base, id: 'unlinked', linkedSessionId: undefined }];
  const statement = buildLabMonthlyStatement(cases, [patient], 'lab', '2026-12');
  assert.equal(statement.rows[0].patientName, 'مريض أول');
  assert.equal(statement.rows[0].linked, false);
  assert.equal(statement.rows[0].collected, null);
  assert.equal(statement.rows[0].heldForLab, null);
  assert.equal(statement.totals.unlinkedCases, 1);
  assert.equal(statement.totals.unlinkedLabTotal, 1650);
  assert.equal(statement.totals.collected, 0);
});

test('payments recorded in the month are counted across the lab, voided receipts excluded', () => {
  const cases = [
    { ...base, id: 'nov-case', date: '2026-11-10', labPaid: 400, paymentsLog: [
      { id: 'r-nov', amount: 300, date: '2026-11-25' },
      { id: 'r-dec', amount: 100, date: '2026-12-03' },
    ] },
    { ...base, id: 'dec-case', date: '2026-12-04', labPaid: 200, paymentsLog: [
      { id: 'r-void', amount: 999, date: '2026-12-05', voidedAt: '2026-12-06' },
      { id: 'r-bad', amount: -5, date: '2026-12-05' },
    ] },
  ];
  const statement = buildLabMonthlyStatement(cases, [patient], 'lab', '2026-12');
  assert.equal(statement.paymentsInMonth, 100);
  assert.equal(statement.receiptsInMonth, 1);
  // The paid column belongs to this month's cases only; the November case is not a row here.
  assert.equal(statement.totals.labPaid, 200);
});

test('cases with no usable date are disclosed instead of silently vanishing from every month', () => {
  const cases = [{ ...base, id: 'bad', date: '' }, { ...base, id: 'ok' }];
  const statement = buildLabMonthlyStatement(cases, [patient], 'lab', '2026-12');
  assert.equal(statement.rows.length, 1);
  assert.equal(statement.undatedCases, 1);
  assert.equal(statement.undatedLabTotal, 1650);
});

test('statement amounts stay exact in cents and never round user money', () => {
  const cases = [
    { ...base, id: 'a', labTotal: 0.1, labPaid: 0.05 },
    { ...base, id: 'b', labTotal: 0.2, labPaid: 0.1 },
  ];
  const statement = buildLabMonthlyStatement(cases, [patient], 'lab', '2026-12');
  assert.equal(statement.totals.labTotal, 0.3);
  assert.equal(statement.totals.labPaid, 0.15);
  assert.equal(statement.totals.labRemaining, 0.15);
});

test('building a statement never changes the cases or patients it reads', () => {
  const cases = [{ ...base, labPaid: 100, paymentsLog: [{ id: 'r', amount: 100, date: '2026-12-02' }] }];
  const patients = [patient];
  const before = structuredClone({ cases, patients });
  buildLabMonthlyStatement(cases, patients, 'lab', '2026-12');
  assert.deepEqual({ cases, patients }, before);
});

test('a missing lab or an invalid month is refused with a clear message', () => {
  assert.throws(() => buildLabMonthlyStatement([base], [patient], '', '2026-12'), /اختر المعمل/);
  for (const month of ['2026-13', '2026-1', 'ديسمبر', '']) {
    assert.throws(() => buildLabMonthlyStatement([base], [patient], 'lab', month), /شهرًا صحيحًا/);
  }
});

test('a month with no cases returns zero totals rather than borrowing another month', () => {
  const statement = buildLabMonthlyStatement([base], [patient], 'lab', '2026-10');
  assert.equal(statement.rows.length, 0);
  assert.equal(statement.totals.labTotal, 0);
  assert.equal(statement.totals.collected, 0);
  assert.equal(statement.totals.heldForLab, 0);
});
