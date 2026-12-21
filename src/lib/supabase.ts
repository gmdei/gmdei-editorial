import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  CorrectionChannel,
  CurrencyCode,
  DEFAULT_EXCHANGE_RATES,
  DEFAULT_PRICING_SETTINGS,
  DiscountType,
  EDITORIAL_STAGES_11,
  ENTRY_CONDITIONS_LADDER,
  EditorialProject,
  EntryConditionId,
  PricingSettings,
  ProjectOverallStatus,
  ProjectSpecsSnapshot,
  ProjectStageState,
  StageAuditEventType,
  StageAuditLog,
  StageStatus,
  convertUsdToCurrency,
  formatMoney,
  getExchangeRateForCurrency,
} from './editorial-data';
import {
  QueueScheduleResult,
  ScheduledProjectWindow,
  calculateEstimatedDeliveryDR,
  estimateBudgetedHours,
  scheduleProjectQueueDR,
  toDateKey,
} from './dr-calendar';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabasePublishableKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  '';

export const isSupabaseConfigured =
  Boolean(supabaseUrl && supabasePublishableKey) &&
  !supabaseUrl.includes('tu-proyecto.supabase.co');

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

const STORAGE_KEYS = {
  PRICING: 'gmdei_pricing_settings_v1',
  PROJECTS: 'gmdei_projects_v2',
  LEGACY_PROJECTS: 'gmdei_projects_v1',
  SESSION: 'gmdei_active_session_v1',
  ADMIN_PRIVATE_GOAL: 'gmdei_admin_private_goal_v1',
  DEMO_DISMISSED: 'gmdei_demo_projects_dismissed_v1',
};

export interface AdminPrivateGoalSettings {
  goalCurrency: CurrencyCode;
  goalAmount: number;
  goalPeriodLabel: string;
  internalHourlyRate: number;
}

export const DEFAULT_ADMIN_PRIVATE_GOAL: AdminPrivateGoalSettings = {
  goalCurrency: 'DOP',
  goalAmount: 150000,
  goalPeriodLabel: 'Meta Mensual gmDEI',
  internalHourlyRate: 1500,
};

export interface AuthSessionUser {
  id: string;
  email: string;
  fullName: string;
  role: 'client' | 'admin';
  projectCode?: string;
}

/**
 * Validación estricta de secuencia:
 * La Etapa N (N > 1) solo es accesible/editable si la Etapa N - 1 tiene status === 'approved'
 * con un registro de aprobación válido.
 */
export function isStageUnlocked(project: EditorialProject, stageId: number): boolean {
  if (stageId <= 1) return true;
  const prev = project.stages.find((s) => s.id === stageId - 1);
  if (!prev) return false;
  return prev.status === 'approved' && Boolean(prev.approvedAt);
}

export function getBlockingPreviousStage(
  project: EditorialProject,
  stageId: number
): ProjectStageState | null {
  if (stageId <= 1) return null;
  for (let i = 1; i < stageId; i++) {
    const st = project.stages.find((s) => s.id === i);
    if (!st || st.status !== 'approved' || !st.approvedAt) {
      return st || null;
    }
  }
  return null;
}

export function validateSequentialStageInvariant(stages: ProjectStageState[]): {
  valid: boolean;
  reason?: string;
} {
  const sorted = [...stages].sort((a, b) => a.id - b.id);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (curr.status !== 'locked' && (prev.status !== 'approved' || !prev.approvedAt)) {
      return {
        valid: false,
        reason: `Bloqueo secuencial: no se puede abrir o avanzar a la Etapa ${curr.id} mientras la Etapa ${prev.id} no esté aprobada.`,
      };
    }
  }
  return { valid: true };
}

/**
 * Crea un registro de auditoría estandarizado para stage_audit_logs
 */
export function createAuditLogEntry(params: {
  stageNumber: number;
  actorRole: 'admin' | 'client' | 'system';
  actorName: string;
  eventType: StageAuditEventType;
  notes: string;
  evidenceUrl?: string;
  metadata?: Record<string, unknown>;
}): StageAuditLog {
  return {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    stageNumber: params.stageNumber,
    actorRole: params.actorRole,
    actorName: params.actorName,
    eventType: params.eventType,
    notes: params.notes,
    evidenceUrl: params.evidenceUrl || '',
    metadata: params.metadata || {},
    createdAt: new Date().toISOString(),
  };
}

export function buildInitialStagesState(
  entryCondition: EntryConditionId,
  options?: {
    customPrices?: Record<number, number>;
    specsMatch?: boolean;
    paymentValidated?: boolean;
    paymentSubmitted?: boolean;
    currency?: CurrencyCode;
    exchangeRate?: number;
  }
): ProjectStageState[] {
  const condObj =
    ENTRY_CONDITIONS_LADDER.find((c) => c.id === entryCondition) || ENTRY_CONDITIONS_LADDER[0];
  const nowIso = new Date().toISOString();
  const specsMatch = options?.specsMatch ?? true;
  const paymentValidated = options?.paymentValidated ?? false;
  const paymentSubmitted = options?.paymentSubmitted ?? false;
  const customPrices = options?.customPrices;
  const rate =
    typeof options?.exchangeRate === 'number' && options.exchangeRate > 0
      ? options.exchangeRate
      : getExchangeRateForCurrency(options?.currency || 'USD');

  return EDITORIAL_STAGES_11.map((st) => {
    const maxRounds =
      st.id === 3
        ? condObj.isJpgOrDigitacion
          ? 6
          : 3
        : st.maxRoundsDefault;

    let status: StageStatus = 'locked';
    let approvedAt: string | undefined = undefined;
    let approvedBy: string | undefined = undefined;

    if (!specsMatch) {
      // Discrepancia en Etapa 1 -> Etapa 1 aprobada con declaración registrada, Etapa 2 en análisis humano, 3..11 bloqueadas
      if (st.id === 1) {
        status = 'approved';
        approvedAt = nowIso;
        approvedBy = 'Declaración registrada por cliente';
      } else if (st.id === 2) {
        status = 'pending_human_review';
      } else {
        status = 'locked';
      }
    } else if (paymentValidated) {
      // Etapas 1, 2 y 3 aprobadas -> Etapa 4 lista para producción
      if (st.id <= 3) {
        status = 'approved';
        approvedAt = nowIso;
        approvedBy = st.id === 3 ? 'Validación de pago 50 % por Admin' : 'Confirmación automática';
      } else if (st.id === 4) {
        status = 'in_progress';
      } else {
        status = 'locked';
      }
    } else if (paymentSubmitted) {
      // Comprobante 50 % enviado, pendiente de validación por Admin en Etapa 3 -> Etapa 4+ bloqueadas
      if (st.id <= 2) {
        status = 'approved';
        approvedAt = nowIso;
        approvedBy = 'Confirmación de diagnóstico y ruta';
      } else if (st.id === 3) {
        status = 'pending_human_review';
      } else {
        status = 'locked';
      }
    } else {
      // Flujo estándar tras Etapa 1+2 coincidentes: Etapa 3 lista para cotización/pago
      if (st.id <= 2) {
        status = 'approved';
        approvedAt = nowIso;
        approvedBy = 'Confirmación de diagnóstico y ruta';
      } else if (st.id === 3) {
        status = 'in_progress';
      } else {
        status = 'locked';
      }
    }

    return {
      id: st.id,
      title: st.title,
      status,
      roundsUsed: 0,
      maxRounds,
      customPrice:
        customPrices && typeof customPrices[st.id] === 'number'
          ? customPrices[st.id]
          : Number((st.defaultStagePrice * rate).toFixed(2)),
      approvedAt,
      approvedBy,
    };
  });
}

function normalizeLegacyStageStatus(rawStatus: string): StageStatus {
  if (rawStatus === 'completed' || rawStatus === 'approved') return 'approved';
  if (rawStatus === 'current' || rawStatus === 'in_progress') return 'in_progress';
  if (
    rawStatus === 'pending_client_approval' ||
    rawStatus === 'changes_requested' ||
    rawStatus === 'pending_human_review' ||
    rawStatus === 'locked'
  ) {
    return rawStatus;
  }
  return 'locked';
}

function normalizeProject(raw: EditorialProject): EditorialProject {
  const defaultSpecs: ProjectSpecsSnapshot = {
    entryCondition: raw.entryCondition || 'word_ready',
    pages: raw.detectedPages || 120,
    images: raw.detectedImages || 0,
    wantsImageEditing: Boolean(raw.wantsImageEditing),
    imagesToAdd: raw.imagesToAdd || 0,
    tables: raw.detectedTables || 0,
    tableSpecifications: raw.tableSpecifications || '',
    bookSize: raw.bookSize || '15 x 21 cm (Estándar Editorial)',
  };

  const normalizedStages: ProjectStageState[] = EDITORIAL_STAGES_11.map((def) => {
    const existing = Array.isArray(raw.stages)
      ? raw.stages.find((s) => s.id === def.id)
      : undefined;
    const status = existing ? normalizeLegacyStageStatus(existing.status as string) : 'locked';
    return {
      id: def.id,
      title: def.title,
      status,
      roundsUsed: existing?.roundsUsed ?? 0,
      maxRounds: existing?.maxRounds ?? def.maxRoundsDefault,
      customPrice:
        typeof existing?.customPrice === 'number' ? existing.customPrice : def.defaultStagePrice,
      approvedAt:
        status === 'approved'
          ? existing?.approvedAt || raw.createdAt || new Date().toISOString()
          : existing?.approvedAt,
      approvedBy: existing?.approvedBy,
      lastRoundCode: existing?.lastRoundCode,
      deliverableUrl: existing?.deliverableUrl,
      deliverableName: existing?.deliverableName,
      deliverableNote: existing?.deliverableNote,
      lastAdminSentAt: existing?.lastAdminSentAt,
      clientFeedbackSummary: existing?.clientFeedbackSummary,
    };
  });

  // Garantizar invariante secuencial al normalizar
  for (let i = 1; i < normalizedStages.length; i++) {
    if (normalizedStages[i - 1].status !== 'approved' && normalizedStages[i].status !== 'locked') {
      normalizedStages[i] = { ...normalizedStages[i], status: 'locked' };
    }
  }

  const highestActive =
    normalizedStages.find((s) => s.status !== 'approved' && s.status !== 'locked')?.id ||
    (normalizedStages.every((s) => s.status === 'approved') ? 11 : 1);

  const estBudgeted =
    typeof raw.budgetedHours === 'number' && raw.budgetedHours > 0
      ? raw.budgetedHours
      : estimateBudgetedHours({
          pages: raw.detectedPages || 120,
          entryCondition: raw.entryCondition || 'word_ready',
          images: raw.detectedImages || 0,
          tables: raw.detectedTables || 0,
          includeEbookFluidLayout: Boolean(raw.includeEbookFluidLayout),
        });
  const workedSecs =
    typeof raw.workedSeconds === 'number' && raw.workedSeconds >= 0 ? raw.workedSeconds : 0;
  const startKey = raw.estimatedStartDate || toDateKey(new Date(raw.createdAt || Date.now()));
  const deliveryCalc = calculateEstimatedDeliveryDR({
    startDate: new Date(raw.createdAt || Date.now()),
    budgetedHours: estBudgeted,
    workedHours: workedSecs / 3600,
  });

  return {
    ...raw,
    currency: (raw.currency as CurrencyCode) || 'USD',
    exchangeRate:
      typeof raw.exchangeRate === 'number' && raw.exchangeRate > 0
        ? raw.exchangeRate
        : getExchangeRateForCurrency((raw.currency as CurrencyCode) || 'USD'),
    detectedSpecs: raw.detectedSpecs || defaultSpecs,
    clientSpecs: raw.clientSpecs || defaultSpecs,
    specsMatch: typeof raw.specsMatch === 'boolean' ? raw.specsMatch : true,
    projectStatus: raw.projectStatus || 'active',
    paymentValidated:
      typeof raw.paymentValidated === 'boolean' ? raw.paymentValidated : Boolean(raw.depositPaid),
    stage4Corrections: Array.isArray(raw.stage4Corrections) ? raw.stage4Corrections : [],
    budgetedHours: estBudgeted,
    workedSeconds: workedSecs,
    workSessions: Array.isArray(raw.workSessions) ? raw.workSessions : [],
    estimatedStartDate: startKey,
    estimatedDeliveryDate: raw.estimatedDeliveryDate || deliveryCalc.estimatedDeliveryDateKey,
    stages: normalizedStages,
    addendums: Array.isArray(raw.addendums) ? raw.addendums : [],
    logs: Array.isArray(raw.logs) ? raw.logs : [],
    auditLogs: Array.isArray(raw.auditLogs) ? raw.auditLogs : [],
    currentStage: highestActive,
  };
}

