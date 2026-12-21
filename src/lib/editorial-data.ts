export type EntryConditionId =
  | 'word_ready'
  | 'pdf'
  | 'jpg_numbered'
  | 'loose_files'
  | 'jpg_unorganized'
  | 'manuscript';

export type CorrectionChannel = 'whatsapp' | 'email';

export type DiscountType = 'none' | 'percent' | 'amount';

export type CurrencyCode = 'USD' | 'DOP' | 'EUR' | 'BOB' | 'MXN' | 'COP';

export interface CurrencyDefinition {
  code: CurrencyCode;
  name: string;
  symbol: string;
  locale: string;
  defaultRatePerUsd: number;
}

export const SUPPORTED_CURRENCIES: CurrencyDefinition[] = [
  { code: 'USD', name: 'Dólar Estadounidense', symbol: 'US$', locale: 'en-US', defaultRatePerUsd: 1 },
  { code: 'DOP', name: 'Peso Dominicano', symbol: 'RD$', locale: 'es-DO', defaultRatePerUsd: 60.5 },
  { code: 'EUR', name: 'Euro', symbol: '€', locale: 'es-ES', defaultRatePerUsd: 0.92 },
  { code: 'BOB', name: 'Boliviano', symbol: 'Bs.', locale: 'es-BO', defaultRatePerUsd: 6.96 },
  { code: 'MXN', name: 'Peso Mexicano', symbol: 'MX$', locale: 'es-MX', defaultRatePerUsd: 19.5 },
  { code: 'COP', name: 'Peso Colombiano', symbol: 'COP$', locale: 'es-CO', defaultRatePerUsd: 4200 },
];

export const DEFAULT_EXCHANGE_RATES: Record<CurrencyCode, number> = {
  USD: 1,
  DOP: 60.5,
  EUR: 0.92,
  BOB: 6.96,
  MXN: 19.5,
  COP: 4200,
};

export function getCurrencyDefinition(code?: CurrencyCode): CurrencyDefinition {
  return (
    SUPPORTED_CURRENCIES.find((c) => c.code === code) || SUPPORTED_CURRENCIES[0]
  );
}

export function getExchangeRateForCurrency(
  currency: CurrencyCode,
  rates?: Partial<Record<CurrencyCode, number>>
): number {
  if (currency === 'USD') return 1;
  const candidate = rates?.[currency];
  if (typeof candidate === 'number' && Number.isFinite(candidate) && candidate > 0) {
    return candidate;
  }
  return DEFAULT_EXCHANGE_RATES[currency] || 1;
}

export function convertUsdToCurrency(
  amountUsd: number,
  currency: CurrencyCode,
  rates?: Partial<Record<CurrencyCode, number>>
): number {
  const rate = getExchangeRateForCurrency(currency, rates);
  return Number((amountUsd * rate).toFixed(2));
}

export function formatMoney(amount: number, currency: CurrencyCode = 'USD'): string {
  const def = getCurrencyDefinition(currency);
  const safeVal = Number.isFinite(amount) ? amount : 0;
  const formattedNumber = safeVal.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${def.code} ${formattedNumber}`;
}

export function formatMoneyWithSymbol(amount: number, currency: CurrencyCode = 'USD'): string {
  const def = getCurrencyDefinition(currency);
  const safeVal = Number.isFinite(amount) ? amount : 0;
  const formattedNumber = safeVal.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${def.symbol} ${formattedNumber} (${def.code})`;
}

export type StageStatus =
  | 'locked'
  | 'in_progress'
  | 'pending_client_approval'
  | 'changes_requested'
  | 'pending_human_review'
  | 'approved';

export type ProjectOverallStatus =
  | 'quoted'
  | 'active'
  | 'pending_human_review'
  | 'pending_payment_validation'
  | 'completed';

export interface WorkHourSession {
  id: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  autoPausedAtHour: boolean;
  note?: string;
}

export type StageAuditEventType =
  | 'file_sent'
  | 'discrepancy_detected'
  | 'human_review_approved'
  | 'payment_submitted'
  | 'payment_validated'
  | 'correction_requested'
  | 'version_resent'
  | 'stage_approved'
  | 'cover_approved'
  | 'sample_delivered'
  | 'stage10_declaration'
  | 'project_closed';

export interface ProjectSpecsSnapshot {
  fileName?: string;
  fileType?: string;
  entryCondition: EntryConditionId;
  pages: number;
  images: number;
  wantsImageEditing: boolean;
  imagesToAdd: number;
  tables: number;
  tableSpecifications: string;
  bookSize: string;
  includeEbookFluidLayout?: boolean;
  clientNotes?: string;
}

export interface Stage4GeolocatedCorrectionItem {
  id: string;
  position: 'Antes' | 'Después' | 'Ambos';
  pageNumber: string;
  note: string;
}

export interface Stage4CorrectionSubmission {
  id: string;
  roundCode: string;
  items: Stage4GeolocatedCorrectionItem[];
  channel: CorrectionChannel;
  createdAt: string;
}

export interface StageDeliverableFile {
  id: string;
  stageId: number;
  fileName: string;
  fileUrl: string;
  note?: string;
  sentBy: 'admin' | 'client';
  sentAt: string;
}

