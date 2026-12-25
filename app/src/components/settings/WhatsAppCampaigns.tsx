import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ExternalLink, Filter, ImagePlus, Info, Link, Plus, Search, Send, Users, X } from 'lucide-react';
import { Appointment, Campaign, CampaignRecipientStatus, CampaignType, ClinicContact, Patient, WhatsappSettings } from '../../types';
import { extraMessageTemplates } from '../../utils/whatsappUtils';
import { matchesCampaignRecipient } from '../../utils/campaigns';
import { CAMPAIGN_TYPES, campaignAudience, campaignClinicalFacts, campaignProgress, campaignRecipientEligible, campaignRecipientMatchesAudience, campaignTypeTitle } from '../../utils/campaignAudience';
import { WhatsAppComposer } from '../patient/WhatsAppComposer';
import { useToastAndConfirm } from '../common/ToastAndConfirm';
import type { WhatsAppSendAuthorization, ProtectedWhatsAppActions } from '../../utils/whatsappSafety';
import './WhatsAppManagement.css';

interface Props {
  patients: Patient[];
  contacts?: ClinicContact[];
  appointments?: Appointment[];
  settings: WhatsappSettings;
  campaigns: Campaign[];
  clinicName: string;
  canViewPatientFinance?: boolean;
  onSave: (settings: WhatsappSettings) => void | Promise<void>;
  onSaveCampaign: (campaign: Campaign) => void | Promise<void>;
  onRecordRecipient: (campaignId: string, phone: string, status: CampaignRecipientStatus) => void | Promise<void>;
  onArchiveCampaign?: (campaignId: string) => void | Promise<void>;
  onAuthorizeSend?: (request: WhatsAppSendAuthorization) => void;
  cloudActions?: ProtectedWhatsAppActions;
  readSettings?: () => WhatsappSettings;
  onDirtyChange?: (dirty: boolean) => void;
}

type View = 'list' | 'build' | 'run';
const STATUS_TITLES: Record<CampaignRecipientStatus, string> = {
  pending: 'بانتظار الإرسال', sent: 'أرسلت يدويًا', skipped: 'تخطٍّ', replied: 'ردّ', failed: 'تعذّر', optedOut: 'إيقاف الرسائل'
};
const STATUS_ACTIONS: Array<{ key: CampaignRecipientStatus; title: string }> = [
  { key: 'sent', title: 'تم الإرسال' }, { key: 'skipped', title: 'تخطي' }, { key: 'replied', title: 'ردّ' },
  { key: 'failed', title: 'تعذّر' }, { key: 'optedOut', title: 'إيقاف الرسائل' }
];
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const templateFor = (type: CampaignType) => CAMPAIGN_TYPES.find(item => item.key === type)?.template ?? 'greeting';