function getDemoSeedProjects(): EditorialProject[] {
  const nowIso = new Date().toISOString();

  // Proyecto Demo 1: Camila Mendoza (en Etapa 4 con archivo enviado por Admin para probar Aprobar / Correcciones geolocalizadas y Etapa 5)
  const entry1: EntryConditionId = 'jpg_numbered';
  const specs1: ProjectSpecsSnapshot = {
    fileName: 'El_jardin_de_las_voces.docx',
    fileType: 'docx',
    entryCondition: entry1,
    pages: 168,
    images: 8,
    wantsImageEditing: true,
    imagesToAdd: 0,
    tables: 3,
    tableSpecifications: '3 cuadros genealógicos e históricos en capítulos II y IV a una tinta.',
    bookSize: '15 x 21 cm (Estándar Editorial)',
  };

  const stages1 = buildInitialStagesState(entry1, {
    specsMatch: true,
    paymentValidated: true,
  }).map((st) =>
    st.id === 4
      ? {
          ...st,
          status: 'pending_client_approval' as StageStatus,
          deliverableName: 'Etapa04_El_Jardin_de_las_Voces_v1.pdf',
          deliverableUrl: '/assets/muestra-libro.pdf',
          deliverableNote:
            'Archivo preparado con jerarquía tipográfica, 3 cuadros genealógicos y 8 imágenes retocadas listo para tu revisión.',
          lastAdminSentAt: nowIso,
        }
      : st
  );

  const demo1: EditorialProject = {
    id: 'proj-demo-001',
    code: 'GMDEI-2026-1042',
    clientId: 'client-demo-001',
    clientName: 'Camila Mendoza',
    clientEmail: 'camila@ejemplo.bo',
    clientPhone: '59171234567',
    clientPasswordPlain: 'GMDEI-2026!',
    bookTitle: 'El jardín de las voces (Crónicas de Ocoa)',
    bookSize: '15 x 21 cm (Estándar Editorial)',
    entryCondition: entry1,
    entryLevelBadge: '+2',
    detectedPages: 168,
    detectedImages: 8,
    wantsImageEditing: true,
    imagesToAdd: 0,
    detectedTables: 3,
    tableSpecifications: specs1.tableSpecifications,
    detectedSpecs: specs1,
    clientSpecs: specs1,
    specsMatch: true,
    projectStatus: 'active',
    correctionChannel: 'whatsapp',
    currency: 'USD',
    exchangeRate: 1,
    totalCost: 993,
    deposit50: 496.5,
    depositPaid: true,
    balancePaid: false,
    paymentAmountReported: 496.5,
    paymentProofName: 'comprobante-transferencia-50.jpg',
    paymentProofUrl: '/assets/portada-1.jpg',
    paymentSubmittedAt: nowIso,
    paymentValidated: true,
    paymentValidatedAt: nowIso,
    signatureDataUrl: '',
    signedAt: nowIso,
    currentStage: 4,
    digitacionJpgChancesLeft: 6,
    digitacionJpgChancesMax: 6,
    generalDiagramChancesLeft: 3,
    generalDiagramChancesMax: 3,
    printedSamplesLeft: 3,
    printedSamplesMax: 3,
    printedSamplesDelivered: 0,
    stage4FileName: 'Etapa04_El_Jardin_de_las_Voces_v1.pdf',
    stage4FileUrl: '/assets/muestra-libro.pdf',
    stage4Corrections: [],
    coverApproved: false,
    coverPreviewUrl: '/assets/portada-1.jpg',
    flipbookUrl: 'https://gmdei.editorial/flipbook/el-jardin-de-las-voces',
    proofPdfUrl: '/assets/muestra-libro.pdf',
    finalFilesUrl: '/ATENEO_OCOENO_FINAL.pdf',
    isbnCode: '978-9917-0-4821-3',
    stage10UppercaseApproval: '',
    budgetedHours: 24,
    workedSeconds: 7200,
    workSessions: [],
    estimatedStartDate: toDateKey(new Date()),
    estimatedDeliveryDate: calculateEstimatedDeliveryDR({
      budgetedHours: 24,
      workedHours: 2,
    }).estimatedDeliveryDateKey,
    stages: stages1,
    addendums: [],
    logs: [],
    auditLogs: [
      createAuditLogEntry({
        stageNumber: 1,
        actorRole: 'client',
        actorName: 'Camila Mendoza',
        eventType: 'stage_approved',
        notes: 'Diagnóstico automático confirmado al 100 % (168 págs, 8 imágenes, 3 tablas).',
      }),
      createAuditLogEntry({
        stageNumber: 2,
        actorRole: 'system',
        actorName: 'Sistema gmDEI',
        eventType: 'stage_approved',
        notes: 'Ruta editorial definida sin discrepancias (+2 JPG numerados -> Word +4).',
      }),
      createAuditLogEntry({
        stageNumber: 3,
        actorRole: 'admin',
        actorName: 'Dirección Editorial gmDEI',
        eventType: 'payment_validated',
        notes: 'Transferencia estricta del 50 % (USD 496.50) verificada y aprobada.',
        evidenceUrl: '/assets/portada-1.jpg',
      }),
      createAuditLogEntry({
        stageNumber: 4,
        actorRole: 'admin',
        actorName: 'Dirección Editorial gmDEI',
        eventType: 'file_sent',
        notes: 'Archivo Etapa04_El_Jardin_de_las_Voces_v1.pdf enviado al portal del cliente.',
        evidenceUrl: '/assets/muestra-libro.pdf',
      }),
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  // Proyecto Demo 2: Proyecto con discrepancia en Etapa 2 para demostrar la alerta en /admin
  const detected2: ProjectSpecsSnapshot = {
    fileName: 'Memorias_del_Sur.pdf',
    fileType: 'pdf',
    entryCondition: 'pdf',
    pages: 210,
    images: 2,
    wantsImageEditing: false,
    imagesToAdd: 0,
    tables: 1,
    tableSpecifications: '',
    bookSize: '14 x 21 cm (Novela / Ensayo)',
  };
  const client2: ProjectSpecsSnapshot = {
    fileName: 'Memorias_del_Sur.pdf',
    fileType: 'pdf',
    entryCondition: 'pdf',
    pages: 210,
    images: 14,
    wantsImageEditing: true,
    imagesToAdd: 4,
    tables: 6,
    tableSpecifications: '6 cuadros históricos escaneados como imagen dentro del PDF.',
    bookSize: '14 x 21 cm (Novela / Ensayo)',
    clientNotes:
      'El PDF contiene 6 tablas y 14 fotografías históricas escaneadas que el detector no contó como nodos nativos.',
  };

  const demo2: EditorialProject = {
    id: 'proj-demo-002',
    code: 'GMDEI-2026-2095',
    clientId: 'client-demo-002',
    clientName: 'Roberto Salvatierra',
    clientEmail: 'roberto@ejemplo.bo',
    clientPhone: '59172223344',
    clientPasswordPlain: 'GMDEI-2026!',
    bookTitle: 'Memorias del Sur Andino',
    bookSize: '14 x 21 cm (Novela / Ensayo)',
    entryCondition: 'pdf',
    entryLevelBadge: '+3',
    detectedPages: 210,
    detectedImages: 14,
    wantsImageEditing: true,
    imagesToAdd: 4,
    detectedTables: 6,
    tableSpecifications: client2.tableSpecifications,
    detectedSpecs: detected2,
    clientSpecs: client2,
    specsMatch: false,
    projectStatus: 'pending_human_review',
    correctionChannel: 'email',
    currency: 'DOP',
    exchangeRate: 60.5,
    totalCost: convertUsdToCurrency(1215, 'DOP'),
    deposit50: convertUsdToCurrency(607.5, 'DOP'),
    depositPaid: false,
    balancePaid: false,
    paymentValidated: false,
    signatureDataUrl: '',
    signedAt: '',
    currentStage: 2,
    digitacionJpgChancesLeft: 6,
    digitacionJpgChancesMax: 6,
    generalDiagramChancesLeft: 3,
    generalDiagramChancesMax: 3,
    printedSamplesLeft: 3,
    printedSamplesMax: 3,
    printedSamplesDelivered: 0,
    stage4Corrections: [],
    coverApproved: false,
    coverPreviewUrl: '/assets/portada-2.jpg',
    flipbookUrl: '',
    proofPdfUrl: '',
    finalFilesUrl: '/ATENEO_OCOENO_FINAL.pdf',
    isbnCode: '',
    stage10UppercaseApproval: '',
    budgetedHours: 22,
    workedSeconds: 0,
    workSessions: [],
    estimatedStartDate: toDateKey(new Date()),
    estimatedDeliveryDate: calculateEstimatedDeliveryDR({
      budgetedHours: 22,
    }).estimatedDeliveryDateKey,
    stages: buildInitialStagesState('pdf', {
      specsMatch: false,
      currency: 'DOP',
      exchangeRate: 60.5,
    }),
    addendums: [],
    logs: [],
    auditLogs: [
      createAuditLogEntry({
        stageNumber: 1,
        actorRole: 'client',
        actorName: 'Roberto Salvatierra',
        eventType: 'discrepancy_detected',
        notes:
          'Cliente reportó discrepancia: detectado 2 img / 1 tabla vs declarado 14 img (+4 nuevas) / 6 tablas.',
      }),
      createAuditLogEntry({
        stageNumber: 2,
        actorRole: 'system',
        actorName: 'Sistema gmDEI',
        eventType: 'discrepancy_detected',
        notes:
          'Avance automático bloqueado. Proyecto pasado a estado pending_human_review para revisión del equipo humano.',
      }),
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return [demo1, demo2];
}

/**
 * Obtiene el tarifario global (desde Supabase o localStorage)
 */
export async function fetchPricingSettings(): Promise<PricingSettings> {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('pricing_settings')
        .select('*')
        .eq('id', 1)
        .single();
      if (!error && data) {
        return {
          base_rate_per_page: Number(data.base_rate_per_page),
          surcharge_word_ready: Number(data.surcharge_word_ready),
          surcharge_pdf_conversion: Number(data.surcharge_pdf_conversion),
          surcharge_jpg_numbered: Number(data.surcharge_jpg_numbered),
          surcharge_loose_files: Number(data.surcharge_loose_files),
          surcharge_jpg_unorganized: Number(data.surcharge_jpg_unorganized),
          surcharge_manuscript: Number(data.surcharge_manuscript),
          image_edit_cost: Number(data.image_edit_cost),
          image_insert_cost: Number(data.image_insert_cost),
          table_layout_cost: Number(data.table_layout_cost),
          ebook_fluid_layout_cost:
            data.ebook_fluid_layout_cost != null
              ? Number(data.ebook_fluid_layout_cost)
              : DEFAULT_PRICING_SETTINGS.ebook_fluid_layout_cost,
          ebook_fluid_percent:
            data.ebook_fluid_percent != null
              ? Number(data.ebook_fluid_percent)
              : DEFAULT_PRICING_SETTINGS.ebook_fluid_percent,
          extra_round_cost: Number(data.extra_round_cost),
          extra_printed_sample_cost: Number(data.extra_printed_sample_cost),
          whatsapp_official:
            !data.whatsapp_official || data.whatsapp_official === '59170000000'
              ? DEFAULT_PRICING_SETTINGS.whatsapp_official
              : data.whatsapp_official,
          email_official: data.email_official || DEFAULT_PRICING_SETTINGS.email_official,
          default_currency:
            (data.default_currency as CurrencyCode) || DEFAULT_PRICING_SETTINGS.default_currency,
          exchange_rates: {
            ...DEFAULT_EXCHANGE_RATES,
            ...(data.exchange_rates || {}),
          },
          daily_available_hours:
            data.daily_available_hours != null
              ? Number(data.daily_available_hours)
              : DEFAULT_PRICING_SETTINGS.daily_available_hours,
          saturday_available_hours:
            data.saturday_available_hours != null
              ? Number(data.saturday_available_hours)
              : DEFAULT_PRICING_SETTINGS.saturday_available_hours,
        };
      }
    } catch {
      // Fallback a localStorage
    }
  }

  if (typeof window !== 'undefined') {
    const raw = localStorage.getItem(STORAGE_KEYS.PRICING);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        const migratedWhatsapp =
          !parsed.whatsapp_official || parsed.whatsapp_official === '59170000000'
            ? DEFAULT_PRICING_SETTINGS.whatsapp_official
            : parsed.whatsapp_official;
        return {
          ...DEFAULT_PRICING_SETTINGS,
          ...parsed,
          whatsapp_official: migratedWhatsapp,
          exchange_rates: {
            ...DEFAULT_EXCHANGE_RATES,
            ...(parsed.exchange_rates || {}),
          },
        };
      } catch {
        return DEFAULT_PRICING_SETTINGS;
      }
    }
  }
  return DEFAULT_PRICING_SETTINGS;
}