export interface StageAuditLog {
  id: string;
  stageNumber: number;
  actorRole: 'admin' | 'client' | 'system';
  actorName: string;
  eventType: StageAuditEventType;
  notes: string;
  evidenceUrl?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface EntryConditionOption {
  id: EntryConditionId;
  badge: string;
  levelNumber: number;
  title: string;
  subtitle: string;
  processDescription: string;
  isJpgOrDigitacion: boolean;
  prerequisiteSteps: string[];
  surchargeKey: keyof PricingSettings;
}

export interface PricingSettings {
  base_rate_per_page: number;
  surcharge_word_ready: number;
  surcharge_pdf_conversion: number;
  surcharge_jpg_numbered: number;
  surcharge_loose_files: number;
  surcharge_jpg_unorganized: number;
  surcharge_manuscript: number;
  image_edit_cost: number;
  image_insert_cost: number;
  table_layout_cost: number;
  ebook_fluid_layout_cost: number;
  ebook_fluid_percent: number;
  extra_round_cost: number;
  extra_printed_sample_cost: number;
  whatsapp_official: string;
  email_official: string;
  default_currency: CurrencyCode;
  exchange_rates: Record<CurrencyCode, number>;
  daily_available_hours: number;
  saturday_available_hours: number;
}

export interface AgentQuickReply {
  label: string;
  response: string;
}

export interface EditorialStageDefinition {
  id: number;
  code: string;
  title: string;
  subtitle: string;
  owner: 'cliente' | 'gmdei' | 'compartido';
  description: string;
  protectiveRule: string;
  agentQuestion: string;
  agentReplies: AgentQuickReply[];
  deliverable: string;
  clientAction: string;
  maxRoundsDefault: number;
  usesDigitacionJpgPool?: boolean;
  usesGeneralDiagramPool?: boolean;
  requiresCoverApproved?: boolean;
  requires20WordsUppercase?: boolean;
  defaultStagePrice: number;
  videoUrl: string;
  videoBadge: string;
}

export interface ProjectStageState {
  id: number;
  title: string;
  status: StageStatus;
  roundsUsed: number;
  maxRounds: number;
  customPrice: number;
  approvedAt?: string;
  approvedBy?: string;
  lastRoundCode?: string;
  deliverableUrl?: string;
  deliverableName?: string;
  deliverableNote?: string;
  lastAdminSentAt?: string;
  clientFeedbackSummary?: string;
}

export interface ExtraAddendum {
  id: string;
  type: 'extra_round' | 'extra_sample' | 'custom';
  stageId: number;
  stageTitle: string;
  description: string;
  amount: number;
  status: 'pending' | 'approved_paid';
  requestedAt: string;
  approvedAt?: string;
}

export interface CorrectionLogItem {
  id: string;
  stageId: number;
  stageTitle: string;
  roundCode: string; // [CODIGO | ETAPA | Ronda X/Y]
  channel: CorrectionChannel;
  notes: string;
  structuredItems?: Stage4GeolocatedCorrectionItem[];
  createdAt: string;
}

export interface PaymentInstallment {
  number: number; // Cuota 1, 2, 3, ... N
  label: string; // "Cuota 1 de 4"
  baseAmount: number; // Monto base de la cuota antes del +5 %
  surchargePercent: number; // Siempre +5 % sobre cada cuota
  surchargeAmount: number; // Recargo del 5 % en esta cuota
  totalAmount: number; // Total a pagar en esta cuota (base + 5 %)
  dueDate?: string; // Fecha acordada opcional (YYYY-MM-DD)
  paid: boolean; // ¿Ya ingresó al banco?
  paidAt?: string; // Fecha ISO de confirmación
  note?: string;
}

export interface PaymentPlan {
  enabled: boolean;
  installmentCount: number; // 3 a 12 cuotas
  surchargePercentPerQuota: number; // 5 (% fijo sobre cada cuota)
  originalBaseTotal: number; // Total antes del recargo por acuerdo de cuotas
  totalWithSurcharge: number; // Total factura con +5 % en cada cuota
  installments: PaymentInstallment[];
  createdAt: string;
  updatedAt: string;
}

export interface EditorialProject {
  id: string;
  code: string;
  clientId: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  clientPasswordPlain?: string;
  bookTitle: string;
  bookSize: string;
  entryCondition: EntryConditionId;
  entryLevelBadge: string;
  detectedPages: number;
  detectedImages: number;
  wantsImageEditing: boolean;
  imagesToAdd: number;
  detectedTables: number;
  tableSpecifications: string;
  includeEbookFluidLayout?: boolean;
  // Etapa 1 & 2: Specs detectadas vs declaradas
  detectedSpecs: ProjectSpecsSnapshot;
  clientSpecs: ProjectSpecsSnapshot;
  specsMatch: boolean;
  projectStatus: ProjectOverallStatus;
  correctionChannel: CorrectionChannel;
  currency: CurrencyCode;
  exchangeRate: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountReason?: string;
  discountAmountApplied?: number;
  totalCost: number;
  deposit50: number;
  depositPaid: boolean;
  balancePaid: boolean;
  /** Acuerdo especial de pagos en > 2 cuotas (siempre +5 % a cada cuota) */
  paymentPlan?: PaymentPlan | null;
  // Etapa 3: Comprobante estricto 50%
  paymentAmountReported?: number;
  paymentProofUrl?: string;
  paymentProofName?: string;
  paymentSubmittedAt?: string;
  paymentValidated: boolean;
  paymentValidatedAt?: string;
  paymentRejectedAt?: string;
  paymentRejectionReason?: string;
  signatureDataUrl: string;
  signedAt: string;
  currentStage: number;
  // Contadores globales visibles (3 / 6 / 3)
  digitacionJpgChancesLeft: number;
  digitacionJpgChancesMax: number;
  generalDiagramChancesLeft: number;
  generalDiagramChancesMax: number;
  printedSamplesLeft: number;
  printedSamplesMax: number;
  printedSamplesDelivered: number;
  // Etapa 4 y Etapa 5
  stage4FileUrl?: string;
  stage4FileName?: string;
  stage4Corrections: Stage4CorrectionSubmission[];
  stage5ApprovedAt?: string;
  // Controles de etapa 9, 10 y 11 + enlaces Admin
  coverApproved: boolean;
  coverPreviewUrl: string;
  flipbookUrl: string;
  proofPdfUrl: string;
  finalFilesUrl: string;
  isbnCode: string;
  stage10UppercaseApproval: string;
  stage10ApprovedAt?: string;
  finalLogbookGeneratedAt?: string;
  // Seguimiento de horas presupuestadas (Admin) y proyección de entrega (Santo Domingo RD)
  budgetedHours: number;
  workedSeconds: number;
  workSessions: WorkHourSession[];
  estimatedStartDate?: string; // YYYY-MM-DD
  estimatedDeliveryDate?: string; // YYYY-MM-DD
  stages: ProjectStageState[];
  addendums: ExtraAddendum[];
  logs: CorrectionLogItem[];
  auditLogs: StageAuditLog[];
  createdAt: string;
  updatedAt: string;
}

/**
 * Construye un acuerdo de pago en N cuotas (> 2 pagos), aplicando SIEMPRE
 * un recargo del 5 % sobre cada cuota establecida.
 */
export function buildPaymentPlanWithSurcharge(params: {
  originalBaseTotal: number;
  installmentCount: number;
  surchargePercentPerQuota?: number;
  existingInstallments?: PaymentInstallment[];
}): PaymentPlan {
  const count = Math.min(12, Math.max(3, Math.floor(params.installmentCount || 3)));
  const surchargePct = params.surchargePercentPerQuota ?? 5;
  const baseTotal = Math.max(0, Number((params.originalBaseTotal || 0).toFixed(2)));
  const targetTotalWithSurcharge = Number((baseTotal * (1 + surchargePct / 100)).toFixed(2));
  const nowIso = new Date().toISOString();

  const perBase = Number((baseTotal / count).toFixed(2));
  const perSurcharge = Number((perBase * (surchargePct / 100)).toFixed(2));
  const perTotal = Number((perBase + perSurcharge).toFixed(2));

  const installments: PaymentInstallment[] = [];
  let runningBase = 0;
  let runningTotal = 0;

  for (let i = 1; i <= count; i++) {
    const isLast = i === count;
    const prev = params.existingInstallments?.find((x) => x.number === i);
    const baseAmt = isLast
      ? Number((baseTotal - runningBase).toFixed(2))
      : perBase;
    const totalAmt = isLast
      ? Number((targetTotalWithSurcharge - runningTotal).toFixed(2))
      : perTotal;
    const surchargeAmt = Number((totalAmt - baseAmt).toFixed(2));

    runningBase = Number((runningBase + baseAmt).toFixed(2));
    runningTotal = Number((runningTotal + totalAmt).toFixed(2));

    installments.push({
      number: i,
      label: `Cuota ${i} de ${count}`,
      baseAmount: Math.max(0, baseAmt),
      surchargePercent: surchargePct,
      surchargeAmount: Math.max(0, surchargeAmt),
      totalAmount: Math.max(0, totalAmt),
      dueDate: prev?.dueDate || '',
      paid: Boolean(prev?.paid),
      paidAt: prev?.paidAt,
      note: prev?.note || '',
    });
  }

  return {
    enabled: true,
    installmentCount: count,
    surchargePercentPerQuota: surchargePct,
    originalBaseTotal: baseTotal,
    totalWithSurcharge: targetTotalWithSurcharge,
    installments,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Calcula el saldo financiero exacto de un proyecto (tanto en plan estándar 50/50
 * como en acuerdo especial de N cuotas con +5 %). Usado en /admin, /mi-proyecto,
 * Reloj de Meta y candado de envío/descarga de archivos finales (Etapas 10 y 11).
 */
export function getProjectFinancialBalance(project: EditorialProject): {
  invoiceTotal: number;
  paidAmount: number;
  remainingBalance: number;
  paidCount: number;
  totalInstallments: number;
  isFullyPaid: boolean;
  hasCustomPlan: boolean;
} {
  const plan = project.paymentPlan;
  if (plan && plan.enabled && Array.isArray(plan.installments) && plan.installments.length > 0) {
    const invoiceTotal = Number(
      (
        plan.totalWithSurcharge ||
        plan.installments.reduce((acc, q) => acc + (q.totalAmount || 0), 0)
      ).toFixed(2)
    );
    const paidAmount = Number(
      plan.installments
        .filter((q) => q.paid)
        .reduce((acc, q) => acc + (q.totalAmount || 0), 0)
        .toFixed(2)
    );
    const remainingBalance = Math.max(0, Number((invoiceTotal - paidAmount).toFixed(2)));
    const paidCount = plan.installments.filter((q) => q.paid).length;
    const isFullyPaid =
      plan.installments.every((q) => q.paid) || (invoiceTotal > 0 && remainingBalance < 0.01);

    return {
      invoiceTotal,
      paidAmount,
      remainingBalance,
      paidCount,
      totalInstallments: plan.installments.length,
      isFullyPaid,
      hasCustomPlan: true,
    };
  }

  // Plan estándar de 2 pagos (50 % inicial + 50 % saldo final)
  const invoiceTotal = Math.max(0, Number((project.totalCost || 0).toFixed(2)));
  const initial50Paid = Boolean(project.depositPaid || project.paymentValidated);
  const fullPaid = Boolean(project.balancePaid);
  const paidAmount = fullPaid
    ? invoiceTotal
    : initial50Paid
    ? Math.min(invoiceTotal, Number((project.deposit50 || invoiceTotal * 0.5).toFixed(2)))
    : 0;
  const remainingBalance = Math.max(0, Number((invoiceTotal - paidAmount).toFixed(2)));
  const paidCount = fullPaid ? 2 : initial50Paid ? 1 : 0;
  const isFullyPaid = fullPaid || (invoiceTotal > 0 && remainingBalance < 0.01);

  return {
    invoiceTotal,
    paidAmount,
    remainingBalance,
    paidCount,
    totalInstallments: 2,
    isFullyPaid,
    hasCustomPlan: false,
  };
}

export const STAGE_STATUS_META: Record<
  StageStatus,
  { label: string; bg: string; text: string; border: string }
> = {
  locked: {
    label: 'Bloqueada',
    bg: 'bg-slate-100',
    text: 'text-slate-600',
    border: 'border-slate-300',
  },
  in_progress: {
    label: 'En curso',
    bg: 'bg-[#F0F6FA]',
    text: 'text-[#07517A]',
    border: 'border-[#07517A]/35',
  },
  pending_client_approval: {
    label: 'Pendiente de aprobación del cliente',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-300',
  },
  changes_requested: {
    label: 'Correcciones solicitadas',
    bg: 'bg-[#FFF5F2]',
    text: 'text-[#C82A10]',
    border: 'border-[#E93416]/45',
  },
  pending_human_review: {
    label: 'En análisis por el equipo humano de gmDEI',
    bg: 'bg-purple-50',
    text: 'text-purple-800',
    border: 'border-purple-300',
  },
  approved: {
    label: 'Aprobada',
    bg: 'bg-[#E8F2ED]',
    text: 'text-[#1E634B]',
    border: 'border-[#28765A]/45',
  },
};

export const STAGE5_METAMORPHOSIS_NOTICE =
  'Importante · Antes de aprobar este documento: Tu archivo ha pasado por una nueva metamorfosis en su preparación editorial. Te pedimos realizar un análisis acucioso del contenido para verificar que todo esté intacto y exacto antes de avanzar a la siguiente etapa.';

export const DEFAULT_PRICING_SETTINGS: PricingSettings = {
  base_rate_per_page: 3.5,
  surcharge_word_ready: 0,
  surcharge_pdf_conversion: 120,
  surcharge_jpg_numbered: 210,
  surcharge_loose_files: 280,
  surcharge_jpg_unorganized: 390,
  surcharge_manuscript: 650,
  image_edit_cost: 15,
  image_insert_cost: 18,
  table_layout_cost: 25,
  ebook_fluid_layout_cost: 95,
  ebook_fluid_percent: 55,
  extra_round_cost: 85,
  extra_printed_sample_cost: 95,
  whatsapp_official: '18296628912',
  email_official: 'correcciones@gmdei.com',
  default_currency: 'USD',
  exchange_rates: { ...DEFAULT_EXCHANGE_RATES },
  daily_available_hours: 8,
  saturday_available_hours: 0,
};

/**
 * Escalera de prerrequisitos hasta llegar a Word listo para estilado
 */
export const ENTRY_CONDITIONS_LADDER: EntryConditionOption[] = [
  {
    id: 'word_ready',
    badge: '+4',
    levelNumber: 4,
    title: 'Word listo (+4, ruta base más económica)',
    subtitle: 'Archivo .docx unificado y limpio, directo a jerarquía y estilado editorial.',
    processDescription:
      'Ingresa directamente a preparación de estilos y maquetación sin costos de conversión ni transcripción.',
    isJpgOrDigitacion: false,
    prerequisiteSteps: ['Word unificado listo para estilado (+4)'],
    surchargeKey: 'surcharge_word_ready',
  },
  {
    id: 'pdf',
    badge: '+3',
    levelNumber: 3,
    title: 'PDF (+3, conversión a Word)',
    subtitle: 'Documento en formato PDF que requiere extracción estructural y conversión a Word editable.',
    processDescription:
      'Conversión técnica de PDF a Word editable, limpieza de saltos de línea rotos y paso a Word listo (+4).',
    isJpgOrDigitacion: false,
    prerequisiteSteps: ['Conversión técnica de PDF (+3)', 'Word unificado listo para estilado (+4)'],
    surchargeKey: 'surcharge_pdf_conversion',
  },
  {
    id: 'jpg_numbered',
    badge: '+2',
    levelNumber: 2,
    title: 'JPG numerados por página (+2, OCR + compilación)',
    subtitle: 'Imágenes escaneadas o fotografiadas en secuencia numerada listas para reconocimiento óptico.',
    processDescription:
      'Reconocimiento óptico de caracteres (OCR), compilación secuencial y limpieza hasta Word listo (+4). Incluye hasta 6 correcciones en etapa de Digitación/JPG.',
    isJpgOrDigitacion: true,
    prerequisiteSteps: [
      'OCR de JPG numerados (+2)',
      'Compilación de páginas (+3)',
      'Word unificado listo para estilado (+4)',
    ],
    surchargeKey: 'surcharge_jpg_numbered',
  },
  {
    id: 'loose_files',
    badge: '+1',
    levelNumber: 1,
    title: 'Digitado en archivos sueltos (+1, compilación)',
    subtitle: 'Capítulos, poemas o secciones dispersos en múltiples documentos que requieren orden y compilación.',
    processDescription:
      'Estandarización de archivos sueltos, armado del índice maestro y compilación en un único Word (+4).',
    isJpgOrDigitacion: true,
    prerequisiteSteps: [
      'Ordenamiento de archivos sueltos (+1)',
      'Compilación maestra de capítulos (+3)',
      'Word unificado listo para estilado (+4)',
    ],
    surchargeKey: 'surcharge_loose_files',
  },
  {
    id: 'jpg_unorganized',
    badge: '0',
    levelNumber: 0,
    title: 'JPG sin organizar (0, organización + OCR, menor costo que digitación)',
    subtitle: 'Capturas o fotos de páginas sin numeración que requieren curaduría de orden antes del OCR.',
    processDescription:
      'Clasificación y foliación página por página, procesamiento OCR asistido y compilación a Word (+4). Menor costo que digitación completa. Incluye hasta 6 correcciones.',
    isJpgOrDigitacion: true,
    prerequisiteSteps: [
      'Organización y foliación de JPG (0)',
      'Secuencia numerada (+2)',
      'OCR y compilación (+3)',
      'Word unificado listo para estilado (+4)',
    ],
    surchargeKey: 'surcharge_jpg_unorganized',
  },
  {
    id: 'manuscript',
    badge: '0',
    levelNumber: 0,
    title: 'Manuscrito (0, digitación completa, recorrido más largo y mayor costo)',
    subtitle: 'Original en papel físico, mecanografiado o manuscrito que requiere transcripción íntegra.',
    processDescription:
      'Digitación editorial completa desde cero, cotejo de fidelidad con hasta 6 rondas de corrección de digitación y armado en Word listo para estilado (+4).',
    isJpgOrDigitacion: true,
    prerequisiteSteps: [
      'Digitación completa desde Manuscrito (0)',
      'Cotejo de transcripción (+1)',
      'Compilación de capítulos (+3)',
      'Word unificado listo para estilado (+4)',
    ],
    surchargeKey: 'surcharge_manuscript',
  },
];

/**
 * Las 11 Etapas Oficiales del Viaje del Libro en gmDEI Editorial
 * (Actualizadas con Modo Agente cercano y reglas protectoras de Etapas 1 a 11)
 */
export const EDITORIAL_STAGES_11: EditorialStageDefinition[] = [
  {
    id: 1,
    code: 'ETAPA 01',
    title: 'Detección Automática y Confirmación del Original',
    subtitle: 'Auditamos formato, páginas, tablas e imágenes y confirmamos contigo cada detalle.',
    owner: 'cliente',
    description:
      'Subes tu manuscrito (.docx, .pdf o entrada manual) y nuestro analizador lee su estructura en segundos. Luego confirmas si los datos detectados coinciden exactamente con tu obra o nos indicas las características reales.',
    protectiveRule:
      'Protege tu presupuesto: confirmar el inventario real de tablas e imágenes desde el minuto uno evita recotizaciones inesperadas a mitad del camino.',
    agentQuestion: '¿En qué estado tienes hoy el archivo de tu libro?',
    agentReplies: [
      {
        label: 'Ya lo tengo en Word (.docx)',
        response:
          '¡Excelente punto de partida! Entras en la ruta +4 (la más económica y rápida) y en el cotizador verás tu diagnóstico al instante.',
      },
      {
        label: 'Está en PDF, fotos JPG o manuscrito',
        response:
          '¡No te preocupes! Nuestra escalera editorial nivela cualquier formato paso a paso hasta Word limpio, cuidando cada palabra de tu obra.',
      },
    ],
    deliverable: 'Ficha técnica detectada y confirmada por el autor',
    clientAction: 'Confirmar si los datos detectados automáticamente coinciden con tu proyecto.',
    maxRoundsDefault: 3,
    defaultStagePrice: 40,
    videoUrl: '/videos/word.mp4',
    videoBadge: '01 · Diagnóstico & Confirmación',
  },
  {
    id: 2,
    code: 'ETAPA 02',
    title: 'Definición de Ruta y Revisión Humana de Respaldo',
    subtitle: 'Trazamos tu escalera de pre-requisitos; si algo no coincide, nuestro equipo lo revisa por ti.',
    owner: 'compartido',
    description:
      'Con tu confirmación de la Etapa 1 construimos tu ruta exacta de etapas. Si detectamos una diferencia entre el análisis automático y lo que declaraste, pausamos amablemente el avance para que un editor humano revise tu archivo personalmente.',
    protectiveRule:
      'Protege tu tranquilidad: nunca te cobramos por un cálculo automático dudoso. Si hay discrepancia, el equipo humano de gmDEI verifica tu obra antes de cotizar.',
    agentQuestion: '¿Qué prefieres si un archivo tiene tablas complejas o detalles especiales?',
    agentReplies: [
      {
        label: 'Que un editor humano lo revise primero',
        response:
          '¡Totalmente de acuerdo! Por eso, ante cualquier discrepancia en la Etapa 1, activamos automáticamente el análisis humano en gmDEI para blindar tu inversión.',
      },
      {
        label: 'Si todo coincide, quiero cotizar ya',
        response:
          '¡Así será! Cuando tus datos coinciden al 100 %, pasas directo a la cotización y firma electrónica en cuestión de segundos.',
      },
    ],
    deliverable: 'Ruta de producción editorial validada (automática o revisión humana)',
    clientAction: 'Validar la ruta de etapas o esperar la validación humana si hubo discrepancia.',
    maxRoundsDefault: 3,
    defaultStagePrice: 0,
    videoUrl: '/videos/ebook.mp4',
    videoBadge: '02 · Ruta Editorial & Revisión Humana',
  },
  {
    id: 3,
    code: 'ETAPA 03',
    title: 'Cotización PDF Firmada y Confirmación del 50 %',
    subtitle: 'Firma electrónica en pantalla, depósito estricto del 50 % y envío de comprobante.',
    owner: 'compartido',
    description:
      'Emitimos tu contrato-cotización en PDF con tu firma electrónica estampada y canal único de correcciones. Para activar la producción, registras el comprobante del depósito exacto del 50 % que se notifica a gmDEI y se valida en Administración.',
    protectiveRule:
      'Protege tu calendario y compromiso: el contrato firmado y el comprobante verificado del 50 % reservan formalmente a tu equipo de diagramación.',
    agentQuestion: '¿Por qué canal prefieres centralizar tus correcciones?',
    agentReplies: [
      {
        label: 'Por WhatsApp exclusivo',
        response:
          '¡Perfecto! Al elegir WhatsApp como tu canal único, bloqueamos el correo para evitar que alguna observación importante se pierda en hilos dispersos.',
      },
      {
        label: 'Por Correo Electrónico exclusivo',
        response:
          '¡Gran elección! Todas tus rondas quedarán documentadas por correo con código trazable y sin mensajes divididos en otro canal.',
      },
    ],
    deliverable: 'Contrato PDF firmado + Validación del anticipo 50 %',
    clientAction: 'Firmar el contrato PDF, cargar la foto de transferencia del 50 % y esperar validación.',
    maxRoundsDefault: 6,
    usesDigitacionJpgPool: true,
    defaultStagePrice: 120,
    videoUrl: '/videos/jotapege.mp4',
    videoBadge: '03 · Contrato PDF & Anticipo 50 %',
  },
  {
    id: 4,
    code: 'ETAPA 04',
    title: 'Preparación del Archivo y Correcciones Geolocalizadas',
    subtitle: 'Revisas el archivo preparado y, si pides ajustes, indicas Antes/Después y página exacta.',
    owner: 'compartido',
    description:
      'Desde nuestro taller subimos el archivo preparado a tu portal privado. Puedes aprobarlo al instante o solicitar correcciones precisas indicando ubicación (Antes, Después o Ambos), número de página y tu nota, despachándose automáticamente a tu canal único.',
    protectiveRule:
      'Protege la exactitud del texto: geolocalizar cada corrección (Antes/Después + página) evita malentendidos y no deja avanzar a la Etapa 5 hasta tu aprobación explícita.',
    agentQuestion: '¿Te gusta poder marcar página y ubicación exacta en tus ajustes?',
    agentReplies: [
      {
        label: 'Sí, así no se escapa ningún detalle',
        response:
          '¡Exacto! Cada nota queda registrada en tu historial de etapa y el diagrama solo avanza cuando tú confirmas que está impecable.',
      },
      {
        label: '¿Y si necesito una segunda revisión?',
        response:
          'El archivo va y vuelve entre tu portal y nuestro taller dentro de tus rondas incluidas hasta lograr tu aprobación total en esta etapa.',
      },
    ],
    deliverable: 'Archivo preparado y aprobado sin correcciones pendientes',
    clientAction: 'Aprobar el archivo de Etapa 4 o enviar correcciones estructuradas (Antes/Después/Página).',
    maxRoundsDefault: 3,
    defaultStagePrice: 75,
    videoUrl: '/videos/audio-libro.mp4',
    videoBadge: '04 · Revisión & Correcciones Exactas',
  },
  {
    id: 5,
    code: 'ETAPA 05',
    title: 'Aprobación tras Nueva Metamorfosis Editorial',
    subtitle: 'Maquetación de pliegos y verificación acuciosa tras la transformación tipográfica.',
    owner: 'cliente',
    description:
      'Tu manuscrito atraviesa una nueva metamorfosis al pasar a maquetación editorial (tipografías, márgenes, folios y caja). Antes de aprobar, te pedimos un análisis acucioso para confirmar que todo el contenido está intacto y exacto.',
    protectiveRule:
      'Protege la integridad de tu obra: verificar párrafo por párrafo tras esta metamorfosis garantiza que nada se haya movido o alterado antes del Flipbook y pruebas.',
    agentQuestion: '¿Sabías que maquetar transforma el flujo visual de cada página?',
    agentReplies: [
      {
        label: 'Sí, quiero revisarlo con lupa',
        response:
          '¡Esa es la actitud ideal! En la Etapa 5 te recordaremos revisar todo con calma y registraremos fecha y hora de tu aprobación explícita.',
      },
      {
        label: 'Me da calma tener esta verificación',
        response:
          '¡Para eso estamos! Nada salta a la siguiente fase sin que tú confirmes que el contenido está íntegro y exacto.',
      },
    ],
    deliverable: 'Documento maquetado tras metamorfosis aprobado con marca de tiempo',
    clientAction: 'Realizar análisis acucioso y aprobar explícitamente el documento de Etapa 5.',
    maxRoundsDefault: 3,
    defaultStagePrice: 160,
    videoUrl: '/videos/indesing.mp4',
    videoBadge: '05 · Metamorfosis en InDesign',
  },
  {
    id: 6,
    code: 'ETAPA 06',
    title: 'PDF de Corrección Digital (Hasta 3 Rondas)',
    subtitle: 'Revisión sobre PDF maquetado con código trazable y contadores claros (3/6/3).',
    owner: 'cliente',
    description:
      'Recibes el PDF completo maquetado para corrección fina. Dispones de hasta 3 rondas ordenadas de revisión digital enviadas exclusivamente por tu canal único con código [CODIGO | ETAPA | Ronda X/Y].',
    protectiveRule:
      'Protege tus tiempos de entrega: agrupar ajustes en hasta 3 rondas claras acelera el cierre y mantiene el presupuesto 100 % predecible.',
    agentQuestion: '¿Te resulta útil ver en pantalla cuántas rondas te quedan disponibles?',
    agentReplies: [
      {
        label: 'Sí, me ayuda a organizar mis lecturas',
        response:
          '¡Genial! Tu portal muestra siempre los contadores 3/6/3 en vivo para que tengas el control total de cada ronda.',
      },
      {
        label: '¿Y si luego necesito una ronda extra?',
        response:
          'Si llegas a 0 rondas incluidas, siempre puedes solicitar una adenda transparente con tarifa visible desde tu portal.',
      },
    ],
    deliverable: 'PDF de corrección maquetado y revisado',
    clientAction: 'Revisar el PDF maquetado o enviar observaciones por tu canal único.',
    maxRoundsDefault: 3,
    usesGeneralDiagramPool: true,
    defaultStagePrice: 110,
    videoUrl: '/videos/pdf.mp4',
    videoBadge: '06 · PDF de Corrección (3 Rondas)',
  },
  {
    id: 7,
    code: 'ETAPA 07',
    title: 'Flipbook Interactivo y Propuesta de Cubierta',
    subtitle: 'Hojas pasando en pantalla como un libro real y validación paralela de portada.',
    owner: 'compartido',
    description:
      'Aplicamos tus correcciones del PDF, publicamos tu Flipbook interactivo para que sientas el ritmo real del libro y presentamos el diseño de cubierta (portada, lomo y contraportada).',
    protectiveRule:
      'Protege la armonía visual: ver tu obra en Flipbook permite detectar cortes de capítulo o saltos de página antes de imprimir un solo ejemplar.',
    agentQuestion: '¿Te emociona ver tu libro pasando páginas en Flipbook digital?',
    agentReplies: [
      {
        label: '¡Muchísimo! Quiero ver cómo luce',
        response:
          '¡Es uno de los momentos favoritos de los autores! En tu portal tendrás el botón directo para abrir el Flipbook y revisar tu portada.',
      },
      {
        label: 'Quiero cuidar mucho el diseño de portada',
        response:
          '¡Así lo haremos! De hecho, la Etapa 9 permanecerá protegida con candado hasta que tu portada esté 100 % aprobada.',
      },
    ],
    deliverable: 'Flipbook digital interactivo + Propuesta oficial de cubierta',
    clientAction: 'Revisar el Flipbook corregido y validar la propuesta de portada.',
    maxRoundsDefault: 3,
    usesGeneralDiagramPool: true,
    defaultStagePrice: 130,
    videoUrl: '/videos/flip.mp4',
    videoBadge: '07 · Flipbook & Propuesta de Portada',
  },
  {
    id: 8,
    code: 'ETAPA 08',
    title: 'Primer Borrador Físico Impreso (Borrador 1)',
    subtitle: 'Ejemplar impreso en papel real (hasta 3 muestras impresas incluidas en el proyecto).',
    owner: 'cliente',
    description:
      'Imprimimos y entregamos el Borrador 1 físico con portada institucional temporal para que leas en papel real la legibilidad, márgenes, contraste de imágenes y ritmo de lectura.',
    protectiveRule:
      'Protege la experiencia del lector: el ojo humano detecta detalles en papel físico que no siempre se ven en pantalla.',
    agentQuestion: '¿Sabías que incluimos hasta 3 muestras físicas impresas en tu proyecto?',
    agentReplies: [
      {
        label: '¡Qué gran respaldo editorial!',
        response:
          '¡Sí! Leer tu obra en tus propias manos antes de la tirada definitiva te da seguridad absoluta sobre la calidad final.',
      },
      {
        label: '¿Puedo anotar correcciones sobre el borrador?',
        response:
          '¡Claro que sí! Cualquier ajuste del Borrador 1 se integra antes de pasar al Borrador 2 con portada oficial.',
      },
    ],
    deliverable: 'Ejemplar físico impreso Borrador 1',
    clientAction: 'Revisar el Borrador 1 en papel y aprobar o enviar ajustes finales.',
    maxRoundsDefault: 3,
    usesGeneralDiagramPool: true,
    defaultStagePrice: 95,
    videoUrl: '/videos/muestra-impresa.mp4',
    videoBadge: '08 · Muestra Física (Borrador 1)',
  },
  {
    id: 9,
    code: 'ETAPA 09',
    title: 'Segundo Borrador Físico con Portada Aprobada',
    subtitle: 'Ejemplar definitivo con cubierta oficial (bloqueado hasta aprobar portada).',
    owner: 'cliente',
    description:
      'Entregamos el Borrador 2 físico incorporando tu portada oficial aprobada y todas las correcciones del Borrador 1. Esta etapa permanece protegida con candado hasta que la portada sea aprobada formalmente.',
    protectiveRule:
      'Protege contra errores de lomo y cubierta: bloquear la Etapa 9 hasta aprobar portada evita imprimir muestras con cubiertas incompletas.',
    agentQuestion: '¿Te da seguridad saber que no imprimimos el Borrador 2 sin portada aprobada?',
    agentReplies: [
      {
        label: 'Sí, evita gastos y errores innecesarios',
        response:
          '¡Totalmente! Solo cuando la portada tiene luz verde imprimimos este ejemplar casi definitivo para tu visto bueno final.',
      },
      {
        label: '¿Aquí ya queda listo para imprenta?',
        response:
          '¡A un solo paso! Tras aprobar el Borrador 2 pasamos a tu declaración solemne e ISBN en la Etapa 10.',
      },
    ],
    deliverable: 'Ejemplar físico Borrador 2 con cubierta oficial aprobada',
    clientAction: 'Verificar en papel el libro completo con su portada definitiva y aprobar.',
    maxRoundsDefault: 3,
    usesGeneralDiagramPool: true,
    requiresCoverApproved: true,
    defaultStagePrice: 95,
    videoUrl: '/videos/muestra-impresa.mp4',
    videoBadge: '09 · Borrador 2 + Candado Portada',
  },
  {
    id: 10,
    code: 'ETAPA 10',
    title: 'Declaración Solemne (20 Palabras MAYÚSCULAS) + ISBN',
    subtitle: 'Registro ISBN oficial y declaración en mayúsculas para liberar el arte final.',
    owner: 'compartido',
    description:
      'Tramitamos tu registro ISBN oficial y preparamos los archivos maestros. Como candado final de protección mutua, escribes una declaración de al menos 20 palabras completamente en MAYÚSCULAS autorizando la liberación a imprenta.',
    protectiveRule:
      'Protege tu obra antes de prensa: la declaración solemne de 20 palabras en MAYÚSCULAS garantiza una autorización consciente y sin errores accidentales.',
    agentQuestion: '¿Por qué pedimos 20 palabras en MAYÚSCULAS antes de liberar a imprenta?',
    agentReplies: [
      {
        label: 'Para asegurar una aprobación 100 % consciente',
        response:
          '¡Exactamente! Evita un clic accidental y deja un respaldo legal y editorial impecable junto a tu código ISBN.',
      },
      {
        label: '¡Me encanta ese nivel de seriedad!',
        response:
          'Cada libro merece rigor profesional. Al completar tu frase, se desbloquea el arte final listo para prensa.',
      },
    ],
    deliverable: 'Constancia ISBN + Declaración de ≥ 20 palabras en MAYÚSCULAS registrada',
    clientAction: 'Escribir la declaración de al menos 20 palabras en MAYÚSCULAS y aprobar.',
    maxRoundsDefault: 3,
    requires20WordsUppercase: true,
    defaultStagePrice: 85,
    videoUrl: '/videos/libro-final.mp4',
    videoBadge: '10 · 20 Palabras MAYÚSCULAS + ISBN',
  },
  {
    id: 11,
    code: 'ETAPA 11',
    title: 'Descarga Final, ISBN y Bitácora Completa del Proyecto',
    subtitle: 'Paquete PDF/X de prensa, versión digital y Bitácora Final auditable en PDF.',
    owner: 'compartido',
    description:
      'Entregamos el paquete definitivo para imprenta (tripa PDF/X, cubierta con código de barras ISBN y versión digital) y generamos automáticamente la Bitácora Final del Proyecto consolidando todas las evidencias de la Etapa 1 a la 11.',
    protectiveRule:
      'Protege tu legado editorial: tanto tú como gmDEI conservan el expediente cronológico completo con todas las aprobaciones, comprobantes y archivos finales.',
    agentQuestion: '¿Listo para diagnosticar tu manuscrito y comenzar este recorrido?',
    agentReplies: [
      {
        label: '¡Sí, quiero cotizar mi libro ahora!',
        response:
          '¡Maravilloso! Usa el botón "Cotizar mi libro ahora" para subir tu archivo y ver tu diagnóstico en segundos.',
      },
      {
        label: 'Quiero ver primero un ejemplo real',
        response:
          'En el cotizador justo abajo tienes botones para probar con un archivo .docx o .pdf de muestra al instante.',
      },
    ],
    deliverable: 'Paquete maestro de imprenta + ISBN + Bitácora Final en PDF',
    clientAction: 'Descargar el arte final de imprenta y completar el cierre del proyecto.',
    maxRoundsDefault: 1,
    defaultStagePrice: 50,
    videoUrl: '/videos/libro-final.mp4',
    videoBadge: '11 · Cierre, ISBN & Bitácora Final',
  },
];