export function WhatsAppCampaigns(props: Props) {
  const { patients, contacts = [], appointments = [], settings, campaigns = [], clinicName, onSave, onSaveCampaign, onRecordRecipient, onArchiveCampaign } = props;
  const { askConfirm } = useToastAndConfirm();
  const [view, setView] = useState<View>('list');
  const [openId, setOpenId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<CampaignType>('offer');
  const [message, setMessage] = useState(settings?.templates?.offer ?? extraMessageTemplates.offer.text);
  const [link, setLink] = useState('');
  const [notVisitedMonths, setNotVisitedMonths] = useState<number | null>(null);
  const [serviceType, setServiceType] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [savingConsent, setSavingConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [consentBusy, setConsentBusy] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [pendingName, setPendingName] = useState('');

  const consent = settings?.campaignConsent ?? {};
  const optOut = settings?.messageOptOut ?? {};
  const serviceNames = useMemo(() => {
    const names = new Set<string>();
    for (const patient of patients) for (const session of patient.sessions ?? []) {
      if (session.type) names.add(session.type);
      for (const service of session.services ?? []) if (service.name) names.add(service.name);
    }
    return [...names].sort((a, b) => a.localeCompare(b, 'ar'));
  }, [patients]);

  const audience = useMemo(() => campaignAudience({
    patients, contacts, consent, optOut, type,
    filter: { notVisitedMonths, serviceType },
    today: todayISO()
  }), [patients, contacts, consent, optOut, type, notVisitedMonths, serviceType]);

  const clinicalFacts = useMemo(() => campaignClinicalFacts(patients), [patients]);
  // Everyone in the filter stays visible so consent can be recorded; only eligible numbers can be picked.
  const listed = audience.recipients.filter(recipient => matchesCampaignRecipient(recipient, search)
    && campaignRecipientMatchesAudience(recipient, clinicalFacts, { notVisitedMonths, serviceType }, todayISO()));
  const chosen = audience.eligible.filter(recipient => selected.includes(recipient.phone));
  const openCampaign = campaigns.find(campaign => campaign.id === openId) ?? null;
  const progress = openCampaign ? campaignProgress(openCampaign.recipients) : null;
  const current = openCampaign?.recipients.find(recipient => recipient.phone === active) ?? null;
  const nextPending = openCampaign?.recipients.find(recipient => recipient.status === 'pending') ?? null;

  useEffect(() => {
    if (!imageFile) { setImagePreview(''); return; }
    const source = URL.createObjectURL(imageFile);
    setImagePreview(source);
    return () => URL.revokeObjectURL(source);
  }, [imageFile]);
  useEffect(() => { setSelected(ids => ids.filter(phone => audience.eligible.some(recipient => recipient.phone === phone))); }, [audience.eligible]);
  useEffect(() => {
    if (!pendingName) return;
    const saved = campaigns.find(campaign => campaign.name === pendingName);
    if (saved) { setPendingName(''); setOpenId(saved.id); setView('run'); }
  }, [campaigns, pendingName]);
  useEffect(() => {
    if (view !== 'build') { props.onDirtyChange?.(false); return; }
    props.onDirtyChange?.(Boolean(name.trim() || selected.length || link.trim()));
    return () => props.onDirtyChange?.(false);
  }, [view, name, selected.length, link, props]);

  const pickType = (next: CampaignType) => {
    setType(next);
    setMessage(settings?.templates?.[templateFor(next) as keyof typeof settings.templates] ?? extraMessageTemplates[templateFor(next) as keyof typeof extraMessageTemplates]?.text ?? '');
    setSelected([]); setNotice('');
  };
  const updateConsent = async (phone: string, value: string) => {
    if (consentBusy) return;
    const next = { ...consent };
    if (value === 'allowed' || value === 'declined') next[phone] = value; else delete next[phone];
    setConsentBusy(true); setSavingConsent(true);
    try {
      await onSave({ ...settings, campaignConsent: next });
      if (value !== 'allowed') setSelected(ids => ids.filter(item => item !== phone));
      setNotice('');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'تعذّر حفظ الموافقة.'); }
    finally { setConsentBusy(false); setSavingConsent(false); }
  };
  const startBuild = () => {
    setName(''); setType('offer'); setLink(''); setSelected([]); setNotVisitedMonths(null); setServiceType(''); setSearch('');
    setImageFile(null); setImageUrl(''); if (imageInputRef.current) imageInputRef.current.value = '';
    setMessage(settings?.templates?.offer ?? extraMessageTemplates.offer.text); setNotice(''); setOpenId(null); setView('build');
  };
  const chooseImage = (file: File | undefined) => {
    if (!file) { setImageFile(null); return; }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 2 * 1024 * 1024) {
      setNotice('اختر صورة JPG أو PNG أو WebP حتى ٢ ميجابايت.'); setImageFile(null);
      if (imageInputRef.current) imageInputRef.current.value = '';
      return;
    }
    setImageFile(file); setImageUrl(''); setNotice('');
  };
  const imageDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('تعذّر قراءة الصورة.'));
    reader.readAsDataURL(file);
  });
  const saveCampaign = async (start: boolean) => {
    if (!chosen.length || !name.trim() || !message.trim()) { setNotice('اكتب اسم الحملة ونصها وحدد مستلمًا واحدًا على الأقل.'); return; }
    setBusy(true);
    try {
      const image = imageFile ? await imageDataUrl(imageFile) : '';
      const record: Campaign = {
        id: '', name: name.trim(), type, message, link: link.trim(), status: start ? 'active' : 'draft',
        ...(image ? { image } : imageUrl ? { imageUrl } : {}),
        createdAt: new Date().toISOString(), createdBy: '',
        audience: { notVisitedMonths, serviceType: serviceType || null },
        recipients: chosen.map(recipient => ({
          phone: recipient.phone, name: recipient.name, source: recipient.source,
          ...(recipient.source === 'patient' ? { fileNo: recipient.fileNo } : {}),
          patientIds: [...recipient.patientIds], status: 'pending' as CampaignRecipientStatus
        }))
      };
      await onSaveCampaign(record);
      setNotice(start ? 'حُفظت الحملة. ابدأ من أول مستلم.' : 'حُفظت الحملة كمسودة.');
      setPendingName(start ? record.name : '');
      setView('list');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'تعذّر حفظ الحملة.'); }
    finally { setBusy(false); }
  };
  const record = async (campaignId: string, phone: string, status: CampaignRecipientStatus) => {
    try { await onRecordRecipient(campaignId, phone, status); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'تعذّر تسجيل الحالة.'); }
  };

  const list = <div className="wa-campaign-list">
    <div className="wa-panel-heading"><div><h3>الحملات</h3><p>كل حملة محفوظة مع من أُرسل له ومن بقي، دون أي إرسال تلقائي.</p></div><button type="button" className="wa-button wa-button-primary" onClick={startBuild}><Plus size={17} /> حملة جديدة</button></div>
    {!campaigns.length && <div className="wa-empty-state"><Users size={27} /><p>لا توجد حملات محفوظة بعد. ابدأ بحملة جديدة واختر الجمهور والرسالة.</p></div>}
    <div className="wa-campaign-cards">{campaigns.map(campaign => {
      const stats = campaignProgress(campaign.recipients);
      return <article key={campaign.id} className="wa-campaign-card">
        <header><div><strong>{campaign.name}</strong><small>{campaignTypeTitle(campaign.type)} · {campaign.recipients.length.toLocaleString('ar-EG')} مستلم</small></div><span className="wa-status-chip">{campaign.status === 'completed' ? 'مكتملة' : campaign.status === 'draft' ? 'مسودة' : 'جارية'}</span></header>
        <div className="wa-campaign-stats"><span><b>{stats.sent.toLocaleString('ar-EG')}</b> أرسلت</span><span><b>{stats.skipped.toLocaleString('ar-EG')}</b> تخطي</span><span><b>{stats.replied.toLocaleString('ar-EG')}</b> ردّ</span><span><b>{stats.optedOut.toLocaleString('ar-EG')}</b> إيقاف</span><span><b>{stats.completionPercent.toLocaleString('ar-EG')}٪</b> إتمام</span></div>
        <div className="wa-progress-track" role="progressbar" aria-label={`إتمام ${campaign.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={stats.completionPercent}><span style={{ width: `${stats.completionPercent}%` }} /></div>
        <div className="wa-campaign-actions"><button type="button" className="wa-button wa-button-primary" onClick={() => { setOpenId(campaign.id); setView('run'); setActive(null); }}><ExternalLink size={16} /> متابعة الحملة</button>{onArchiveCampaign && <button type="button" className="wa-button wa-button-plain" onClick={() => askConfirm({ title: 'أرشفة الحملة', message: 'تختفي الحملة من القائمة ويبقى سجلها في النسخة الاحتياطية. لا تتغير موافقات المرضى.', confirmLabel: 'أرشفة', tone: 'warning', onConfirm: () => void onArchiveCampaign(campaign.id) })}>أرشفة</button>}</div>
      </article>;
    })}</div>
    {notice && <p role="status" className="wa-inline-notice">{notice}</p>}
  </div>;

  const builder = <div className="wa-campaign-stage">
    <div className="wa-panel-heading"><div><h3>حملة جديدة</h3><p>اختر النوع والجمهور، ثم راجع كل رسالة قبل فتحها.</p></div><button type="button" className="wa-button wa-button-plain" onClick={() => setView('list')}><ArrowRight size={16} /> رجوع للحملات</button></div>
    <div className="wa-control-group"><h4><span>١</span> الحملة</h4>
      <label className="wa-field-label" htmlFor="wa-campaign-name">اسم الحملة</label>
      <input id="wa-campaign-name" value={name} onChange={event => setName(event.target.value)} placeholder="مثال: عرض تنظيف ديسمبر" maxLength={191} />
      <label className="wa-field-label" htmlFor="wa-campaign-type">نوع الحملة</label>
      <select id="wa-campaign-type" value={type} onChange={event => pickType(event.target.value as CampaignType)}>{CAMPAIGN_TYPES.map(item => <option key={item.key} value={item.key}>{item.title}{item.marketing ? ' · تسويقية تحتاج موافقة' : ' · خدمية'}</option>)}</select>
    </div>
    <div className="wa-control-group"><h4><span>٢</span> الجمهور</h4>
      <div className="wa-audience-filters">
        <label><Filter size={15} /><span>آخر زيارة</span><select aria-label="فلتر آخر زيارة" value={notVisitedMonths ?? ''} onChange={event => setNotVisitedMonths(event.target.value ? Number(event.target.value) : null)}><option value="">الجميع</option><option value="3">لم يزر منذ ٣ أشهر</option><option value="6">لم يزر منذ ٦ أشهر</option><option value="12">لم يزر منذ ١٢ شهرًا</option></select></label>
        <label><span>نوع الخدمة</span><select aria-label="فلتر نوع الخدمة" value={serviceType} onChange={event => setServiceType(event.target.value)}><option value="">كل الخدمات</option>{serviceNames.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
      </div>
      <div className="wa-audience-stats"><span><strong>{audience.recipients.length.toLocaleString('ar-EG')}</strong> رقم صالح</span><span><strong>{audience.eligible.length.toLocaleString('ar-EG')}</strong> مؤهل</span><span><strong>{chosen.length.toLocaleString('ar-EG')}</strong> محدد</span></div>
      <p className="wa-context-note"><Info size={16} /> المستبعدون: {audience.excluded.declined.toLocaleString('ar-EG')} رفضوا الحملات · {audience.excluded.noConsent.toLocaleString('ar-EG')} بلا موافقة · {audience.excluded.optedOut.toLocaleString('ar-EG')} أوقفوا الرسائل · {audience.excluded.noClinicalMatch.toLocaleString('ar-EG')} خارج الفلتر. الموافقة تُحفظ فورًا.</p>
      <div className="wa-audience-toolbar"><div className="wa-search-field"><Search size={18} /><input aria-label="بحث المستلمين" placeholder="الاسم أو رقم الملف أو الهاتف" value={search} onChange={event => setSearch(event.target.value)} />{search && <button type="button" aria-label="مسح البحث" onClick={() => setSearch('')}><X size={16} /></button>}</div><button type="button" className="wa-button wa-button-secondary" onClick={() => setSelected(listed.map(recipient => recipient.phone))} disabled={!listed.length}>تحديد المعروضين</button><button type="button" className="wa-button wa-button-plain" onClick={() => setSelected([])} disabled={!selected.length}>إلغاء التحديد</button></div>
      <div className="wa-audience-list">{listed.slice(0, 60).map(recipient => <div key={recipient.phone} className={`wa-audience-row ${selected.includes(recipient.phone) ? 'is-selected' : ''}`}>
        <label className="wa-contact-select"><input type="checkbox" checked={selected.includes(recipient.phone)} disabled={!campaignRecipientEligible(recipient, type, consent, optOut)} onChange={event => setSelected(ids => event.target.checked ? [...new Set([...ids, recipient.phone])] : ids.filter(item => item !== recipient.phone))} /><span><strong>{recipient.name}</strong><small>{recipient.source === 'patient' ? `ملف #${recipient.fileNo}` : 'جهة اتصال'} · <bdi dir="ltr">+{recipient.phone}</bdi></small></span></label>
        <label className="wa-consent-select"><span>موافقة الحملات</span><select disabled={savingConsent} aria-label={`موافقة ${recipient.name}`} value={consent[recipient.phone] ?? 'unknown'} onChange={event => void updateConsent(recipient.phone, event.target.value)}><option value="unknown">غير مسجلة</option><option value="allowed">وافق</option><option value="declined">رفض / أوقف</option></select></label>
      </div>)}{!listed.length && <p className="wa-field-help">لا توجد أرقام مطابقة للبحث والفلتر.</p>}{listed.length > 60 && <p className="wa-field-help">تظهر أول ٦٠ نتيجة؛ استخدم البحث لتضييق القائمة.</p>}</div>
    </div>
    <div className="wa-control-group"><h4><span>٣</span> الرسالة</h4>
      <label className="wa-field-label" htmlFor="wa-campaign-message">نص الحملة</label>
      <textarea id="wa-campaign-message" rows={7} value={message} maxLength={8000} onChange={event => setMessage(event.target.value)} placeholder="اكتب رسالة الحملة…" />
      <p className="wa-field-help">المتغيرات المتاحة: {'{patientName}'} و {'{clinicName}'}{type === 'appointmentReminder' ? ' و {date} و {time} من موعد المريض القادم' : ''}.</p>
      <label htmlFor="wa-campaign-link" className="wa-field-label wa-label-icon"><Link size={16} /> رابط اختياري</label>
      <input id="wa-campaign-link" type="url" dir="ltr" value={link} onChange={event => setLink(event.target.value)} placeholder="https://" />
      <div className="wa-image-upload"><div><strong>صورة الحملة</strong><span>اختيارية · JPG أو PNG أو WebP حتى ٢ ميجابايت</span></div>
        <label className="wa-button wa-button-secondary" htmlFor="wa-campaign-image"><ImagePlus size={16} /> {imageFile || imageUrl ? 'تغيير الصورة' : 'اختيار صورة'}</label>
        <input ref={imageInputRef} id="wa-campaign-image" type="file" accept="image/png,image/jpeg,image/webp" className="wa-file-input" onChange={event => chooseImage(event.target.files?.[0])} />
        {(imagePreview || imageUrl) && <div className="wa-attachment-meta"><img className="wa-campaign-thumb" src={imagePreview || imageUrl} alt="صورة الحملة المختارة" /><button type="button" aria-label="إزالة صورة الحملة" onClick={() => { setImageFile(null); setImageUrl(''); if (imageInputRef.current) imageInputRef.current.value = ''; }}><X size={16} /></button></div>}
      </div>
      {campaigns.some(campaign => campaign.imageUrl) && <div className="wa-campaign-image-reuse"><span>إعادة استخدام صورة من حملة سابقة</span><div>{campaigns.filter(campaign => campaign.imageUrl).slice(0, 6).map(campaign => <button type="button" key={campaign.id} aria-label={`استخدام صورة ${campaign.name}`} onClick={() => { setImageFile(null); setImageUrl(campaign.imageUrl as string); if (imageInputRef.current) imageInputRef.current.value = ''; }}><img src={campaign.imageUrl} alt="" /></button>)}</div></div>}
      <p className="wa-field-help">صورة الحملة تُشارك من نافذة كل مستلم عبر قائمة المشاركة على الهاتف؛ رابط واتساب نفسه لا يرفق صورًا.</p>
    </div>
    {notice && <p role="status" className="wa-inline-notice">{notice}</p>}
    <div className="wa-stage-actions"><button type="button" className="wa-button wa-button-plain" onClick={() => setView('list')}><ArrowRight size={17} /> إلغاء</button><button type="button" className="wa-button wa-button-primary" disabled={busy || !chosen.length || !name.trim() || !message.trim()} onClick={() => void saveCampaign(true)}><Send size={17} /> حفظ الحملة وبدء المتابعة ({chosen.length.toLocaleString('ar-EG')})</button></div>
  </div>;

  const runner = openCampaign && progress ? <div className="wa-campaign-stage">
    <div className="wa-panel-heading"><div><h3>{openCampaign.name}</h3><p>{campaignTypeTitle(openCampaign.type)} · {openCampaign.recipients.length.toLocaleString('ar-EG')} مستلم · لا إرسال تلقائي</p></div><button type="button" className="wa-button wa-button-plain" onClick={() => { setView('list'); setOpenId(null); setActive(null); }}><ArrowRight size={16} /> كل الحملات</button></div>
    <div className="wa-open-progress"><strong>{progress.handled.toLocaleString('ar-EG')} من {progress.total.toLocaleString('ar-EG')}</strong><span>{progress.completionPercent.toLocaleString('ar-EG')}٪ · أُرسل {progress.sent.toLocaleString('ar-EG')} · ردّ {progress.replied.toLocaleString('ar-EG')} · إيقاف {progress.optedOut.toLocaleString('ar-EG')}</span><div className="wa-progress-track" role="progressbar" aria-label="إتمام الحملة" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.completionPercent}><span style={{ width: `${progress.completionPercent}%` }} /></div></div>
    {openCampaign.imageUrl && <div className="wa-campaign-image-reuse"><span>صورة الحملة</span><div><img src={openCampaign.imageUrl} alt="صورة الحملة" className="wa-campaign-thumb" /></div></div>}
    <p className="wa-field-help">«أرسلت يدويًا» تعني أنك أكدت الإرسال بنفسك، وليست تأكيدًا من واتساب على الوصول.</p>
    {nextPending && <button type="button" className="wa-button wa-button-primary wa-open-next" onClick={() => { setActive(nextPending.phone); }}><ExternalLink size={17} /><span>التالي: {nextPending.name}</span></button>}
    <ol className="wa-review-contact-list">{openCampaign.recipients.map(recipient => <li key={recipient.phone} className={`wa-run-row is-${recipient.status}`}>
      <div><strong>{recipient.name}</strong><small>{recipient.source === 'patient' ? `ملف #${recipient.fileNo}` : 'جهة اتصال'} · <bdi dir="ltr">+{recipient.phone}</bdi></small><small className="wa-status-chip">{STATUS_TITLES[recipient.status]}</small></div>
      <div className="wa-run-actions">
        <button type="button" className="wa-review-row-action" onClick={() => setActive(recipient.phone)}><ExternalLink size={15} /> مراجعة</button>
        {STATUS_ACTIONS.filter(action => action.key !== recipient.status).map(action => <button key={action.key} type="button" className={`wa-status-action is-${action.key}`} onClick={() => void record(openCampaign.id, recipient.phone, action.key)}>{action.title}</button>)}
      </div>
    </li>)}</ol>
    {notice && <p role="status" className="wa-inline-notice">{notice}</p>}
    {current && <WhatsAppComposer key={current.phone} campaignRecipient={{ id: current.source === 'patient' ? current.patientIds[0] ?? current.phone : current.phone, name: current.name, mobile: current.phone, source: current.source }} settings={settings} clinicName={clinicName} onAuthorizeSend={props.onAuthorizeSend} cloudActions={props.cloudActions} readSettings={props.readSettings} onClose={() => setActive(null)} campaign={{
      template: templateFor(openCampaign.type), type: openCampaign.type, message: openCampaign.message, link: openCampaign.link ?? '', attachment: null, imageUrl: openCampaign.imageUrl,
      appointment: (() => {
        if (openCampaign.type !== 'appointmentReminder' || current.source !== 'patient') return null;
        const today = todayISO();
        const next = appointments.filter(item => (current.patientIds.includes(item.patientId) || current.patientIds.includes(item.fileNo)) && item.date >= today && !['cancelled', 'no_show', 'apologized', 'attended'].includes(item.status)).sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`))[0];
        return next ? { date: next.date, time: next.time } : null;
      })(),
      onOpened: () => { void record(openCampaign.id, current.phone, 'sent'); }
    }} />}
  </div> : null;

  return <section className="wa-panel wa-campaign" dir="rtl" aria-labelledby="wa-campaign-title">
    <div className="wa-panel-heading"><div><h3 id="wa-campaign-title">حملات واتساب</h3><p>حملات محفوظة، موافقات، ومتابعة كل مستلم بيدك.</p></div><span className="wa-status-pending"><ExternalLink size={15} /> فتح يدوي</span></div>
    {view === 'list' && list}
    {view === 'build' && builder}
    {view === 'run' && runner}
  </section>;
}
