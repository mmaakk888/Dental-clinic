import test from 'node:test';
import assert from 'node:assert/strict';
import { Patient } from '../types';
import { describePatientDuplicate, findPatientDuplicates, namesAreNearIdentical } from './patientDuplicates';

const patient = (id: string, name: string, mobile: string, extra: Partial<Patient> = {}): Patient => ({
  id, name, mobile, firstVisit: '2026-01-01', notes: '', allergy: '', sessions: [], payments: [], ...extra
} as Patient);

const list = [
  patient('401', 'أحمد محمد علي', '01012345678'),
  patient('402', 'سارة حسن إبراهيم', '01123456789'),
  patient('403', 'محمود السيد', ''),
  patient('404', 'اسم قديم', '01234567890', { withoutFile: true } as Partial<Patient>)
];

test('a matching mobile number is reported as a duplicate', () => {
  const matches = findPatientDuplicates(list, { name: 'شخص آخر تمامًا', mobile: '01012345678' });
  assert.equal(matches.length, 1);
  assert.deepEqual(matches[0].reasons, ['phone']);
  assert.equal(matches[0].id, '401');
});

test('the same number written in another form still matches', () => {
  for (const mobile of ['+20 101 234 5678', '٠١٠١٢٣٤٥٦٧٨', '00201012345678']) {
    const matches = findPatientDuplicates(list, { name: 'لا أحد', mobile });
    assert.equal(matches.length, 1, mobile);
    assert.equal(matches[0].id, '401', mobile);
  }
});

test('an identical or reordered name is reported without any phone match', () => {
  assert.equal(findPatientDuplicates(list, { name: 'أحمد محمد علي', mobile: '' })[0]?.id, '401');
  assert.equal(findPatientDuplicates(list, { name: 'محمد علي أحمد', mobile: '' })[0]?.id, '401');
  assert.equal(namesAreNearIdentical('سارة حسن ابراهيم', 'سارة حسن إبراهيم'), true);
});

test('a one-letter typo is still a near-identical name', () => {
  assert.equal(namesAreNearIdentical('محمود السيد', 'محمود السيدد'), true);
  assert.equal(namesAreNearIdentical('محمود السيد', 'محمود سيد'), true);
});

test('different people are not reported as duplicates', () => {
  assert.deepEqual(findPatientDuplicates(list, { name: 'خالد فؤاد', mobile: '01099999999' }), []);
  assert.equal(namesAreNearIdentical('أحمد محمد علي', 'أحمد محمد حسن'), false);
});

test('the file being edited is never reported against itself', () => {
  assert.deepEqual(findPatientDuplicates(list, { name: 'أحمد محمد علي', mobile: '01012345678' }, { excludeId: '401' }), []);
});

test('files without a real patient record are ignored', () => {
  const matches = findPatientDuplicates(list, { name: 'اسم قديم', mobile: '01234567890' });
  assert.deepEqual(matches, []);
});

test('a duplicate is described for the warning in plain words', () => {
  const [match] = findPatientDuplicates(list, { name: 'أحمد محمد علي', mobile: '01012345678' });
  const text = describePatientDuplicate(match);
  assert.match(text, /ملف #401/);
  assert.match(text, /أحمد محمد علي/);
  assert.match(text, /نفس رقم الموبايل/);
  assert.match(text, /اسم متطابق أو قريب جدًا/);
});
