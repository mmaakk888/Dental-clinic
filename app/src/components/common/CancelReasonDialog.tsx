import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { bindDialogBackdrop, lockDialogScroll } from '../../utils/dialogLifecycle';

export interface CancelReasonDialogProps {
  open: boolean;
  title: string;
  /** What is being cancelled, in the clinic's own words. */
  subject: string;
  /** Plain sentence explaining what cancellation does and does not touch. */
  consequence: string;
  presets?: string[];
  busy?: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
}

const DEFAULT_PRESETS = ['سُجّلت بالخطأ', 'بيانات غير صحيحة', 'المريض لم يُكمل العلاج', 'تكرار للسجل'];

/** One dialog for cancelling a visit, a payment or a lab case: the record stays, the reason is written on it. */
export const CancelReasonDialog: React.FC<CancelReasonDialogProps> = ({ open, title, subject, consequence, presets = DEFAULT_PRESETS, busy = false, onClose, onConfirm }) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setReason('');
    setError('');
    const release = lockDialogScroll(document.body);
    const unbind = panelRef.current ? bindDialogBackdrop(panelRef.current, () => { if (!busy) onClose(); }) : () => {};
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => { window.clearTimeout(timer); unbind(); release(); };
  }, [open]);

  if (!open) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = reason.trim();
    if (value.length < 3) { setError('اكتب سبب الإلغاء في جملة قصيرة.'); inputRef.current?.focus(); return; }
    setError('');
    await onConfirm(value);
  };

  return (
    <div className="clinic-modal-overlay fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fadeIn">
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="cancel-reason-title" tabIndex={-1}
        className="clinic-modal-panel bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-amber-50 text-amber-700 shrink-0"><AlertTriangle className="w-5 h-5" /></div>
          <div className="min-w-0 space-y-1">
            <h3 id="cancel-reason-title" className="text-base font-black text-slate-900">{title}</h3>
            <p className="text-sm font-bold text-slate-800 break-words">{subject}</p>
            <p className="text-xs text-slate-600 leading-relaxed">{consequence}</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="mr-auto p-2 rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200 min-h-[40px] min-w-[40px]"><X className="w-4 h-4" /></button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {presets.map(preset => (
              <button type="button" key={preset} disabled={busy} onClick={() => setReason(preset)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${reason === preset ? 'bg-[#0f3d3e] text-white border-[#0f3d3e]' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}`}>
                {preset}
              </button>
            ))}
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-700">سبب الإلغاء</span>
            <input ref={inputRef} value={reason} maxLength={200} disabled={busy} onChange={event => setReason(event.target.value)}
              placeholder="مثال: سُجّلت على المريض الخطأ" aria-invalid={!!error}
              className="w-full px-3 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-bold focus:outline-none focus:border-[#0f3d3e]" />
          </label>
          {error && <p role="alert" className="text-xs font-bold text-rose-600">{error}</p>}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button type="button" onClick={onClose} disabled={busy} className="min-h-[44px] px-4 rounded-xl text-sm font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200">رجوع</button>
            <button type="submit" disabled={busy} className="min-h-[44px] px-5 rounded-xl text-sm font-bold text-white bg-rose-600 hover:bg-rose-700 disabled:opacity-60">{busy ? 'جارٍ الإلغاء…' : 'تأكيد الإلغاء'}</button>
          </div>
        </form>
      </div>
    </div>
  );
};
