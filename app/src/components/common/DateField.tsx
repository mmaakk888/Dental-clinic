import { useEffect, useState } from 'react';
import { formatDateEntry, maskDMY, parseDMYToISO } from '../../utils/dateFormat';

type DateFieldProps = {
  /** Stored value, always ISO (YYYY-MM-DD). Empty string means "no date". */
  value: string;
  /** Receives ISO (YYYY-MM-DD) or '' when the field is cleared or left incomplete. */
  onChange: (iso: string) => void;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
  min?: string;
  max?: string;
  placeholder?: string;
};

/**
 * Date entry in day/month/year order. The user types or edits DD/MM/YYYY and the
 * component hands back the same ISO string the native date input used to emit,
 * so nothing stored or compared changes.
 */
export default function DateField({
  value,
  onChange,
  className,
  required,
  disabled,
  id,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  min,
  max,
  placeholder = 'يوم/شهر/سنة',
}: DateFieldProps) {
  const [text, setText] = useState(() => formatDateEntry(value));

  useEffect(() => {
    setText(current => {
      const currentISO = parseDMYToISO(current);
      if (value === '' && current === '') return current;
      if (currentISO === value) return current;
      return formatDateEntry(value);
    });
  }, [value]);

  const outOfRange = (iso: string) => (min && iso < min) || (max && iso > max) || false;

  const commit = (raw: string) => {
    const masked = maskDMY(raw);
    setText(masked);
    if (masked === '') {
      onChange('');
      return;
    }
    const iso = parseDMYToISO(masked);
    if (iso && !outOfRange(iso)) onChange(iso);
  };

  const settle = () => {
    if (text === '') {
      onChange('');
      return;
    }
    const iso = parseDMYToISO(text);
    if (!iso) {
      setText(formatDateEntry(value));
      return;
    }
    if (outOfRange(iso)) {
      setText(formatDateEntry(value));
      return;
    }
    if (iso !== value) onChange(iso);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      dir="ltr"
      id={id}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      required={required}
      disabled={disabled}
      placeholder={placeholder}
      value={text}
      onChange={event => commit(event.target.value)}
      onBlur={settle}
      className={className}
      data-date-format="dmy"
    />
  );
}
