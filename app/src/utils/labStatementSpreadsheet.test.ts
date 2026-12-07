import test from 'node:test';
import assert from 'node:assert/strict';
import type { LabCase, Patient } from '../types';
import { buildLabMonthlyStatement } from './labStatement';
import { createLabStatementWorkbook, LAB_STATEMENT_HEADERS } from './labStatementSpreadsheet';

const cases = [
  { id: 'c1', labId: 'lab', labName: 'معمل طارق السوري', patientId: 'p1', patientName: 'مريض أول', fileNo: '1',
    linkedSessionId: 's1', labTotal: 1650, labPaid: 500, type: 'ثابت', subType: 'زيركون', units: 3, unitLabel: 'وحدة',
    date: '2026-12-01', status: 'pending' },
  { id: 'c2', labId: 'lab', labName: 'معمل طارق السوري', patientId: 'p2', patientName: 'مريض ثانٍ', fileNo: '2',
    labTotal: 550, labPaid: 0, type: 'ثابت', subType: 'بورسلين', units: 1, unitLabel: 'وحدة',
    date: '2026-12-04', status: 'pending' },
] as LabCase[];
const patients = [{ id: 'p1', name: 'مريض أول', sessions: [{ id: 's1', amount: 3700, paid: 1500,
  paymentsLog: [{ id: 'r1', amount: 1500, date: '2026-12-01' }] }] }] as unknown as Patient[];

test('the Excel copy carries the statement columns, numeric money and a disclosed unlinked row', async () => {
  const XLSX = await import('xlsx');
  const statement = buildLabMonthlyStatement(cases, patients, 'lab', '2026-12');
  const workbook = await createLabStatementWorkbook(statement, 'ديسمبر ٢٠٢٦');
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true }) as unknown[][];
  const headerRow = rows.findIndex(row => row[0] === LAB_STATEMENT_HEADERS[0]);
  assert.deepEqual(rows[headerRow], Array.from(LAB_STATEMENT_HEADERS));
  const first = rows[headerRow + 1];
  assert.equal(first[0], 'مريض أول');
  assert.equal(first[6], 1650);
  assert.equal(first[9], 1500);
  assert.equal(first[10], 1000);
  const second = rows[headerRow + 2];
  assert.equal(second[0], 'مريض ثانٍ');
  assert.equal(second[9], '—');
  assert.match(String(second[11]), /غير مرتبطة/);
  const totalRow = rows.find(row => row[0] === 'الإجمالي')!;
  assert.equal(totalRow[6], 2200);
  assert.equal(totalRow[7], 500);
  assert.equal(totalRow[10], 1000);
  assert.equal(workbook.Workbook?.Views?.[0]?.RTL, true);
});

test('a month with no cases still produces a readable sheet with a clear empty line', async () => {
  const XLSX = await import('xlsx');
  const statement = buildLabMonthlyStatement(cases, patients, 'lab', '2026-09');
  const workbook = await createLabStatementWorkbook(statement, 'سبتمبر ٢٠٢٦');
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, raw: true }) as unknown[][];
  assert.ok(rows.some(row => String(row[0]).includes('لا توجد حالات')));
});
