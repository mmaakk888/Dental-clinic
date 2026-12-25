import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import {useAppointmentDialog} from '../appointments/useAppointmentDialog';
import {useDialogDraftClose} from '../common/useDialogCloseGuard';
import { 
  Search, 
  ContactRound,
  UserPlus, 
  Edit3, 
  MessageCircle, 
  Trash2, 
  Phone, 
  X, 
  MoreVertical, 
  Calendar, 
  DollarSign, 
  Activity, 
  PhoneCall, 
  FileText, 
  Plus,
  Copy,
  Microscope,
  CreditCard,
  SlidersHorizontal,
  ChevronDown, Users } from 'lucide-react';
import { Patient, NavigationOrigin, Appointment, LabCase, User, ClinicContact } from '../../types';
import { useToastAndConfirm } from '../common/ToastAndConfirm';
import { useConfirmedAction } from '../common/useConfirmedAction';
import { canPerformAction } from '../../utils/rbac';
import { EmptyState } from '../common/EmptyState';
import { getPatientFinancialSummary } from '../../utils/financials';
import { findPatientDuplicates, type PatientDuplicateMatch } from '../../utils/patientDuplicates';
import { cleanEgyptianPhone, getWhatsAppUrl as buildWhatsAppUrl } from '../../utils/whatsappUtils';
import { appointmentTimeMinutes, findAppointmentConflicts, isValidAppointmentDate } from '../appointments/appointmentScheduling';
import { createPatientDirectoryIndex, normalizeDirectoryDigits, searchPatientDirectory, type PatientDirectorySort } from '../../utils/patientDirectory';
import { createPatientRegistrationIndex, findPatientRegistrationMatches, getNextPatientFileNo } from '../../utils/patientRegistration';
import './patientDirectory.css';
import {isTreatmentOngoing} from '../../utils/clinicalWorkflow';
import DateField from '../common/DateField';
import { formatDateDMY } from '../../utils/dateFormat';

const clinicDateFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' });
const clinicToday = () => clinicDateFormatter.format(new Date());
const normalizeDigits = normalizeDirectoryDigits;
const emptyAppointments: Appointment[] = [];
const emptyLabCases: LabCase[] = [];
const emptyContacts: ClinicContact[] = [];

interface PatientsViewProps {
  nextFileNo?: string;
  patients: Patient[];
  contacts?: ClinicContact[];
  appointments?: Appointment[];
  labCases?: LabCase[];
  isPrivacyMode?: boolean;
  currentUser?: User | null;
  /** Cloud entry supplies presentation capabilities, never a fabricated local User. */
  capabilities?: { viewBalances: boolean; editPatients: boolean; manageAppointments: boolean; deletePatients: boolean; viewPatients: boolean };
  createRequest?: number;
  onEditorChange?: (open: boolean) => void;
  onSelectPatient: (patientId: string, origin: NavigationOrigin) => void;
  onSavePatient: (patientData: Omit<Patient, 'sessions' | 'payments'>, originalId?: string) => string | void | Promise<string | void>;
  onDeletePatient: (patientId: string) => void | Promise<void>;
  onSaveAppointment?: (appt: Omit<Appointment, 'id'> & { id?: string }) => void | Promise<void>;
  onBackToHome: () => void;
  onOpenContacts?: () => void;
}

type FilterChip = 'all' | 'todayAppt' | 'ongoing' | 'debt' | 'allergy' | 'lab' | 'noAppt';

