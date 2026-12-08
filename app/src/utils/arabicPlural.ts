/**
 * Arabic count wording for the interface: Arabic-Indic digits, and the noun in
 * the form the number actually calls for (singular, dual, few, many).
 * Two is written as the dual noun alone, because «٢ حالتان» is not Arabic.
 */
const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';

export const arabicDigits = (value: number | string): string => String(value).replace(/\d/g, digit => ARABIC_INDIC[Number(digit)]);

export interface PluralForms {
  /** 1: «جلسة» */
  one: string;
  /** 2: «جلستان» — the dual, written without a number */
  two: string;
  /** 3–10: «جلسات» */
  few: string;
  /** 0 and 11+: «جلسة» */
  many: string;
}

export const PLURAL = {
  session: { one: 'جلسة', two: 'جلستان', few: 'جلسات', many: 'جلسة' },
  prostheticSession: { one: 'جلسة تركيبات', two: 'جلستا تركيبات', few: 'جلسات تركيبات', many: 'جلسة تركيبات' },
  tooth: { one: 'سن مسجّل', two: 'سنان مسجلتان', few: 'أسنان مسجلة', many: 'سن مسجّل' },
  labCase: { one: 'حالة', two: 'حالتان', few: 'حالات', many: 'حالة' },
  service: { one: 'خدمة', two: 'خدمتان', few: 'خدمات', many: 'خدمة' },
  file: { one: 'ملف', two: 'ملفان', few: 'ملفات', many: 'ملف' },
  drug: { one: 'دواء', two: 'دواءان', few: 'أدوية', many: 'دواء' },
} as const satisfies Record<string, PluralForms>;

export const arabicCount = (count: number, forms: PluralForms): string => {
  const value = Number.isFinite(count) ? Math.abs(Math.trunc(count)) : 0;
  if (value === 1) return `${arabicDigits(value)} ${forms.one}`;
  if (value === 2) return forms.two;
  if (value >= 3 && value <= 10) return `${arabicDigits(value)} ${forms.few}`;
  return `${arabicDigits(value)} ${forms.many}`;
};
