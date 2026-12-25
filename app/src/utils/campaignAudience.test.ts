import test from 'node:test';
import assert from 'node:assert/strict';
import { ClinicContact, Patient } from '../types';
import { campaignRecipients } from './campaigns';
import {
  campaignAudience,
  campaignClinicalFacts,
  campaignFilterIsActive,
  campaignProgress,
  campaignRecipientEligible,
  campaignRecipientMatchesAudience,
  campaignTypeIsMarketing,
  monthsAgoISO
} from './campaignAudience';

const patient = (id: string, mobile: string, sessions: Patient['sessions'] = [], extra: Partial<Patient> = {}): Patient => ({
  id, name: `مريض ${id}`, mobile, firstVisit: '2025-01-01', notes: '', allergy: '', sessions, payments: [], ...extra
} as Patient);
const contact = (id: string, mobile: string): ClinicContact => ({ id, name: `جهة ${id}`, mobile, createdAt: '2026-10-07T09:00:00.000Z' });
const visit = (date: string, type: string, services: string[] = []) => ({
  id: `s-${date}-${type}`, type, date, tooth: null, amount: 0, paid: 0, remain: 0, paymentsLog: [],
  services: services.map((name, index) => ({ id: `svc-${index}`, name, price: 0 }))
}) as Patient['sessions'][number];

test('marketing and service campaign kinds are told apart', () => {
  assert.equal(campaignTypeIsMarketing('offer'), true);
  assert.equal(campaignTypeIsMarketing('announcement'), true);
  assert.equal(campaignTypeIsMarketing('recall'), true);
  assert.equal(campaignTypeIsMarketing('followUp'), false);
  assert.equal(campaignTypeIsMarketing('appointmentReminder'), false);
});

test('clinical facts keep the last visit and every service a file ever had', () => {
  const facts = campaignClinicalFacts([
    patient('401', '01012345678', [visit('2025-02-10', 'حشو', ['حشو أسنان']), visit('2026-11-01', 'تنظيف', ['جلسة تنظيف'])]),
    patient('402', '01098765432', [], { withoutFile: true } as Partial<Patient>)
  ]);
  assert.deepEqual(facts.get('401'), { lastVisit: '2026-11-01', services: ['حشو', 'حشو أسنان', 'تنظيف', 'جلسة تنظيف'] });
  assert.equal(facts.has('402'), false);
});

test('a month cutoff clamps to the end of a shorter month', () => {
  assert.equal(monthsAgoISO('2026-03-31', 1), '2026-02-28');
  assert.equal(monthsAgoISO('2026-01-15', 1), '2025-12-15');
  assert.equal(monthsAgoISO('2026-05-31', 3), '2026-02-28');
  assert.equal(monthsAgoISO('2026-12-25', 12), '2025-12-25');
});

test('no clinical filter keeps everyone, with or without a file', () => {
  assert.equal(campaignFilterIsActive(undefined), false);
  assert.equal(campaignFilterIsActive({ notVisitedMonths: null, serviceType: '' }), false);
  const recipients = campaignRecipients([patient('401', '01012345678', [visit('2026-12-01', 'كشف')])], [contact('c1', '01123456789')]);
  const facts = campaignClinicalFacts([patient('401', '01012345678', [visit('2026-12-01', 'كشف')])]);
  for (const recipient of recipients) assert.equal(campaignRecipientMatchesAudience(recipient, facts, undefined, '2026-12-25'), true);
});

test('an inactivity filter keeps idle files and drops a phone that visited recently', () => {
  const patients = [
    patient('401', '01012345678', [visit('2026-01-10', 'كشف')]),
    patient('402', '01098765432', [visit('2026-11-20', 'كشف')]),
    patient('403', '01111111111', [])
  ];
  const facts = campaignClinicalFacts(patients);
  const recipients = campaignRecipients(patients);
  const keep = (fileNo: string) => campaignRecipientMatchesAudience(
    recipients.find(item => item.id === fileNo)!, facts, { notVisitedMonths: 6 }, '2026-12-25'
  );
  assert.equal(keep('401'), true);
  assert.equal(keep('402'), false);
  assert.equal(keep('403'), true, 'a file with no visits yet still qualifies as idle');
});