// Utility for highlighting matching search substrings
const highlightText = (text: string, query: string) => {
  if (!query || !query.trim() || !text) return text;
  const q = normalizeDigits(query.trim().replace(/^#\s*/, '')).toLowerCase();
  const lower = normalizeDigits(text).toLowerCase();
  const index = lower.indexOf(q);
  if (index === -1) return text;

  const before = text.substring(0, index);
  const match = text.substring(index, index + q.length);
  const after = text.substring(index + q.length);

  return (
    <>
      {before}
      <mark className="bg-amber-200/90 text-amber-950 font-black rounded px-0.5 py-0 leading-none">
        {match}
      </mark>
      {after}
    </>
  );
};

export const PatientsView: React.FC<PatientsViewProps> = React.memo(({
  nextFileNo,
  patients,
  contacts = emptyContacts,
  appointments = emptyAppointments,
  labCases = emptyLabCases,
  isPrivacyMode = true,
  currentUser,
  capabilities,
  createRequest = 0,
  onEditorChange,
  onSelectPatient,
  onSavePatient,
  onDeletePatient,
  onSaveAppointment,
  onOpenContacts
}: PatientsViewProps) => {
  const { showToast, askConfirm, validationFail } = useToastAndConfirm();
  const { saving, run } = useConfirmedAction();
  const canViewRemainingBalance = capabilities ? capabilities.viewBalances : canPerformAction(currentUser ?? null, 'view_remaining_balance');
  
  // Search & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [activeFilter, setActiveFilter] = useState<FilterChip>('all');
  const [sortOrder, setSortOrder] = useState<PatientDirectorySort>('fileDesc');
  const showAmounts = !isPrivacyMode && canViewRemainingBalance;
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  useEffect(() => { if (!canViewRemainingBalance && activeFilter === 'debt') setActiveFilter('all'); }, [canViewRemainingBalance, activeFilter]);

  // Modals & Bottom Sheets State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [duplicateMatches, setDuplicateMatches] = useState<PatientDuplicateMatch[] | null>(null);
  const [pendingSave, setPendingSave] = useState<null | (() => void)>(null);
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null);

  // Bound mounted cards; reveal more explicitly instead of mounting the full directory.
  const [visibleCount, setVisibleCount] = useState(30);

  useEffect(() => {
    setVisibleCount(30);
  }, [deferredSearchQuery, activeFilter, sortOrder]);

  // Options Bottom Sheet State
  const [activeBottomSheetPatient, setActiveBottomSheetPatient] = useState<Patient | null>(null);

  // Quick Appointment Modal State
  const [quickApptPatient, setQuickApptPatient] = useState<Patient | null>(null);
  const [quickApptDate, setQuickApptDate] = useState<string>(clinicToday());
  const [quickApptTime, setQuickApptTime] = useState<string>('10:00');
  const [quickApptService, setQuickApptService] = useState<string>('كشف واستشارة أسنان');

  // Lock body scroll when modals or bottom sheet are open
  useEffect(() => {
    if (isModalOpen || activeBottomSheetPatient || quickApptPatient) {
      document.body.classList.add('modal-open');
    } else {
      document.body.classList.remove('modal-open');
    }
    return () => {
      document.body.classList.remove('modal-open');
    };
  }, [isModalOpen, activeBottomSheetPatient, quickApptPatient]);

  // Form State for Add / Edit Patient
  const [fileNo, setFileNo] = useState('');
  useEffect(()=>{if(isModalOpen&&!editingPatient&&nextFileNo)setFileNo(nextFileNo);},[isModalOpen,editingPatient,nextFileNo]);
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [age, setAge] = useState<number | ''>('');
  const [allergy, setAllergy] = useState('');
  const [showMedicalField, setShowMedicalField] = useState(false);
  const [notes, setNotes] = useState('');
  const closePatientEditor = useDialogDraftClose(isModalOpen, saving, () => setIsModalOpen(false), { fileNo, name, mobile, age, allergy, notes });
  const closeQuickAppointment = useDialogDraftClose(!!quickApptPatient, saving, () => setQuickApptPatient(null), { quickApptDate, quickApptTime, quickApptService });
  const patientEditorDialogRef = useAppointmentDialog(isModalOpen, closePatientEditor);
  const quickAppointmentRef = useAppointmentDialog(!!quickApptPatient, closeQuickAppointment);
  const patientOptionsRef = useAppointmentDialog(!!activeBottomSheetPatient, () => setActiveBottomSheetPatient(null));
  const registrationIndex = useMemo(() => createPatientRegistrationIndex(patients, contacts), [patients, contacts]);
  const registrationWarnings = useMemo(() => isModalOpen ? findPatientRegistrationMatches(registrationIndex,
    { name, mobile }, { excludePatientId: editingPatient?.id }) : [], [isModalOpen, registrationIndex, name, mobile, editingPatient?.id]);

  const handleOpenAddModal = () => {
    setEditingPatient(null);
    setFileNo(nextFileNo || getNextPatientFileNo(patients));
    setName('');
    setMobile('');
    setAge('');
    setAllergy('');
    setShowMedicalField(false);
    setNotes('');
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (p: Patient, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveBottomSheetPatient(null);
    setEditingPatient(p);
    setFileNo(p.id);
    setName(p.name);
    setMobile(p.mobile);
    setAge(p.age ?? '');
    setAllergy(p.allergy || '');
    setShowMedicalField(false);
    setNotes(p.notes || '');
    setIsModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    if (!fileNo.trim()) {
      validationFail('patientModal', 'input-fileNo', 'يرجى إدخال رقم الملف');
      return;
    }

    if (!name.trim()) {
      validationFail('patientModal', 'input-name', 'يرجى إدخال اسم المريض الثلاثي');
      return;
    }

    const typedFileNo = normalizeDigits(fileNo.trim()).replace(/[^0-9]/g, '');
    if (!editingPatient && (!/^[0-9]{1,10}$/.test(typedFileNo) || parseInt(typedFileNo, 10) <= 0)) {
      validationFail('patientModal', 'input-fileNo', 'رقم الملف يجب أن يكون رقمًا موجبًا (مثال: 427)');
      return;
    }

    const savedFileNo = editingPatient?.id || typedFileNo;
    const isDuplicate = patients.some(
      p => normalizeDigits(p.id.trim()) === normalizeDigits(savedFileNo) && (!editingPatient || editingPatient.id !== p.id)
    );
    if (isDuplicate) {
      validationFail('patientModal', 'input-fileNo', `رقم الملف (${savedFileNo}) مستخدم بالفعل لحالة أخرى`);
      return;
    }

    const normalizedPhone = cleanEgyptianPhone(mobile);
    const savedMobile = normalizedPhone.startsWith('20') ? `0${normalizedPhone.slice(2)}` : normalizedPhone;
    if (mobile.trim() && !/^01[0125]\d{8}$/.test(savedMobile)) {
      validationFail('patientModal', 'input-mobile', 'رقم الموبايل يجب أن يتكون من 11 رقمًا ويبدأ بـ 01 (مثل 01012345678)');
      return;
    }

    const parsedAge = age === '' ? null : (typeof age === 'number' ? age : Number(age));
    if (parsedAge !== null && (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120)) {
      validationFail('patientModal', 'input-age', 'اكتب سنًا صحيحًا بين 0 و120 سنة، أو اتركه فارغًا');
      return;
    }

    const todayStr = clinicToday();

    const savePatientRecord = () => { void run(async () => { const actualFileNo = await onSavePatient({
      id: savedFileNo,
      name: name.trim(),
      mobile: savedMobile,
      age: parsedAge,
      gender: editingPatient?.gender,
      firstVisit: editingPatient ? editingPatient.firstVisit : todayStr,
      allergy: allergy.trim(),
      notes: notes.trim()
    }, editingPatient?.id);

    setIsModalOpen(false);
    showToast(editingPatient ? 'تم تحديث بيانات الحالة بنجاح' : 'تم حفظ الحالة والدخول للملف مباشرة', 'success');
    onSelectPatient(typeof actualFileNo === 'string' ? actualFileNo : savedFileNo, 'patients');
    }); };
    // A warning only: a similar file never blocks saving, merges, or changes any file number.
    if (!editingPatient) {
      const duplicates = findPatientDuplicates(patients, { name: name.trim(), mobile: savedMobile });
      if (duplicates.length) {
        setPendingSave(() => savePatientRecord);
        setDuplicateMatches(duplicates);
        return;
      }
    }
    savePatientRecord();
  };

  useEffect(() => { onEditorChange?.(isModalOpen || !!quickApptPatient); return () => onEditorChange?.(false); }, [isModalOpen, quickApptPatient, onEditorChange]);
  useEffect(() => { if (createRequest > 0) handleOpenAddModal(); }, [createRequest]);

  const handleDelete = (p: Patient, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActiveBottomSheetPatient(null);
    askConfirm({
      title: 'حذف ملف الحالة',
      message: `هل أنت متأكد من حذف ملف المريض (${p.name}) رقم (${p.id}) بكل جلساته ومدفوعاته؟ لن يتم إعادة ترقيم باقي الملفات.`,
      confirmLabel: 'حذف الملف',
      tone: 'danger',
      onConfirm: async () => {
        try { await onDeletePatient(p.id); } catch (error) {
          showToast(error instanceof Error ? error.message : 'تعذر حذف الملف.', 'warning');
          return;
        }
        showToast(`تم حذف ملف المريض ${p.name}`, 'warning');
      }
    });
  };

  const getWhatsAppUrl = (mobileNum: string, patientName: string) => {
    return buildWhatsAppUrl(mobileNum, `أهلاً ${patientName}، نتواصل معك من عيادة الأسنان لمتابعة حالتك. نتمنى لك دوام الصحة والعافية.`);
  };

  const handleCopyPhone = async (mobileNum: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!mobileNum) return;
    try {
      await navigator.clipboard.writeText(mobileNum);
      showToast(`تم نسخ رقم الهاتف (${mobileNum})`, 'info');
    } catch {
      showToast('تعذر نسخ رقم الهاتف. يمكنك نسخه من ملف المريض.', 'warning');
    }
  };

  const handleSaveQuickAppt = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickApptPatient || !onSaveAppointment) return;
    if (!isValidAppointmentDate(quickApptDate) || appointmentTimeMinutes(quickApptTime) === null) {
      showToast('حدد تاريخًا ووقتًا صحيحين للموعد', 'warning');
      return;
    }

    const appointment: Omit<Appointment, 'id'> = {
      patientId: quickApptPatient.id,
      fileNo: quickApptPatient.id,
      patientName: quickApptPatient.name,
      mobile: quickApptPatient.mobile,
      date: quickApptDate,
      time: quickApptTime,
      durationMinutes: 30,
      appointmentType: quickApptService,
      status: 'scheduled',
      note: 'حجز سريع من فهرس المرضى',
      isFollowUp: false,
      isWalkIn: false
    };

    const saveAppointment = async () => {
      try {
        await run(async () => { await onSaveAppointment(appointment);
        showToast(`تم حجز موعد للمريض (${quickApptPatient.name}) بتاريخ ${quickApptDate}`, 'success');
        setQuickApptPatient(null);
        });
      } catch (error) {
        showToast(error instanceof Error ? error.message : 'تعذّر حفظ الموعد. راجع البيانات وحاول مرة أخرى.', 'error');
      }
    };
    if (findAppointmentConflicts(appointments, quickApptDate, quickApptTime).length) {
      askConfirm({ title: 'موعد متعارض', message: 'يتداخل وقت الحجز مع موعد آخر مسجل. هل تريد تأكيد الحجز رغم التعارض؟', confirmLabel: 'تأكيد الحجز', tone: 'warning', onConfirm: saveAppointment });
    } else saveAppointment();
  };

  const todayStr = clinicToday();

  const directoryIndex = useMemo(() => createPatientDirectoryIndex(patients), [patients]);

  // Financial histories depend on patient records, not appointment or lab changes.
  const patientSummaries = useMemo(() => new Map(patients.map(p => {
    const totalRemain = getPatientFinancialSummary(p).totalRemaining;
    const hasAllergy = Boolean(p.allergy && p.allergy.trim());
    const hasIncompleteTreatment = p.sessions ? p.sessions.some(isTreatmentOngoing) : false;
    const lastSessionDate = (p.sessions || []).reduce<string | undefined>((latest, session) =>
      session.date && (!latest || session.date > latest) ? session.date : latest, undefined);

    return [p.id, {
      totalRemain,
      hasAllergy,
      hasIncompleteTreatment,
      lastSessionDate,
      sessionCount: p.sessions?.length || 0
    }] as const;
  })), [patients]);
  const patientMetrics = useMemo(() => {
    const todayPatients = new Set(appointments.filter(a => a.date === todayStr && !['cancelled', 'no_show', 'apologized'].includes(a.status)).flatMap(a => [a.patientId, a.fileNo].filter(Boolean)));
    const labPatients = new Set(labCases.filter(c => !['completed','delivered'].includes(c.status)).map(c => c.patientId));
    return new Map(patients.map(patient => [patient.id, { ...patientSummaries.get(patient.id)!,
      hasTodayAppointment: todayPatients.has(patient.id), hasLabCase: labPatients.has(patient.id) }]));
  }, [patients, patientSummaries, appointments, labCases, todayStr]);
  const getPatientMetrics = (p: Patient) => patientMetrics.get(p.id)!;

  // Compute dynamic counters for all filter chips
  const filterCounts = useMemo(() => {
    let todayAppt = 0;
    let ongoing = 0;
    let debt = 0;
    let allergy = 0;
    let lab = 0;
    let noAppt = 0;

    patients.forEach(p => {
      const m = getPatientMetrics(p);
      if (m.hasTodayAppointment) todayAppt++;
      else noAppt++;

      if (m.hasIncompleteTreatment) ongoing++;
      if (m.totalRemain > 0) debt++;
      if (m.hasAllergy) allergy++;
      if (m.hasLabCase) lab++;
    });

    return {
      all: patients.length,
      todayAppt,
      ongoing,
      debt,
      allergy,
      lab,
      noAppt
    };
  }, [patients, patientMetrics]);

  // Query fields and matching scores are computed once, using the reusable index.
  const filteredPatients = useMemo(() => {
    return searchPatientDirectory<Patient>(directoryIndex, deferredSearchQuery.trim(), sortOrder, p => {
      const metrics = getPatientMetrics(p);
      if (activeFilter === 'todayAppt' && !metrics.hasTodayAppointment) return false;
      if (activeFilter === 'ongoing' && !metrics.hasIncompleteTreatment) return false;
      if (activeFilter === 'debt' && canViewRemainingBalance && metrics.totalRemain <= 0) return false;
      if (activeFilter === 'allergy' && !metrics.hasAllergy) return false;
      if (activeFilter === 'lab' && !metrics.hasLabCase) return false;
      if (activeFilter === 'noAppt' && metrics.hasTodayAppointment) return false;

      return true;
    });
  }, [directoryIndex, deferredSearchQuery, activeFilter, patientMetrics, canViewRemainingBalance, sortOrder]);

  const canEditPatient = capabilities ? capabilities.editPatients : canPerformAction(currentUser ?? null, 'edit_patient');
  const canBookAppointment = Boolean(onSaveAppointment) && (capabilities ? capabilities.manageAppointments : canPerformAction(currentUser ?? null, 'manage_appointments'));
  const canDeletePatient = capabilities ? capabilities.deletePatients : canPerformAction(currentUser ?? null, 'delete_patient');
  const openQuickAppointment = (patient: Patient) => {
    setActiveBottomSheetPatient(null);
    setQuickApptDate(clinicToday());
    setQuickApptTime('10:00');
    setQuickApptService('كشف واستشارة أسنان');
    setQuickApptPatient(patient);
  };
  const primaryFilters: { id: FilterChip; label: string; icon?: React.ReactNode }[] = [
    { id: 'all', label: 'الكل' },
    { id: 'todayAppt', label: 'مواعيد اليوم', icon: <Calendar /> }
  ];
  const extraFilters: { id: FilterChip; label: string; icon: React.ReactNode }[] = [
    { id: 'ongoing', label: 'علاج جارٍ', icon: <Activity /> },
    { id: 'debt', label: 'رصيد متبقٍ', icon: <DollarSign /> },
    { id: 'lab', label: 'تركيبات', icon: <Microscope /> },
    { id: 'noAppt', label: 'بدون موعد اليوم', icon: <Calendar /> },
    { id: 'allergy', label: 'معلومات طبية مسجّلة', icon: <FileText /> }
  ];
  const renderFilter = (filter: { id: FilterChip; label: string; icon?: React.ReactNode }) => (
    <button key={filter.id} type="button" onClick={() => setActiveFilter(filter.id)}
      aria-pressed={activeFilter === filter.id}
      className={'patients-filter' + (activeFilter === filter.id ? ' patients-filter--active' : '')}>
      {filter.icon}<span>{filter.label}</span><span className="patients-filter-count">{filterCounts[filter.id]}</span>
    </button>
  );

  return (
    <div
      className="patients-directory max-w-7xl mx-auto font-['Cairo',sans-serif] dir-rtl"
    >
      <header className="patients-page-header">
        <div className="patients-page-heading">
          <div>
            <h1>فهرس المرضى</h1>
            <p>{patients.length.toLocaleString('ar-EG')} ملف مسجّل في العيادة</p>
          </div>
        </div>
        <div className="patients-page-actions">
          {onOpenContacts && (capabilities ? capabilities.viewPatients : canPerformAction(currentUser ?? null, 'view_patients')) && <button type="button" onClick={onOpenContacts} className="patients-secondary-button" title="الأسماء والأرقام من الملفات والأرقام المستقلة"><ContactRound aria-hidden="true" /><span>الأرقام</span></button>}
          {canEditPatient && <button type="button" onClick={handleOpenAddModal} className="patients-add-button"><UserPlus /><span>إضافة مريض</span></button>}
        </div>
      </header>

      <section className="patients-search-panel" aria-label="البحث في المرضى">
        <div className="patients-search-heading">
          <label htmlFor="patients-directory-search" className="patients-search-label">البحث في الملفات</label>
          <p id="patients-search-hint">بالاسم أو رقم الملف أو الهاتف</p>
        </div>
        <div className={'patients-search-control' + (isSearchFocused ? ' patients-search-control--focused' : '')}>
          <Search aria-hidden="true" className="patients-search-icon" />
          <input id="patients-directory-search" type="search" autoComplete="off"
            value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
            onFocus={() => setIsSearchFocused(true)} onBlur={() => setIsSearchFocused(false)}
            placeholder="الاسم، رقم الملف، أو الهاتف"
            aria-describedby="patients-search-hint patients-search-results" />
          {searchQuery && <button type="button" onClick={() => setSearchQuery('')} className="patients-search-clear" aria-label="مسح البحث"><X /></button>}
        </div>
        <div className="patients-filter-toolbar">
          <div className="patients-filters-row" aria-label="الفلاتر الرئيسية">{primaryFilters.filter(filter => filter.id !== 'debt' || canViewRemainingBalance).map(renderFilter)}</div>
          <details className="patients-extra-filters">
          <summary><SlidersHorizontal /><span>فلاتر إضافية</span>
            {extraFilters.some(filter => filter.id === activeFilter) && <span className="patients-selected-filter">{extraFilters.find(filter => filter.id === activeFilter)?.label}</span>}
            <ChevronDown className="patients-extra-chevron" />
          </summary>
          <div className="patients-filters-row" aria-label="الفلاتر الإضافية">{extraFilters.filter(filter => filter.id !== 'debt' || canViewRemainingBalance).map(renderFilter)}</div>
          </details>
          {(searchQuery || activeFilter !== 'all') && <button type="button" onClick={() => { setSearchQuery(''); setActiveFilter('all'); }} className="patients-reset-button">مسح البحث والفلاتر</button>}
        </div>
      </section>

      <div className="patients-results-line">
        <p id="patients-search-results" role="status" aria-live="polite"><strong>{filteredPatients.length.toLocaleString('ar-EG')}</strong> {searchQuery || activeFilter !== 'all' ? 'ملف مطابق' : 'ملفات المرضى'}</p>
        <div className="patients-sort-control"><label htmlFor="patients-directory-sort">الترتيب</label>
          <select id="patients-directory-sort" value={sortOrder} onChange={e => setSortOrder(e.target.value as PatientDirectorySort)}>
            <option value="fileDesc">رقم الملف: الأكبر أولًا</option>
            <option value="fileAsc">رقم الملف: الأصغر أولًا</option>
            <option value="name">اسم المريض</option>
          </select>
        </div>
      </div>

      <section className="patients-list" aria-label="قائمة المرضى">
        {filteredPatients.length === 0 ? (
          <EmptyState
            message={searchQuery || activeFilter !== 'all' ? 'لا يوجد مرضى مطابقون للبحث' : 'لا توجد ملفات مرضى بعد'}
            description={searchQuery || activeFilter !== 'all' ? 'جرّب اسمًا أو رقم ملف أو هاتفًا مختلفًا، أو امسح الفلاتر.' : 'أضف أول مريض لبدء تنظيم ملفات العيادة.'}
            ctaLabel={searchQuery || activeFilter !== 'all' ? 'مسح البحث والفلاتر' : canEditPatient ? 'إضافة مريض' : undefined}
            onCtaClick={searchQuery || activeFilter !== 'all' ? () => { setSearchQuery(''); setActiveFilter('all'); } : canEditPatient ? handleOpenAddModal : undefined}
          />
        ) : (
          <>
            <div className="patients-list-body">
              {filteredPatients.slice(0, visibleCount).map(p => {
                const metrics = getPatientMetrics(p);
                return (
                  <article key={p.id} className="patient-directory-row" aria-labelledby={'patient-name-' + p.id}>
                    <button type="button" className="patient-card-open" onClick={() => onSelectPatient(p.id, 'patients')} aria-label={'فتح ملف ' + p.name + '، رقم ' + p.id} />
                    <div className="patient-row-identity">
                      <span className="patient-file-number"><span className="patient-file-number-label">ملف</span><b dir="ltr">{highlightText(p.id, searchQuery)}</b></span>
                      <div className="patient-row-name-group"><h2 id={'patient-name-' + p.id} className="patient-row-name">{highlightText(p.name, searchQuery)}</h2>{p.age != null && <span className="patient-row-age">{p.age} سنة</span>}</div>
                    </div>
                    <div className="patient-row-details"><div className="patient-row-contact">
                      {p.mobile ? <a href={'tel:' + p.mobile} dir="ltr" onClick={e => e.stopPropagation()} aria-label={'الاتصال بـ ' + p.name} className="patient-row-phone"><Phone />{highlightText(p.mobile, searchQuery)}</a> : <span className="patient-row-muted">بدون رقم هاتف</span>}
                    </div>
                    <div className="patient-row-visit"><div><span className="patient-row-mobile-label">{metrics.lastSessionDate ? 'آخر جلسة' : 'أول زيارة'}</span><time dateTime={metrics.lastSessionDate || p.firstVisit || undefined} dir="ltr">{metrics.lastSessionDate || p.firstVisit ? formatDateDMY(metrics.lastSessionDate || p.firstVisit) : 'غير مسجّلة'}</time></div><span className="patient-row-session-count">{metrics.sessionCount ? `${metrics.sessionCount.toLocaleString('ar-EG')} جلسة مسجّلة` : 'لا توجد جلسات بعد'}</span></div></div>
                    <div className="patient-row-status">
                      {metrics.hasTodayAppointment && <span className="patient-status patient-status--today"><Calendar />موعد اليوم</span>}
                      {metrics.hasIncompleteTreatment && <span className="patient-status">علاج جارٍ</span>}
                      {metrics.hasLabCase && <span className="patient-status">تركيبات</span>}
                      {canViewRemainingBalance && metrics.totalRemain > 0 && <span className="patient-status patient-status--balance">{showAmounts ? 'متبقٍ ' + metrics.totalRemain.toLocaleString('ar-EG') + ' ج.م' : 'رصيد متبقٍ'}</span>}
                      {metrics.hasAllergy && <span className="patient-status patient-status--medical" title="توجد معلومات طبية مسجّلة داخل الملف"><FileText />ملاحظة طبية</span>}
                    </div>
                    <button type="button" onClick={e => { e.stopPropagation(); setActiveBottomSheetPatient(p); }} className="patients-icon-button patient-row-options" aria-label={'خيارات ملف ' + p.name}><MoreVertical /></button>
                  </article>
                );
              })}
            </div>
            {visibleCount < filteredPatients.length && <div className="patients-show-more"><button type="button" onClick={() => setVisibleCount(prev => prev + 30)} className="patients-secondary-button">عرض المزيد ({filteredPatients.length - visibleCount} مريض)</button></div>}
          </>
        )}
      </section>

      {/* 5. Touch Options Bottom Sheet (قائمة الخيارات السريعة للمريض) */}
      {activeBottomSheetPatient && (
        <div className="clinic-modal-overlay fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 animate-fadeIn">
          <div ref={patientOptionsRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="خيارات ملف المريض" className="clinic-modal-sheet fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-3xl shadow-2xl border-t border-slate-200/90 p-4 sm:p-5 max-w-lg mx-auto animate-slideUp font-cairo dir-rtl max-h-[90dvh] overflow-y-auto pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3">
            {/* Drag Handle & Patient Header */}
            <div className="relative pb-2 border-b border-slate-100">
              <div className="w-12 h-1 bg-slate-200 rounded-full mx-auto mb-3" />
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-base sm:text-lg text-slate-900 font-tajawal">
                      {activeBottomSheetPatient.name}
                    </h3>
                    <span className="px-2 py-0.5 bg-purple-100 text-purple-800 font-mono font-bold text-xs rounded-md border border-purple-200">
                      #{activeBottomSheetPatient.id}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {activeBottomSheetPatient.mobile || 'بدون رقم هاتف'}{activeBottomSheetPatient.age != null ? ` • ${activeBottomSheetPatient.age} سنة` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveBottomSheetPatient(null)}
                  className="w-8.5 h-8.5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-all active:scale-95 shrink-0 min-h-[44px] sm:min-h-0 cursor-pointer"
                  title="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Bottom Sheet Actions List */}
            <div className="space-y-1.5 pt-1">
              {/* 1. Open Patient File */}
              <button
                type="button"
                onClick={() => {
                  const id = activeBottomSheetPatient.id;
                  setActiveBottomSheetPatient(null);
                  onSelectPatient(id, 'patients');
                }}
                className="w-full text-right p-3 rounded-2xl bg-slate-50 hover:bg-purple-50 text-slate-900 hover:text-purple-900 flex items-center gap-3 transition-colors cursor-pointer font-bold text-xs sm:text-sm font-tajawal min-h-[48px] active:scale-[0.99] border border-slate-200/60"
              >
                <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0">
                  <FileText className="w-4.5 h-4.5" />
                </div>
                <span>فتح الملف الطبي الكامل</span>
              </button>

              {/* 2. Edit Patient Info */}
              {canEditPatient && <button
                type="button"
                onClick={() => handleOpenEditModal(activeBottomSheetPatient)}
                className="w-full text-right p-3 rounded-2xl bg-slate-50 hover:bg-slate-100 text-slate-900 flex items-center gap-3 transition-colors cursor-pointer font-bold text-xs sm:text-sm font-tajawal min-h-[48px] active:scale-[0.99] border border-slate-200/60"
              >
                <div className="w-9 h-9 rounded-xl bg-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                  <Edit3 className="w-4.5 h-4.5" />
                </div>
                <span>تعديل البيانات الأساسية</span>
              </button>}

              {/* 3. Book New Appointment */}
              {canBookAppointment && <button
                type="button"
                onClick={() => {
                  openQuickAppointment(activeBottomSheetPatient);
                }}
                className="w-full text-right p-3 rounded-2xl bg-slate-50 hover:bg-sky-50 text-slate-900 hover:text-sky-900 flex items-center gap-3 transition-colors cursor-pointer font-bold text-xs sm:text-sm font-tajawal min-h-[48px] active:scale-[0.99] border border-slate-200/60"
              >
                <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                  <Calendar className="w-4.5 h-4.5" />
                </div>
                <span>حجز موعد جديد</span>
              </button>}

              {/* 4. Record Payment / Account */}
              <button
                type="button"
                onClick={() => {
                  const id = activeBottomSheetPatient.id;
                  setActiveBottomSheetPatient(null);
                  onSelectPatient(id, 'patients');
                }}
                className="w-full text-right p-3 rounded-2xl bg-slate-50 hover:bg-emerald-50 text-slate-900 hover:text-emerald-900 flex items-center gap-3 transition-colors cursor-pointer font-bold text-xs sm:text-sm font-tajawal min-h-[48px] active:scale-[0.99] border border-slate-200/60"
              >
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <CreditCard className="w-4.5 h-4.5" />
                </div>
                <span>فتح الملف لمراجعة الحساب</span>
              </button>

              {/* 5. Phone Call & WhatsApp options if mobile exists */}
              {activeBottomSheetPatient.mobile && (
                <>
                  <a
                    href={`tel:${activeBottomSheetPatient.mobile}`}
                    onClick={() => setActiveBottomSheetPatient(null)}
                    className="w-full text-right p-3 rounded-2xl bg-slate-50 hover:bg-blue-50 text-slate-900 hover:text-blue-900 flex items-center gap-3 transition-colors cursor-pointer font-bold text-xs sm:text-sm font-tajawal min-h-[48px] active:scale-[0.99] border border-slate-200/60"
                  >
                    <div className="w-9 h-9 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                      <PhoneCall className="w-4.5 h-4.5" />
                    </div>
                    <span>اتصال هاتفي ({activeBottomSheetPatient.mobile})</span>
                  </a>

                  <a
                    href={getWhatsAppUrl(activeBottomSheetPatient.mobile, activeBottomSheetPatient.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setActiveBottomSheetPatient(null)}
                    className="w-full text-right p-3 rounded-2xl bg-slate-50 hover:bg-emerald-50 text-slate-900 hover:text-emerald-900 flex items-center gap-3 transition-colors cursor-pointer font-bold text-xs sm:text-sm font-tajawal min-h-[48px] active:scale-[0.99] border border-slate-200/60"
                  >
                    <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                      <MessageCircle className="w-4.5 h-4.5" />
                    </div>
                    <span>مراسلة عبر واتساب</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => {
                      handleCopyPhone(activeBottomSheetPatient.mobile);
                      setActiveBottomSheetPatient(null);
                    }}
                    className="w-full text-right p-3 rounded-2xl bg-slate-50 hover:bg-slate-100 text-slate-900 flex items-center gap-3 transition-colors cursor-pointer font-bold text-xs sm:text-sm font-tajawal min-h-[48px] active:scale-[0.99] border border-slate-200/60"
                  >
                    <div className="w-9 h-9 rounded-xl bg-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                      <Copy className="w-4.5 h-4.5" />
                    </div>
                    <span>نسخ رقم الهاتف</span>
                  </button>
                </>
              )}

              {/* 6. Delete Patient (Only visible for doctor role) */}
              {canDeletePatient && (
                <button
                  type="button"
                  onClick={() => handleDelete(activeBottomSheetPatient)}
                  className="w-full text-right p-3 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 flex items-center gap-3 transition-colors cursor-pointer font-bold text-xs sm:text-sm font-tajawal min-h-[48px] active:scale-[0.99] border border-rose-200/80 mt-2"
                >
                  <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                    <Trash2 className="w-4.5 h-4.5" />
                  </div>
                  <span>حذف ملف الحالة كلياً</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 6. Quick Appointment Modal */}
      {quickApptPatient && (
        <div className="clinic-modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4 animate-fadeIn">
          <div ref={quickAppointmentRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="patient-quick-appointment-title" className="clinic-modal-panel bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 shadow-2xl border border-slate-200 space-y-4 relative font-cairo dir-rtl max-h-[90dvh] overflow-y-auto modal-scroll">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 id="patient-quick-appointment-title" className="font-black text-base text-slate-900 font-tajawal">
                  حجز موعد للمريض: {quickApptPatient.name}
                </h3>
                <span className="text-xs text-slate-500 font-medium">رقم الملف: #{quickApptPatient.id}</span>
              </div>
              <button
                type="button"
                disabled={saving} onClick={closeQuickAppointment}
                aria-label="إغلاق حجز الموعد"
                className="w-11 h-11 shrink-0 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickAppt} className="space-y-3"><fieldset disabled={saving} className="contents">
              <div>
                <label htmlFor="patient-quick-appointment-date" className="block text-sm font-bold text-slate-700 mb-1">تاريخ الموعد</label>
                <DateField
                  id="patient-quick-appointment-date"
                  value={quickApptDate}
                  onChange={(iso: string) => setQuickApptDate(iso)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold"
                  required
                />
              </div>

              <div>
                <label htmlFor="patient-quick-appointment-time" className="block text-sm font-bold text-slate-700 mb-1">وقت الموعد</label>
                <input
                  id="patient-quick-appointment-time"
                  type="time"
                  value={quickApptTime}
                  onChange={e => setQuickApptTime(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold"
                  required
                />
              </div>

              <div>
                <label htmlFor="patient-quick-appointment-service" className="block text-sm font-bold text-slate-700 mb-1">نوع الإجراء أو الخدمة</label>
                <input
                  id="patient-quick-appointment-service"
                  type="text"
                  value={quickApptService}
                  onChange={e => setQuickApptService(e.target.value)}
                  placeholder="مثال: كشف، حشو، خلع، متابعة..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl text-xs font-bold"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={saving} onClick={closeQuickAppointment}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer min-h-[44px]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-md transition-all cursor-pointer min-h-[44px]"
                >
                  تأكيد الحجز
                </button>
              </div>
            </fieldset></form>
          </div>
        </div>
      )}

      {/* 7. Patient Add/Edit Modal */}
      {isModalOpen && (
        <div className="clinic-modal-overlay fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 backdrop-blur-xs p-0 sm:p-4 animate-fadeIn">
          <div
            id="patientModal"
            ref={patientEditorDialogRef} role="dialog" aria-modal="true" aria-label={editingPatient ? 'تعديل بيانات المريض' : 'إضافة مريض'} tabIndex={-1}
            className="clinic-modal-panel bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4 relative max-h-[92dvh] sm:max-h-[90dvh] overflow-y-auto modal-scroll font-cairo dir-rtl"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-base sm:text-lg font-black text-purple-950 font-tajawal">
                {editingPatient ? `تعديل ملف المريض #${editingPatient.id}` : 'إضافة مريض'}
              </h2>
              <button
                type="button"
                disabled={saving} onClick={closePatientEditor}
                className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer min-h-[44px]"
              >
                إلغاء وإغلاق
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-3.5"><fieldset disabled={saving} className="contents">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    رقم الملف {editingPatient ? 'الحالي' : ''} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    id="input-fileNo"
                    type="text"
                    readOnly={!!editingPatient}
                    inputMode="numeric"
                    maxLength={10}
                    value={fileNo}
                    onChange={(event) => setFileNo(normalizeDigits(event.target.value).replace(/[^0-9]/g, ''))}
                    placeholder={editingPatient ? 'رقم الملف' : 'مثال: 427'}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-purple-600 focus:bg-white"
                  />
                  {editingPatient
                    ? <p className="patient-file-number-hint">رقم الملف لا يتغيّر بعد الحفظ.</p>
                    : <p className="patient-file-number-hint">اكتب الرقم المكتوب على ملف المريض الورقي، أو اتركه ليتحدد تلقائيًا بعد آخر رقم.</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    تاريخ الدخول
                  </label>
                  <input
                    type="text"
                    disabled
                    value={formatDateDMY(editingPatient ? editingPatient.firstVisit : clinicToday())}
                    className="w-full px-3.5 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-500 cursor-not-allowed"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  الاسم الثلاثي للمريض <span className="text-rose-500">*</span>
                </label>
                <input
                  id="input-name"
                  type="text"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  placeholder="مثال: أحمد عبد الله محمود"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold focus:outline-none focus:border-purple-600 focus:bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    رقم الموبايل (مصر)
                  </label>
                  <input
                    id="input-mobile"
                    type="tel"
                    value={mobile}
                    onChange={e => setMobile(e.target.value)}
                    placeholder="01012345678"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-purple-600 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    السن (بالسنوات)
                  </label>
                  <input
                    id="input-age"
                    type="number"
                    min="0"
                    max="120"
                    step="1"
                    value={age}
                    onChange={e => setAge(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="مثال: 32"
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs font-mono font-bold focus:outline-none focus:border-purple-600 focus:bg-white"
                  />
                </div>
              </div>

              {registrationWarnings.length > 0 && <section className="patient-registration-warnings" role="status" aria-label="مراجعة أسماء وأرقام موجودة">
                <h3>راجع السجلات الموجودة قبل حفظ الملف</h3>
                <p>تطابق الرقم أو تشابه الاسم تنبيه فقط؛ قد تستخدم الأسرة رقمًا واحدًا. لا يتم دمج أو تعديل أي سجل تلقائيًا.</p>
                <ul>{registrationWarnings.map(match => <li key={`${match.source}:${match.id}`}>
                  <div><strong dir="auto">{match.name}</strong><span>{match.source === 'patient' ? <>ملف <bdi>#{match.fileNo}</bdi></> : 'جهة اتصال محفوظة'}</span><small>{match.reason === 'name' ? 'اسم مشابه · راجع الهوية' : match.reason === 'phone-and-name' ? 'نفس رقم الموبايل واسم مشابه' : 'نفس رقم الموبايل'}</small></div>
                  {match.source === 'patient' && <button type="button" disabled={saving} onClick={() => askConfirm({ title: `فتح الملف #${match.fileNo}؟`, message: 'سيُفتح الملف الموجود بدل متابعة هذه المسودة. لم يُحفظ ملف جديد أو تُدمج بيانات.', confirmLabel: 'فتح الملف الموجود', tone: 'warning', onConfirm: () => { setIsModalOpen(false); onSelectPatient(match.id, 'patients'); } })}>فتح الملف</button>}
                </li>)}</ul>
                <small>يمكنك الاستمرار وحفظ ملف مستقل بعد مراجعة الاسم والرقم.</small>
              </section>}

              <div className="optional-medical-field">
                <button type="button" onClick={() => setShowMedicalField(value => !value)} aria-expanded={showMedicalField} aria-controls="patient-optional-medical-field" className="optional-medical-trigger">
                  <Plus aria-hidden="true" /><span>{allergy.trim() ? 'عرض أو تعديل المعلومة الطبية المسجّلة' : 'إضافة حساسية أو ملاحظة طبية'}</span><small>اختياري</small><ChevronDown aria-hidden="true" />
                </button>
                {!showMedicalField && allergy.trim() && <p className="optional-medical-saved">توجد معلومة طبية محفوظة في الملف.</p>}
                {showMedicalField && <div id="patient-optional-medical-field" className="optional-medical-content">
                  <label htmlFor="input-allergy">الحساسية أو الملاحظة الطبية</label>
                  <textarea id="input-allergy" value={allergy} onChange={e => setAllergy(e.target.value)} rows={2}
                    placeholder="اكتب المعلومة التي تحتاج مراعاتها أثناء العلاج" />
                  <button type="button" onClick={() => setShowMedicalField(false)} className="optional-medical-hide">إخفاء الحقل</button>
                </div>}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  ملاحظات عامة عن الحالة
                </label>
                <textarea
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  rows={2}
                  placeholder="أكتب أي ملاحظات إضافية يفضل تذكرها..."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-xs sm:text-sm font-medium focus:outline-none focus:border-purple-600 focus:bg-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  disabled={saving} onClick={closePatientEditor}
                  className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer min-h-[44px]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold shadow-md shadow-purple-900/20 transition-all cursor-pointer min-h-[44px]"
                >
                  {editingPatient ? 'حفظ التعديلات' : 'إنشاء الملف'}
                </button>
              </div>
            </fieldset></form>
          </div>
        </div>
      )}


      {duplicateMatches && (
        <div className="clinic-modal-overlay fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" dir="rtl" role="dialog" aria-modal="true" aria-labelledby="duplicate-title">
          <div className="clinic-modal-panel w-full sm:max-w-lg bg-white rounded-t-3xl sm:rounded-2xl shadow-xl max-h-[85dvh] overflow-y-auto">
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0"><Users className="w-5 h-5" /></span>
                <div className="min-w-0">
                  <h2 id="duplicate-title" className="text-base sm:text-lg font-black text-slate-900">فيه ملف قريب من ده</h2>
                  <p className="text-xs sm:text-sm text-slate-600 font-medium leading-6 mt-1">راجع الملفات دي قبل ما تكمل. لو المريض مختلف، كمّل عادي — هيتعمل ملف جديد برقم جديد، ومفيش أي دمج أو تغيير في أرقام الملفات.</p>
                </div>
              </div>
              <ul className="space-y-2">
                {duplicateMatches.slice(0, 5).map(match => {
                  const reason = [match.reasons.includes('phone') ? 'نفس الموبايل' : '', match.reasons.includes('name') ? 'اسم قريب' : ''].filter(Boolean).join(' · ');
                  return (
                    <li key={match.id} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 sm:flex-nowrap sm:gap-3">
                        <span className="order-1 w-14 shrink-0 rounded-xl bg-white border border-slate-200 py-1.5 text-center">
                          <span className="block text-[9px] font-bold text-slate-500 leading-none">ملف</span>
                          <span className="block text-sm font-black text-slate-900 leading-tight mt-1">{match.id}</span>
                        </span>
                        <span className="order-2 ms-auto shrink-0 rounded-full bg-indigo-50 text-indigo-700 text-[10px] font-bold px-2.5 py-1 leading-none whitespace-nowrap sm:order-3 sm:ms-0">{reason}</span>
                        <div className="order-3 w-full min-w-0 sm:order-2 sm:w-auto sm:flex-1">
                          <p className="text-sm font-bold text-slate-900 leading-6 whitespace-nowrap sm:whitespace-normal">{match.name}</p>
                          <p className="text-[11px] font-semibold text-slate-500 leading-5" dir="ltr" style={{ textAlign: 'right' }}>{match.mobile || 'بدون رقم'}</p>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {duplicateMatches.length > 5 && <p className="text-[11px] text-slate-500 font-bold">و{duplicateMatches.length - 5} ملف آخر مشابه.</p>}
              <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
                <button type="button" className="flex-1 min-h-[48px] rounded-xl bg-slate-100 text-slate-700 text-sm font-bold" onClick={() => { setDuplicateMatches(null); setPendingSave(null); }}>إلغاء</button>
                <button type="button" className="flex-1 min-h-[48px] rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-sm font-bold shadow-md shadow-purple-900/20" onClick={() => { const proceed = pendingSave; setDuplicateMatches(null); setPendingSave(null); proceed?.(); }}>إنشاء ملف جديد</button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
});

PatientsView.displayName = 'PatientsView';
