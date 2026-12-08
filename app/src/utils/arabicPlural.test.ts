import assert from 'node:assert/strict';
import test from 'node:test';
import { arabicCount, arabicDigits, PLURAL } from './arabicPlural';

test('Arabic counts use the singular, dual, few and many forms with Arabic-Indic digits', () => {
  assert.equal(arabicCount(0, PLURAL.session), '٠ جلسة');
  assert.equal(arabicCount(1, PLURAL.session), '١ جلسة');
  assert.equal(arabicCount(2, PLURAL.session), 'جلستان');
  assert.equal(arabicCount(3, PLURAL.session), '٣ جلسات');
  assert.equal(arabicCount(10, PLURAL.session), '١٠ جلسات');
  assert.equal(arabicCount(11, PLURAL.session), '١١ جلسة');
  assert.equal(arabicCount(2, PLURAL.labCase), 'حالتان');
  assert.equal(arabicCount(5, PLURAL.labCase), '٥ حالات');
  assert.equal(arabicDigits('2026/12/7'), '٢٠٢٦/١٢/٧');
});
