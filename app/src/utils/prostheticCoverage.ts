import type { LabCase, Patient } from '../types';
import { getLabCaseFinancials } from './labFinancials';
import { getPatientSessionReceiptLimit } from './patientCollection';

/**
 * The habit this guards: a prosthetic payment recorded as a general receipt or on
 * another visit leaves the prosthetic case showing nothing collected, even though
 * the file total is right. This finds the case worth naming, and never changes a
 * payment, a receipt or a balance.
 */

export interface ProstheticCoverageHint {
  caseId: string;
  fileNo: string;
  patientName: string;
  serviceName: string;
  units: number;
  unitLabel: string;
  labName: string;
  /** Patient collection still missing before this case covers its lab cost. */
  gap: number;
  /** The prosthetic's own visit, the one a payment should land on. */
  sessionId: string;
}

const money = (value: number) => Math.round(value * 100) / 100;

export function getProstheticCoverageHint(patient: Patient | null | undefined, labCases: readonly LabCase[] | null | undefined): ProstheticCoverageHint | null {
  if (!patient || !Array.isArray(labCases)) return null;
  const candidates = labCases
    .filter(item => item.patientId === patient.id && item.linkedSessionId)
    .map(item => ({ item, financial: getLabCaseFinancials(item, [patient]) }))
    .filter(({ financial }) => financial.linked && !financial.covered && financial.coverageGap > 0)
    .sort((a, b) => a.item.date.localeCompare(b.item.date) || a.item.id.localeCompare(b.item.id));
  for (const { item, financial } of candidates) {
    const session = patient.sessions.find(record => record.id === item.linkedSessionId);
    if (!session) continue;
    if (getPatientSessionReceiptLimit(patient, session) <= 0) continue;
    return {
      caseId: item.id,
      fileNo: item.fileNo,
      patientName: item.patientName,
      serviceName: `${item.type} · ${item.subType}`,
      units: item.units,
      unitLabel: item.unitLabel,
      labName: item.labName,
      gap: money(financial.coverageGap),
      sessionId: session.id,
    };
  }
  return null;
}