test('a shared phone counts as active when any of its files visited recently', () => {
  const patients = [patient('401', '01012345678', [visit('2025-01-05', 'كشف')]), patient('402', '01012345678', [visit('2026-12-01', 'كشف')])];
  const recipient = campaignRecipients(patients)[0];
  assert.deepEqual(recipient.patientIds, ['401', '402']);
  assert.equal(campaignRecipientMatchesAudience(recipient, campaignClinicalFacts(patients), { notVisitedMonths: 6 }, '2026-12-25'), false);
});

test('a service filter matches the recorded service names and skips standalone contacts', () => {
  const patients = [patient('401', '01012345678', [visit('2026-05-01', 'تركيبات', ['تركيبة زيركون'])]), patient('402', '01098765432', [visit('2026-05-01', 'حشو')])];
  const facts = campaignClinicalFacts(patients);
  const recipients = campaignRecipients(patients, [contact('c1', '01123456789')]);
  const matches = (id: string) => campaignRecipientMatchesAudience(recipients.find(item => item.id === id)!, facts, { serviceType: 'تركيبة زيركون' }, '2026-12-25');
  assert.equal(matches('401'), true);
  assert.equal(matches('402'), false);
  assert.equal(matches('c1'), false);
});

test('marketing needs recorded consent while a service message needs only no opt-out', () => {
  const recipient = campaignRecipients([patient('401', '01012345678')])[0];
  const consent = { '201012345678': 'declined' as const };
  assert.equal(campaignRecipientEligible(recipient, 'offer', {}, {}), false);
  assert.equal(campaignRecipientEligible(recipient, 'offer', { '201012345678': 'allowed' }, {}), true);
  assert.equal(campaignRecipientEligible(recipient, 'offer', consent, {}), false);
  assert.equal(campaignRecipientEligible(recipient, 'appointmentReminder', {}, {}), true);
  assert.equal(campaignRecipientEligible(recipient, 'followUp', consent, {}), true);
  assert.equal(campaignRecipientEligible(recipient, 'appointmentReminder', {}, { '201012345678': true }), false);
  assert.equal(campaignRecipientEligible(recipient, 'offer', { '201012345678': 'allowed' }, { '201012345678': true }), false);
});

test('the audience builder reports why each number was left out', () => {
  const patients = [
    patient('401', '01011111111', [visit('2026-12-01', 'كشف')]),
    patient('402', '01022222222', [visit('2025-01-01', 'كشف')]),
    patient('403', '01033333333', [visit('2025-01-01', 'كشف')]),
    patient('404', '01044444444', [visit('2025-01-01', 'كشف')])
  ];
  const result = campaignAudience({
    patients,
    consent: { '201022222222': 'allowed', '201033333333': 'declined' },
    optOut: { '201044444444': true },
    type: 'offer',
    filter: { notVisitedMonths: 6 },
    today: '2026-12-25'
  });
  assert.deepEqual(result.eligible.map(item => item.id), ['402']);
  assert.deepEqual(result.excluded, { declined: 1, noConsent: 0, optedOut: 1, noClinicalMatch: 1 });
});

test('a service campaign reaches every number that did not opt out', () => {
  const patients = [patient('401', '01011111111', [visit('2026-12-01', 'كشف')]), patient('402', '01022222222', [visit('2026-12-01', 'كشف')])];
  const result = campaignAudience({ patients, consent: { '201022222222': 'declined' }, optOut: {}, type: 'appointmentReminder', today: '2026-12-25' });
  assert.deepEqual(result.eligible.map(item => item.id), ['401', '402']);
  assert.deepEqual(result.excluded, { declined: 0, noConsent: 0, optedOut: 0, noClinicalMatch: 0 });
});

test('campaign totals count what the user recorded and never claim delivery', () => {
  const progress = campaignProgress([
    { status: 'sent' }, { status: 'sent' }, { status: 'skipped' }, { status: 'replied' }, { status: 'failed' }, { status: 'optedOut' }, { status: 'pending' }
  ]);
  assert.deepEqual(progress, { total: 7, pending: 1, sent: 2, skipped: 1, replied: 1, failed: 1, optedOut: 1, handled: 5, completionPercent: 71 });
  assert.deepEqual(campaignProgress([]), { total: 0, pending: 0, sent: 0, skipped: 0, replied: 0, failed: 0, optedOut: 0, handled: 0, completionPercent: 0 });
});
