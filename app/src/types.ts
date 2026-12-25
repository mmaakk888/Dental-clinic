export interface PaymentInstallment {
  id: string;
  amount: number;
  date: string;
  paymentMethod?: 'cash' | 'card' | 'transfer';
  note?: string;
  recordedBy?: string;
  createdAt?: string;
  voidedAt?: string;
  voidReason?: string;
  /** Original amount kept on a cancelled payment; the live amount becomes zero. */
  originalAmount?: number;
}

export interface ExpenseItem {
  inventoryCost?: number;
  id: string;
  expenseId?: string;
  itemName: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  discount?: number;
  tax?: number;
  total: number;
  notes?: string;
  confidence?: number;
}

export interface ExpenseAuditLog {
  id: string;
  action: string;
  user: string;
  timestamp: string;
  details?: string;
}

export interface PriceVarianceAlert {
  itemName: string;
  previousPrice: number;
  currentPrice: number;
  percentageIncrease: number;
  unit: string;
  lastPurchaseDate?: string;
}

export interface Expense {
  paymentsLog?: PaymentInstallment[];
  legacyOpeningPaid?: number;
  id: string;
  title: string;
  category: 'supplies' | 'fixed' | 'maintenance' | 'other';
  amount: number;
  date: string;
  note?: string;
  isFixed?: boolean;
  recurringPeriod?: 'monthly' | 'yearly' | 'none';
  expenseType?: 'rent' | 'electricity' | 'water' | 'salary' | 'supplies' | 'maintenance' | 'other';
  invoiceImageUrl?: string;
  
  // Extended ERP Supplier Invoice Fields
  supplierName?: string;
  supplierId?: string;
  supplierPhone?: string;
  supplierAddress?: string;
  supplierLogo?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  invoiceTime?: string;
  taxNumber?: string;
  commercialRecord?: string;
  paymentMethod?: 'cash' | 'card' | 'transfer' | 'credit' | 'deferred';
  subtotal?: number;
  tax?: number;
  discount?: number;
  discountType?: 'flat' | 'percentage';
  paidAmount?: number;
  remainingAmount?: number;
  currency?: string;
  items?: ExpenseItem[];
  confidenceScores?: Record<string, number>;
  priceVarianceAlerts?: PriceVarianceAlert[];
  auditLog?: ExpenseAuditLog[];
  updatedAt?: string;
  createdAt?: string;
}

export interface MaterialUsage {
  costTotal?: number;
  id: string;
  materialKey: string;
  materialName: string;
  quantity: number;
  unit: string;
  date: string;
  kind: 'used' | 'waste';
  note?: string;
  unitCostAtUse: number;
}

export interface PrescriptionItem {
  id: string;
  drugName: string;
  dosage: string;
  duration?: string;
}

export interface Prescription {
  id: string;
  patientId: string;
  patientName: string;
  fileNo: string;
  date: string;
  diagnosis?: string;
  items: PrescriptionItem[];
  instructions?: string;
}

export interface SavedPrescription {
  design?: import('./utils/prescriptionTemplate').PrescriptionDesign;
  id: string;
  date: string;
  createdAt?: string;
  recordedBy?: string;
  sessionId?: string | null;
  diagnosis: string;
  items: PrescriptionItem[];
  instructions: string;
  header: {doctorTitle:string;doctorName:string;doctorEnglish:string;specialty1:string;specialty2:string;phone:string;address:string};
}
export type PrescriptionDraft = Omit<SavedPrescription,'id'|'createdAt'|'recordedBy'>;

export interface DrugCatalogItem {
  id: string;
  name: string;
  category: string;
  defaultDosage: string;
  defaultDuration: string;
}

/** A name and phone only; never a clinical patient file or a file number. */
export interface ClinicContact {
  id: string;
  name: string;
  mobile: string;
  notes?: string;
  createdAt: string;
}

export type CampaignType = 'followUp' | 'recall' | 'offer' | 'appointmentReminder' | 'announcement';
export type CampaignRecipientStatus = 'pending' | 'sent' | 'skipped' | 'replied' | 'failed' | 'optedOut';

/** One person on a campaign list, with the outcome the user recorded by hand. */
export interface CampaignRecipientRecord {
  phone: string;
  name: string;
  source: 'patient' | 'contact';
  fileNo?: string;
  patientIds: string[];
  status: CampaignRecipientStatus;
  recordedAt?: string;
  recordedBy?: string;
  /** The campaign image that was shared with this recipient, when there was one. */
  imageRef?: string | null;
}

/** A saved campaign: the message, who it targets, and each recipient's recorded state. */
export interface Campaign {
  id: string;
  name: string;
  type: CampaignType;
  message: string;
  link?: string;
  /** Reference to the stored campaign image, if any. */
  imageUrl?: string;
  /** Write-only: a new image as a data URL. The server stores it and returns imageUrl. */
  image?: string;
  createdAt: string;
  createdBy: string;
  status: 'draft' | 'active' | 'completed';
  audience: { notVisitedMonths?: number | null; serviceType?: string | null };
  recipients: CampaignRecipientRecord[];
  archived?: boolean;
}

