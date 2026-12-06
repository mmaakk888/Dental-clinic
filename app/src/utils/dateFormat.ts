/**
 * Display and entry helpers for day/month/year (Egyptian) date style.
 * Stored values stay ISO (YYYY-MM-DD); these helpers only touch what the user
 * sees and types, so no stored record changes when they are used.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const toArabicIndic = (text: string): string => text.replace(/\d/g, (d) => ARABIC_INDIC[Number(d)]);

/** ISO (YYYY-MM-DD) → ٢٠٢٦/١٢/٦ (year first, Arabic-Indic digits). Anything that is not an ISO date is returned as-is. */
export const formatDateDMY = (value?: string | null): string => {
  if (!value) return '';
  const match = ISO_DATE.exec(String(value).trim());
  if (!match) return String(value);
  return toArabicIndic(`${match[1]}/${Number(match[2])}/${Number(match[3])}`);
};

/** ISO (YYYY-MM-DD) → DD/MM/YYYY for the entry field itself, in the order the user types. */
export const formatDateEntry = (value?: string | null): string => {
  if (!value) return '';
  const match = ISO_DATE.exec(String(value).trim());
  if (!match) return String(value);
  return `${match[3]}/${match[2]}/${match[1]}`;
};

/** True when the text is a real calendar date in DD/MM/YYYY form. */
export const isValidDMY = (text: string): boolean => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  if (!match) return false;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || year < 1900 || year > 2200) return false;
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
};

/** DD/MM/YYYY → ISO (YYYY-MM-DD), or null when the text is not a valid date. */
export const parseDMYToISO = (text: string): string | null => {
  if (!isValidDMY(text)) return null;
  const [day, month, year] = text.trim().split('/');
  return `${year}-${month}-${day}`;
};

/** Keeps digits only and re-inserts the two slashes while the user types. */
export const maskDMY = (raw: string): string => {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
};

/** Date + time for audit and backup lines: DD/MM/YYYY HH:mm, Western digits. */
export const formatDateTimeDMY = (value?: string | Date | null): string => {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return typeof value === 'string' ? value : '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