export async function savePricingSettings(settings: PricingSettings): Promise<void> {
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEYS.PRICING, JSON.stringify(settings));
  }
  if (supabase) {
    try {
      await supabase
        .from('pricing_settings')
        .upsert({ id: 1, ...settings, updated_at: new Date().toISOString() });
    } catch {
      // Guardado local garantizado
    }
  }
}

const STORAGE_WHATSAPP_PWD_KEY = 'gmdei_whatsapp_security_pwd_v1';
const DEFAULT_WHATSAPP_SECURITY_PWD =
  process.env.NEXT_PUBLIC_GMDEI_WHATSAPP_PASSWORD || 'gmdei2026';

export function verifyWhatsAppChangePassword(input: string): boolean {
  const clean = input.trim();
  if (!clean) return false;
  let stored = DEFAULT_WHATSAPP_SECURITY_PWD;
  if (typeof window !== 'undefined') {
    const custom = localStorage.getItem(STORAGE_WHATSAPP_PWD_KEY);
    if (custom && custom.trim().length >= 4) {
      stored = custom.trim();
    }
  }
  return clean === stored;
}

export function updateWhatsAppChangePassword(
  currentPassword: string,
  newPassword: string
): { ok: boolean; error?: string } {
  if (!verifyWhatsAppChangePassword(currentPassword)) {
    return { ok: false, error: 'La contraseña actual no es correcta.' };
  }
  const cleanNew = newPassword.trim();
  if (cleanNew.length < 4) {
    return { ok: false, error: 'La nueva contraseña debe tener al menos 4 caracteres.' };
  }
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_WHATSAPP_PWD_KEY, cleanNew);
  }
  return { ok: true };
}

/**
 * Configuración privada del Administrador (Monto Meta y Precio/Hora interno).
 * NUNCA se expone en la página pública ni en el portal del cliente.
 */
export async function fetchAdminPrivateGoalSettings(): Promise<AdminPrivateGoalSettings> {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('admin_private_settings')
        .select('*')
        .eq('id', 1)
        .single();
      if (!error && data) {
        return {
          goalCurrency: (data.goal_currency as CurrencyCode) || 'DOP',
          goalAmount: Number(data.goal_amount) || DEFAULT_ADMIN_PRIVATE_GOAL.goalAmount,
          goalPeriodLabel:
            data.goal_period_label || DEFAULT_ADMIN_PRIVATE_GOAL.goalPeriodLabel,
          internalHourlyRate:
            Number(data.internal_hourly_rate) || DEFAULT_ADMIN_PRIVATE_GOAL.internalHourlyRate,
        };
      }
    } catch {
      // Fallback a localStorage
    }
  }

  if (typeof window !== 'undefined') {
    const raw = localStorage.getItem(STORAGE_KEYS.ADMIN_PRIVATE_GOAL);
    if (raw) {
      try {
        return { ...DEFAULT_ADMIN_PRIVATE_GOAL, ...JSON.parse(raw) };
      } catch {
        return DEFAULT_ADMIN_PRIVATE_GOAL;
      }
    }
  }
  return DEFAULT_ADMIN_PRIVATE_GOAL;
}

export async function saveAdminPrivateGoalSettings(
  settings: AdminPrivateGoalSettings
): Promise<void> {
  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEYS.ADMIN_PRIVATE_GOAL, JSON.stringify(settings));
  }
  if (supabase) {
    try {
      await supabase.from('admin_private_settings').upsert({
        id: 1,
        goal_currency: settings.goalCurrency,
        goal_amount: settings.goalAmount,
        goal_period_label: settings.goalPeriodLabel,
        internal_hourly_rate: settings.internalHourlyRate,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Guardado local garantizado
    }
  }
}

export function getLocalProjects(): EditorialProject[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(STORAGE_KEYS.PROJECTS);
  if (!raw) {
    const legacyRaw = localStorage.getItem(STORAGE_KEYS.LEGACY_PROJECTS);
    let migrated: EditorialProject[] = [];
    if (legacyRaw) {
      try {
        migrated = (JSON.parse(legacyRaw) as EditorialProject[])
          .filter((lp) => !String(lp.id || '').startsWith('proj-demo-'))
          .map(normalizeProject);
      } catch {
        migrated = [];
      }
    }
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(migrated));
    return migrated;
  }
  try {
    const parsed = (JSON.parse(raw) as EditorialProject[])
      .filter((p) => !String(p.id || '').startsWith('proj-demo-'))
      .map(normalizeProject);
    return parsed;
  } catch {
    return [];
  }
}

export function saveLocalProjects(projects: EditorialProject[]): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(projects));
  } catch {
    // Si una imagen pesada llena la cuota de 5 MB de localStorage, limpiar data URLs
    // duplicados en auditLogs (manteniendo paymentProofUrl intacto) y reintentar.
    try {
      const compacted = projects.map((p) => ({
        ...p,
        auditLogs: (p.auditLogs || []).map((log) =>
          log.evidenceUrl && log.evidenceUrl.startsWith('data:')
            ? { ...log, evidenceUrl: '' }
            : log
        ),
      }));
      localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(compacted));
    } catch {
      // Último recurso: recortar imágenes antiguas de proyectos previos manteniendo el más reciente
      try {
        const trimmed = projects.map((p, idx) =>
          idx > 0 && p.paymentProofUrl && p.paymentProofUrl.startsWith('data:')
            ? { ...p, paymentProofUrl: '' }
            : p
        );
        localStorage.setItem(STORAGE_KEYS.PROJECTS, JSON.stringify(trimmed));
      } catch {
        // Evitar que una cuota llena bloquee el envío del comprobante por WhatsApp
      }
    }
  }
}

export async function deleteProjectById(projectId: string): Promise<EditorialProject[]> {
  if (typeof window === 'undefined') return [];
  const current = getLocalProjects();
  const target = current.find((p) => p.id === projectId);
  const remaining = current.filter((p) => p.id !== projectId);

  if (projectId.startsWith('proj-demo-') || remaining.length === 0) {
    localStorage.setItem(STORAGE_KEYS.DEMO_DISMISSED, 'true');
  }
  saveLocalProjects(remaining);

  if (supabase && target) {
    try {
      await supabase.from('projects').delete().eq('code', target.code);
    } catch {
      // Ya eliminado localmente
    }
  }
  return remaining;
}

export async function deleteAllDemoProjects(): Promise<EditorialProject[]> {
  if (typeof window === 'undefined') return [];
  localStorage.setItem(STORAGE_KEYS.DEMO_DISMISSED, 'true');
  const current = getLocalProjects();
  const demoCodes = current
    .filter((p) => p.id.startsWith('proj-demo-'))
    .map((p) => p.code);
  const remaining = current.filter((p) => !p.id.startsWith('proj-demo-'));
  saveLocalProjects(remaining);

  if (supabase && demoCodes.length > 0) {
    try {
      await supabase.from('projects').delete().in('code', demoCodes);
    } catch {
      // Ya eliminado localmente
    }
  }
  return remaining;
}

