import React from 'react';
import type { ProstheticCoverageHint as Hint } from '../../utils/prostheticCoverage';
import './prostheticCoverageHint.css';

const money = (value: number) => value.toLocaleString('ar-EG', { maximumFractionDigits: 2 });

/**
 * Soft, dismissible-in-place nudge shown beside the payment form. It never blocks
 * the payment: ignoring it records the payment exactly as chosen.
 */
export const ProstheticCoverageHint: React.FC<{
  hint: Hint | null;
  currentSessionId?: string;
  onUseProstheticSession: (sessionId: string) => void;
}> = ({ hint, currentSessionId, onUseProstheticSession }) => {
  if (!hint || hint.sessionId === currentSessionId) return null;
  return <div className="prosthetic-coverage-hint" role="status">
    <p>
      هذا المريض عنده تركيبة لم يُحصَّل ثمنها كاملًا: <strong>{hint.serviceName}</strong> ({hint.units} {hint.unitLabel}) — ناقص
      <strong> {money(hint.gap)} ج.م</strong> لتغطية تكلفة {hint.labName}. لو الدفعة دي للتركيبة، سجّلها على جلستها عشان تظهر في حسابها.
    </p>
    <button type="button" onClick={() => onUseProstheticSession(hint.sessionId)}>سجّلها على جلسة التركيبة</button>
  </div>;
};
