import React, { useMemo, useState } from 'react';
import type { Lab, LabCase, Patient } from '../../types';
import { buildLabMonthlyStatement } from '../../utils/labStatement';
import { downloadLabStatementSpreadsheet } from '../../utils/labStatementSpreadsheet';
import { printAuthorizedDocument } from '../../utils/authorizedDataOutput';
import { formatDateDMY } from '../../utils/dateFormat';
import { useAppointmentDialog } from '../appointments/useAppointmentDialog';
import './labStatement.css';

const money = (value: number) => value.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
const monthLabel = (value: string) => new Date(`${value}-01T12:00:00`).toLocaleDateString('ar-EG', { month: 'long', year: 'numeric' });

interface LabMonthlyStatementProps {
  lab: Lab;
  cases: LabCase[];
  patients: Patient[];
  currentMonth: string;
  canExport: boolean;
  onAuthorizeExport?: () => void;
  onClose: () => void;
}

export const LabMonthlyStatement: React.FC<LabMonthlyStatementProps> = ({
  lab, cases, patients, currentMonth, canExport, onAuthorizeExport, onClose,
}) => {
  const [month, setMonth] = useState(currentMonth);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dialogRef = useAppointmentDialog(true, onClose);
  const statement = useMemo(() => buildLabMonthlyStatement(cases, patients, lab.id, month), [cases, patients, lab.id, month]);
  const title = monthLabel(month);

  const authorize = () => {
    if (!canExport || typeof onAuthorizeExport !== 'function') {
      throw new Error('هذا الحساب لا يملك صلاحية تنزيل كشف الحساب أو طباعته.');
    }
    onAuthorizeExport();
  };

  const handleExport = async () => {
    if (busy) return;
    setError(''); setBusy(true);
    try { await downloadLabStatementSpreadsheet(statement, title, authorize); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذّر تنزيل كشف الحساب.'); }
    finally { setBusy(false); }
  };

  const handlePrint = () => {
    setError('');
    try { printAuthorizedDocument(canExport, authorize); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذّرت طباعة كشف الحساب.'); }
  };

  return <div className="clinic-modal-overlay lab-statement-overlay fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-fadeIn">
    <div id="printable-lab-statement" ref={dialogRef} role="dialog" aria-modal="true" tabIndex={-1}
      aria-labelledby="lab-statement-title" className="clinic-modal-panel lab-statement-panel">
      <div className="lab-statement-head">
        <div>
          <h2 id="lab-statement-title">كشف حساب المعمل الشهري</h2>
          <p className="lab-statement-sub"><bdi>{lab.name}</bdi> · {title}</p>
        </div>
        <button type="button" className="lab-statement-close" aria-label="إغلاق كشف حساب المعمل" onClick={onClose}>✕</button>
      </div>

      <div className="lab-statement-controls">
        <label>الشهر
          <input aria-label="شهر كشف حساب المعمل" type="month" value={month} onChange={event => {
            if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) { setMonth(event.target.value); setError(''); }
          }} />
        </label>
        <div className="lab-statement-actions">
          <button type="button" onClick={handleExport} disabled={busy || !canExport} aria-busy={busy}>
            {busy ? 'جارٍ تجهيز الملف…' : 'تنزيل Excel'}
          </button>
          <button type="button" onClick={handlePrint} disabled={!canExport}>طباعة / PDF</button>
        </div>
      </div>
      {error && <p role="alert" className="lab-statement-error">{error}</p>}
      {!canExport && <p className="lab-statement-error">تنزيل الكشف وطباعته يحتاجان صلاحية تصدير البيانات.</p>}

      <div className="lab-statement-stats">
        <div><span>حالات الشهر</span><strong>{statement.totals.cases}</strong></div>
        <div><span>تكلفة المعمل</span><strong>{money(statement.totals.labTotal)} <small>ج.م</small></strong></div>
        <div><span>المسدد للمعمل</span><strong>{money(statement.totals.labPaid)} <small>ج.م</small></strong></div>
        <div><span>المتبقي للمعمل</span><strong>{money(statement.totals.labRemaining)} <small>ج.م</small></strong></div>
        <div><span>المحصل من المرضى</span><strong>{money(statement.totals.collected)} <small>ج.م</small></strong></div>
        <div><span>المحجوز في اليد</span><strong className={statement.totals.heldForLab < 0 ? 'is-negative' : undefined}>{money(statement.totals.heldForLab)} <small>ج.م</small></strong></div>
      </div>

      {statement.rows.length ? <div className="lab-statement-table-wrap">
        <table className="lab-statement-table">
          <caption className="sr-only">حالات معمل {lab.name} في شهر {title}</caption>
          <thead>
            <tr>
              <th scope="col">المريض</th>
              <th scope="col">التركيبة</th>
              <th scope="col">الوحدات</th>
              <th scope="col">تاريخ الحالة</th>
              <th scope="col">تكلفة المعمل</th>
              <th scope="col">المسدد للمعمل</th>
              <th scope="col">المتبقي</th>
              <th scope="col">المحصل من المريض</th>
              <th scope="col">المحجوز في اليد</th>
            </tr>
          </thead>
          <tbody>
            {statement.rows.map(row => <tr key={row.caseId} data-linked={row.linked ? 'true' : 'false'}>
              <td className="lab-statement-patient">
                <strong>{row.patientName}</strong>
                <small>#{row.fileNo}</small>
                {!row.linked && <em className="lab-statement-badge">غير مرتبطة بخدمة</em>}
              </td>
              <td>{row.kind} · {row.material}</td>
              <td>{row.units} {row.unitLabel}</td>
              <td>
                <bdi dir="ltr">{formatDateDMY(row.date)}</bdi>
                {row.deliveryExpectedDate && <small className="lab-statement-expected">تسليم متوقع <bdi dir="ltr">{formatDateDMY(row.deliveryExpectedDate)}</bdi></small>}
              </td>
              <td>{money(row.labTotal)}</td>
              <td>{money(row.labPaid)}</td>
              <td className={row.labRemaining > 0 ? 'is-due' : undefined}>{money(row.labRemaining)}</td>
              <td>{row.collected === null ? '—' : money(row.collected)}</td>
              <td>{row.heldForLab === null ? '—' : money(row.heldForLab)}</td>
            </tr>)}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={4}>الإجمالي</th>
              <td>{money(statement.totals.labTotal)}</td>
              <td>{money(statement.totals.labPaid)}</td>
              <td>{money(statement.totals.labRemaining)}</td>
              <td>{money(statement.totals.collected)}</td>
              <td>{money(statement.totals.heldForLab)}</td>
            </tr>
          </tfoot>
        </table>
      </div> : <p className="lab-statement-empty">لا توجد حالات لهذا المعمل في الشهر المختار. جرّب شهرًا آخر من القائمة.</p>}

      <div className="lab-statement-notes">
        <p>الشهر هنا بتاريخ الحالة المسجّل على حالة المعمل (تاريخ تسجيلها وإرسالها للمعمل). لا يوجد على الحالة تاريخ استلام فعلي من المعمل، لذلك يظهر تاريخ التسليم المتوقع بجانبها ولا يُستخدم لتحديد الشهر.</p>
        <p>المسدد للمعمل عمود تراكمي لكل حالة حتى اليوم، وليس دفعات هذا الشهر فقط. مدفوعات سُجلت خلال هذا الشهر على كل حالات المعمل: <strong>{money(statement.paymentsInMonth)} ج.م</strong>{statement.receiptsInMonth ? ` (${statement.receiptsInMonth} إيصال)` : ''}.</p>
        <p>المحجوز في اليد = المحصل من المرضى على حالات الشهر − المسدد للمعمل على نفس الحالات. قد يكون سالبًا إذا سددت للمعمل قبل أن تحصّل من المريض.</p>
        {statement.totals.unlinkedCases > 0 && <p className="is-warning">منها {statement.totals.unlinkedCases} حالة غير مرتبطة بخدمة في ملف المريض (تكلفتها {money(statement.totals.unlinkedLabTotal)} ج.م). اسمها يظهر من الحالة نفسها، لكن تحصيلها غير معروف ولا يدخل إجمالي المحصل. اربط الخدمة من بطاقة الحالة ليظهر التحصيل.</p>}
        {statement.undatedCases > 0 && <p className="is-warning">{statement.undatedCases} حالة بدون تاريخ صالح لا تدخل أي شهر (تكلفتها {money(statement.undatedLabTotal)} ج.م). راجع تاريخها من بطاقة الحالة.</p>}
      </div>
    </div>
  </div>;
};