export interface WhatsappSettings {
  campaignConsent?: Record<string, 'allowed' | 'declined'>;
  /** Numbers that asked to stop every message, service messages included. */
  messageOptOut?: Record<string, true>;
  apiKey: string;
  webhookUrl: string;
  senderNumber: string;
  autoConfirmOnAppt: boolean;
  autoRemind24h: boolean;
  autoPostOpOnAttended: boolean;
  templates: {
    reminderTomorrow: string;
    newAppt: string;
    postOp: string;
    accountBalance: string;
    greeting?: string;
    offer?: string;
    extraction?: string;
    filling?: string;
    rootCanal?: string;
  };
}

export interface SessionServiceItem {
  id: string;
  /** Optional stable source reference; the captured visit name/price remain authoritative. */
  catalogServiceId?: string | null;
  name: string; // e.g. 'كشف', 'خلع', 'حشو', 'علاج عصب', 'تنظيف', 'أشعة', 'خدمة أخرى'
  price: number;
  paid?: number;
  discount?: number;
  /** Optional exact chart ID; absent for general or not-yet-localized services. */
  tooth?: string | null;
}

export interface Session {
  createdAt?: string;
  treatmentCompletedAt?: string;
  treatmentCompletedBy?: string;
  /** Imported paid balance without a dated receipt; never counted as today's cash. */
  legacyOpeningPaid?: number;
  id: string;
  type: string;
  tooth: string | null; // composite ID e.g. "ur5", "ul2", "lr6", "ll1"
  teethIds?: string[];  // array of composite IDs for range e.g. ["ur4", "ur5", "ur6"]
  toothNum?: string;
  toothLabel?: string;
  amount: number;
  paid: number;
  remain: number;
  discount?: number; // الخصم / الإعفاء المالي
  date: string;
  payDate?: string;
  paymentsLog: PaymentInstallment[];
  // Visit metadata & multi-procedure items
  chiefComplaint?: string;
  diagnosis?: string;
  procedurePerformed?: string;
  services?: SessionServiceItem[]; // قائمة الخدمات المنفذة تفصيلياً
  prescriptionNotes?: string;
  visitNotes?: string;
  examinationFee?: number;
  treatmentFee?: number;
  paymentMethod?: 'cash' | 'card' | 'transfer';
  isWalkIn?: boolean;
  visitStatus?: 'completed' | 'follow_up';
  doctorName?: string;
  time?: string;
  treatmentStage?: 'single' | 'first' | 'second' | 'third' | 'follow_up';
  rootCanalStatus?: 'access_cleaning' | 'working_length' | 'canal_filled' | 'impression' | 'final_restoration';
  /** Patient-facing price snapshot only; never supplier cost or lab identity. */
  prosthetic?: { kind: 'fixed' | 'removable'; material: string; units: number; unitPrice: number };
  /** Cancelled records stay visible in place and drop out of every total. */
  cancelledAt?: string;
  cancelReason?: string;
  cancelledBy?: string;
  originalAmount?: number;
}

export interface GeneralPayment {
  id: string;
  amount: number;
  date: string;
  paymentMethod?: 'cash' | 'card' | 'transfer';
  note?: string;
  linkedSessionId?: string;
  recordedBy?: string;
  createdAt?: string;
  voidedAt?: string;
  voidReason?: string;
  /** Display-only cumulative total in the original demo fixtures, not a receipt. */
  legacyAggregate?: boolean;
}

export interface Patient {
  prescriptions?: SavedPrescription[];
  id: string; // File Number e.g. "101"
  withoutFile?: boolean;
  contactId?: string;
  name: string;
  mobile: string;
  age?: number | null;
  gender?: string;
  firstVisit: string; // YYYY-MM-DD
  notes: string;
  allergy: string;
  sessions: Session[];
  payments: GeneralPayment[];
}

export interface AppointmentReminderLog {
  sentAt: string;
  type: 'whatsapp' | 'sms';
  channel: 'manual_wa' | 'api_wa' | 'sms';
  status: 'sent' | 'pending' | 'failed';
}

export type AppointmentStatus = 'scheduled' | 'waiting' | 'attended' | 'no_show' | 'apologized' | 'confirmed' | 'cancelled';

export interface Appointment {
  id: string;
  patientId: string;
  fileNo: string;
  patientName: string;
  mobile: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm in 24h format internally, formatted to 12h with ص/م
  note: string;
  doctorName?: string;
  durationMinutes?: number;
  appointmentType?: string;
  isFollowUp: boolean;
  isWalkIn: boolean;
  status: AppointmentStatus;
  reminderSent?: boolean;
  reminderLog?: AppointmentReminderLog[];
}