/**
 * Normaliza un número de WhatsApp a formato internacional solo dígitos (ej. 18095551234).
 * Si recibe un número de 10 dígitos de República Dominicana (809/829/849), antepone "1" automáticamente.
 */
export function normalizeWhatsAppPhone(rawPhone?: string): string {
  if (!rawPhone) return '';
  let digits = rawPhone.replace(/\D/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  // Números locales de 10 dígitos de República Dominicana (809 / 829 / 849) -> anteponer código país 1
  if (digits.length === 10 && /^(809|829|849)/.test(digits)) {
    digits = `1${digits}`;
  }
  return digits;
}

/**
 * Construye una URL de WhatsApp compatible con iOS Safari, Android Chrome y WhatsApp Web.
 */
export function buildWhatsAppSendUrl(rawPhone: string | undefined, message: string): string {
  const cleanPhone = normalizeWhatsAppPhone(rawPhone);
  const encodedText = encodeURIComponent(message);
  if (cleanPhone && cleanPhone.length >= 10) {
    return `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`;
  }
  return `https://api.whatsapp.com/send?text=${encodedText}`;
}

/**
 * Comprime una imagen (captura o foto de transferencia) a JPEG legible (~60-140 KB)
 * para evitar desbordar los 5 MB de localStorage en móviles y acelerar la subida.
 */
async function compressImageToDataUrl(file: File): Promise<string> {
  if (typeof window === 'undefined' || !file.type.startsWith('image/')) {
    return new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });
  }

  return new Promise<string>((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 1080;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);
          const compressed = canvas.toDataURL('image/jpeg', 0.72);
          URL.revokeObjectURL(objectUrl);
          resolve(compressed);
          return;
        }
      } catch {
        // Fallback a FileReader
      }
      URL.revokeObjectURL(objectUrl);
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    };
    img.src = objectUrl;
  });
}

/**
 * Sube un comprobante o archivo de etapa a Supabase Storage (si está configurado)
 * o retorna un Data URL comprimido y seguro para respaldo local.
 */
export async function uploadEvidenceFile(
  file: File,
  folderPath: string
): Promise<{ url: string; fileName: string }> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');

  if (supabase) {
    try {
      const storagePath = `${folderPath}/${Date.now()}-${safeName}`;
      const { error } = await supabase.storage
        .from('gmdei-evidences')
        .upload(storagePath, file, { upsert: true });
      if (!error) {
        const { data } = supabase.storage.from('gmdei-evidences').getPublicUrl(storagePath);
        if (data?.publicUrl) {
          return { url: data.publicUrl, fileName: file.name };
        }
      }
    } catch {
      // Continúa a Data URL comprimido local
    }
  }

  const dataUrl = await compressImageToDataUrl(file);
  return { url: dataUrl || `/evidences/${safeName}`, fileName: file.name };
}

export async function saveOrUpdateProject(
  project: EditorialProject,
  newAuditEntries?: StageAuditLog[]
): Promise<EditorialProject> {
  // Validar invariante secuencial estricto antes de persistir
  const invariant = validateSequentialStageInvariant(project.stages);
  if (!invariant.valid) {
    throw new Error(invariant.reason);
  }

  const combinedAuditLogs =
    newAuditEntries && newAuditEntries.length > 0
      ? [...newAuditEntries, ...(project.auditLogs || [])]
      : project.auditLogs || [];

  const updated = normalizeProject({
    ...project,
    auditLogs: combinedAuditLogs,
    updatedAt: new Date().toISOString(),
  });

  if (typeof window !== 'undefined') {
    const list = getLocalProjects();
    const idx = list.findIndex((p) => p.id === updated.id || p.code === updated.code);
    if (idx >= 0) {
      list[idx] = updated;
    } else {
      list.unshift(updated);
    }
    saveLocalProjects(list);
  }

  if (supabase) {
    const dbRowPayload = {
      id: updated.id.startsWith('proj-') ? undefined : updated.id,
      code: updated.code,
      client_name: updated.clientName,
      client_email: updated.clientEmail,
      client_phone: updated.clientPhone,
      book_title: updated.bookTitle,
      book_size: updated.bookSize,
      entry_condition: updated.entryCondition,
      entry_level_badge: updated.entryLevelBadge,
      detected_pages: updated.detectedPages,
      detected_images: updated.detectedImages,
      wants_image_editing: updated.wantsImageEditing,
      images_to_add: updated.imagesToAdd,
      detected_tables: updated.detectedTables,
      table_specifications: updated.tableSpecifications,
      include_ebook_fluid_layout: Boolean(updated.includeEbookFluidLayout),
      detected_specs: updated.detectedSpecs,
      client_specs: updated.clientSpecs,
      specs_match: updated.specsMatch,
      project_status: updated.projectStatus,
      correction_channel: updated.correctionChannel,
      currency: updated.currency,
      exchange_rate: updated.exchangeRate,
      discount_type: updated.discountType || 'none',
      discount_value: updated.discountValue || 0,
      discount_reason: updated.discountReason || '',
      discount_amount_applied: updated.discountAmountApplied || 0,
      total_cost: updated.totalCost,
      deposit_50: updated.deposit50,
      deposit_paid: updated.depositPaid,
      balance_paid: updated.balancePaid,
      payment_amount_reported: updated.paymentAmountReported ?? 0,
      payment_proof_url: updated.paymentProofUrl ?? '',
      payment_proof_name: updated.paymentProofName ?? '',
      payment_submitted_at: updated.paymentSubmittedAt || null,
      payment_validated: updated.paymentValidated,
      payment_validated_at: updated.paymentValidatedAt || null,
      payment_rejected_at: updated.paymentRejectedAt || null,
      payment_rejection_reason: updated.paymentRejectionReason || '',
      signature_data_url: updated.signatureDataUrl,
      signed_at: updated.signedAt || null,
      current_stage: updated.currentStage,
      digitacion_jpg_chances_left: updated.digitacionJpgChancesLeft,
      general_diagram_chances_left: updated.generalDiagramChancesLeft,
      printed_samples_left: updated.printedSamplesLeft,
      printed_samples_delivered: updated.printedSamplesDelivered,
      stage4_file_url: updated.stage4FileUrl ?? '',
      stage4_file_name: updated.stage4FileName ?? '',
      stage4_corrections: updated.stage4Corrections,
      stage5_approved_at: updated.stage5ApprovedAt || null,
      cover_approved: updated.coverApproved,
      cover_preview_url: updated.coverPreviewUrl,
      flipbook_url: updated.flipbookUrl,
      proof_pdf_url: updated.proofPdfUrl,
      final_files_url: updated.finalFilesUrl,
      isbn_code: updated.isbnCode,
      stage10_uppercase_approval: updated.stage10UppercaseApproval,
      stage10_approved_at: updated.stage10ApprovedAt || null,
      final_logbook_generated_at: updated.finalLogbookGeneratedAt || null,
      budgeted_hours: updated.budgetedHours,
      worked_seconds: updated.workedSeconds,
      work_sessions: updated.workSessions,
      estimated_start_date: updated.estimatedStartDate || '',
      estimated_delivery_date: updated.estimatedDeliveryDate || '',
      stages_state: updated.stages,
      extra_addendums: updated.addendums,
      updated_at: updated.updatedAt,
    };

    try {
      const { data: userRes } = await supabase.auth.getUser();
      const isSignedIn = Boolean(userRes?.user);

      if (!isSignedIn && !updated.paymentValidated) {
        // Cliente anónimo emitiendo cotización o enviando comprobante 50 % -> usar RPC seguro
        const { error: rpcErr } = await supabase.rpc('upsert_client_quote_or_payment', {
          p_payload: dbRowPayload,
        });
        if (rpcErr) {
          await supabase.from('projects').insert(dbRowPayload);
        }
      } else {
        const { data: upsertedProj, error: upsertErr } = await supabase
          .from('projects')
          .upsert(dbRowPayload, { onConflict: 'code' })
          .select('id')
          .single();

        if (upsertErr && !updated.paymentValidated) {
          // Si un cliente autenticado con otro correo cotiza una obra nueva, usar el RPC seguro
          await supabase.rpc('upsert_client_quote_or_payment', {
            p_payload: dbRowPayload,
          });
        } else if (upsertedProj?.id && newAuditEntries && newAuditEntries.length > 0) {
          await supabase.from('stage_audit_logs').insert(
            newAuditEntries.map((entry) => ({
              project_id: upsertedProj.id,
              stage_number: entry.stageNumber,
              actor_role: entry.actorRole,
              actor_name: entry.actorName,
              event_type: entry.eventType,
              notes: entry.notes,
              evidence_url: entry.evidenceUrl || '',
              metadata: entry.metadata || {},
              created_at: entry.createdAt,
            }))
          );
        }
      }
    } catch {
      // Respaldo en localStorage ya completado
    }
  }

  return updated;
}

/**
 * Crea un proyecto que entra en análisis humano (Etapa 2 -> pending_human_review)
 * cuando lo detectado automáticamente NO concuerda con lo declarado por el cliente.
 */
