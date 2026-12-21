'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  DEFAULT_PRICING_SETTINGS,
  EDITORIAL_STAGES_11,
  ENTRY_CONDITIONS_LADDER,
  EditorialProject,
  ExtraAddendum,
  PricingSettings,
  STAGE5_METAMORPHOSIS_NOTICE,
  STAGE_STATUS_META,
  Stage4CorrectionSubmission,
  Stage4GeolocatedCorrectionItem,
  StageStatus,
  convertUsdToCurrency,
  formatMoney,
  getProjectFinancialBalance,
} from '@/lib/editorial-data';
import {
  AuthSessionUser,
  authenticateUser,
  buildAdminPaymentReviewUrl,
  buildWhatsAppSendUrl,
  createAuditLogEntry,
  fetchAllProjects,
  fetchPricingSettings,
  getBlockingPreviousStage,
  getCalendarScheduleContext,
  getProjectForAuthenticatedClient,
  hydrateSupabaseAuthSession,
  isStageUnlocked,
  isSupabaseConfigured,
  normalizeWhatsAppPhone,
  saveOrUpdateProject,
  setActiveSession,
  subscribeSupabaseAuthChanges,
  uploadEvidenceFile,
} from '@/lib/supabase';
import {
  calculateEstimatedDeliveryDR,
  parseDateKey,
} from '@/lib/dr-calendar';
import { parseDiscountNumberInput } from '@/lib/discount-codes';
import AvailabilityCalendarDR from '@/components/AvailabilityCalendarDR';
import { withBasePath } from '@/lib/audiobooks-config';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
} from 'lucide-react';

/**
 * Valida la frase solemne exigida en Etapa 10:
 * Al menos 20 palabras y completamente en MAYÚSCULAS.
 */
function validateStage10UppercasePhrase(input: string): {
  isValid: boolean;
  wordCount: number;
  isAllUppercase: boolean;
  reason: string;
} {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      isValid: false,
      wordCount: 0,
      isAllUppercase: false,
      reason: 'Escribe la frase de aprobación (mínimo 20 palabras en MAYÚSCULAS).',
    };
  }
  const words = trimmed.split(/\s+/).filter((w) => w.length > 0);
  const wordCount = words.length;
  const hasLetters = /[A-ZÁÉÍÓÚÑÜ]/.test(trimmed);
  const hasLowercase = /[a-záéíóúñü]/.test(trimmed);
  const isAllUppercase = hasLetters && !hasLowercase;

  if (!isAllUppercase) {
    return {
      isValid: false,
      wordCount,
      isAllUppercase: false,
      reason:
        'La declaración contiene letras minúsculas. Debe estar escrita COMPLETAMENTE EN MAYÚSCULAS.',
    };
  }
  if (wordCount < 20) {
    return {
      isValid: false,
      wordCount,
      isAllUppercase: true,
      reason: `Faltan ${20 - wordCount} palabras para alcanzar el mínimo de 20 palabras en MAYÚSCULAS.`,
    };
  }
  return {
    isValid: true,
    wordCount,
    isAllUppercase: true,
    reason: `✓ Declaración válida (${wordCount} palabras en MAYÚSCULAS). Descarga del archivo final habilitada.`,
  };
}

