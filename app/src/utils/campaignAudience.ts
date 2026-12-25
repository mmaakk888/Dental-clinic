import type { CampaignType, ClinicContact, Patient } from '../types';
import { campaignRecipients, type CampaignRecipient } from './campaigns';
import { normalizeContactSearch } from './clinicContacts';
import { hasPatientFile } from './patientFileIdentity';

/** Campaign kinds, and whether WhatsApp treats them as marketing. */
export const CAMPAIGN_TYPES: ReadonlyArray<{ key: CampaignType; title: string; marketing: boolean; template: string }> = [
  { key: 'followUp', title: 'متابعة مريض', marketing: false, template: 'postOp' },
  { key: 'recall', title: 'استدعاء بعد غياب', marketing: true, template: 'recall' },
  { key: 'offer', title: 'عرض أو إعلان', marketing: true, template: 'offer' },
  { key: 'appointmentReminder', title: 'تذكير بموعد', marketing: false, template: 'reminderTomorrow' },
  { key: 'announcement', title: 'إعلان عام', marketing: true, template: 'greeting' }
];

export function campaignTypeIsMarketing(type: CampaignType): boolean {
  return CAMPAIGN_TYPES.find(item => item.key === type)?.marketing ?? true;
}

export function campaignTypeTitle(type: CampaignType): string {
  return CAMPAIGN_TYPES.find(item => item.key === type)?.title ?? 'حملة';
}

/** Clinical facts a campaign filter needs, per patient file number. */
export interface CampaignClinicalFacts {
  lastVisit: string | null;
  services: string[];
}

export function campaignClinicalFacts(patients: Patient[]): Map<string, CampaignClinicalFacts> {
  const facts = new Map<string, CampaignClinicalFacts>();
  for (const patient of patients) {
    if (!hasPatientFile(patient)) continue;
    let lastVisit: string | null = null;
    const services = new Set<string>();
    for (const session of patient.sessions ?? []) {
      const date = (session.date ?? '').slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && (!lastVisit || date > lastVisit)) lastVisit = date;
      if (session.type) services.add(session.type);
      for (const service of session.services ?? []) if (service?.name) services.add(service.name);
    }
    facts.set(patient.id, { lastVisit, services: [...services] });
  }
  return facts;
}

/** The same day N months earlier, clamped to the target month's last day. */
export function monthsAgoISO(today: string, months: number): string {
  const [year, month, day] = today.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day || 1, lastDay));
  return target.toISOString().slice(0, 10);
}

export interface CampaignAudienceFilter {
  /** Only people whose last visit is older than this many months. */
  notVisitedMonths?: number | null;
  /** Only people who had this service at least once. */
  serviceType?: string | null;
}

export function campaignFilterIsActive(filter: CampaignAudienceFilter | undefined): boolean {
  if (!filter) return false;
  return Boolean(filter.notVisitedMonths) || Boolean((filter.serviceType ?? '').trim());
}

/**
 * A clinical filter needs a clinical record, so standalone contacts never match one.
 * A phone shared by several files counts as recent if any of those files visited recently.
 */
export function campaignRecipientMatchesAudience(
  recipient: CampaignRecipient,
  facts: Map<string, CampaignClinicalFacts>,
  filter: CampaignAudienceFilter | undefined,
  today: string
): boolean {
  if (!campaignFilterIsActive(filter)) return true;
  if (recipient.source !== 'patient') return false;
  const records = recipient.patientIds.map(id => facts.get(id)).filter((item): item is CampaignClinicalFacts => Boolean(item));
  if (!records.length) return false;
  const serviceType = normalizeContactSearch((filter?.serviceType ?? '').trim());
  if (serviceType && !records.some(record => record.services.some(name => normalizeContactSearch(name) === serviceType))) return false;
  const months = filter?.notVisitedMonths ?? 0;
  if (months > 0) {
    const cutoff = monthsAgoISO(today, months);
    if (records.some(record => Boolean(record.lastVisit) && (record.lastVisit as string) >= cutoff)) return false;
  }
  return true;
}

/**
 * Marketing needs recorded consent. Service messages (a booked appointment, after-treatment
 * instructions) need only that the number has not asked to stop everything.
 */
export function campaignRecipientEligible(
  recipient: CampaignRecipient,
  type: CampaignType,
  consent: Record<string, 'allowed' | 'declined'> = {},
  optOut: Record<string, true> = {}
): boolean {
  if (optOut[recipient.phone]) return false;
  return campaignTypeIsMarketing(type) ? consent[recipient.phone] === 'allowed' : true;
}

export interface CampaignAudienceResult {
  recipients: CampaignRecipient[];
  eligible: CampaignRecipient[];
  excluded: { declined: number; noConsent: number; optedOut: number; noClinicalMatch: number };
}

export function campaignAudience(input: {
  patients: Patient[];
  contacts?: ClinicContact[];
  consent?: Record<string, 'allowed' | 'declined'>;
  optOut?: Record<string, true>;
  type: CampaignType;
  filter?: CampaignAudienceFilter;
  today: string;
}): CampaignAudienceResult {
  const consent = input.consent ?? {};
  const optOut = input.optOut ?? {};
  const facts = campaignClinicalFacts(input.patients);
  const recipients = campaignRecipients(input.patients, input.contacts ?? []);
  const excluded = { declined: 0, noConsent: 0, optedOut: 0, noClinicalMatch: 0 };
  const eligible: CampaignRecipient[] = [];
  const marketing = campaignTypeIsMarketing(input.type);
  for (const recipient of recipients) {
    if (!campaignRecipientMatchesAudience(recipient, facts, input.filter, input.today)) { excluded.noClinicalMatch += 1; continue; }
    if (optOut[recipient.phone]) { excluded.optedOut += 1; continue; }
    if (marketing) {
      const state = consent[recipient.phone];
      if (state === 'declined') { excluded.declined += 1; continue; }
      if (state !== 'allowed') { excluded.noConsent += 1; continue; }
    }
    eligible.push(recipient);
  }
  return { recipients, eligible, excluded };
}

/** Campaign totals the dashboard shows. Nothing here claims delivery. */
export function campaignProgress(recipients: Array<{ status: string }>) {
  const total = recipients.length;
  const count = (status: string) => recipients.filter(recipient => recipient.status === status).length;
  const sent = count('sent');
  const skipped = count('skipped');
  const replied = count('replied');
  const failed = count('failed');
  const optedOut = count('optedOut');
  const handled = sent + skipped + failed + optedOut;
  return {
    total,
    pending: count('pending'),
    sent,
    skipped,
    replied,
    failed,
    optedOut,
    handled,
    completionPercent: total ? Math.round((handled / total) * 100) : 0
  };
}