export async function createProjectPendingHumanReview(params: {
  projectCode: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  password: string;
  bookTitle: string;
  bookSize: string;
  detectedSpecs: ProjectSpecsSnapshot;
  clientSpecs: ProjectSpecsSnapshot;
  correctionChannel: CorrectionChannel;
  currency: CurrencyCode;
  exchangeRate: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountReason?: string;
  discountAmountApplied?: number;
  totalCost: number;
  deposit50: number;
}): Promise<{ project: EditorialProject; session: AuthSessionUser }> {
  const condObj =
    ENTRY_CONDITIONS_LADDER.find((c) => c.id === params.clientSpecs.entryCondition) ||
    ENTRY_CONDITIONS_LADDER[0];
  let supabaseUserId = `user-${Date.now()}`;

  if (supabase) {
    try {
      const { data: signUpData } = await supabase.auth.signUp({
        email: params.clientEmail.trim().toLowerCase(),
        password: params.password,
        options: {
          data: {
            full_name: params.clientName,
            phone: params.clientPhone,
            role: 'client',
          },
        },
      });
      if (signUpData?.user?.id) supabaseUserId = signUpData.user.id;
    } catch {
      // Continúa en modo local sincronizado
    }
  }

  const nowIso = new Date().toISOString();
  const initialAudits: StageAuditLog[] = [
    createAuditLogEntry({
      stageNumber: 1,
      actorRole: 'client',
      actorName: params.clientName.trim(),
      eventType: 'discrepancy_detected',
      notes: `Cliente indicó discrepancia en Etapa 1. Detectado: ${params.detectedSpecs.pages} págs, ${params.detectedSpecs.images} img, ${params.detectedSpecs.tables} tablas. Declarado: ${params.clientSpecs.pages} págs, ${params.clientSpecs.images} img (+${params.clientSpecs.imagesToAdd} nuevas), ${params.clientSpecs.tables} tablas. ${params.clientSpecs.clientNotes || ''}`,
      metadata: {
        detectedSpecs: params.detectedSpecs,
        clientSpecs: params.clientSpecs,
      },
    }),
    createAuditLogEntry({
      stageNumber: 2,
      actorRole: 'system',
      actorName: 'Sistema gmDEI',
      eventType: 'discrepancy_detected',
      notes:
        'Avance automático a cotización bloqueado. Proyecto derivado a revisión humana del equipo gmDEI (pending_human_review).',
    }),
  ];

  const newProject: EditorialProject = {
    id: `proj-${Date.now()}`,
    code: params.projectCode,
    clientId: supabaseUserId,
    clientName: params.clientName.trim(),
    clientEmail: params.clientEmail.trim().toLowerCase(),
    clientPhone: params.clientPhone.trim(),
    clientPasswordPlain: params.password,
    bookTitle: params.bookTitle.trim(),
    bookSize: params.bookSize,
    entryCondition: params.clientSpecs.entryCondition,
    entryLevelBadge: condObj.badge,
    detectedPages: params.clientSpecs.pages,
    detectedImages: params.clientSpecs.images,
    wantsImageEditing: params.clientSpecs.wantsImageEditing,
    imagesToAdd: params.clientSpecs.imagesToAdd,
    detectedTables: params.clientSpecs.tables,
    tableSpecifications: params.clientSpecs.tableSpecifications,
    includeEbookFluidLayout: Boolean(params.clientSpecs.includeEbookFluidLayout),
    detectedSpecs: params.detectedSpecs,
    clientSpecs: params.clientSpecs,
    specsMatch: false,
    projectStatus: 'pending_human_review',
    correctionChannel: params.correctionChannel,
    currency: params.currency,
    exchangeRate: params.exchangeRate,
    discountType: params.discountType || 'none',
    discountValue: params.discountValue || 0,
    discountReason: params.discountReason || '',
    discountAmountApplied: params.discountAmountApplied || 0,
    totalCost: params.totalCost,
    deposit50: params.deposit50,
    depositPaid: false,
    balancePaid: false,
    paymentValidated: false,
    signatureDataUrl: '',
    signedAt: '',
    currentStage: 2,
    digitacionJpgChancesLeft: 6,
    digitacionJpgChancesMax: 6,
    generalDiagramChancesLeft: 3,
    generalDiagramChancesMax: 3,
    printedSamplesLeft: 3,
    printedSamplesMax: 3,
    printedSamplesDelivered: 0,
    stage4Corrections: [],
    coverApproved: false,
    coverPreviewUrl: '/assets/portada-1.jpg',
    flipbookUrl: '',
    proofPdfUrl: '',
    finalFilesUrl: '/ATENEO_OCOENO_FINAL.pdf',
    isbnCode: '',
    stage10UppercaseApproval: '',
    budgetedHours: estimateBudgetedHours({
      pages: params.clientSpecs.pages,
      entryCondition: params.clientSpecs.entryCondition,
      images: params.clientSpecs.images,
      tables: params.clientSpecs.tables,
      includeEbookFluidLayout: Boolean(params.clientSpecs.includeEbookFluidLayout),
    }),
    workedSeconds: 0,
    workSessions: [],
    estimatedStartDate: toDateKey(new Date()),
    estimatedDeliveryDate: calculateEstimatedDeliveryDR({
      budgetedHours: estimateBudgetedHours({
        pages: params.clientSpecs.pages,
        entryCondition: params.clientSpecs.entryCondition,
        images: params.clientSpecs.images,
        tables: params.clientSpecs.tables,
        includeEbookFluidLayout: Boolean(params.clientSpecs.includeEbookFluidLayout),
      }),
    }).estimatedDeliveryDateKey,
    stages: buildInitialStagesState(params.clientSpecs.entryCondition, {
      specsMatch: false,
      currency: params.currency,
      exchangeRate: params.exchangeRate,
    }),
    addendums: [],
    logs: [],
    auditLogs: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const saved = await saveOrUpdateProject(newProject, initialAudits);

  const session: AuthSessionUser = {
    id: supabaseUserId,
    email: saved.clientEmail,
    fullName: saved.clientName,
    role: 'client',
    projectCode: saved.code,
  };
  setActiveSession(session);
  return { project: saved, session };
}

/**
 * Crea un usuario y proyecto en Etapa 3 tras firmar el contrato PDF y cargar el comprobante
 * del depósito ESTRICTO del 50 %. El acceso a las etapas de producción (Etapa 4+) queda
 * pendiente hasta que el equipo valide la transferencia en /admin.
 */
export async function registerClientAndCreateProjectAfterPayment(params: {
  projectCode: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  password: string;
  bookTitle: string;
  bookSize: string;
  entryCondition: EntryConditionId;
  detectedPages: number;
  detectedImages: number;
  wantsImageEditing: boolean;
  imagesToAdd: number;
  detectedTables: number;
  tableSpecifications: string;
  includeEbookFluidLayout?: boolean;
  detectedSpecs: ProjectSpecsSnapshot;
  clientSpecs: ProjectSpecsSnapshot;
  specsMatch: boolean;
  correctionChannel: CorrectionChannel;
  currency: CurrencyCode;
  exchangeRate: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountReason?: string;
  discountAmountApplied?: number;
  totalCost: number;
  deposit50: number;
  paymentAmountReported: number;
  paymentProofUrl: string;
  paymentProofName: string;
  signatureDataUrl: string;
}): Promise<{ project: EditorialProject; session: AuthSessionUser }> {
  const condObj =
    ENTRY_CONDITIONS_LADDER.find((c) => c.id === params.entryCondition) ||
    ENTRY_CONDITIONS_LADDER[0];

  let supabaseUserId = `user-${Date.now()}`;

  if (supabase) {
    try {
      const { data: signUpData } = await supabase.auth.signUp({
        email: params.clientEmail.trim().toLowerCase(),
        password: params.password,
        options: {
          data: {
            full_name: params.clientName,
            phone: params.clientPhone,
            role: 'client',
          },
        },
      });
      if (signUpData?.user?.id) {
        supabaseUserId = signUpData.user.id;
      }
    } catch {
      // Continúa con sesión local sincronizada
    }
  }

  const nowIso = new Date().toISOString();
  const initialAudits: StageAuditLog[] = [
    createAuditLogEntry({
      stageNumber: 1,
      actorRole: 'client',
      actorName: params.clientName.trim(),
      eventType: 'stage_approved',
      notes: `Confirmación de diagnóstico Etapa 1: ${params.detectedPages} págs, ${params.detectedImages} img, ${params.detectedTables} tablas.`,
    }),
    createAuditLogEntry({
      stageNumber: 2,
      actorRole: 'system',
      actorName: 'Sistema gmDEI',
      eventType: 'stage_approved',
      notes: `Ruta definida (${condObj.badge} ${condObj.title}) sin discrepancias.`,
    }),
    createAuditLogEntry({
      stageNumber: 3,
      actorRole: 'client',
      actorName: params.clientName.trim(),
      eventType: 'payment_submitted',
      notes: `Contrato firmado electrónicamente y comprobante del 50 % estricto (${formatMoney(
        params.paymentAmountReported,
        params.currency
      )}) enviado para validación administrativa.`,
      evidenceUrl: params.paymentProofUrl,
      metadata: {
        paymentProofName: params.paymentProofName,
        amountReported: params.paymentAmountReported,
        expectedDeposit50: params.deposit50,
      },
    }),
  ];

  const newProject: EditorialProject = {
    id: `proj-${Date.now()}`,
    code: params.projectCode,
    clientId: supabaseUserId,
    clientName: params.clientName.trim(),
    clientEmail: params.clientEmail.trim().toLowerCase(),
    clientPhone: params.clientPhone.trim(),
    clientPasswordPlain: params.password,
    bookTitle: params.bookTitle.trim(),
    bookSize: params.bookSize,
    entryCondition: params.entryCondition,
    entryLevelBadge: condObj.badge,
    detectedPages: params.detectedPages,
    detectedImages: params.detectedImages,
    wantsImageEditing: params.wantsImageEditing,
    imagesToAdd: params.imagesToAdd,
    detectedTables: params.detectedTables,
    tableSpecifications: params.tableSpecifications,
    includeEbookFluidLayout: Boolean(params.includeEbookFluidLayout),
    detectedSpecs: params.detectedSpecs,
    clientSpecs: params.clientSpecs,
    specsMatch: params.specsMatch,
    projectStatus: 'pending_payment_validation' as ProjectOverallStatus,
    correctionChannel: params.correctionChannel,
    currency: params.currency,
    exchangeRate: params.exchangeRate,
    discountType: params.discountType || 'none',
    discountValue: params.discountValue || 0,
    discountReason: params.discountReason || '',
    discountAmountApplied: params.discountAmountApplied || 0,
    totalCost: params.totalCost,
    deposit50: params.deposit50,
    depositPaid: false,
    balancePaid: false,
    paymentAmountReported: params.paymentAmountReported,
    paymentProofUrl: params.paymentProofUrl,
    paymentProofName: params.paymentProofName,
    paymentSubmittedAt: nowIso,
    paymentValidated: false,
    signatureDataUrl: params.signatureDataUrl,
    signedAt: nowIso,
    currentStage: 3, // Etapa 3 pendiente de validación de transferencia en /admin
    digitacionJpgChancesLeft: 6,
    digitacionJpgChancesMax: 6,
    generalDiagramChancesLeft: 3,
    generalDiagramChancesMax: 3,
    printedSamplesLeft: 3,
    printedSamplesMax: 3,
    printedSamplesDelivered: 0,
    stage4Corrections: [],
    coverApproved: false,
    coverPreviewUrl: '/assets/portada-1.jpg',
    flipbookUrl: `https://gmdei.editorial/flipbook/${params.projectCode.toLowerCase()}`,
    proofPdfUrl: '/assets/muestra-libro.pdf',
    finalFilesUrl: '/ATENEO_OCOENO_FINAL.pdf',
    isbnCode: '978-9917-0-9102-8',
    stage10UppercaseApproval: '',
    budgetedHours: estimateBudgetedHours({
      pages: params.detectedPages,
      entryCondition: params.entryCondition,
      images: params.detectedImages,
      tables: params.detectedTables,
      includeEbookFluidLayout: Boolean(params.includeEbookFluidLayout),
    }),
    workedSeconds: 0,
    workSessions: [],
    estimatedStartDate: toDateKey(new Date()),
    estimatedDeliveryDate: calculateEstimatedDeliveryDR({
      budgetedHours: estimateBudgetedHours({
        pages: params.detectedPages,
        entryCondition: params.entryCondition,
        images: params.detectedImages,
        tables: params.detectedTables,
        includeEbookFluidLayout: Boolean(params.includeEbookFluidLayout),
      }),
    }).estimatedDeliveryDateKey,
    stages: buildInitialStagesState(params.entryCondition, {
      specsMatch: true,
      paymentSubmitted: true,
      paymentValidated: false,
      currency: params.currency,
      exchangeRate: params.exchangeRate,
    }),
    addendums: [],
    logs: [],
    auditLogs: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const saved = await saveOrUpdateProject(newProject, initialAudits);

  const session: AuthSessionUser = {
    id: supabaseUserId,
    email: saved.clientEmail,
    fullName: saved.clientName,
    role: 'client',
    projectCode: saved.code,
  };

  setActiveSession(session);
  return { project: saved, session };
}

export function getActiveSession(): AuthSessionUser | null {
  if (typeof window === 'undefined') return null;
  const raw = localStorage.getItem(STORAGE_KEYS.SESSION);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthSessionUser;
  } catch {
    return null;
  }
}

export function setActiveSession(session: AuthSessionUser | null): void {
  if (typeof window === 'undefined') return;
  if (!session) {
    localStorage.removeItem(STORAGE_KEYS.SESSION);
    if (supabase) {
      supabase.auth.signOut().catch(() => {});
    }
  } else {
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(session));
  }
}

