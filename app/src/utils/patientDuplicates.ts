import type { Patient } from '../types';
import { normalizeContactPhone, normalizeContactSearch } from './clinicContacts';
import { hasPatientFile } from './patientFileIdentity';

export type PatientDuplicateReason = 'phone' | 'name';

export interface PatientDuplicateMatch {
  id: string;
  name: string;
  mobile: string;
  reasons: PatientDuplicateReason[];
}

/** Edit distance, used only to catch near-identical names such as a one-letter typo. */
function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[b.length];
}

const stripArabicArticle = (value: string) => value.split(' ').map(word => word.length > 3 && word.startsWith('ال') ? word.slice(2) : word).join(' ');

export function namesAreNearIdentical(left: string, right: string): boolean {
  const a = stripArabicArticle(normalizeContactSearch(left));
  const b = stripArabicArticle(normalizeContactSearch(right));
  if (!a || !b) return false;
  if (a === b) return true;
  const wordsA = a.split(' ').filter(Boolean);
  const wordsB = b.split(' ').filter(Boolean);
  // Same person with the names written in another order.
  if (wordsA.length > 1 && wordsA.length === wordsB.length && [...wordsA].sort().join(' ') === [...wordsB].sort().join(' ')) return true;
  const longest = Math.max(a.length, b.length);
  return editDistance(a, b) / longest <= 0.15;
}

/**
 * A warning only: it never merges, archives, renumbers or consumes a file number.
 * The caller decides whether to continue after showing the matches.
 */
export function findPatientDuplicates(
  patients: Patient[],
  input: { name: string; mobile: string },
  options: { excludeId?: string } = {}
): PatientDuplicateMatch[] {
  const phone = normalizeContactPhone(input.mobile);
  const matches: PatientDuplicateMatch[] = [];
  for (const patient of patients) {
    if (!hasPatientFile(patient)) continue;
    if (options.excludeId && normalizeContactSearch(patient.id) === normalizeContactSearch(options.excludeId)) continue;
    const reasons: PatientDuplicateReason[] = [];
    if (phone) {
      const existing = normalizeContactPhone(patient.mobile);
      if (existing && existing === phone) reasons.push('phone');
    }
    if (namesAreNearIdentical(patient.name, input.name)) reasons.push('name');
    if (reasons.length) matches.push({ id: patient.id, name: patient.name, mobile: patient.mobile, reasons });
  }
  return matches.sort((a, b) => (b.reasons.includes('phone') ? 1 : 0) - (a.reasons.includes('phone') ? 1 : 0));
}

export function describePatientDuplicate(match: PatientDuplicateMatch): string {
  const reasons = [match.reasons.includes('phone') ? 'نفس رقم الموبايل' : '', match.reasons.includes('name') ? 'اسم متطابق أو قريب جدًا' : '']
    .filter(Boolean).join(' · ');
  return `ملف #${match.id} — ${match.name}${match.mobile ? ` (${match.mobile})` : ''}: ${reasons}`;
}