export default function MiProyectoPage() {
  const [session, setSession] = useState<AuthSessionUser | null>(null);
  const [project, setProject] = useState<EditorialProject | null>(null);
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING_SETTINGS);
  const [clientToday, setClientToday] = useState<Date | null>(null);

  // Estado de Login
  const [loginEmail, setLoginEmail] = useState<string>('');
  const [loginPassword, setLoginPassword] = useState<string>('');
  const [loginError, setLoginError] = useState<string>('');

  // Etapa seleccionada y mensajes
  const [selectedStageId, setSelectedStageId] = useState<number>(4);
  const [correctionNotes, setCorrectionNotes] = useState<string>('');
  const [statusBanner, setStatusBanner] = useState<string>('');
  const [uppercasePhraseInput, setUppercasePhraseInput] = useState<string>('');

  // Etapa 3 (para clientes que regresan después de aprobación humana en Etapa 2)
  const [portalDepositAmount, setPortalDepositAmount] = useState<string>('');
  const [portalStrict50Checked, setPortalStrict50Checked] = useState<boolean>(false);
  const [portalProofFile, setPortalProofFile] = useState<File | null>(null);
  const [isUploadingProof, setIsUploadingProof] = useState<boolean>(false);
  const [lastWhatsAppProofUrl, setLastWhatsAppProofUrl] = useState<string>('');
  const [lastWhatsAppProofMsg, setLastWhatsAppProofMsg] = useState<string>('');
  const [lastWhatsAppPhoneLabel, setLastWhatsAppPhoneLabel] = useState<string>('');
  const [portalWaCopied, setPortalWaCopied] = useState<boolean>(false);

  // Etapa 4: Correcciones geolocalizadas (Antes / Después / Ambos + Página + Nota)
  const [showStage4CorrectionForm, setShowStage4CorrectionForm] = useState<boolean>(false);
  const [stage4Items, setStage4Items] = useState<Stage4GeolocatedCorrectionItem[]>([
    { id: 'c-1', position: 'Antes', pageNumber: '', note: '' },
  ]);

  const loadClientContext = async () => {
    const active = await hydrateSupabaseAuthSession();
    setSession(active);
    await fetchAllProjects();
    if (active) {
      const clientProj = getProjectForAuthenticatedClient(active);
      setProject(clientProj);
      if (clientProj) {
        setSelectedStageId(clientProj.currentStage);
        setUppercasePhraseInput(clientProj.stage10UppercaseApproval || '');
        setPortalDepositAmount(clientProj.deposit50.toFixed(2));
      }
    }
    const latestPricing = await fetchPricingSettings();
    setPricing(latestPricing);
  };

  useEffect(() => {
    setClientToday(new Date());
    loadClientContext();
    const unsub = subscribeSupabaseAuthChanges((next) => {
      setSession(next);
      if (next) {
        loadClientContext();
      } else {
        setProject(null);
      }
    });
    return () => unsub();
  }, []);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    await fetchAllProjects();
    const res = await authenticateUser(loginEmail, loginPassword);
    if (res.error || !res.session) {
      setLoginError(res.error || 'Error de autenticación.');
      return;
    }
    setSession(res.session);
    const clientProj = getProjectForAuthenticatedClient(res.session);
    setProject(clientProj);
    if (clientProj) {
      setSelectedStageId(clientProj.currentStage);
      setUppercasePhraseInput(clientProj.stage10UppercaseApproval || '');
      setPortalDepositAmount(clientProj.deposit50.toFixed(2));
    }
  };

  const handleLogout = () => {
    setActiveSession(null);
    setSession(null);
    setProject(null);
  };

  // Pantalla de login con aislamiento RLS
  if (!session || !project) {
    return (
      <div className="min-h-screen flex flex-col bg-[#F7F4EE] text-[#193847]">
        <header className="border-b border-[#DCE4E4] bg-white">
          <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-6">
            <Link href="/" className="flex items-center gap-3">
              <img src={withBasePath('/assets/gmdei.png')} alt="gmDEI" className="h-10 w-auto" />
              <span className="text-xs font-bold uppercase tracking-widest text-[#07517A]">
                Portal Privado del Cliente
              </span>
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#07517A] hover:text-[#E93416]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Volver a Inicio
            </Link>
          </div>
        </header>

        <main className="mx-auto flex flex-1 max-w-md flex-col justify-center px-6 py-14">
          <div className="rounded-2xl border border-[#DCE4E4] bg-white p-8 shadow-md">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#07517A]/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#07517A]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#E93416]" aria-hidden="true" />
              Supabase Auth + Políticas RLS
            </div>
            <h1 className="font-editorial mt-3 text-3xl font-bold text-[#07517A]">
              Ingresa a tu Proyecto
            </h1>
            <p className="mt-2 text-sm text-[#526C7A]">
              Cada autor accede únicamente a su propio proyecto editorial mediante aislamiento Row
              Level Security (RLS).
            </p>

            <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="loginEmail"
                  className="block text-xs font-bold uppercase tracking-wider text-[#193847]"
                >
                  Correo Electrónico o Código de Proyecto
                </label>
                <input
                  id="loginEmail"
                  name="loginEmail"
                  type="text"
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#767676] px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="loginPassword"
                  className="block text-xs font-bold uppercase tracking-wider text-[#193847]"
                >
                  Contraseña
                </label>
                <input
                  id="loginPassword"
                  name="loginPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-[#767676] px-3.5 py-2.5 text-sm"
                />
              </div>

              {loginError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#E93416] bg-[#FFF5F2] p-3 text-xs font-bold text-[#A23A1F]"
                >
                  {loginError}
                </div>
              )}

              <button
                type="submit"
                className="min-h-[48px] w-full rounded-xl bg-[#07517A] py-3 text-sm font-bold text-white hover:bg-[#07517A]/90"
              >
                Iniciar Sesión en /mi-proyecto →
              </button>
            </form>

            <div className="mt-6 space-y-1.5 rounded-xl bg-[#F7F4EE] p-4 text-xs text-[#526C7A]">
              <p className="font-bold text-[#07517A]">
                {isSupabaseConfigured
                  ? 'Acceso seguro con Supabase Auth + RLS:'
                  : 'Acceso al portal del cliente:'}
              </p>
              <p>
                Ingresa con el correo y contraseña con los que registraste tu cotización y
                comprobante del 50 %.
              </p>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // Datos de la etapa seleccionada
  const stageDef =
    EDITORIAL_STAGES_11.find((s) => s.id === selectedStageId) || EDITORIAL_STAGES_11[0];
  const stageState =
    project.stages.find((s) => s.id === selectedStageId) || project.stages[0];
  const entryCondObj =
    ENTRY_CONDITIONS_LADDER.find((c) => c.id === project.entryCondition) ||
    ENTRY_CONDITIONS_LADDER[0];

  // Bloqueo secuencial estricto: prohibido saltar etapas
  const unlockedBySequence = isStageUnlocked(project, stageDef.id);
  const blockingStage = getBlockingPreviousStage(project, stageDef.id);
  const isStageLocked = !unlockedBySequence || stageState.status === 'locked';

  // Contadores de chances (3/6/3)
  const stageChancesLeft = Math.max(0, stageState.maxRounds - stageState.roundsUsed);
  const relevantGlobalPoolLeft = stageDef.usesDigitacionJpgPool
    ? project.digitacionJpgChancesLeft
    : stageDef.usesGeneralDiagramPool
    ? project.generalDiagramChancesLeft
    : 99;
  const isPhysicalSampleStage = stageDef.id === 8 || stageDef.id === 9;
  const physicalSamplePoolLeft = isPhysicalSampleStage ? project.printedSamplesLeft : 99;

  const hasZeroChancesInApplicableLimit =
    stageChancesLeft === 0 || relevantGlobalPoolLeft === 0 || physicalSamplePoolLeft === 0;

  // Candado Etapa 9 (Portada) y Etapa 10 (20 palabras MAYÚSCULAS)
  const isStage9BlockedByCover = stageDef.id === 9 && !project.coverApproved;
  const stage10Validation = validateStage10UppercasePhrase(uppercasePhraseInput);
  const stageStatusMeta = STAGE_STATUS_META[stageState.status];
  const clientFinancialBalance = getProjectFinancialBalance(project);

  // Filtrar historial de auditoría de esta etapa
  const stageAuditHistory = (project.auditLogs || []).filter(
    (log) => log.stageNumber === stageDef.id
  );

  // Enviar comprobante del 50% desde el portal (caso de cliente aprobado tras revisión humana en Etapa 2)
  const handleSubmitStage3ProofFromPortal = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusBanner('');
    const parsedAmt = parseDiscountNumberInput(portalDepositAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0 || Math.abs(parsedAmt - project.deposit50) >= 0.01) {
      setStatusBanner(
        `El monto debe coincidir exactamente con el 50 % requerido: ${formatMoney(
          project.deposit50,
          project.currency
        )}.`
      );
      return;
    }
    if (!portalStrict50Checked) {
      setStatusBanner('Confirma explícitamente que depositaste el 50 % exacto.');
      return;
    }
    if (!portalProofFile) {
      setStatusBanner('Adjunta la foto o comprobante de transferencia bancaria.');
      return;
    }

    setIsUploadingProof(true);
    try {
      const latestPricing = await fetchPricingSettings();
      setPricing(latestPricing);
      const uploaded = await uploadEvidenceFile(portalProofFile, `payment-proofs/${project.code}`);
      const nowIso = new Date().toISOString();

      const updatedStages = project.stages.map((st) =>
        st.id === 3 ? { ...st, status: 'pending_human_review' as StageStatus } : st
      );

      const auditEntry = createAuditLogEntry({
        stageNumber: 3,
        actorRole: 'client',
        actorName: project.clientName,
        eventType: 'payment_submitted',
        notes: `Comprobante de depósito 50 % estricto (${formatMoney(
          parsedAmt,
          project.currency
        )}) cargado desde el portal del cliente.`,
        evidenceUrl: uploaded.url,
      });

      const saved = await saveOrUpdateProject(
        {
          ...project,
          projectStatus: 'pending_payment_validation',
          paymentAmountReported: parsedAmt,
          paymentProofUrl: uploaded.url,
          paymentProofName: uploaded.fileName,
          paymentSubmittedAt: nowIso,
          paymentRejectedAt: undefined,
          paymentRejectionReason: '',
          stages: updatedStages,
        },
        [auditEntry]
      );
      setProject(saved);

      const confirmed50 = saved.deposit50 > 0 ? saved.deposit50 : parsedAmt;
      const reviewLink = buildAdminPaymentReviewUrl({
        projectCode: saved.code,
        clientName: saved.clientName,
        clientPhone: saved.clientPhone,
        clientEmail: saved.clientEmail,
        bookTitle: saved.bookTitle,
        currency: saved.currency,
        deposit50: confirmed50,
        amountReported: parsedAmt,
        proofUrl: uploaded.url,
        proofName: uploaded.fileName,
      });

      const waMsg = [
        `📘 *NUEVO COMPROBANTE DE TRANSFERENCIA 50 % — gmDEI EDITORIAL*`,
        `• Código: ${saved.code}`,
        `• Autor: ${saved.clientName} (${saved.clientPhone})`,
        `• Libro: "${saved.bookTitle}"`,
        `• Monto 50 % transferido: ${formatMoney(confirmed50, saved.currency)}`,
        `• Archivo: ${uploaded.fileName}`,
        ``,
        `🔎 *Ver imagen y APROBAR o NEGAR ingreso al banco:*`,
        reviewLink,
      ].join('\n');
      const rawAdminPhone = latestPricing.whatsapp_official || pricing.whatsapp_official;
      const normalizedPhone = normalizeWhatsAppPhone(rawAdminPhone);
      const waUrl = buildWhatsAppSendUrl(rawAdminPhone, waMsg);
      setLastWhatsAppProofUrl(waUrl);
      setLastWhatsAppProofMsg(waMsg);
      setLastWhatsAppPhoneLabel(normalizedPhone ? `+${normalizedPhone}` : 'gmDEI');
      setPortalWaCopied(false);

      try {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      } catch {
        // Fallback: botón directo visible en pantalla
      }

      setStatusBanner(
        '✓ Comprobante del 50 % guardado. Pulsa el botón verde de WhatsApp abajo si no se abrió automáticamente.'
      );
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'Error al subir el comprobante.');
    } finally {
      setIsUploadingProof(false);
    }
  };

  // ETAPA 4: Enviar correcciones geolocalizadas (Antes / Después / Ambos + Página + Nota) al CANAL ÚNICO
  const handleSubmitStage4Corrections = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusBanner('');

    if (isStageLocked) {
      setStatusBanner('Etapa bloqueada por secuencia. Debes aprobar la etapa anterior primero.');
      return;
    }

    const validItems = stage4Items.filter(
      (item) => item.pageNumber.trim() !== '' && item.note.trim() !== ''
    );
    if (validItems.length === 0) {
      setStatusBanner(
        'Completa al menos un ajuste indicando ubicación (Antes/Después/Ambos), número de página y nota detallada.'
      );
      return;
    }

    if (hasZeroChancesInApplicableLimit) {
      setStatusBanner(
        'Has llegado a 0 rondas disponibles en esta etapa. Solicita una adenda por costo extra.'
      );
      return;
    }

    const newRoundNumber = stageState.roundsUsed + 1;
    const roundCode = `[${project.code} | ETAPA 04 - REVISION ARCHIVO | Ronda ${newRoundNumber}/${stageState.maxRounds}]`;
    const nowIso = new Date().toISOString();

    const formattedListText = validItems
      .map(
        (it, idx) =>
          `${idx + 1}) [Ubicación: ${it.position} | Página: ${it.pageNumber}] ${it.note.trim()}`
      )
      .join('\n');

    const submission: Stage4CorrectionSubmission = {
      id: `s4-${Date.now()}`,
      roundCode,
      items: validItems,
      channel: project.correctionChannel,
      createdAt: nowIso,
    };

    // Etapa 4 queda en estado changes_requested ("Pendiente de aprobación"), bloqueando Etapa 5
    const updatedStages = project.stages.map((st) =>
      st.id === 4
        ? {
            ...st,
            status: 'changes_requested' as StageStatus,
            roundsUsed: newRoundNumber,
            lastRoundCode: roundCode,
            clientFeedbackSummary: `${validItems.length} corrección(es) geolocalizada(s) enviada(s).`,
          }
        : st
    );

    const auditEntry = createAuditLogEntry({
      stageNumber: 4,
      actorRole: 'client',
      actorName: project.clientName,
      eventType: 'correction_requested',
      notes: `${roundCode}\n${formattedListText}`,
      metadata: { items: validItems, channel: project.correctionChannel },
    });

    const saved = await saveOrUpdateProject(
      {
        ...project,
        stage4Corrections: [submission, ...(project.stage4Corrections || [])],
        stages: updatedStages,
        logs: [
          {
            id: `log-${Date.now()}`,
            stageId: 4,
            stageTitle: stageDef.title,
            roundCode,
            channel: project.correctionChannel,
            notes: formattedListText,
            structuredItems: validItems,
            createdAt: nowIso,
          },
          ...project.logs,
        ],
      },
      [auditEntry]
    );

    setProject(saved);
    setShowStage4CorrectionForm(false);
    setStage4Items([{ id: `c-${Date.now()}`, position: 'Antes', pageNumber: '', note: '' }]);

    // Despacho automático al CANAL ÚNICO elegido al firmar (WhatsApp o Email)
    const dispatchBody = `${roundCode}\nLibro: "${project.bookTitle}"\nAutor: ${project.clientName}\n\nCORRECCIONES GEOLOCALIZADAS (ETAPA 4):\n${formattedListText}`;

    if (project.correctionChannel === 'whatsapp') {
      const waUrl = `https://wa.me/${pricing.whatsapp_official.replace(
        /\D/g,
        ''
      )}?text=${encodeURIComponent(dispatchBody)}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
      setStatusBanner(
        '✓ Correcciones de Etapa 4 guardadas y despachadas a tu canal único (WhatsApp). Etapa 4 queda pendiente de nueva versión y aprobación (Etapa 5 bloqueada).'
      );
    } else {
      const mailtoUrl = `mailto:${pricing.email_official}?subject=${encodeURIComponent(
        roundCode
      )}&body=${encodeURIComponent(dispatchBody)}`;
      window.location.href = mailtoUrl;
      setStatusBanner(
        '✓ Correcciones de Etapa 4 guardadas y despachadas a tu canal único (Email). Etapa 4 queda pendiente de nueva versión y aprobación (Etapa 5 bloqueada).'
      );
    }
  };

  // Aprobar Etapa Actual (Etapas 4 a 11; Etapas 2 y 3 se validan por equipo/admin cuando corresponde)
  const handleApproveStage = async () => {
    setStatusBanner('');

    if (isStageLocked) {
      setStatusBanner(
        `No puedes aprobar la Etapa ${stageDef.id} porque la Etapa ${
          blockingStage?.id || stageDef.id - 1
        } aún no ha sido aprobada.`
      );
      return;
    }

    if (stageDef.id === 2 && stageState.status === 'pending_human_review') {
      setStatusBanner(
        'La Etapa 2 está en análisis por el equipo humano de gmDEI. Solo Administración puede aprobar la discrepancia.'
      );
      return;
    }

    if (stageDef.id === 3 && !project.paymentValidated) {
      setStatusBanner(
        'La Etapa 3 requiere que Administración valide tu comprobante de depósito del 50 % en /admin.'
      );
      return;
    }

    if (stageDef.id === 4 && stageState.status === 'changes_requested') {
      setStatusBanner(
        'Hay correcciones solicitadas en la Etapa 4. Espera a que el administrador envíe la nueva versión corregida antes de aprobar.'
      );
      return;
    }

    if (isStage9BlockedByCover) {
      setStatusBanner(
        'La Etapa 9 (Segundo borrador físico con portada aprobada) está bloqueada hasta que Administración apruebe la portada en /admin.'
      );
      return;
    }

    if (stageDef.id === 10 && !stage10Validation.isValid) {
      setStatusBanner(stage10Validation.reason);
      return;
    }

    const nowIso = new Date().toISOString();
    const nextStageId = Math.min(11, selectedStageId + 1);
    const isClosingProject = selectedStageId === 11;

    const updatedStages = project.stages.map((st) => {
      if (st.id === selectedStageId) {
        return {
          ...st,
          status: 'approved' as StageStatus,
          approvedAt: nowIso,
          approvedBy: project.clientName,
        };
      }
      if (!isClosingProject && st.id === nextStageId && st.status === 'locked') {
        return {
          ...st,
          status: 'in_progress' as StageStatus,
        };
      }
      return st;
    });

    const auditEntries = [
      createAuditLogEntry({
        stageNumber: stageDef.id,
        actorRole: 'client',
        actorName: project.clientName,
        eventType: isClosingProject
          ? 'project_closed'
          : stageDef.id === 10
          ? 'stage10_declaration'
          : 'stage_approved',
        notes:
          stageDef.id === 5
            ? `Aprobación explícita tras nueva metamorfosis editorial registrada el ${new Date(
                nowIso
              ).toLocaleString('es-BO')}.`
            : stageDef.id === 10
            ? `Declaración solemne en MAYÚSCULAS aprobada: "${uppercasePhraseInput.trim()}"`
            : isClosingProject
            ? 'Proyecto editorial concluido en Etapa 11. Bitácora Final habilitada en /admin.'
            : `Etapa ${String(stageDef.id).padStart(2, '0')} aprobada explícitamente por el autor.`,
      }),
    ];

    try {
      const saved = await saveOrUpdateProject(
        {
          ...project,
          projectStatus: isClosingProject ? 'completed' : project.projectStatus,
          currentStage: isClosingProject ? 11 : Math.max(project.currentStage, nextStageId),
          stage5ApprovedAt: stageDef.id === 5 ? nowIso : project.stage5ApprovedAt,
          stage10UppercaseApproval:
            stageDef.id === 10 ? uppercasePhraseInput.trim() : project.stage10UppercaseApproval,
          stage10ApprovedAt: stageDef.id === 10 ? nowIso : project.stage10ApprovedAt,
          finalLogbookGeneratedAt: isClosingProject ? nowIso : project.finalLogbookGeneratedAt,
          stages: updatedStages,
        },
        auditEntries
      );
      setProject(saved);
      if (!isClosingProject) setSelectedStageId(nextStageId);
      setStatusBanner(
        isClosingProject
          ? '✓ ¡Felicitaciones! Etapa 11 completada y Bitácora Final del Proyecto generada.'
          : `✓ Etapa ${String(stageDef.id).padStart(
              2,
              '0'
            )} aprobada con fecha y hora registradas. Etapa ${String(nextStageId).padStart(
              2,
              '0'
            )} desbloqueada.`
      );
    } catch (err) {
      setStatusBanner(err instanceof Error ? err.message : 'No se pudo aprobar la etapa.');
    }
  };

  // Pedir corrección estándar (Etapas 5 a 10) -> Canal único + auditoría
  const handleRequestStandardCorrection = async () => {
    setStatusBanner('');

    if (isStageLocked || isStage9BlockedByCover) {
      setStatusBanner('Esta etapa se encuentra bloqueada.');
      return;
    }

    if (hasZeroChancesInApplicableLimit) {
      setStatusBanner(
        'Has alcanzado 0 chances restantes en este límite. Solicita una cotización por costo extra.'
      );
      return;
    }

    const newRoundNumber = stageState.roundsUsed + 1;
    const roundCode = `[${project.code} | ETAPA ${String(stageDef.id).padStart(
      2,
      '0'
    )} - ${stageDef.title.toUpperCase()} | Ronda ${newRoundNumber}/${stageState.maxRounds}]`;
    const nowIso = new Date().toISOString();

    const updatedStages = project.stages.map((st) =>
      st.id === selectedStageId
        ? {
            ...st,
            status: 'changes_requested' as StageStatus,
            roundsUsed: newRoundNumber,
            lastRoundCode: roundCode,
            clientFeedbackSummary:
              correctionNotes.trim() || 'Observaciones enviadas por canal único.',
          }
        : st
    );

    const newDigitacionLeft = stageDef.usesDigitacionJpgPool
      ? Math.max(0, project.digitacionJpgChancesLeft - 1)
      : project.digitacionJpgChancesLeft;
    const newGeneralLeft = stageDef.usesGeneralDiagramPool
      ? Math.max(0, project.generalDiagramChancesLeft - 1)
      : project.generalDiagramChancesLeft;
    const newSamplesLeft = isPhysicalSampleStage
      ? Math.max(0, project.printedSamplesLeft - 1)
      : project.printedSamplesLeft;

    const noteText =
      correctionNotes.trim() || 'Solicitud de corrección enviada por canal oficial.';

    const auditEntry = createAuditLogEntry({
      stageNumber: stageDef.id,
      actorRole: 'client',
      actorName: project.clientName,
      eventType: 'correction_requested',
      notes: `${roundCode} — ${noteText}`,
    });

    const saved = await saveOrUpdateProject(
      {
        ...project,
        digitacionJpgChancesLeft: newDigitacionLeft,
        generalDiagramChancesLeft: newGeneralLeft,
        printedSamplesLeft: newSamplesLeft,
        stages: updatedStages,
        logs: [
          {
            id: `log-${Date.now()}`,
            stageId: stageDef.id,
            stageTitle: stageDef.title,
            roundCode,
            channel: project.correctionChannel,
            notes: noteText,
            createdAt: nowIso,
          },
          ...project.logs,
        ],
      },
      [auditEntry]
    );

    setProject(saved);
    setCorrectionNotes('');

    const messageBody = `${roundCode}\nObra: "${project.bookTitle}"\nCliente: ${project.clientName}\nObservaciones: ${noteText}`;
    if (project.correctionChannel === 'whatsapp') {
      window.open(
        buildWhatsAppSendUrl(pricing.whatsapp_official, messageBody),
        '_blank',
        'noopener,noreferrer'
      );
      setStatusBanner(
        `✓ Se descontó 1 chance y se envió el código ${roundCode} por WhatsApp exclusivo.`
      );
    } else {
      window.location.href = `mailto:${pricing.email_official}?subject=${encodeURIComponent(
        roundCode
      )}&body=${encodeURIComponent(messageBody)}`;
      setStatusBanner(
        `✓ Se descontó 1 chance y se preparó el correo ${roundCode} por Email exclusivo.`
      );
    }
  };

  // Adenda por costo extra cuando llega a 0 chances
  const handleRequestExtraCostQuote = async () => {
    const isSampleZero = isPhysicalSampleStage && project.printedSamplesLeft === 0;
    const amountUsd = isSampleZero
      ? pricing.extra_printed_sample_cost
      : pricing.extra_round_cost;
    const amount = convertUsdToCurrency(amountUsd, project.currency, pricing.exchange_rates);

    const newAddendum: ExtraAddendum = {
      id: `add-${Date.now()}`,
      type: isSampleZero ? 'extra_sample' : 'extra_round',
      stageId: stageDef.id,
      stageTitle: stageDef.title,
      description: isSampleZero
        ? `Solicitud de muestra física impresa adicional en ${stageDef.code}`
        : `Solicitud de ronda de corrección extra en ${stageDef.code} (${stageDef.title})`,
      amount,
      status: 'pending',
      requestedAt: new Date().toISOString(),
    };

    const saved = await saveOrUpdateProject({
      ...project,
      addendums: [newAddendum, ...project.addendums],
    });
    setProject(saved);
    setStatusBanner(
      `✓ Solicitud de adenda (${formatMoney(
        amount,
        project.currency
      )}) enviada al Panel Administrativo (/admin).`
    );
  };

  const handleSaveStage10Phrase = async () => {
    if (!stage10Validation.isValid) {
      setStatusBanner(stage10Validation.reason);
      return;
    }
    const nowIso = new Date().toISOString();
    const auditEntry = createAuditLogEntry({
      stageNumber: 10,
      actorRole: 'client',
      actorName: project.clientName,
      eventType: 'stage10_declaration',
      notes: `Declaración solemne de ≥ 20 palabras en MAYÚSCULAS registrada: "${uppercasePhraseInput.trim()}"`,
    });
    const saved = await saveOrUpdateProject(
      {
        ...project,
        stage10UppercaseApproval: uppercasePhraseInput.trim(),
        stage10ApprovedAt: nowIso,
      },
      [auditEntry]
    );
    setProject(saved);
    setStatusBanner(
      '✓ Declaración solemne de ≥ 20 palabras en MAYÚSCULAS registrada. ¡Descarga del archivo final habilitada!'
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F4EE] text-[#193847]">
      {/* Header del Portal del Cliente */}
      <header className="sticky top-0 z-40 border-b border-[#DCE4E4] bg-white">
        <div className="mx-auto flex h-20 max-w-7xl items-center justify-between px-6 lg:px-10">
          <div className="flex items-center gap-4">
            <Link href="/">
              <img src={withBasePath('/assets/gmdei.png')} alt="gmDEI" className="h-10 w-auto" />
            </Link>
            <div className="border-l border-[#DCE4E4] pl-4">
              <span className="block text-[11px] font-bold uppercase tracking-widest text-[#E93416]">
                PORTAL PRIVADO DEL CLIENTE · RLS ACTIVO
              </span>
              <span className="font-editorial text-lg font-bold text-[#07517A]">
                {project.bookTitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link
              href="/audiolibros"
              className="rounded-lg border border-[#E93416] bg-[#FFF5F2] px-3 py-2 text-xs font-bold text-[#E93416] hover:bg-[#E93416] hover:text-white"
            >
              Audiolibros
            </Link>
            <button
              type="button"
              onClick={loadClientContext}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE4E4] bg-[#F7F4EE] px-3 py-2 text-xs font-bold text-[#07517A] hover:bg-[#DCE4E4]/50"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" /> Sincronizar
            </button>
            <Link
              href="/admin"
              className="rounded-lg border border-[#07517A] px-3 py-2 text-xs font-bold text-[#07517A] hover:bg-[#07517A] hover:text-white"
            >
              Ir a /admin
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#193847] px-3 py-2 text-xs font-bold text-white hover:bg-[#193847]/90"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" /> Salir
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8 lg:px-10">
        {/* BANNER GLOBAL DE ESTADO ESPECIAL (Análisis humano o validación de pago 50 %) */}
        {project.projectStatus === 'pending_human_review' && (
          <div
            role="status"
            className="mb-6 rounded-2xl border-2 border-purple-300 bg-purple-50 p-5 text-purple-950"
          >
            <div className="flex items-start gap-3">
              <UserCheck className="mt-0.5 h-6 w-6 shrink-0 text-purple-700" aria-hidden="true" />
              <div>
                <h2 className="font-editorial text-lg font-bold">
                  Tu proyecto está en análisis por el equipo humano de gmDEI
                </h2>
                <p className="mt-1 text-xs leading-relaxed sm:text-sm">
                  Como nos indicaste que tu archivo tiene características distintas a la detección
                  automática, nuestro equipo editorial lo está revisando personalmente para proteger
                  tu presupuesto y resultado. En cuanto aprobemos la Etapa 2 en <code>/admin</code>,
                  se liberará tu cotización y firma en la Etapa 3.
                </p>
              </div>
            </div>
          </div>
        )}

        {project.projectStatus === 'quoted' && !project.paymentSubmittedAt && (
          <div
            role="status"
            className="mb-6 rounded-2xl border-2 border-[#07517A] bg-[#F0F6FA] p-5 text-[#193847]"
          >
            <div className="flex items-start gap-3">
              <Upload className="mt-0.5 h-6 w-6 shrink-0 text-[#E93416]" aria-hidden="true" />
              <div>
                <h2 className="font-editorial text-lg font-bold text-[#07517A]">
                  Cotización Emitida · Sube tu comprobante del 50 % para iniciar la producción
                </h2>
                <p className="mt-1 text-xs leading-relaxed sm:text-sm">
                  Tu cotización en <strong>{project.currency}</strong> ya está activa. Selecciona la{' '}
                  <strong>Etapa 03</strong> abajo para cargar la foto de tu transferencia del 50 % (
                  <strong>{formatMoney(project.deposit50, project.currency)}</strong>) y enviarla
                  automáticamente al WhatsApp oficial de gmDEI (
                  <code>+{pricing.whatsapp_official}</code>).
                </p>
              </div>
            </div>
          </div>
        )}

        {project.projectStatus === 'pending_payment_validation' && !project.paymentValidated && (
          <div
            role="status"
            className="mb-6 rounded-2xl border-2 border-amber-300 bg-amber-50 p-5 text-amber-950"
          >
            <div className="flex items-start gap-3">
              <Clock className="mt-0.5 h-6 w-6 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <h2 className="font-editorial text-lg font-bold">
                  Comprobante del 50 % recibido · Pendiente de validación en Administración
                </h2>
                <p className="mt-1 text-xs leading-relaxed sm:text-sm">
                  Recibimos tu comprobante por{' '}
                  <strong>{formatMoney(project.deposit50, project.currency)}</strong>. Las etapas
                  de producción (Etapa 4 a 11) se habilitarán automáticamente en cuanto el equipo
                  valide tu transferencia bancaria en <code>/admin</code>.
                </p>
              </div>
            </div>
          </div>
        )}

        {lastWhatsAppProofUrl && (
          <div
            role="status"
            className="mb-6 rounded-2xl border-2 border-[#28765A] bg-[#E8F2ED] p-5 text-[#1E634B] space-y-3"
          >
            <p className="text-sm font-extrabold">
              ✓ Comprobante guardado · Envíalo ahora al WhatsApp del administrador (
              {lastWhatsAppPhoneLabel})
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <a
                href={lastWhatsAppProofUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#25D366] px-5 py-3 text-sm font-extrabold text-[#0B2B18] shadow-xs hover:bg-[#20bd5b]"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                Abrir WhatsApp y enviar comprobante →
              </a>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(lastWhatsAppProofMsg);
                    setPortalWaCopied(true);
                  } catch {
                    // Sin portapapeles
                  }
                }}
                className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-[#28765A] bg-white px-4 py-3 text-xs font-bold text-[#1E634B]"
              >
                {portalWaCopied ? '✓ Mensaje copiado' : 'Copiar mensaje'}
              </button>
            </div>
          </div>
        )}

        {/* LÍNEA DE TIEMPO DEL PROYECTO, BARRA DE AVANCE EN TALLER (SIN HORAS) Y ENTREGA ESTIMADA (RD) */}
        {(() => {
          const scheduleCtx = getCalendarScheduleContext(
            pricing.daily_available_hours || 8,
            pricing.saturday_available_hours || 0
          );
          const myAssigned = scheduleCtx.byProjectId[project.id];
          const deliveryInfo = calculateEstimatedDeliveryDR({
            startDate: clientToday || new Date(2026, 11, 20, 12, 0, 0),
            budgetedHours: project.budgetedHours || 16,
            workedHours: (project.workedSeconds || 0) / 3600,
            dailyCapacityHours: pricing.daily_available_hours || 8,
            saturdayHours: pricing.saturday_available_hours || 0,
            activeProjectsInQueue: Math.max(0, scheduleCtx.windows.length - 1),
          });
          const targetDateKey =
            myAssigned?.endKey ||
            project.estimatedDeliveryDate ||
            deliveryInfo.estimatedDeliveryDateKey;
          const workingDaysLeft =
            myAssigned?.workingDaysRemaining || deliveryInfo.workingDaysRemaining;
          const formattedDelivery = parseDateKey(targetDateKey).toLocaleDateString('es-DO', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          });
          const approvedCount = project.stages.filter((s) => s.status === 'approved').length;
          const completionPct = Math.round((approvedCount / EDITORIAL_STAGES_11.length) * 100);

          // Barra visual impulsada por las horas de trabajo reales registradas en /admin,
          // SIN mostrar ni contabilizar horas presupuestadas ni horas trabajadas al cliente.
          const rawWorkRatio =
            project.projectStatus === 'completed'
              ? 1
              : Math.max(
                  0,
                  Math.min(
                    0.98,
                    ((project.workedSeconds || 0) / 3600) / Math.max(1, project.budgetedHours || 16)
                  )
                );
          const studioWorkFillPct = Math.round(rawWorkRatio * 100);
          const studioWorkStageLabel =
            project.projectStatus === 'completed'
              ? 'Producción finalizada ✓'
              : myAssigned?.status === 'awaiting_client'
              ? 'En espera de tu revisión / aprobación'
              : studioWorkFillPct === 0
              ? myAssigned && myAssigned.status === 'queued'
                ? `En cola de inicio (turno #${myAssigned.projectNumber})`
                : 'Preparando inicio en taller'
              : studioWorkFillPct < 30
              ? 'Trabajo editorial iniciado'
              : studioWorkFillPct < 65
              ? 'Maquetación y diagramación en marcha'
              : studioWorkFillPct < 90
              ? 'Avance editorial avanzado'
              : 'Recta final de producción';

          return (
            <section
              aria-label="Línea de tiempo y entrega estimada"
              className="mb-8 rounded-2xl border border-[#DCE4E4] bg-white p-6 shadow-xs space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EEF2F6] pb-4">
                <div>
                  <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#E93416]">
                    LÍNEA DE TIEMPO Y ENTREGA ESTIMADA · CALENDARIO SANTO DOMINGO (RD)
                  </span>
                  <h2 className="font-editorial mt-1 text-xl font-bold text-[#07517A] sm:text-2xl">
                    Avance Global: {approvedCount} de 11 Etapas Completadas ({completionPct} %)
                  </h2>
                </div>

                <div className="max-w-xs rounded-xl border-2 border-[#28765A]/40 bg-[#E8F2ED] px-4 py-2.5 text-right">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-[#1E634B]">
                    Meta Estimada Dinámica
                  </span>
                  <span className="block text-sm font-bold capitalize text-[#07517A]">
                    {project.projectStatus === 'completed'
                      ? '✓ Proyecto Entregado y Finalizado'
                      : formattedDelivery}
                  </span>
                  {project.projectStatus !== 'completed' && (
                    <>
                      <span className="block text-[11px] font-semibold text-[#1E634B]">
                        ~{workingDaysLeft} días laborables RD restantes
                      </span>
                      {myAssigned?.status === 'awaiting_client' && (
                        <span className="mt-1 inline-block rounded-md bg-amber-200 px-2 py-0.5 text-[10px] font-extrabold text-amber-950">
                          ⏳ En espera de tu respuesta/aprobación
                        </span>
                      )}
                      <span className="mt-1 block text-[10px] leading-tight text-[#425B69]">
                        Esta meta puede adelantarse o retrasarse según el proceso editorial y tu
                        tiempo de respuesta en cada etapa.
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Barra visual de avance del trabajo en taller (avanza con el trabajo real sin mostrar cifras de horas) */}
              <div className="rounded-xl border border-[#DCE4E4] bg-[#FBFCFD] p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold uppercase tracking-wider text-[#07517A]">
                    Avance en Taller Editorial
                  </span>
                  <span className="rounded-full bg-[#F0F6FA] px-3 py-0.5 font-bold text-[#07517A]">
                    {studioWorkStageLabel}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Avance del trabajo editorial en taller"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={studioWorkFillPct}
                  className="h-3.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]"
                >
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#07517A] via-[#28765A] to-[#E93416] transition-all duration-700"
                    style={{ width: `${Math.max(studioWorkFillPct, studioWorkFillPct > 0 ? 4 : 0)}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#526C7A]">
                  Esta barra avanza automáticamente conforme el equipo editorial trabaja en tu obra.
                </p>
              </div>

              {/* Barra de progreso de etapas */}
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#EEF2F6]">
                <div
                  className="h-full rounded-full bg-[#07517A] transition-all duration-500"
                  style={{ width: `${completionPct}%` }}
                />
              </div>

              {/* Línea de tiempo horizontal de las 11 etapas */}
              <div className="overflow-x-auto pb-2">
                <ol className="flex min-w-[780px] items-start justify-between gap-2">
                  {EDITORIAL_STAGES_11.map((st) => {
                    const stState = project.stages.find((s) => s.id === st.id);
                    const isDone = stState?.status === 'approved';
                    const isCurrent = st.id === project.currentStage && !isDone;
                    return (
                      <li key={st.id} className="flex flex-1 flex-col items-center text-center">
                        <button
                          type="button"
                          onClick={() => setSelectedStageId(st.id)}
                          className={`flex h-9 w-9 items-center justify-center rounded-full border-2 font-mono text-xs font-bold transition ${
                            isDone
                              ? 'border-[#28765A] bg-[#28765A] text-white'
                              : isCurrent
                              ? 'border-[#E93416] bg-[#FFF5F2] text-[#E93416] ring-4 ring-[#E93416]/15'
                              : 'border-[#CBD5E1] bg-slate-50 text-slate-400'
                          }`}
                        >
                          {isDone ? '✓' : st.id}
                        </button>
                        <span
                          className={`mt-2 line-clamp-2 max-w-[82px] text-[10px] font-bold leading-tight ${
                            isDone
                              ? 'text-[#1E634B]'
                              : isCurrent
                              ? 'text-[#E93416]'
                              : 'text-[#526C7A]'
                          }`}
                        >
                          {st.title.split(' ').slice(0, 3).join(' ')}
                        </span>
                        <span className="mt-0.5 font-mono text-[9px] text-[#64748B]">
                          {stState?.approvedAt
                            ? new Date(stState.approvedAt).toLocaleDateString('es-DO', {
                                day: '2-digit',
                                month: 'short',
                              })
                            : isCurrent
                            ? 'En curso'
                            : 'Pendiente'}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>

              {/* Estado de cuenta / Plan de pagos acordado (2 pagos estándar o N cuotas con +5 %) */}
              <div className="rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#07517A]">
                      {clientFinancialBalance.hasCustomPlan
                        ? `ACUERDO DE PAGO EN ${clientFinancialBalance.totalInstallments} CUOTAS (+5 % POR CUOTA)`
                        : 'ESTADO DE CUENTA DE TU FACTURA (2 PAGOS: 50 % / 50 %)'}
                    </span>
                    <p className="mt-0.5 text-xs text-[#425B69]">
                      Total factura:{' '}
                      <strong className="text-[#07517A]">
                        {formatMoney(clientFinancialBalance.invoiceTotal, project.currency)}
                      </strong>{' '}
                      · Pagado:{' '}
                      <strong className="text-[#1E634B]">
                        {formatMoney(clientFinancialBalance.paidAmount, project.currency)}
                      </strong>{' '}
                      · Saldo pendiente:{' '}
                      <strong className="text-[#E93416]">
                        {formatMoney(clientFinancialBalance.remainingBalance, project.currency)}
                      </strong>
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-[11px] font-extrabold ${
                      clientFinancialBalance.isFullyPaid
                        ? 'bg-[#E8F2ED] text-[#1E634B]'
                        : 'bg-[#FFF5F2] text-[#C82A10]'
                    }`}
                  >
                    {clientFinancialBalance.isFullyPaid
                      ? '✓ Factura 100 % Saldada'
                      : '🔒 Saldo pendiente para entrega final'}
                  </span>
                </div>

                {project.paymentPlan?.enabled && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {project.paymentPlan.installments.map((q) => (
                      <div
                        key={q.number}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                          q.paid
                            ? 'border-[#28765A]/40 bg-[#E8F2ED]/70 text-[#1E634B]'
                            : 'border-[#DCE4E4] bg-white text-[#193847]'
                        }`}
                      >
                        <div>
                          <span className="font-bold">{q.label}</span>
                          {q.dueDate && (
                            <span className="block font-mono text-[10px] text-[#526C7A]">
                              Fecha: {q.dueDate}
                            </span>
                          )}
                        </div>
                        <div className="text-right">
                          <span className="block font-mono font-extrabold">
                            {formatMoney(q.totalAmount, project.currency)}
                          </span>
                          <span className="text-[10px] font-bold">
                            {q.paid ? '✓ Pagada' : 'Pendiente'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Calendario RD desplegable para que el cliente consulte feriados y carga anónima */}
              <details className="editorial-disclosure rounded-xl border border-[#DCE4E4] bg-[#FBFCFD] p-3.5">
                <summary className="text-xs font-bold text-[#07517A]">
                  Ver calendario de días y horas disponibles (Feriados de Santo Domingo · Sin
                  nombres de otros proyectos)
                </summary>
                <div className="mt-3">
                  <AvailabilityCalendarDR
                    activeProjectsWindows={scheduleCtx.windows}
                    workedByDate={scheduleCtx.workedByDate}
                    compensatedByDate={scheduleCtx.compensatedByDate}
                    nonWorkingWorkedDates={scheduleCtx.nonWorkingWorkedDates}
                    scheduledHoursByDate={scheduleCtx.scheduledHoursByDate}
                    dailyCapacityHours={pricing.daily_available_hours || 8}
                    saturdayHours={pricing.saturday_available_hours || 0}
                    estimatedDeliveryDateKey={targetDateKey}
                    estimatedWorkingDays={workingDaysLeft}
                    showBudgetedHours={false}
                    compact
                  />
                </div>
              </details>
            </section>
          );
        })()}

        {/* TABLERO SUPERIOR DE CONTADORES 3 / 6 / 3 Y CANAL ÚNICO */}
        <section aria-label="Contadores de revisiones y límites" className="mb-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-[#E93416]">
                CÓDIGO: {project.code} · AUTOR: {project.clientName}
                {project.includeEbookFluidLayout ? ' · + EBOOK FLUIDO (EPUB/KINDLE)' : ''}
              </p>
              <h1 className="font-editorial text-2xl font-bold text-[#07517A] sm:text-3xl">
                Seguimiento Secuencial de tus 11 Etapas
              </h1>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-[#07517A]/30 bg-white px-4 py-2.5 text-xs shadow-2xs">
              {project.correctionChannel === 'whatsapp' ? (
                <>
                  <MessageCircle className="h-4 w-4 text-[#28765A]" aria-hidden="true" />
                  <span>
                    Canal Único Activo: <strong className="text-[#28765A]">WhatsApp</strong>
                  </span>
                  <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                    Email Bloqueado 🔒
                  </span>
                </>
              ) : (
                <>
                  <Mail className="h-4 w-4 text-[#07517A]" aria-hidden="true" />
                  <span>
                    Canal Único Activo: <strong className="text-[#07517A]">Email Oficial</strong>
                  </span>
                  <span className="ml-2 rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                    WhatsApp Bloqueado 🔒
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-[#DCE4E4] bg-white p-4 shadow-2xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#526C7A]">
                Rondas {stageDef.code}
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-editorial text-3xl font-bold text-[#07517A]">
                  {stageChancesLeft} / {stageState.maxRounds}
                </span>
                <span className="text-xs font-bold text-[#E93416]">Máx. 3 por etapa</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#DCE4E4] bg-white p-4 shadow-2xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#526C7A]">
                Digitación / JPG ({entryCondObj.badge})
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-editorial text-3xl font-bold text-[#07517A]">
                  {project.digitacionJpgChancesLeft} / {project.digitacionJpgChancesMax}
                </span>
                <span className="text-xs font-bold text-[#28765A]">Hasta 6 correcciones</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#DCE4E4] bg-white p-4 shadow-2xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#526C7A]">
                Diagramación General
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-editorial text-3xl font-bold text-[#07517A]">
                  {project.generalDiagramChancesLeft} / {project.generalDiagramChancesMax}
                </span>
                <span className="text-xs font-bold text-[#07517A]">Hasta 3 generales</span>
              </div>
            </div>

            <div className="rounded-xl border border-[#DCE4E4] bg-white p-4 shadow-2xs">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#526C7A]">
                Muestras Físicas Impresas
              </span>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-editorial text-3xl font-bold text-[#E93416]">
                  {project.printedSamplesLeft} / {project.printedSamplesMax}
                </span>
                <span className="text-xs font-bold text-[#193847]">
                  Entregadas: {project.printedSamplesDelivered}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Enlaces rápidos (Portada, Flipbook, PDF) */}
        <section className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="flex items-center justify-between rounded-xl border border-[#DCE4E4] bg-white p-4">
            <div>
              <span className="text-xs font-bold uppercase text-[#526C7A]">
                Portada (Candado Etapa 9)
              </span>
              <p className="mt-1 text-sm font-bold text-[#07517A]">
                {project.coverApproved
                  ? '✓ Portada Aprobada (Etapa 9 Libre)'
                  : '🔒 Pendiente aprobación portada'}
              </p>
            </div>
            <span
              className={`h-3 w-3 rounded-full ${
                project.coverApproved ? 'bg-[#28765A]' : 'bg-[#E93416]'
              }`}
            />
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[#DCE4E4] bg-white p-4">
            <div className="min-w-0">
              <span className="text-xs font-bold uppercase text-[#526C7A]">Flipbook Digital</span>
              <p className="mt-1 truncate text-sm font-bold text-[#07517A]">
                {project.flipbookUrl || 'Pendiente de publicación'}
              </p>
            </div>
            {project.flipbookUrl && (
              <a
                href={project.flipbookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="ml-2 inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#07517A] px-3 py-1.5 text-xs font-bold text-white"
              >
                Abrir Flip <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[#DCE4E4] bg-white p-4">
            <div>
              <span className="text-xs font-bold uppercase text-[#526C7A]">PDF de Revisión</span>
              <p className="mt-1 text-sm font-bold text-[#07517A]">
                {project.proofPdfUrl ? 'PDF disponible' : 'En preparación'}
              </p>
            </div>
            {project.proofPdfUrl && (
              <a
                href={withBasePath(project.proofPdfUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-[#E93416] px-3 py-1.5 text-xs font-bold text-white"
              >
                Ver PDF <FileText className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
          </div>
        </section>

        {statusBanner && (
          <div
            role="status"
            aria-live="polite"
            className="mb-6 rounded-xl border border-[#07517A] bg-[#F0F6FA] p-4 text-sm font-bold text-[#07517A]"
          >
            {statusBanner}
          </div>
        )}

        {/* LAYOUT PRINCIPAL: 11 Etapas (izq) + Panel interactivo de la etapa (der) */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <aside className="lg:col-span-4">
            <div className="rounded-2xl border border-[#DCE4E4] bg-white p-5 shadow-xs">
              <h2 className="text-xs font-bold uppercase tracking-widest text-[#526C7A]">
                LAS 11 ETAPAS (PROHIBIDO SALTAR)
              </h2>
              <div className="mt-4 space-y-2">
                {EDITORIAL_STAGES_11.map((st) => {
                  const stState = project.stages.find((s) => s.id === st.id);
                  const status: StageStatus = stState?.status || 'locked';
                  const meta = STAGE_STATUS_META[status];
                  const isSelected = selectedStageId === st.id;
                  const locked = !isStageUnlocked(project, st.id) || status === 'locked';

                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setSelectedStageId(st.id);
                        setStatusBanner('');
                        setShowStage4CorrectionForm(false);
                      }}
                      className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition ${
                        isSelected
                          ? 'border-[#E93416] bg-[#FFF5F2]'
                          : status === 'approved'
                          ? 'border-[#DCE4E4] bg-[#F8FAF9]'
                          : locked
                          ? 'border-slate-200 bg-slate-50/75 opacity-75'
                          : 'border-transparent hover:bg-[#F7F4EE]'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          status === 'approved'
                            ? 'bg-[#28765A] text-white'
                            : locked
                            ? 'bg-slate-200 text-slate-500'
                            : isSelected
                            ? 'bg-[#E93416] text-white'
                            : 'border border-[#07517A] bg-white text-[#07517A]'
                        }`}
                      >
                        {status === 'approved' ? '✓' : locked ? '🔒' : st.id}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-bold text-[#E93416]">{st.code}</span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${meta.bg} ${meta.text}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="truncate text-xs font-bold text-[#07517A]">{st.title}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </aside>

          {/* Panel de la Etapa Seleccionada */}
          <div className="space-y-6 lg:col-span-8">
            <div className="rounded-2xl border border-[#DCE4E4] bg-white p-6 shadow-xs sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE4E4] pb-4">
                <div>
                  <span className="text-xs font-bold uppercase tracking-widest text-[#E93416]">
                    {stageDef.code} · TARIFA: {formatMoney(stageState.customPrice, project.currency)}
                  </span>
                  <h2 className="font-editorial mt-1 text-2xl font-bold text-[#07517A] sm:text-3xl">
                    {stageDef.title}
                  </h2>
                </div>

                <span
                  className={`rounded-full border px-3.5 py-1 text-xs font-bold ${stageStatusMeta.bg} ${stageStatusMeta.text} ${stageStatusMeta.border}`}
                >
                  {stageStatusMeta.label}
                </span>
              </div>

              <p className="mt-4 text-sm leading-relaxed text-[#526C7A]">{stageDef.description}</p>

              {/* BLOQUEO SECUENCIAL ESTRICTO */}
              {isStageLocked ? (
                <div className="mt-6 rounded-2xl border-2 border-slate-300 bg-slate-50 p-6 text-center">
                  <Lock className="mx-auto h-8 w-8 text-slate-500" aria-hidden="true" />
                  <h3 className="font-editorial mt-2 text-xl font-bold text-[#07517A]">
                    Etapa {String(stageDef.id).padStart(2, '0')} Bloqueada por Secuencia Obligatoria
                  </h3>
                  <p className="mt-1 text-xs text-[#526C7A] sm:text-sm">
                    Para proteger el orden editorial, no es posible saltar etapas. Primero debe
                    quedar en estado <strong>Aprobada</strong> la{' '}
                    <strong>
                      Etapa {String(blockingStage?.id || stageDef.id - 1).padStart(2, '0')} (
                      {blockingStage?.title || 'etapa anterior'})
                    </strong>
                    .
                  </p>
                </div>
              ) : (
                <>
                  {/* ARCHIVO ENVIADO POR ADMIN PARA ESTA ETAPA */}
                  {stageState.deliverableUrl && (
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#07517A]/30 bg-[#F0F6FA] p-4">
                      <div>
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#E93416]">
                          ARCHIVO ENVIADO POR GMDEI PARA REVISIÓN
                        </span>
                        <p className="mt-0.5 text-sm font-bold text-[#07517A]">
                          {stageState.deliverableName || `Entregable_${stageDef.code}.pdf`}
                        </p>
                        {stageState.deliverableNote && (
                          <p className="mt-1 text-xs text-[#425B69]">
                            {stageState.deliverableNote}
                          </p>
                        )}
                      </div>
                      <a
                        href={withBasePath(stageState.deliverableUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#07517A] px-4 py-2 text-xs font-bold text-white hover:bg-[#07517A]/90"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" /> Abrir / Descargar Archivo
                      </a>
                    </div>
                  )}

                  {/* ETAPA 2 EN ANÁLISIS HUMANO */}
                  {stageDef.id === 2 && stageState.status === 'pending_human_review' && (
                    <div className="mt-6 rounded-2xl border-2 border-purple-300 bg-purple-50 p-5 text-xs text-purple-950 space-y-3">
                      <p className="font-bold text-sm">
                        Comparativa enviada al equipo humano de gmDEI:
                      </p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-xl bg-white p-3 border border-purple-200">
                          <p className="font-bold text-[#07517A]">Detectado automáticamente:</p>
                          <p className="mt-1">
                            {project.detectedSpecs.pages} págs · {project.detectedSpecs.images}{' '}
                            img · {project.detectedSpecs.tables} tablas
                          </p>
                        </div>
                        <div className="rounded-xl bg-white p-3 border border-purple-200">
                          <p className="font-bold text-purple-800">Declarado por ti:</p>
                          <p className="mt-1">
                            {project.clientSpecs.pages} págs · {project.clientSpecs.images} img (+
                            {project.clientSpecs.imagesToAdd} nuevas) · {project.clientSpecs.tables}{' '}
                            tablas
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ETAPA 3: PENDIENTE DE PAGO, RECHAZADO O PENDIENTE DE VALIDACIÓN ADMIN */}
                  {stageDef.id === 3 && !project.paymentValidated && (
                    <div className="mt-6 rounded-2xl border-2 border-amber-300 bg-amber-50/70 p-5 space-y-4">
                      {project.paymentSubmittedAt && !project.paymentRejectedAt ? (
                        <div>
                          <h3 className="font-editorial text-lg font-bold text-[#07517A]">
                            Transferencia del 50 % ({formatMoney(project.deposit50, project.currency)}
                            ) en revisión
                          </h3>
                          <p className="mt-1 text-xs text-[#425B69]">
                            Comprobante cargado: <strong>{project.paymentProofName}</strong> el{' '}
                            {new Date(project.paymentSubmittedAt).toLocaleString('es-BO')}. En
                            cuanto Administración lo valide en <code>/admin</code>, se desbloqueará
                            la Etapa 4.
                          </p>
                        </div>
                      ) : (
                        <form onSubmit={handleSubmitStage3ProofFromPortal} className="space-y-3">
                          {project.paymentRejectionReason && (
                            <div
                              role="alert"
                              className="rounded-xl border-2 border-[#E93416] bg-[#FFF5F2] p-3.5 text-xs text-[#A23A1F]"
                            >
                              <p className="font-bold">
                                ✕ Tu comprobante anterior no pudo ser validado en banco:
                              </p>
                              <p className="mt-1">{project.paymentRejectionReason}</p>
                              <p className="mt-1 font-semibold">
                                Por favor adjunta nuevamente una imagen clara de la transferencia.
                              </p>
                            </div>
                          )}
                          <h3 className="font-editorial text-lg font-bold text-[#07517A]">
                            {project.paymentRejectionReason
                              ? `Reenviar comprobante del 50 % (${formatMoney(
                                  project.deposit50,
                                  project.currency
                                )})`
                              : `Registra tu depósito estricto del 50 % (${formatMoney(
                                  project.deposit50,
                                  project.currency
                                )})`}
                          </h3>
                          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div>
                              <label
                                htmlFor="portalDepositAmount"
                                className="block text-xs font-bold text-[#07517A]"
                              >
                                Monto exacto transferido ({project.currency}) *
                              </label>
                              <input
                                id="portalDepositAmount"
                                type="text"
                                inputMode="decimal"
                                required
                                value={portalDepositAmount}
                                onChange={(e) => setPortalDepositAmount(e.target.value)}
                                className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold"
                              />
                            </div>
                            <div>
                              <label
                                htmlFor="portalProofFile"
                                className="block text-xs font-bold text-[#07517A]"
                              >
                                Foto comprobante bancario *
                              </label>
                              <input
                                id="portalProofFile"
                                type="file"
                                accept="image/*,.pdf"
                                required
                                onChange={(e) =>
                                  setPortalProofFile(e.target.files?.[0] || null)
                                }
                                className="mt-1 w-full text-xs"
                              />
                            </div>
                          </div>
                          <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#193847]">
                            <input
                              type="checkbox"
                              checked={portalStrict50Checked}
                              onChange={(e) => setPortalStrict50Checked(e.target.checked)}
                              className="h-4 w-4 accent-[#E93416]"
                            />
                            Confirmo el depósito estricto del 50 % (
                            {formatMoney(project.deposit50, project.currency)}).
                          </label>
                          <button
                            type="submit"
                            disabled={isUploadingProof}
                            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E93416] px-5 py-2.5 text-xs font-bold text-white"
                          >
                            <Upload className="h-4 w-4" aria-hidden="true" />
                            {isUploadingProof
                              ? 'Subiendo comprobante...'
                              : 'Enviar Comprobante 50 % y Notificar a WhatsApp gmDEI'}
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {/* ==========================================================
                      ETAPA 4: APROBAR ARCHIVO O SOLICITAR CORRECCIONES GEOLOCALIZADAS
                     ========================================================== */}
                  {stageDef.id === 4 && stageState.status !== 'approved' && (
                    <div className="mt-6 space-y-5 border-t border-[#DCE4E4] pt-6">
                      {stageState.status === 'changes_requested' && (
                        <div className="rounded-xl border border-[#E93416]/40 bg-[#FFF5F2] p-4 text-xs font-bold text-[#A23A1F]">
                          ⏳ Correcciones enviadas al canal único ({project.correctionChannel.toUpperCase()}
                          ). La Etapa 4 permanece en estado <strong>Pendiente de aprobación</strong>{' '}
                          y la Etapa 5 seguirá bloqueada hasta que gmDEI suba la versión corregida y
                          la apruebes.
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          disabled={stageState.status === 'changes_requested'}
                          onClick={handleApproveStage}
                          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#28765A] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#1e634b] disabled:opacity-45"
                        >
                          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          Aprobar archivo de Etapa 4 y avanzar a Etapa 5 →
                        </button>

                        <button
                          type="button"
                          onClick={() => setShowStage4CorrectionForm((v) => !v)}
                          className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border-2 border-[#07517A] bg-white px-5 py-3 text-sm font-bold text-[#07517A] transition hover:bg-[#07517A] hover:text-white"
                        >
                          {project.correctionChannel === 'whatsapp' ? (
                            <MessageCircle className="h-4 w-4 text-[#28765A]" aria-hidden="true" />
                          ) : (
                            <Mail className="h-4 w-4 text-[#07517A]" aria-hidden="true" />
                          )}
                          Solicitar correcciones
                        </button>
                      </div>

                      {showStage4CorrectionForm && (
                        <form
                          onSubmit={handleSubmitStage4Corrections}
                          className="space-y-4 rounded-2xl border-2 border-[#07517A]/30 bg-[#F8FAFC] p-5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="font-editorial text-lg font-bold text-[#07517A]">
                                Formulario de Correcciones Geolocalizadas (Etapa 4)
                              </h3>
                              <p className="text-xs text-[#526C7A]">
                                Indica para cada ajuste si está <strong>Antes</strong>,{' '}
                                <strong>Después</strong> o <strong>Ambos</strong>, el número de
                                página y tu nota. Se despachará automáticamente a tu canal único (
                                {project.correctionChannel.toUpperCase()}).
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setStage4Items((prev) => [
                                  ...prev,
                                  {
                                    id: `c-${Date.now()}-${prev.length}`,
                                    position: 'Antes',
                                    pageNumber: '',
                                    note: '',
                                  },
                                ])
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-[#07517A] px-3 py-1.5 text-xs font-bold text-white"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Agregar otro ajuste
                            </button>
                          </div>

                          <div className="space-y-3">
                            {stage4Items.map((item, idx) => (
                              <div
                                key={item.id}
                                className="grid grid-cols-1 gap-3 rounded-xl border border-[#DCE4E4] bg-white p-4 sm:grid-cols-12"
                              >
                                <div className="sm:col-span-4">
                                  <label
                                    htmlFor={`pos-${item.id}`}
                                    className="block text-[11px] font-bold text-[#07517A]"
                                  >
                                    Ubicación (#{idx + 1}) *
                                  </label>
                                  <select
                                    id={`pos-${item.id}`}
                                    value={item.position}
                                    onChange={(e) =>
                                      setStage4Items((prev) =>
                                        prev.map((row) =>
                                          row.id === item.id
                                            ? {
                                                ...row,
                                                position: e.target.value as
                                                  | 'Antes'
                                                  | 'Después'
                                                  | 'Ambos',
                                              }
                                            : row
                                        )
                                      )
                                    }
                                    className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-2.5 py-2 text-xs font-bold"
                                  >
                                    <option value="Antes">Antes</option>
                                    <option value="Después">Después</option>
                                    <option value="Ambos">Ambos</option>
                                  </select>
                                </div>

                                <div className="sm:col-span-3">
                                  <label
                                    htmlFor={`page-${item.id}`}
                                    className="block text-[11px] font-bold text-[#07517A]"
                                  >
                                    N.º de página *
                                  </label>
                                  <input
                                    id={`page-${item.id}`}
                                    type="text"
                                    required
                                    value={item.pageNumber}
                                    onChange={(e) =>
                                      setStage4Items((prev) =>
                                        prev.map((row) =>
                                          row.id === item.id
                                            ? { ...row, pageNumber: e.target.value }
                                            : row
                                        )
                                      )
                                    }
                                    placeholder="Ej. 42"
                                    className="mt-1 w-full rounded-lg border border-[#767676] px-2.5 py-2 text-xs font-bold"
                                  />
                                </div>

                                <div className="sm:col-span-5">
                                  <div className="flex items-center justify-between">
                                    <label
                                      htmlFor={`note-${item.id}`}
                                      className="block text-[11px] font-bold text-[#07517A]"
                                    >
                                      Nota detallada de la corrección *
                                    </label>
                                    {stage4Items.length > 1 && (
                                      <button
                                        type="button"
                                        aria-label={`Eliminar ajuste ${idx + 1}`}
                                        onClick={() =>
                                          setStage4Items((prev) =>
                                            prev.filter((row) => row.id !== item.id)
                                          )
                                        }
                                        className="text-xs text-[#E93416] hover:underline"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    )}
                                  </div>
                                  <textarea
                                    id={`note-${item.id}`}
                                    rows={2}
                                    required
                                    value={item.note}
                                    onChange={(e) =>
                                      setStage4Items((prev) =>
                                        prev.map((row) =>
                                          row.id === item.id
                                            ? { ...row, note: e.target.value }
                                            : row
                                        )
                                      )
                                    }
                                    placeholder="Describe el ajuste exacto..."
                                    className="mt-1 w-full rounded-lg border border-[#767676] p-2 text-xs"
                                  />
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="flex justify-end">
                            <button
                              type="submit"
                              className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#E93416] px-6 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#c82a10]"
                            >
                              Guardar Correcciones y Enviar por{' '}
                              {project.correctionChannel === 'whatsapp' ? 'WhatsApp' : 'Email'} →
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}

                  {/* ==========================================================
                      ETAPA 5: CALLOUT OBLIGATORIO DE METAMORFOSIS ANTES DE APROBAR
                     ========================================================== */}
                  {stageDef.id === 5 && (
                    <div className="mt-6 space-y-5">
                      <div
                        role="note"
                        className="rounded-2xl border-2 border-[#E93416] bg-[#FFF5F2] p-5 shadow-xs"
                      >
                        <div className="flex items-start gap-3">
                          <ShieldAlert
                            className="mt-0.5 h-6 w-6 shrink-0 text-[#E93416]"
                            aria-hidden="true"
                          />
                          <div>
                            <p className="text-xs font-bold uppercase tracking-widest text-[#C82A10]">
                              AVISO OBLIGATORIO DE METAMORFOSIS EDITORIAL · ETAPA 5
                            </p>
                            <p className="mt-2 text-sm font-semibold leading-relaxed text-[#193847]">
                              {STAGE5_METAMORPHOSIS_NOTICE}
                            </p>
                          </div>
                        </div>
                      </div>

                      {stageState.status === 'approved' && project.stage5ApprovedAt ? (
                        <div className="rounded-xl border border-[#28765A] bg-[#E8F2ED] p-4 text-xs font-bold text-[#1E634B]">
                          ✓ Documento de Etapa 5 aprobado explícitamente el{' '}
                          {new Date(project.stage5ApprovedAt).toLocaleString('es-BO')}. Etapa 6
                          desbloqueada.
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={handleApproveStage}
                            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#E93416] px-6 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#c82a10]"
                          >
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            Aprobar documento y desbloquear Etapa 6 →
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ETAPA 9: CANDADO DE PORTADA APROBADA */}
                  {stageDef.id === 9 && (
                    <div
                      className={`mt-6 rounded-xl border-2 p-5 ${
                        project.coverApproved
                          ? 'border-[#28765A] bg-[#E8F2ED]'
                          : 'border-[#E93416] bg-[#FFF5F2]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        {project.coverApproved ? (
                          <CheckCircle2
                            className="mt-0.5 h-6 w-6 shrink-0 text-[#28765A]"
                            aria-hidden="true"
                          />
                        ) : (
                          <Lock
                            className="mt-0.5 h-6 w-6 shrink-0 text-[#E93416]"
                            aria-hidden="true"
                          />
                        )}
                        <div>
                          <h3 className="font-bold text-[#07517A]">
                            {project.coverApproved
                              ? '✓ Portada Oficial Aprobada — Etapa 9 Habilitada'
                              : 'CANDADO DE ETAPA 9: Bloqueada hasta aprobar portada'}
                          </h3>
                          <p className="mt-1 text-xs text-[#193847]">
                            {project.coverApproved
                              ? 'Administración ya aprobó la portada. Puedes revisar el Borrador 2 con cubierta oficial.'
                              : 'El Segundo Borrador Físico permanece bloqueado hasta que el Admin marque la portada como aprobada en /admin.'}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* ETAPA 10: DECLARACIÓN SOLEMNE DE 20 PALABRAS EN MAYÚSCULAS */}
                  {stageDef.id === 10 && (
                    <div className="mt-6 rounded-2xl border-2 border-[#07517A] bg-[#F0F6FA] p-6">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-widest text-[#E93416]">
                          ETAPA 10 · LIBERACIÓN DE ARCHIVO FINAL + ISBN ({project.isbnCode || 'En trámite'})
                        </span>
                        <span className="rounded bg-white px-2.5 py-1 text-xs font-bold text-[#07517A]">
                          Palabras: {stage10Validation.wordCount} / 20 mín.
                        </span>
                      </div>

                      <h3 className="font-editorial mt-2 text-xl font-bold text-[#07517A]">
                        Declaración Solemne en MAYÚSCULAS (Mínimo 20 palabras)
                      </h3>

                      <div className="mt-3">
                        <label htmlFor="uppercasePhraseInput" className="sr-only">
                          Frase de aprobación de al menos 20 palabras en MAYÚSCULAS
                        </label>
                        <textarea
                          id="uppercasePhraseInput"
                          rows={3}
                          value={uppercasePhraseInput}
                          onChange={(e) => setUppercasePhraseInput(e.target.value)}
                          placeholder="ESCRIBE AL MENOS 20 PALABRAS COMPLETAMENTE EN MAYÚSCULAS..."
                          className="w-full rounded-xl border border-[#07517A] bg-white p-3.5 font-mono text-sm text-[#07517A]"
                        />
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`text-xs font-bold ${
                            stage10Validation.isValid ? 'text-[#28765A]' : 'text-[#A23A1F]'
                          }`}
                        >
                          {stage10Validation.reason}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setUppercasePhraseInput(
                              'YO APRUEBO DE FORMA DEFINITIVA Y SOLEMNE TODO EL CONTENIDO INTERIOR Y LA CUBIERTA DE MI OBRA EDITORIAL PARA SU IMPRESIÓN FINAL CON REGISTRO ISBN OFICIAL EN GMDEI'
                            )
                          }
                          className="text-xs font-bold text-[#07517A] underline hover:text-[#E93416]"
                        >
                          Insertar frase modelo (28 palabras)
                        </button>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={handleSaveStage10Phrase}
                          className="rounded-xl bg-[#07517A] px-4 py-2.5 text-xs font-bold text-white"
                        >
                          Registrar Declaración en MAYÚSCULAS
                        </button>

                        {stage10Validation.isValid && clientFinancialBalance.isFullyPaid ? (
                          <a
                            href={withBasePath(project.finalFilesUrl || '/ATENEO_OCOENO_FINAL.pdf')}
                            download={`ARTE_FINAL_${project.code}.pdf`}
                            className="inline-flex items-center gap-2 rounded-xl bg-[#28765A] px-5 py-2.5 text-xs font-bold text-white"
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                            Descargar Archivo Final + ISBN
                          </a>
                        ) : !clientFinancialBalance.isFullyPaid ? (
                          <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#E93416]/40 bg-[#FFF5F2] px-4 py-2.5 text-xs font-bold text-[#C82A10]">
                            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            Saldo pendiente (
                            {formatMoney(clientFinancialBalance.remainingBalance, project.currency)}
                            ): salda el 100 % de la factura para liberar archivos finales
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600">
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            Descarga bloqueada hasta cumplir 20 palabras en MAYÚSCULAS
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* ETAPA 11: DESCARGA FINAL + ISBN (Requiere saldo completo 100 % de la factura) */}
                  {stageDef.id === 11 && (
                    <div
                      className={`mt-6 rounded-2xl border-2 p-6 space-y-3 ${
                        clientFinancialBalance.isFullyPaid
                          ? 'border-[#28765A] bg-[#E8F2ED]'
                          : 'border-[#E93416]/50 bg-[#FFF5F2]'
                      }`}
                    >
                      <h3
                        className={`font-editorial text-xl font-bold ${
                          clientFinancialBalance.isFullyPaid ? 'text-[#1E634B]' : 'text-[#C82A10]'
                        }`}
                      >
                        Paquete Final de Imprenta + Registro ISBN ({project.isbnCode || 'Asignado'})
                      </h3>
                      {clientFinancialBalance.isFullyPaid ? (
                        <>
                          <p className="text-xs text-[#193847]">
                            Tu factura está 100 % saldada y tus archivos finales ya están
                            liberados. Al concluir la Etapa 11 se genera la Bitácora Final completa
                            del proyecto en <code>/admin</code>.
                          </p>
                          <a
                            href={withBasePath(project.finalFilesUrl || '/ATENEO_OCOENO_FINAL.pdf')}
                            download={`PAQUETE_FINAL_IMPRENTA_${project.code}.pdf`}
                            className="inline-flex items-center gap-2 rounded-xl bg-[#07517A] px-5 py-2.5 text-xs font-bold text-white"
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                            Descargar Paquete Maestro de Imprenta (PDF/X)
                          </a>
                        </>
                      ) : (
                        <div className="space-y-2 text-xs text-[#A23A1F]">
                          <p className="font-bold">
                            🔒 Para liberar el envío y descarga de tus archivos finales e ISBN es
                            requisito completar el saldo total de tu factura.
                          </p>
                          <p>
                            Saldo pendiente actual:{' '}
                            <strong className="font-mono text-sm">
                              {formatMoney(
                                clientFinancialBalance.remainingBalance,
                                project.currency
                              )}
                            </strong>
                            . Una vez confirmada la transferencia por el equipo de gmDEI, este botón
                            se desbloqueará automáticamente.
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* CONTROLES DE CORRECCIÓN Y APROBACIÓN ESTÁNDAR (Etapas 5 a 11) */}
                  {stageDef.id >= 5 && stageState.status !== 'approved' && (
                    <div className="mt-6 border-t border-[#DCE4E4] pt-6">
                      <label
                        htmlFor="correctionNotes"
                        className="block text-xs font-bold uppercase tracking-wider text-[#07517A]"
                      >
                        Observaciones para esta ronda (se despachará a tu canal único{' '}
                        {project.correctionChannel.toUpperCase()}):
                      </label>
                      <textarea
                        id="correctionNotes"
                        rows={3}
                        disabled={isStage9BlockedByCover}
                        value={correctionNotes}
                        onChange={(e) => setCorrectionNotes(e.target.value)}
                        placeholder="Describe las correcciones puntuales de esta etapa..."
                        className="mt-2 w-full rounded-xl border border-[#767676] bg-white p-3 text-sm disabled:bg-slate-100"
                      />

                      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                        {!hasZeroChancesInApplicableLimit ? (
                          <button
                            type="button"
                            disabled={isStage9BlockedByCover}
                            onClick={handleRequestStandardCorrection}
                            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border-2 border-[#07517A] bg-white px-5 py-2.5 text-sm font-bold text-[#07517A] transition hover:bg-[#07517A] hover:text-white disabled:opacity-40"
                          >
                            {project.correctionChannel === 'whatsapp' ? (
                              <MessageCircle className="h-4 w-4 text-[#28765A]" aria-hidden="true" />
                            ) : (
                              <Mail className="h-4 w-4 text-[#07517A]" aria-hidden="true" />
                            )}
                            Pedir corrección (-1 chance)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={handleRequestExtraCostQuote}
                            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border-2 border-[#E93416] bg-[#FFF5F2] px-5 py-2.5 text-sm font-bold text-[#E93416] transition hover:bg-[#E93416] hover:text-white"
                          >
                            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                            Solicitar cotización por costo extra (0 chances)
                          </button>
                        )}

                        {stageDef.id >= 6 && (
                          <button
                            type="button"
                            disabled={isStage9BlockedByCover}
                            onClick={handleApproveStage}
                            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#E93416] px-6 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#c82a10] disabled:opacity-40"
                          >
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                            {stageDef.id === 11
                              ? 'Confirmar Cierre del Proyecto (Etapa 11) ✓'
                              : `Aprobar etapa ${String(stageDef.id).padStart(2, '0')} →`}
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {stageState.status === 'approved' && (
                    <div className="mt-6 rounded-xl border border-[#28765A]/40 bg-[#E8F2ED] p-4 text-xs font-bold text-[#1E634B]">
                      ✓ Etapa {String(stageDef.id).padStart(2, '0')} aprobada
                      {stageState.approvedAt
                        ? ` el ${new Date(stageState.approvedAt).toLocaleString('es-BO')}`
                        : ''}
                      {stageState.approvedBy ? ` por ${stageState.approvedBy}` : ''}.
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Historial de Auditoría de esta Etapa y Adendas */}
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="rounded-2xl border border-[#DCE4E4] bg-white p-6">
                <h3 className="text-xs font-bold uppercase tracking-widest text-[#07517A]">
                  Historial Cronológico de {stageDef.code}
                </h3>
                {stageAuditHistory.length === 0 ? (
                  <p className="mt-3 text-xs text-[#526C7A]">
                    Sin movimientos registrados aún en esta etapa.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2.5 text-xs">
                    {stageAuditHistory.map((log) => (
                      <li
                        key={log.id}
                        className="rounded-lg border border-[#DCE4E4] bg-[#F7F4EE] p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-bold uppercase text-[#E93416]">
                            {log.actorRole} · {log.eventType}
                          </span>
                          <span className="text-[10px] text-[#526C7A]">
                            {new Date(log.createdAt).toLocaleString('es-BO')}
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-line text-[#193847]">{log.notes}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl border border-[#DCE4E4] bg-white p-6">
                <h3 className="text-xs font-bold uppercase tracking-widest text-[#07517A]">
                  Adendas y Rondas Extra
                </h3>
                {project.addendums.length === 0 ? (
                  <p className="mt-3 text-xs text-[#526C7A]">
                    Sin adendas por costo extra solicitadas.
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2.5 text-xs">
                    {project.addendums.map((add) => (
                      <li
                        key={add.id}
                        className="rounded-lg border border-[#DCE4E4] bg-[#F7F4EE] p-3"
                      >
                        <div className="flex items-center justify-between">
                          <strong className="text-[#07517A]">
                            {formatMoney(add.amount, project.currency)}
                          </strong>
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              add.status === 'approved_paid'
                                ? 'bg-[#E8F2ED] text-[#1E634B]'
                                : 'bg-[#FFF2E9] text-[#A23A1F]'
                            }`}
                          >
                            {add.status === 'approved_paid'
                              ? 'Aprobada (+1 Chance)'
                              : 'Pendiente Admin'}
                          </span>
                        </div>
                        <p className="mt-1 text-[#193847]">{add.description}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