async function resolveProfileForSupabaseUser(user: {
  id: string;
  email?: string;
}): Promise<AuthSessionUser> {
  let role: 'client' | 'admin' = 'client';
  let fullName = user.email || 'Usuario gmDEI';

  if (supabase) {
    try {
      const { data: profile } = await supabase
        .from('profiles')
        .select('role, full_name, email')
        .eq('id', user.id)
        .maybeSingle();
      if (profile) {
        // Autorización estricta desde public.profiles (NUNCA desde user_metadata editable)
        role = profile.role === 'admin' ? 'admin' : 'client';
        if (profile.full_name) fullName = String(profile.full_name);
      }
    } catch {
      role = 'client';
    }
  }

  return {
    id: user.id,
    email: (user.email || '').toLowerCase(),
    fullName,
    role,
  };
}

/**
 * Verifica la sesión real con Supabase Auth usando auth.getUser() (no getSession() sin validar)
 * y obtiene el rol autoritativo desde public.profiles.
 */
export async function hydrateSupabaseAuthSession(): Promise<AuthSessionUser | null> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.auth.getUser();
      if (error || !data?.user) {
        if (typeof window !== 'undefined') {
          localStorage.removeItem(STORAGE_KEYS.SESSION);
        }
        return null;
      }
      const resolved = await resolveProfileForSupabaseUser(data.user);
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(resolved));
      }
      return resolved;
    } catch {
      return null;
    }
  }
  return getActiveSession();
}

/**
 * Escucha cambios de sesión de Supabase Auth (login, logout, refresh de token).
 */
export function subscribeSupabaseAuthChanges(
  onChange: (session: AuthSessionUser | null) => void
): () => void {
  if (!isSupabaseConfigured || !supabase) {
    return () => {};
  }
  const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
    if (!nextSession?.user) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem(STORAGE_KEYS.SESSION);
      }
      onChange(null);
      return;
    }
    resolveProfileForSupabaseUser(nextSession.user)
      .then((resolved) => {
        if (typeof window !== 'undefined') {
          localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(resolved));
        }
        onChange(resolved);
      })
      .catch(() => onChange(null));
  });
  return () => {
    data.subscription.unsubscribe();
  };
}

/**
 * Registra una nueva cuenta en Supabase Auth (siempre con rol 'client' vía trigger DB).
 */
export async function registerSupabaseAccount(params: {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
}): Promise<{
  session: AuthSessionUser | null;
  needsEmailConfirmation?: boolean;
  error?: string;
}> {
  if (!isSupabaseConfigured || !supabase) {
    return {
      session: null,
      error: 'Supabase no está configurado en este entorno.',
    };
  }
  const cleanEmail = params.email.trim().toLowerCase();
  if (!cleanEmail || params.password.length < 6) {
    return {
      session: null,
      error: 'Ingresa un correo válido y una contraseña de al menos 6 caracteres.',
    };
  }

  const { data, error } = await supabase.auth.signUp({
    email: cleanEmail,
    password: params.password,
    options: {
      data: {
        full_name: params.fullName.trim() || cleanEmail.split('@')[0],
        phone: (params.phone || '').trim(),
      },
    },
  });

  if (error) {
    return {
      session: null,
      error: error.message || 'No se pudo crear la cuenta en Supabase Auth.',
    };
  }

  if (data.user && data.session) {
    const resolved = await resolveProfileForSupabaseUser(data.user);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(resolved));
    }
    return { session: resolved, needsEmailConfirmation: false };
  }

  return {
    session: null,
    needsEmailConfirmation: true,
  };
}

export async function authenticateUser(
  emailOrUser: string,
  password: string
): Promise<{ session: AuthSessionUser | null; error?: string }> {
  const cleanEmail = emailOrUser.trim().toLowerCase();

  // Con Supabase conectado: autenticación REAL con JWT y verificación de rol en public.profiles
  if (isSupabaseConfigured && supabase) {
    if (!cleanEmail.includes('@')) {
      return {
        session: null,
        error: 'Ingresa tu correo electrónico registrado en Supabase Auth.',
      };
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error || !data.user) {
      const msg = (error?.message || '').toLowerCase();
      if (msg.includes('email not confirmed')) {
        return {
          session: null,
          error:
            'Tu correo aún no ha sido confirmado. Revisa tu bandeja o confirma el usuario en Supabase → Authentication → Users.',
        };
      }
      return {
        session: null,
        error:
          'Correo o contraseña incorrectos en Supabase Auth. Verifica tus credenciales o crea tu cuenta.',
      };
    }

    const resolved = await resolveProfileForSupabaseUser(data.user);
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(resolved));
    }
    return { session: resolved };
  }

  // Modo offline/local sin Supabase configurado
  if (
    (cleanEmail === 'admin@gmdei.com' || cleanEmail === 'admin') &&
    (password === 'admin123' || password === 'gmdei2026')
  ) {
    const adminSession: AuthSessionUser = {
      id: 'admin-gmdei-001',
      email: 'admin@gmdei.com',
      fullName: 'Dirección Editorial gmDEI',
      role: 'admin',
    };
    setActiveSession(adminSession);
    return { session: adminSession };
  }

  const projects = getLocalProjects();
  const matchedProject = projects.find(
    (p) =>
      p.clientEmail.toLowerCase() === cleanEmail || p.code.toLowerCase() === cleanEmail
  );

  if (!matchedProject) {
    return {
      session: null,
      error:
        'No se encontró ningún proyecto asociado a ese correo o código.',
    };
  }

  if (
    matchedProject.clientPasswordPlain &&
    matchedProject.clientPasswordPlain !== password
  ) {
    return {
      session: null,
      error: 'Contraseña incorrecta para este proyecto editorial.',
    };
  }

  const clientSession: AuthSessionUser = {
    id: matchedProject.clientId,
    email: matchedProject.clientEmail,
    fullName: matchedProject.clientName,
    role: 'client',
    projectCode: matchedProject.code,
  };
  setActiveSession(clientSession);
  return { session: clientSession };
}

export function getProjectForAuthenticatedClient(
  session: AuthSessionUser
): EditorialProject | null {
  const projects = getLocalProjects();
  return (
    projects.find(
      (p) =>
        p.clientId === session.id ||
        p.clientEmail.toLowerCase() === session.email.toLowerCase() ||
        (session.projectCode && p.code === session.projectCode)
    ) || null
  );
}

/**
 * Registra o actualiza automáticamente cualquier cotización emitida en PDF para que
 * aparezca de inmediato en /admin (sin perder cotizaciones emitidas antes del depósito del 50 %).
 */
