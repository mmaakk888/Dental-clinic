import type { LabCase, Patient } from '../types';
import { getLabCaseFinancials } from './labFinancials';

/**
 * Monthly lab statement: one row per lab case for the chosen month, built for
 * reconciling against the lab's own invoice. Pure and read-only: it never
 * changes a case, a receipt or a patient record.
 *
 * The month is keyed on the case date stored on the lab case (the day the case
 * was recorded and sent to the lab). No "received from the lab" date exists on
 * a case, so a promise date is shown alongside it and never used for the month.
 */

const toCents = (value: number): number => Number.isFinite(value) ? Math.round(value * 100) : 0;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface LabStatementRow {
  caseId: string;
  fileNo: string;
  patientName: string;
  kind: string;
  material: string;
  units: number;
  unitLabel: string;
  date: string;
  deliveryExpectedDate?: string;
  labTotal: number;
  labPaid: number;
  labRemaining: number;
  /** True only when the case is linked to a session in the patient's file. */
  linked: boolean;
  patientTotal: number | null;
  collected: number | null;
  /** Derived: patient collections on the linked service reach this case's lab cost. */
  covered: boolean;
  /** Collected on this case minus what was paid to the lab for it; null when unlinked. */
  heldForLab: number | null;
}

export interface LabStatementTotals {
  cases: number;
  labTotal: number;
  labPaid: number;
  labRemaining: number;
  collected: number;
  heldForLab: number;
  unlinkedCases: number;
  unlinkedLabTotal: number;
  coveredCases: number;
}

export interface LabMonthlyStatement {
  labId: string;
  labName: string;
  month: string;
  rows: LabStatementRow[];
  totals: LabStatementTotals;
  /** Receipts dated inside this month across all of the lab's cases, whatever their case date. */
  paymentsInMonth: number;
  receiptsInMonth: number;
  /** Cases of this lab with no usable date; they cannot belong to any month. */
  undatedCases: number;
  undatedLabTotal: number;
}

export function buildLabMonthlyStatement(
  cases: readonly LabCase[],
  patients: readonly Patient[],
  labId: string,
  month: string,
): LabMonthlyStatement {
  if (!labId) throw new Error('اختر المعمل أولًا لعرض كشف الحساب.');
  if (!MONTH.test(month)) throw new Error('اختر شهرًا صحيحًا لكشف حساب المعمل.');
  // A cancelled case keeps its row on the lab screen but never appears in a statement.
  const labCases = cases.filter(item => item.labId === labId && !item.cancelledAt);
  const labName = labCases[0]?.labName || '';

  const rows: LabStatementRow[] = [];
  let labTotalCents = 0, labPaidCents = 0, collectedCents = 0;
  let unlinkedCases = 0, unlinkedLabTotalCents = 0, coveredCases = 0;
  let undatedCases = 0, undatedLabTotalCents = 0;
  let paymentsInMonthCents = 0, receiptsInMonth = 0;

  for (const item of labCases) {
    for (const receipt of item.paymentsLog || []) {
      if (receipt.voidedAt) continue;
      if (!Number.isFinite(receipt.amount) || receipt.amount <= 0) continue;
      if (!ISO_DATE.test(receipt.date) || !receipt.date.startsWith(`${month}-`)) continue;
      paymentsInMonthCents += toCents(receipt.amount);
      receiptsInMonth += 1;
    }

    const labTotal = toCents(item.labTotal);
    if (!ISO_DATE.test(item.date)) {
      undatedCases += 1;
      undatedLabTotalCents += labTotal;
      continue;
    }
    if (!item.date.startsWith(`${month}-`)) continue;

    const financial = getLabCaseFinancials(item, patients as Patient[]);
    const labPaid = toCents(item.labPaid);
    const linked = financial.linked;
    const collected = linked ? toCents(financial.collected) : null;

    labTotalCents += labTotal;
    labPaidCents += labPaid;
    if (financial.covered) coveredCases += 1;
    if (collected !== null) collectedCents += collected;
    else { unlinkedCases += 1; unlinkedLabTotalCents += labTotal; }

    rows.push({
      caseId: item.id,
      fileNo: item.fileNo,
      patientName: item.patientName,
      kind: item.type,
      material: item.subType,
      units: Number.isFinite(item.units) ? item.units : 0,
      unitLabel: item.unitLabel,
      date: item.date,
      deliveryExpectedDate: item.deliveryExpectedDate,
      labTotal: labTotal / 100,
      labPaid: labPaid / 100,
      labRemaining: Math.max(0, labTotal - labPaid) / 100,
      linked,
      patientTotal: financial.patientTotal,
      collected: collected === null ? null : collected / 100,
      covered: financial.covered,
      heldForLab: collected === null ? null : (collected - labPaid) / 100,
    });
  }

  rows.sort((a, b) => a.date.localeCompare(b.date)
    || a.fileNo.localeCompare(b.fileNo, 'ar', { numeric: true })
    || a.caseId.localeCompare(b.caseId));

  return {
    labId,
    labName,
    month,
    rows,
    totals: {
      cases: rows.length,
      labTotal: labTotalCents / 100,
      labPaid: labPaidCents / 100,
      labRemaining: Math.max(0, labTotalCents - labPaidCents) / 100,
      collected: collectedCents / 100,
      heldForLab: (collectedCents - labPaidCents) / 100,
      unlinkedCases,
      unlinkedLabTotal: unlinkedLabTotalCents / 100,
      coveredCases,
    },
    paymentsInMonth: paymentsInMonthCents / 100,
    receiptsInMonth,
    undatedCases,
    undatedLabTotal: undatedLabTotalCents / 100,
  };
}