export interface LabService {
  id: string;
  category: 'fixed' | 'removable' | 'other';
  name: string; // e.g. "PFM", "زيركون", "نص طقم", "طقم كامل", "حافظ مسافة"
  unitLabel: string; // e.g. "طربوش", "طقم", "وحدة"
  price: number; // cost charged by lab
  billingBasis?: 'per-unit' | 'per-case';
}

export interface Lab {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  notes?: string;
  services: LabService[];
}

export interface LabCase {
  id: string;
  linkedSessionId?: string;
  labServiceId?: string;
  teethIds?: string[];
  /** Local retry identity; not a server signature or authorization token. */
  creationFingerprint?: string;
  labId: string;
  labName: string;
  patientId: string;
  patientName: string;
  fileNo: string;
  type: string;
  subType: string;
  units: number;
  unitLabel: string;
  labTotal: number;
  labPaid: number;
  patientTotal: number;
  patientPaid: number;
  date: string; // Dispatch/Sent date
  deliveryExpectedDate?: string; // Expected delivery date
  note?: string;
  status: 'pending' | 'ready' | 'delivered' | 'delayed' | 'completed' | 'cancelled';
  paymentsLog?: PaymentInstallment[];
  cancelledAt?: string;
  cancelReason?: string;
  cancelledBy?: string;
  originalLabTotal?: number;
}

export interface ThemeSettings {
  primary: string;
  secondary: string;
  accent: string;
  background: string;
  fontFamily?: string;
  customFontUrl?: string;
}

export interface DesktopDockAppearance {
  size: 'compact' | 'comfortable' | 'large';
  showLabels: boolean;
  /** Home is pinned first; legacy configurations inherit the mobile order. */
  order: string[];
}

export interface DockAppearance {
  size: 'compact' | 'comfortable' | 'large';
  showLabels: boolean;
  /** Direct mobile links, excluding the More button. Permissions are filtered first. */
  mobileVisibleCount: 3 | 4;
  /** Explicit More placement on mobile only; home is always direct. */
  moreSections?: string[];
  /** Optional independent desktop settings; missing values retain legacy behavior. */
  desktop?: DesktopDockAppearance;
}

export type HomeSectionKey = 'actions' | 'metrics' | 'schedule' | 'followUp';
export interface HomeLayoutSettings {
  sectionOrder: HomeSectionKey[];
  hiddenSections: HomeSectionKey[];
  density: 'comfortable' | 'compact';
  appointmentLimit: 3 | 6 | 10;
}

export interface UILabels {
  homeSubtitle: string;
  welcomeText: string;
  tiles: Record<string, { title: string; desc: string }>;
  tabs: Record<string, string>;
  /** Floating navigation labels, separate from legacy patient-file tab labels. */
  navigationLabels?: Partial<Record<'home' | 'patients' | 'contacts' | 'appointments' | 'lab' | 'summary' | 'settings', string>>;
  dockAppearance?: DockAppearance;
  /** Display preferences only: never grant permissions or hide the fixed date/search. */
  homeLayout?: HomeLayoutSettings;
}

export interface UserPermission {
  patientView: boolean;
  patientEdit: boolean;
  deletePatients: boolean;
  patientFinance: boolean;
  appointments: boolean;
  lab: boolean;
  labProfit: boolean;
  summary: boolean;
  controlPanel: boolean;
  // Granular Collections & Financial Permissions
  registerPayment?: boolean;
  viewRemainingBalance?: boolean;
  viewTodayCollections?: boolean;
  editPayment?: boolean;
  deletePayment?: boolean;
  viewExpenses?: boolean;
  viewProfits?: boolean;
  managePrices?: boolean;
  financialReports?: boolean;
}

export interface User {
  /** Server metadata for account editors only; never authorizes a session. */
  passwordConfigured?: boolean;
  id: string;
  name: string;
  username: string;
  password?: string;
  email?: string;
  phone?: string;
  role: 'doctor' | 'secretary' | 'admin';
  permissions: UserPermission;
  /** Incremented whenever credentials change. */
  credentialVersion?: number;
  isActive?: boolean;
  accessSchedule?: {
    enabled: boolean;
    days: number[];
    startTime: string;
    endTime: string;
    timezone?: string;
  };
}

export type DeviceMode = 'auto' | 'mobile' | 'desktop' | 'tv';

export type ActiveView = 
  | 'home'
  | 'patients'
  | 'contacts'
  | 'patient-file'
  | 'appointments'
  | 'lab'
  | 'lab-detail'
  | 'summary'
  | 'settings'
  | 'secretary-desk';

export type NavigationOrigin = 'patients' | 'contacts' | 'appointments' | 'home' | 'lab';