export async function saveEmittedQuoteProject(params: {
  projectCode: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  password?: string;
  bookTitle: string;
  bookSize: string;
  entryCondition: EntryConditionId;
  detectedPages: number;
  detectedImages: number;
  wantsImageEditing: boolean;
  imagesToAdd: number;
  detectedTables: number;
  tableSpecifications: string;
  includeEbookFluidLayout?: boolean;
  detectedSpecs: ProjectSpecsSnapshot;
  clientSpecs: ProjectSpecsSnapshot;
  specsMatch: boolean;
  correctionChannel: CorrectionChannel;
  currency: CurrencyCode;
  exchangeRate: number;
  discountType?: DiscountType;
  discountValue?: number;
  discountReason?: string;
  discountAmountApplied?: number;
  totalCost: number;
  deposit50: number;
  estimatedDeliveryDate?: string;
  budgetedHours?: number;
}): Promise<EditorialProject> {
  const existingList = getLocalProjects();
  const existing = existingList.find((p) => p.code === params.projectCode);
  const condObj =
    ENTRY_CONDITIONS_LADDER.find((c) => c.id === params.entryCondition) ||
    ENTRY_CONDITIONS_LADDER[0];
  const nowIso = new Date().toISOString();

  const estHours =
    params.budgetedHours && params.budgetedHours > 0
      ? params.budgetedHours
      : estimateBudgetedHours({
          pages: params.detectedPages,
          entryCondition: params.entryCondition,
          images: params.detectedImages,
          tables: params.detectedTables,
          includeEbookFluidLayout: Boolean(params.includeEbookFluidLayout),
        });

  const estDelivery =
    params.estimatedDeliveryDate ||
    calculateEstimatedDeliveryDR({
      budgetedHours: estHours,
      activeProjectsInQueue: getActiveProjectsCalendarWindows().length,
    }).estimatedDeliveryDateKey;

  const quoteProject: EditorialProject = existing
    ? {
        ...existing,
        clientName: params.clientName.trim() || existing.clientName,
        clientEmail: params.clientEmail.trim().toLowerCase() || existing.clientEmail,
        clientPhone: params.clientPhone.trim() || existing.clientPhone,
        bookTitle: params.bookTitle.trim() || existing.bookTitle,
        bookSize: params.bookSize,
        entryCondition: params.entryCondition,
        entryLevelBadge: condObj.badge,
        detectedPages: params.detectedPages,
        detectedImages: params.detectedImages,
        wantsImageEditing: params.wantsImageEditing,
        imagesToAdd: params.imagesToAdd,
        detectedTables: params.detectedTables,
        tableSpecifications: params.tableSpecifications,
        includeEbookFluidLayout: Boolean(params.includeEbookFluidLayout),
        detectedSpecs: params.detectedSpecs,
        clientSpecs: params.clientSpecs,
        specsMatch: params.specsMatch,
        correctionChannel: params.correctionChannel,
        currency: params.currency,
        exchangeRate: params.exchangeRate,
        discountType: params.discountType || 'none',
        discountValue: params.discountValue || 0,
        discountReason: params.discountReason || '',
        discountAmountApplied: params.discountAmountApplied || 0,
        totalCost: params.totalCost,
        deposit50: params.deposit50,
        budgetedHours: estHours,
        estimatedDeliveryDate: estDelivery,
      }
    : {
        id: `proj-quote-${Date.now()}`,
        code: params.projectCode,
        clientId: `client-${Date.now()}`,
        clientName: params.clientName.trim() || 'Cliente Cotizado',
        clientEmail: params.clientEmail.trim().toLowerCase() || `${params.projectCode.toLowerCase()}@cliente.gmdei`,
        clientPhone: params.clientPhone.trim() || '',
        clientPasswordPlain: params.password || 'GMDEI-2026!',
        bookTitle: params.bookTitle.trim() || 'Cotización Editorial gmDEI',
        bookSize: params.bookSize,
        entryCondition: params.entryCondition,
        entryLevelBadge: condObj.badge,
        detectedPages: params.detectedPages,
        detectedImages: params.detectedImages,
        wantsImageEditing: params.wantsImageEditing,
        imagesToAdd: params.imagesToAdd,
        detectedTables: params.detectedTables,
        tableSpecifications: params.tableSpecifications,
        includeEbookFluidLayout: Boolean(params.includeEbookFluidLayout),
        detectedSpecs: params.detectedSpecs,
        clientSpecs: params.clientSpecs,
        specsMatch: params.specsMatch,
        projectStatus: 'quoted',
        correctionChannel: params.correctionChannel,
        currency: params.currency,
        exchangeRate: params.exchangeRate,
        discountType: params.discountType || 'none',
        discountValue: params.discountValue || 0,
        discountReason: params.discountReason || '',
        discountAmountApplied: params.discountAmountApplied || 0,
        totalCost: params.totalCost,
        deposit50: params.deposit50,
        depositPaid: false,
        balancePaid: false,
        paymentValidated: false,
        signatureDataUrl: '',
        signedAt: '',
        currentStage: 3,
        digitacionJpgChancesLeft: 6,
        digitacionJpgChancesMax: 6,
        generalDiagramChancesLeft: 3,
        generalDiagramChancesMax: 3,
        printedSamplesLeft: 3,
        printedSamplesMax: 3,
        printedSamplesDelivered: 0,
        stage4Corrections: [],
        coverApproved: false,
        coverPreviewUrl: '/assets/portada-1.jpg',
        flipbookUrl: '',
        proofPdfUrl: '',
        finalFilesUrl: '/ATENEO_OCOENO_FINAL.pdf',
        isbnCode: '',
        stage10UppercaseApproval: '',
        budgetedHours: estHours,
        workedSeconds: 0,
        workSessions: [],
        estimatedStartDate: toDateKey(new Date()),
        estimatedDeliveryDate: estDelivery,
        stages: buildInitialStagesState(params.entryCondition, {
          specsMatch: true,
          paymentSubmitted: false,
          paymentValidated: false,
          currency: params.currency,
          exchangeRate: params.exchangeRate,
        }),
        addendums: [],
        logs: [],
        auditLogs: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };

  const auditEntry = createAuditLogEntry({
    stageNumber: 3,
    actorRole: 'system',
    actorName: 'Cotizador gmDEI',
    eventType: 'file_sent',
    notes: `Cotización PDF emitida en ${params.currency} por ${formatMoney(
      params.totalCost,
      params.currency
    )} (Anticipo 50 %: ${formatMoney(
      params.deposit50,
      params.currency
    )}). Registrada automáticamente en /admin.`,
  });

  return saveOrUpdateProject(quoteProject, [auditEntry]);
}

/**
 * Construye el enlace absoluto a la pantalla móvil de validación de transferencia
 * (/admin/validar-pago/?codigo=XXX&monto=...&moneda=...) usando parámetros query
 * seguros (que WhatsApp nunca recorta) + respaldo URL-safe en hash.
 */
export function buildAdminPaymentReviewUrl(params: {
  projectCode: string;
  clientName: string;
  clientPhone: string;
  clientEmail: string;
  bookTitle: string;
  currency: CurrencyCode;
  deposit50: number;
  amountReported: number;
  proofUrl: string;
  proofName: string;
}): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://gmdei.github.io';
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
  const cleanBase = `${origin}${basePath}/admin/validar-pago/`;

  const effectiveDeposit50 =
    params.deposit50 > 0
      ? Number(params.deposit50.toFixed(2))
      : params.amountReported > 0
      ? Number(params.amountReported.toFixed(2))
      : 0;
  const effectiveReported =
    params.amountReported > 0
      ? Number(params.amountReported.toFixed(2))
      : effectiveDeposit50;

  const qs = new URLSearchParams();
  qs.set('codigo', params.projectCode);
  qs.set('monto', effectiveDeposit50.toFixed(2));
  qs.set('reportado', effectiveReported.toFixed(2));
  qs.set('moneda', params.currency);
  if (params.clientName) qs.set('autor', params.clientName.slice(0, 60));
  if (params.bookTitle) qs.set('libro', params.bookTitle.slice(0, 80));
  if (params.clientPhone) qs.set('tel', params.clientPhone.slice(0, 24));
  if (params.proofUrl.startsWith('http')) qs.set('proof', params.proofUrl);

  const compactMeta = {
    code: params.projectCode,
    cn: params.clientName,
    cp: params.clientPhone,
    ce: params.clientEmail,
    bt: params.bookTitle,
    cur: params.currency,
    dep: effectiveDeposit50,
    rep: effectiveReported,
    pn: params.proofName,
    pu: params.proofUrl.startsWith('http') ? params.proofUrl : '',
  };

  let hashPart = '';
  try {
    if (typeof window !== 'undefined') {
      const b64 = btoa(encodeURIComponent(JSON.stringify(compactMeta)))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
      hashPart = `#${b64}`;
    }
  } catch {
    hashPart = '';
  }

  return `${cleanBase}?${qs.toString()}${hashPart}`;
}

function mapSupabaseRowToProject(data: Record<string, unknown>): EditorialProject {
  return normalizeProject({
    id: String(data.id || ''),
    code: String(data.code || ''),
    clientId: String(data.client_id || ''),
    clientName: String(data.client_name || ''),
    clientEmail: String(data.client_email || ''),
    clientPhone: String(data.client_phone || ''),
    bookTitle: String(data.book_title || ''),
    bookSize: String(data.book_size || '15 x 21 cm (Estándar Editorial)'),
    entryCondition: (data.entry_condition as EntryConditionId) || 'word_ready',
    entryLevelBadge: String(data.entry_level_badge || '+4'),
    detectedPages: Number(data.detected_pages || 120),
    detectedImages: Number(data.detected_images || 0),
    wantsImageEditing: Boolean(data.wants_image_editing),
    imagesToAdd: Number(data.images_to_add || 0),
    detectedTables: Number(data.detected_tables || 0),
    tableSpecifications: String(data.table_specifications || ''),
    includeEbookFluidLayout: Boolean(data.include_ebook_fluid_layout),
    detectedSpecs: data.detected_specs as ProjectSpecsSnapshot,
    clientSpecs: data.client_specs as ProjectSpecsSnapshot,
    specsMatch: data.specs_match !== false,
    projectStatus: (data.project_status as ProjectOverallStatus) || 'quoted',
    correctionChannel: (data.correction_channel as CorrectionChannel) || 'whatsapp',
    currency: (data.currency as CurrencyCode) || 'DOP',
    exchangeRate: Number(data.exchange_rate) || 1,
    discountType: (data.discount_type as DiscountType) || 'none',
    discountValue: Number(data.discount_value) || 0,
    discountReason: String(data.discount_reason || ''),
    discountAmountApplied: Number(data.discount_amount_applied) || 0,
    totalCost: Number(data.total_cost) || 0,
    deposit50: Number(data.deposit_50) || 0,
    depositPaid: Boolean(data.deposit_paid),
    balancePaid: Boolean(data.balance_paid),
    paymentAmountReported: Number(data.payment_amount_reported) || 0,
    paymentProofUrl: String(data.payment_proof_url || ''),
    paymentProofName: String(data.payment_proof_name || ''),
    paymentSubmittedAt: data.payment_submitted_at ? String(data.payment_submitted_at) : undefined,
    paymentValidated: Boolean(data.payment_validated),
    paymentValidatedAt: data.payment_validated_at ? String(data.payment_validated_at) : undefined,
    paymentRejectedAt: data.payment_rejected_at ? String(data.payment_rejected_at) : undefined,
    paymentRejectionReason: String(data.payment_rejection_reason || ''),
    signatureDataUrl: String(data.signature_data_url || ''),
    signedAt: String(data.signed_at || ''),
    currentStage: Number(data.current_stage) || 3,
    digitacionJpgChancesLeft: Number(data.digitacion_jpg_chances_left ?? 6),
    digitacionJpgChancesMax: 6,
    generalDiagramChancesLeft: Number(data.general_diagram_chances_left ?? 3),
    generalDiagramChancesMax: 3,
    printedSamplesLeft: Number(data.printed_samples_left ?? 3),
    printedSamplesMax: 3,
    printedSamplesDelivered: Number(data.printed_samples_delivered ?? 0),
    stage4FileUrl: String(data.stage4_file_url || ''),
    stage4FileName: String(data.stage4_file_name || ''),
    stage4Corrections: Array.isArray(data.stage4_corrections) ? data.stage4_corrections : [],
    stage5ApprovedAt: data.stage5_approved_at ? String(data.stage5_approved_at) : undefined,
    coverApproved: Boolean(data.cover_approved),
    coverPreviewUrl: String(data.cover_preview_url || '/assets/portada-1.jpg'),
    flipbookUrl: String(data.flipbook_url || ''),
    proofPdfUrl: String(data.proof_pdf_url || ''),
    finalFilesUrl: String(data.final_files_url || '/ATENEO_OCOENO_FINAL.pdf'),
    isbnCode: String(data.isbn_code || ''),
    stage10UppercaseApproval: String(data.stage10_uppercase_approval || ''),
    stage10ApprovedAt: data.stage10_approved_at ? String(data.stage10_approved_at) : undefined,
    finalLogbookGeneratedAt: data.final_logbook_generated_at
      ? String(data.final_logbook_generated_at)
      : undefined,
    budgetedHours: Number(data.budgeted_hours) || 16,
    workedSeconds: Number(data.worked_seconds) || 0,
    workSessions: Array.isArray(data.work_sessions) ? data.work_sessions : [],
    estimatedStartDate: String(data.estimated_start_date || ''),
    estimatedDeliveryDate: String(data.estimated_delivery_date || ''),
    stages: Array.isArray(data.stages_state) ? (data.stages_state as ProjectStageState[]) : [],
    addendums: Array.isArray(data.extra_addendums) ? data.extra_addendums : [],
    logs: [],
    auditLogs: [],
    createdAt: String(data.created_at || new Date().toISOString()),
    updatedAt: String(data.updated_at || new Date().toISOString()),
  });
}

/**
 * Sincroniza TODOS los proyectos y cotizaciones desde Supabase (en la nube)
 * hacia localStorage para mantener iPhone, Android, PC y clientes 100% actualizados.
 */
export async function fetchAllProjects(): Promise<EditorialProject[]> {
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        const mapped = data
          .map((row) => mapSupabaseRowToProject(row as Record<string, unknown>))
          .filter((p) => !p.id.startsWith('proj-demo-'));
        saveLocalProjects(mapped);
        return mapped;
      }
    } catch {
      // Fallback a localStorage
    }
  }
  return getLocalProjects();
}

/**
 * Busca una cotización emitida (pendiente de pago 50 %) por código exacto
 * para permitir al cliente aplicar un código alfanumérico de descuento sobre esa misma cotización.
 */
export async function lookupEmittedQuoteForDiscount(
  quoteCode: string
): Promise<{ quote: EditorialProject | null; alreadyPaid?: boolean; paidCode?: string; paidBookTitle?: string }> {
  const cleanRaw = quoteCode.trim().toUpperCase();
  const cleanAlphaNum = cleanRaw.replace(/[^A-Z0-9]/g, '');
  if (cleanAlphaNum.length < 4) return { quote: null };

  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.rpc('lookup_quote_for_discount', {
        p_code: cleanRaw,
      });
      if (!error && data && typeof data === 'object') {
        const obj = data as Record<string, unknown>;
        if (obj.already_paid === true) {
          return {
            quote: null,
            alreadyPaid: true,
            paidCode: String(obj.code || cleanRaw),
            paidBookTitle: String(obj.book_title || ''),
          };
        }
        return { quote: mapSupabaseRowToProject(obj) };
      }
    } catch {
      // Fallback a búsqueda local
    }
  }

  const localList = getLocalProjects();
  const match = localList.find((p) => {
    const pNorm = p.code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    return pNorm === cleanAlphaNum || (cleanAlphaNum.length === 4 && pNorm.endsWith(cleanAlphaNum));
  });
  if (!match) return { quote: null };
  if (match.paymentValidated || match.projectStatus === 'active' || match.projectStatus === 'completed') {
    return {
      quote: null,
      alreadyPaid: true,
      paidCode: match.code,
      paidBookTitle: match.bookTitle,
    };
  }
  return { quote: match };
}

/**
 * Aplica un descuento ya validado a una cotización emitida existente (sincronizando en Supabase y localStorage).
 */
export async function persistDiscountOnEmittedQuote(params: {
  quote: EditorialProject;
  discountCode: string;
  discountType: 'percent' | 'amount';
  discountValue: number;
  discountReason: string;
}): Promise<{ ok: boolean; updatedQuote?: EditorialProject; error?: string }> {
  const { quote, discountCode, discountType, discountValue, discountReason } = params;
  const grossSubtotal = Number(
    (quote.totalCost + (quote.discountAmountApplied || 0)).toFixed(2)
  );

  let discountAmount = 0;
  if (discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, discountValue));
    discountAmount = Number((grossSubtotal * (pct / 100)).toFixed(2));
  } else {
    discountAmount = Number(Math.min(grossSubtotal, Math.max(0, discountValue)).toFixed(2));
  }

  if (discountAmount <= 0) {
    return { ok: false, error: 'El monto de descuento calculado debe ser mayor que 0.' };
  }

  const newTotal = Math.max(0, Number((grossSubtotal - discountAmount).toFixed(2)));
  const newDeposit50 = Number((newTotal * 0.5).toFixed(2));

  let cloudUpdated: EditorialProject | null = null;
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.rpc('apply_discount_to_emitted_quote', {
        p_code: quote.code,
        p_discount_code: discountCode.trim().toUpperCase(),
        p_discount_type: discountType,
        p_discount_value: discountValue,
        p_discount_reason: discountReason,
        p_discount_amount: discountAmount,
        p_new_total: newTotal,
        p_new_deposit_50: newDeposit50,
      });
      if (error) {
        return {
          ok: false,
          error: error.message || 'No se pudo aplicar el descuento a esta cotización en la nube.',
        };
      }
      if (data && typeof data === 'object') {
        cloudUpdated = mapSupabaseRowToProject(data as Record<string, unknown>);
      }
    } catch {
      // Fallback local si el RPC aún no fue ejecutado
    }
  }

  const updatedQuote: EditorialProject = cloudUpdated || {
    ...quote,
    discountType,
    discountValue,
    discountReason,
    discountAmountApplied: discountAmount,
    totalCost: newTotal,
    deposit50: newDeposit50,
    updatedAt: new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    const list = getLocalProjects();
    const idx = list.findIndex((p) => p.code.toUpperCase() === updatedQuote.code.toUpperCase());
    if (idx >= 0) {
      list[idx] = {
        ...list[idx],
        discountType: updatedQuote.discountType,
        discountValue: updatedQuote.discountValue,
        discountReason: updatedQuote.discountReason,
        discountAmountApplied: updatedQuote.discountAmountApplied,
        totalCost: updatedQuote.totalCost,
        deposit50: updatedQuote.deposit50,
        updatedAt: updatedQuote.updatedAt,
      };
      saveLocalProjects(list);
    }
  }

  return { ok: true, updatedQuote };
}

/**
 * Busca un proyecto por código consultando Supabase (en la nube) primero y luego localStorage.
 * Permite al administrador abrir el link desde cualquier celular y ver el comprobante real.
 */
export async function fetchProjectByCode(code: string): Promise<EditorialProject | null> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return null;

  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('projects')
        .select('*')
        .ilike('code', cleanCode)
        .single();
      if (!error && data) {
        return mapSupabaseRowToProject(data as Record<string, unknown>);
      }
    } catch {
      // Fallback a localStorage
    }
  }

  const localList = getLocalProjects();
  return localList.find((p) => p.code.toUpperCase() === cleanCode) || null;
}

function getAwaitingClientSince(p: EditorialProject): string | undefined {
  const pendingStage = (p.stages || []).find(
    (st) => st.status === 'pending_client_approval'
  );
  if (!pendingStage) return undefined;
  return pendingStage.lastAdminSentAt || p.updatedAt || p.createdAt;
}

/**
 * Calcula la agenda completa en cascada (solo números anónimos #1, #2..., sin nombres)
 * incluyendo descuento de horas trabajadas por día, compensación de fechas no laborables
 * y pausas automáticas mientras un proyecto espera respuesta/aprobación del cliente.
 */
export function getCalendarScheduleContext(
  dailyCapacityHours = 8,
  saturdayHours = 0
): QueueScheduleResult {
  const projects = getLocalProjects();
  return scheduleProjectQueueDR({
    projects: projects.map((p) => ({
      id: p.id,
      createdAt: p.createdAt,
      projectStatus: p.projectStatus,
      budgetedHours: p.budgetedHours || 16,
      workedSeconds: p.workedSeconds || 0,
      workSessions: p.workSessions || [],
      estimatedStartDate: p.estimatedStartDate,
      awaitingClientResponseSince: getAwaitingClientSince(p),
    })),
    dailyCapacityHours,
    saturdayHours,
  });
}

/**
 * Recalcula la cascada completa de proyectos en curso y en espera, actualizando
 * automáticamente estimatedStartDate y estimatedDeliveryDate de todos los proyectos
 * cuando alguno avanza más rápido, trabaja en días no laborables, espera respuesta
 * del cliente o presenta un atraso.
 */
export async function recalculateAndPersistQueueSchedule(
  dailyCapacityHours = 8,
  saturdayHours = 0
): Promise<EditorialProject[]> {
  const projects = await fetchAllProjects();
  const schedule = scheduleProjectQueueDR({
    projects: projects.map((p) => ({
      id: p.id,
      createdAt: p.createdAt,
      projectStatus: p.projectStatus,
      budgetedHours: p.budgetedHours || 16,
      workedSeconds: p.workedSeconds || 0,
      workSessions: p.workSessions || [],
      estimatedStartDate: p.estimatedStartDate,
      awaitingClientResponseSince: getAwaitingClientSince(p),
    })),
    dailyCapacityHours,
    saturdayHours,
  });

  let changedAny = false;
  const updatedList = projects.map((p) => {
    const assigned = schedule.byProjectId[p.id];
    if (!assigned) return p;
    if (
      p.estimatedStartDate !== assigned.startKey ||
      p.estimatedDeliveryDate !== assigned.endKey
    ) {
      changedAny = true;
      return {
        ...p,
        estimatedStartDate: assigned.startKey,
        estimatedDeliveryDate: assigned.endKey,
      };
    }
    return p;
  });

  if (changedAny) {
    saveLocalProjects(updatedList);
    if (supabase) {
      try {
        for (const p of updatedList) {
          const assigned = schedule.byProjectId[p.id];
          if (!assigned) continue;
          await supabase
            .from('projects')
            .update({
              estimated_start_date: assigned.startKey,
              estimated_delivery_date: assigned.endKey,
            })
            .eq('code', p.code);
        }
      } catch {
        // Guardado local garantizado
      }
    }
  }

  return updatedList;
}

/**
 * Obtiene la agenda en cascada desde Supabase usando la función pública anónima
 * get_public_calendar_slots() (SOLO fechas/horas/estados, CERO nombres ni correos).
 * Permite que el calendario público muestre la carga real en vivo aun sin iniciar sesión.
 */
export async function fetchPublicCalendarScheduleContext(
  dailyCapacityHours = 8,
  saturdayHours = 0
): Promise<QueueScheduleResult> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase.rpc('get_public_calendar_slots');
      if (!error && Array.isArray(data)) {
        return scheduleProjectQueueDR({
          projects: data.map((row: Record<string, unknown>) => ({
            id: String(row.id || ''),
            createdAt: String(row.created_at || ''),
            projectStatus: String(row.project_status || 'active'),
            budgetedHours: Number(row.budgeted_hours || 16),
            workedSeconds: Number(row.worked_seconds || 0),
            workSessions: Array.isArray(row.work_sessions)
              ? (row.work_sessions as Array<{ startedAt: string; durationSeconds: number }>)
              : [],
            estimatedStartDate: String(row.estimated_start_date || ''),
          })),
          dailyCapacityHours,
          saturdayHours,
        });
      }
    } catch {
      // Fallback a proyectos locales
    }
  }
  return getCalendarScheduleContext(dailyCapacityHours, saturdayHours);
}

/**
 * Devuelve ÚNICAMENTE ventanas anónimas numeradas (#1, #2..., sin nombres ni títulos)
 * de los proyectos activos y en espera en taller para el calendario de Santo Domingo.
 */
export function getActiveProjectsCalendarWindows(
  dailyCapacityHours = 8,
  saturdayHours = 0
): ScheduledProjectWindow[] {
  return getCalendarScheduleContext(dailyCapacityHours, saturdayHours).windows;
}
