'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CurrencyCode,
  EditorialProject,
  StageStatus,
  formatMoney,
} from '@/lib/editorial-data';
import {
  AuthSessionUser,
  authenticateUser,
  createAuditLogEntry,
  fetchProjectByCode,
  hydrateSupabaseAuthSession,
  isSupabaseConfigured,
  saveOrUpdateProject,
  setActiveSession,
  subscribeSupabaseAuthChanges,
} from '@/lib/supabase';
import {
  GMDEI_AUDIOBOOK_ADMIN_PASSWORD,
  GMDEI_AUDIOBOOK_ADMIN_PIN,
  withBasePath,
} from '@/lib/audiobooks-config';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  ShieldCheck,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';

interface CompactHashMeta {
  code?: string;
  cn?: string;
  cp?: string;
  ce?: string;
  bt?: string;
  cur?: CurrencyCode;
  dep?: number;
  rep?: number;
  pn?: string;
  pu?: string;
}

const QUICK_REJECTION_REASONS = [
  'Los fondos aún no se reflejan en nuestra cuenta bancaria.',
  'La imagen del comprobante está borrosa o ilegible.',
  'El monto transferido no coincide exactamente con el 50 % requerido.',
  'Falta el número de referencia o fecha de la transferencia.',
];

export default function ValidarPagoMovilPage() {
  const [session, setSession] = useState<AuthSessionUser | null>(null);
  const [adminEmailInput, setAdminEmailInput] = useState<string>('');
  const [quickPinOrPass, setQuickPinOrPass] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');

  const [projectCode, setProjectCode] = useState<string>('');
  const [project, setProject] = useState<EditorialProject | null>(null);
  const [hashFallback, setHashFallback] = useState<CompactHashMeta | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Estado de aprobación / negación
  const [showRejectPanel, setShowRejectPanel] = useState<boolean>(false);
  const [rejectionReason, setRejectionReason] = useState<string>(QUICK_REJECTION_REASONS[0]);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [decisionStatus, setDecisionStatus] = useState<{
    type: 'approved' | 'rejected';
    message: string;
    clientWhatsappUrl?: string;
  } | null>(null);
  const [zoomOpen, setZoomOpen] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;

    const parseUrlFallback = (): { code: string; meta: CompactHashMeta } => {
      const params = new URLSearchParams(window.location.search);
      const queryCode = (params.get('c') || params.get('codigo') || '').trim();
      const qMonto = Number(params.get('m') || params.get('monto') || '0');
      const qReportado = Number(params.get('reportado') || params.get('m') || '0');
      const qMoneda = (params.get('cur') || params.get('moneda') || '').toUpperCase() as CurrencyCode;
      const qAutor = params.get('autor') || '';
      const qLibro = params.get('libro') || '';
      const qTel = params.get('tel') || '';
      const qProof = params.get('proof') || '';

      let parsedHash: CompactHashMeta = {};
      if (window.location.hash && window.location.hash.length > 1) {
        try {
          const raw = window.location.hash.slice(1).replace(/-/g, '+').replace(/_/g, '/');
          const padded = raw + '='.repeat((4 - (raw.length % 4)) % 4);
          const jsonStr = decodeURIComponent(atob(padded));
          parsedHash = JSON.parse(jsonStr) as CompactHashMeta;
        } catch {
          parsedHash = {};
        }
      }

      const merged: CompactHashMeta = {
        code: queryCode || parsedHash.code || '',
        cn: qAutor || parsedHash.cn || '',
        cp: qTel || parsedHash.cp || '',
        ce: parsedHash.ce || '',
        bt: qLibro || parsedHash.bt || '',
        cur: (qMoneda || parsedHash.cur || 'DOP') as CurrencyCode,
        dep: qMonto > 0 ? qMonto : parsedHash.dep || 0,
        rep: qReportado > 0 ? qReportado : parsedHash.rep || qMonto || 0,
        pn: parsedHash.pn || '',
        pu: qProof || parsedHash.pu || '',
      };
      return { code: merged.code || '', meta: merged };
    };

    const loadTarget = async () => {
      setIsLoading(true);
      try {
        const verified = await hydrateSupabaseAuthSession();
        if (mounted && verified && verified.role === 'admin') {
          setSession(verified);
        }

        const { code: effectiveCode, meta } = parseUrlFallback();
        if (mounted) {
          setHashFallback(meta);
          setProjectCode(effectiveCode);
        }

        if (effectiveCode) {
          const found = await fetchProjectByCode(effectiveCode);
          if (mounted && found) {
            setProject(found);
          }
        }
      } finally {
        if (mounted) setIsLoading(false);
      }
    };

    const unsub = subscribeSupabaseAuthChanges((next) => {
      if (!mounted) return;
      const isAdm = Boolean(next && next.role === 'admin');
      setSession(isAdm ? next : null);
      if (isAdm) {
        const { code: effectiveCode } = parseUrlFallback();
        if (effectiveCode) {
          fetchProjectByCode(effectiveCode).then((found) => {
            if (mounted && found) setProject(found);
          });
        }
      }
    });

    loadTarget();
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const handleQuickAdminUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    if (isSupabaseConfigured) {
      const res = await authenticateUser(adminEmailInput, quickPinOrPass);
      if (res.error || !res.session) {
        setAuthError(res.error || 'Credenciales de administrador inválidas.');
        return;
      }
      if (res.session.role !== 'admin') {
        setAuthError('Esta cuenta no tiene rol de Administrador en Supabase.');
        return;
      }
      setSession(res.session);
      if (projectCode) {
        const refreshed = await fetchProjectByCode(projectCode);
        if (refreshed) setProject(refreshed);
      }
      return;
    }

    const val = quickPinOrPass.trim();

    if (
      val === 'admin123' ||
      val === GMDEI_AUDIOBOOK_ADMIN_PIN ||
      val === GMDEI_AUDIOBOOK_ADMIN_PASSWORD
    ) {
      const res = await authenticateUser('admin@gmdei.com', 'admin123');
      if (res.session) {
        setSession(res.session);
        return;
      }
      const fallbackAdmin: AuthSessionUser = {
        id: 'admin-gmdei-001',
        email: 'admin@gmdei.com',
        fullName: 'Dirección Editorial gmDEI',
        role: 'admin',
      };
      setActiveSession(fallbackAdmin);
      setSession(fallbackAdmin);
      return;
    }

    setAuthError('PIN o clave de administrador incorrecta (usa tu clave Admin o PIN 2026).');
  };

  // Datos consolidados (desde proyecto completo o respaldo seguro del enlace query/hash)
  const displayCode = project?.code || hashFallback?.code || projectCode || 'SIN-CÓDIGO';
  const displayClientName = project?.clientName || hashFallback?.cn || 'Autor / Cliente gmDEI';
  const displayClientPhone = project?.clientPhone || hashFallback?.cp || '';
  const displayClientEmail = project?.clientEmail || hashFallback?.ce || '';
  const displayBookTitle = project?.bookTitle || hashFallback?.bt || 'Obra Editorial';
  const displayCurrency: CurrencyCode = project?.currency || hashFallback?.cur || 'DOP';
  const displayExpected50 =
    (project && project.deposit50 > 0 ? project.deposit50 : 0) ||
    (project && project.paymentAmountReported && project.paymentAmountReported > 0
      ? project.paymentAmountReported
      : 0) ||
    (hashFallback && hashFallback.dep && hashFallback.dep > 0 ? hashFallback.dep : 0) ||
    (hashFallback && hashFallback.rep && hashFallback.rep > 0 ? hashFallback.rep : 0) ||
    0;
  const displayReported =
    (project && project.paymentAmountReported && project.paymentAmountReported > 0
      ? project.paymentAmountReported
      : 0) ||
    (hashFallback && hashFallback.rep && hashFallback.rep > 0 ? hashFallback.rep : 0) ||
    displayExpected50;
  const displayProofUrl = project?.paymentProofUrl || hashFallback?.pu || '';
  const displayProofName = project?.paymentProofName || hashFallback?.pn || 'Comprobante bancario';

  const amountsMatch = Math.abs(displayReported - displayExpected50) < 0.01;
  const isImageProof =
    Boolean(displayProofUrl) &&
    (displayProofUrl.startsWith('data:image') ||
      /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(displayProofUrl) ||
      displayProofUrl.includes('/storage/v1/object/'));

  const buildClientWaUrl = (text: string) => {
    const cleanPhone = displayClientPhone.replace(/\D/g, '');
    if (!cleanPhone) return '';
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
  };

  // ACCIÓN 1: APROBAR QUE EL DINERO INGRESÓ AL BANCO
  const handleApproveBankDeposit = async () => {
    setIsProcessing(true);
    try {
      const nowIso = new Date().toISOString();
      if (project) {
        const updated = await saveOrUpdateProject(
          {
            ...project,
            depositPaid: true,
            paymentValidated: true,
            paymentValidatedAt: nowIso,
            paymentRejectedAt: undefined,
            paymentRejectionReason: '',
            projectStatus: 'active',
            currentStage: Math.max(project.currentStage, 4),
            stages: project.stages.map((st) => {
              if (st.id <= 3) {
                return {
                  ...st,
                  status: 'approved' as StageStatus,
                  approvedAt: st.approvedAt || nowIso,
                  approvedBy:
                    st.id === 3
                      ? 'Banco validado por Admin (Móvil)'
                      : st.approvedBy || 'Confirmado',
                };
              }
              if (st.id === 4 && st.status === 'locked') {
                return { ...st, status: 'in_progress' as StageStatus };
              }
              return st;
            }),
          },
          [
            createAuditLogEntry({
              stageNumber: 3,
              actorRole: 'admin',
              actorName: session?.fullName || 'Admin gmDEI',
              eventType: 'payment_validated',
              notes: `Ingreso bancario del 50 % (${formatMoney(
                displayExpected50,
                displayCurrency
              )}) APROBADO desde pantalla móvil de validación. Etapa 4 desbloqueada.`,
              evidenceUrl: displayProofUrl,
            }),
          ]
        );
        setProject(updated);
      }

      const clientMsg = [
        `✅ *PAGO DEL 50 % CONFIRMADO EN BANCO — gmDEI EDITORIAL*`,
        `Hola ${displayClientName}, confirmamos que tu transferencia de *${formatMoney(
          displayExpected50,
          displayCurrency
        )}* para "${displayBookTitle}" (${displayCode}) ya ingresó a nuestra cuenta bancaria.`,
        `Tu portal privado (/mi-proyecto) y la Etapa 4 ya están activos. ¡Comenzamos con tu obra!`,
      ].join('\n');

      setDecisionStatus({
        type: 'approved',
        message: `✓ Pago de ${formatMoney(
          displayExpected50,
          displayCurrency
        )} APROBADO en banco. La Etapa 4 del proyecto ${displayCode} quedó desbloqueada.`,
        clientWhatsappUrl: buildClientWaUrl(clientMsg),
      });
      setShowRejectPanel(false);
    } finally {
      setIsProcessing(false);
    }
  };

  // ACCIÓN 2: NEGAR / RECHAZAR COMPROBANTE (NO INGRESÓ AL BANCO)
  const handleRejectBankDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProcessing(true);
    try {
      const nowIso = new Date().toISOString();
      const finalReason =
        rejectionReason.trim() || 'El depósito aún no figura acreditado en nuestra cuenta bancaria.';

      if (project) {
        const updated = await saveOrUpdateProject(
          {
            ...project,
            depositPaid: false,
            paymentValidated: false,
            paymentRejectedAt: nowIso,
            paymentRejectionReason: finalReason,
            projectStatus: 'quoted',
            currentStage: 3,
            stages: project.stages.map((st) => {
              if (st.id === 3) {
                return {
                  ...st,
                  status: 'changes_requested' as StageStatus,
                  clientFeedbackSummary: `Comprobante rechazado: ${finalReason}`,
                };
              }
              if (st.id >= 4) {
                return { ...st, status: 'locked' as StageStatus };
              }
              return st;
            }),
          },
          [
            createAuditLogEntry({
              stageNumber: 3,
              actorRole: 'admin',
              actorName: session?.fullName || 'Admin gmDEI',
              eventType: 'correction_requested',
              notes: `Comprobante del 50 % NEGADO desde validación móvil. Motivo: ${finalReason}`,
              evidenceUrl: displayProofUrl,
            }),
          ]
        );
        setProject(updated);
      }

      const clientMsg = [
        `⚠️ *ACTUALIZACIÓN SOBRE TU COMPROBANTE DEL 50 % — gmDEI EDITORIAL*`,
        `Hola ${displayClientName}, revisamos el comprobante enviado para "${displayBookTitle}" (${displayCode}), pero aún no pudimos validar el ingreso al banco.`,
        `• Motivo: ${finalReason}`,
        `Por favor verifica la transferencia y vuelve a subir el comprobante desde tu portal /mi-proyecto para activar tu producción.`,
      ].join('\n');

      setDecisionStatus({
        type: 'rejected',
        message: `✕ Comprobante NEGADO (${finalReason}). El proyecto ${displayCode} permanece en Etapa 3 bloqueando el inicio de producción.`,
        clientWhatsappUrl: buildClientWaUrl(clientMsg),
      });
      setShowRejectPanel(false);
    } finally {
      setIsProcessing(false);
    }
  };

  // 1. Pantalla compacta de desbloqueo rápido para el Administrador (móvil-first)
  if (!session || session.role !== 'admin') {
    return (
      <div className="min-h-[100svh] flex flex-col bg-[#F7F4EE] text-[#193847]">
        <header className="border-b border-[#DCE4E4] bg-[#07517A] px-4 py-4 text-white">
          <div className="mx-auto flex max-w-lg items-center justify-between">
            <img
              src={withBasePath('/assets/gmdei.png')}
              alt="gmDEI Editorial"
              className="h-9 w-auto rounded bg-[#F7F4EE] px-2 py-1"
            />
            <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#FFC0AE]">
              Validación Bancaria
            </span>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8">
          <div className="rounded-3xl border border-[#DCE4E4] bg-white p-6 shadow-lg sm:p-8">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#07517A]/10 px-3 py-1 text-xs font-bold text-[#07517A]">
              <Lock className="h-3.5 w-3.5 text-[#E93416]" aria-hidden="true" />
              Acceso exclusivo Administrador
            </div>
            <h1 className="font-editorial mt-3 text-2xl font-bold text-[#07517A]">
              Verificar Comprobante 50 %
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#526C7A]">
              Proyecto <strong className="font-mono text-[#07517A]">{displayCode}</strong>. Ingresa
              tu PIN o clave de administrador para ver la transferencia y aprobar o negar el ingreso
              al banco.
            </p>

            <form onSubmit={handleQuickAdminUnlock} className="mt-5 space-y-4">
              {isSupabaseConfigured && (
                <div>
                  <label
                    htmlFor="adminValEmail"
                    className="block text-xs font-bold uppercase tracking-wider text-[#193847]"
                  >
                    Correo Administrador (Supabase Auth)
                  </label>
                  <input
                    id="adminValEmail"
                    type="email"
                    autoComplete="username"
                    required
                    value={adminEmailInput}
                    onChange={(e) => setAdminEmailInput(e.target.value)}
                    placeholder="admin@gmdei.com"
                    className="mt-1.5 min-h-[50px] w-full rounded-xl border-2 border-[#07517A]/40 px-4 py-3 text-base font-bold"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="adminQuickPin"
                  className="block text-xs font-bold uppercase tracking-wider text-[#193847]"
                >
                  {isSupabaseConfigured ? 'Contraseña Administrador' : 'PIN (4 dígitos) o Clave Admin'}
                </label>
                <input
                  id="adminQuickPin"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={quickPinOrPass}
                  onChange={(e) => setQuickPinOrPass(e.target.value)}
                  placeholder={isSupabaseConfigured ? 'Tu contraseña de Supabase' : 'Ej. 2026 o admin123'}
                  className="mt-1.5 min-h-[50px] w-full rounded-xl border-2 border-[#07517A]/40 px-4 py-3 text-base font-bold"
                />
              </div>

              {authError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#E93416] bg-[#FFF5F2] p-3 text-xs font-bold text-[#C82A10]"
                >
                  {authError}
                </div>
              )}

              <button
                type="submit"
                className="min-h-[52px] w-full rounded-xl bg-[#07517A] py-3.5 text-base font-bold text-white shadow-sm hover:bg-[#07517A]/90"
              >
                Abrir Comprobante →
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-[100svh] flex flex-col bg-[#F7F4EE] text-[#193847]">
      {/* Header limpio y legible en cualquier móvil */}
      <header className="sticky top-0 z-30 border-b border-[#DCE4E4] bg-[#07517A] px-4 py-3.5 text-white shadow-sm">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={withBasePath('/assets/gmdei.png')}
              alt="gmDEI"
              className="h-8 w-auto shrink-0 rounded bg-[#F7F4EE] px-1.5 py-0.5"
            />
            <div className="min-w-0">
              <span className="block truncate font-mono text-[10px] font-bold uppercase tracking-widest text-[#FFC0AE]">
                VALIDACIÓN DE DEPÓSITO 50 %
              </span>
              <span className="block truncate text-sm font-bold">{displayCode}</span>
            </div>
          </div>

          <Link
            href="/admin"
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg bg-white/15 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/25"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> Panel Admin
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 px-4 py-6 pb-14">
        {isLoading ? (
          <div className="rounded-3xl border border-[#DCE4E4] bg-white p-8 text-center text-sm font-bold text-[#07517A]">
            Cargando comprobante y datos del proyecto...
          </div>
        ) : (
          <>
            {/* BANNER DE RESULTADO TRAS APROBAR O NEGAR */}
            {decisionStatus && (
              <div
                role="status"
                aria-live="polite"
                className={`rounded-3xl border-2 p-5 shadow-md space-y-4 ${
                  decisionStatus.type === 'approved'
                    ? 'border-[#28765A] bg-[#E8F2ED] text-[#1E634B]'
                    : 'border-[#E93416] bg-[#FFF5F2] text-[#A23A1F]'
                }`}
              >
                <p className="text-sm font-bold leading-relaxed sm:text-base">
                  {decisionStatus.message}
                </p>

                {decisionStatus.clientWhatsappUrl && (
                  <a
                    href={decisionStatus.clientWhatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-bold text-white shadow-sm ${
                      decisionStatus.type === 'approved'
                        ? 'bg-[#28765A] hover:bg-[#1e634b]'
                        : 'bg-[#E93416] hover:bg-[#c82a10]'
                    }`}
                  >
                    <MessageCircle className="h-5 w-5" aria-hidden="true" />
                    {decisionStatus.type === 'approved'
                      ? 'Notificar Aprobación al Cliente por WhatsApp →'
                      : 'Avisar al Cliente por WhatsApp para Reenvío →'}
                  </a>
                )}
              </div>
            )}

            {/* TARJETA DE DATOS CLAROS Y LEGIBLES EN MÓVIL */}
            <section className="rounded-3xl border border-[#DCE4E4] bg-white p-5 shadow-sm sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2F6] pb-3.5">
                <div>
                  <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#E93416]">
                    OBRA / CLIENTE
                  </span>
                  <h1 className="font-editorial mt-0.5 text-2xl font-bold leading-snug text-[#07517A]">
                    {displayBookTitle}
                  </h1>
                </div>

                <span
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold ${
                    project?.paymentValidated
                      ? 'bg-[#E8F2ED] text-[#1E634B]'
                      : project?.paymentRejectedAt
                      ? 'bg-[#FFF5F2] text-[#C82A10]'
                      : 'bg-amber-100 text-amber-900'
                  }`}
                >
                  {project?.paymentValidated
                    ? '✓ Aprobado en banco'
                    : project?.paymentRejectedAt
                    ? '✕ Comprobante negado'
                    : '⏳ Pendiente validar banco'}
                </span>
              </div>

              {/* Monto 50 % vs Reportado */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-2xl bg-[#07517A] p-4 text-white">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-[#FFC0AE]">
                    50 % Exacto Requerido
                  </span>
                  <p className="font-editorial mt-1 text-2xl font-bold sm:text-3xl">
                    {formatMoney(displayExpected50, displayCurrency)}
                  </p>
                </div>

                <div
                  className={`rounded-2xl border-2 p-4 ${
                    amountsMatch
                      ? 'border-[#28765A]/40 bg-[#E8F2ED]'
                      : 'border-[#E93416] bg-[#FFF5F2]'
                  }`}
                >
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-[#526C7A]">
                    Monto Reportado por Cliente
                  </span>
                  <p
                    className={`font-editorial mt-1 text-2xl font-bold sm:text-3xl ${
                      amountsMatch ? 'text-[#1E634B]' : 'text-[#C82A10]'
                    }`}
                  >
                    {formatMoney(displayReported, displayCurrency)}
                  </p>
                  <span
                    className={`mt-1 block text-xs font-bold ${
                      amountsMatch ? 'text-[#1E634B]' : 'text-[#C82A10]'
                    }`}
                  >
                    {amountsMatch ? '✓ Coincide exactamente' : '⚠ Diferencia detectada'}
                  </span>
                </div>
              </div>

              {/* Datos del Autor */}
              <dl className="grid grid-cols-1 gap-2.5 rounded-2xl bg-[#F8FAFC] p-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-[11px] font-bold uppercase text-[#526C7A]">Autor / Cliente</dt>
                  <dd className="font-bold text-[#07517A]">{displayClientName}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase text-[#526C7A]">Teléfono / WhatsApp</dt>
                  <dd className="font-mono font-bold text-[#07517A]">{displayClientPhone || '—'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[11px] font-bold uppercase text-[#526C7A]">Correo</dt>
                  <dd className="break-all font-semibold text-[#193847]">
                    {displayClientEmail || '—'}
                  </dd>
                </div>
              </dl>
            </section>

            {/* VISOR RESPONSIVO DE LA IMAGEN DE LA TRANSFERENCIA */}
            <section className="rounded-3xl border border-[#DCE4E4] bg-white p-5 shadow-sm sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#07517A]">
                  <ImageIcon className="h-4 w-4 text-[#E93416]" aria-hidden="true" />
                  Comprobante Bancario Adjunto
                </h2>
                {displayProofUrl && (
                  <div className="flex items-center gap-2">
                    {isImageProof && (
                      <button
                        type="button"
                        onClick={() => setZoomOpen(true)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#07517A] px-3 py-1.5 text-xs font-bold text-[#07517A]"
                      >
                        <ZoomIn className="h-4 w-4" aria-hidden="true" /> Ampliar
                      </button>
                    )}
                    <a
                      href={withBasePath(displayProofUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#F0F6FA] px-3 py-1.5 text-xs font-bold text-[#07517A]"
                    >
                      Abrir <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                )}
              </div>

              {isImageProof ? (
                <button
                  type="button"
                  onClick={() => setZoomOpen(true)}
                  className="block w-full overflow-hidden rounded-2xl border-2 border-[#DCE4E4] bg-[#F8FAFC] p-2 text-center"
                >
                  <img
                    src={withBasePath(displayProofUrl)}
                    alt={`Comprobante de transferencia de ${displayClientName}`}
                    className="mx-auto max-h-[62vh] w-auto rounded-xl object-contain"
                  />
                  <span className="mt-2 block text-xs font-semibold text-[#526C7A]">
                    Toca la imagen para verla en pantalla completa ({displayProofName})
                  </span>
                </button>
              ) : displayProofUrl ? (
                <div className="rounded-2xl border border-[#DCE4E4] bg-[#F8FAFC] p-5 text-center space-y-3">
                  <p className="text-sm font-bold text-[#07517A]">{displayProofName}</p>
                  <a
                    href={withBasePath(displayProofUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#07517A] px-5 py-2.5 text-sm font-bold text-white"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" /> Ver Comprobante PDF /
                    Archivo
                  </a>
                </div>
              ) : (
                <div className="rounded-2xl border-2 border-dashed border-amber-300 bg-amber-50 p-5 text-xs leading-relaxed text-amber-950 sm:text-sm">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      className="mt-0.5 h-5 w-5 shrink-0 text-amber-700"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-bold">
                        Comprobante local del dispositivo del cliente ({displayProofName})
                      </p>
                      <p className="mt-1">
                        Para que la imagen cargue automáticamente entre distintos celulares, conecta
                        tu proyecto de <strong>Supabase Storage</strong> en las variables de entorno.
                        Mientras tanto, verifica la foto enviada en tu chat de WhatsApp y usa los
                        botones de abajo para aprobar o negar el ingreso bancario.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* BOTONES GRANDES Y TÁCTILES: APROBAR O NEGAR INGRESO AL BANCO */}
            <section className="rounded-3xl border-2 border-[#07517A]/20 bg-white p-5 shadow-md sm:p-6 space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#07517A]">
                <ShieldCheck className="h-4 w-4 text-[#28765A]" aria-hidden="true" />
                Decisión Bancaria del Administrador
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleApproveBankDeposit}
                  className="flex min-h-[58px] w-full items-center justify-center gap-2.5 rounded-2xl bg-[#28765A] px-5 py-4 text-base font-bold text-white shadow-md transition hover:bg-[#1e634b] disabled:opacity-50"
                >
                  <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />
                  <span>Aprobar · Ingresó al banco</span>
                </button>

                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={() => setShowRejectPanel((v) => !v)}
                  className="flex min-h-[58px] w-full items-center justify-center gap-2.5 rounded-2xl border-2 border-[#E93416] bg-[#FFF5F2] px-5 py-4 text-base font-bold text-[#C82A10] transition hover:bg-[#E93416] hover:text-white disabled:opacity-50"
                >
                  <XCircle className="h-6 w-6 shrink-0" aria-hidden="true" />
                  <span>Negar · No ingresó al banco</span>
                </button>
              </div>

              {showRejectPanel && (
                <form
                  onSubmit={handleRejectBankDeposit}
                  className="mt-4 space-y-3 rounded-2xl border-2 border-[#E93416]/40 bg-[#FFFBF9] p-4"
                >
                  <p className="text-sm font-bold text-[#A23A1F]">
                    Indica el motivo de la negación (se notificará al cliente):
                  </p>

                  <div className="flex flex-wrap gap-2">
                    {QUICK_REJECTION_REASONS.map((reason) => (
                      <button
                        key={reason}
                        type="button"
                        onClick={() => setRejectionReason(reason)}
                        className={`rounded-xl border px-3 py-2 text-left text-xs font-bold transition ${
                          rejectionReason === reason
                            ? 'border-[#E93416] bg-[#E93416] text-white'
                            : 'border-[#DCE4E4] bg-white text-[#193847]'
                        }`}
                      >
                        {reason}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label htmlFor="customRejectionReason" className="sr-only">
                      Motivo personalizado
                    </label>
                    <textarea
                      id="customRejectionReason"
                      rows={2}
                      required
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      className="w-full rounded-xl border border-[#767676] bg-white p-3 text-sm"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="min-h-[50px] w-full rounded-xl bg-[#C82A10] py-3 text-sm font-bold text-white hover:bg-[#a6220c] disabled:opacity-50"
                  >
                    Confirmar Negación y Mantener Portal Bloqueado
                  </button>
                </form>
              )}
            </section>
          </>
        )}
      </main>

      {/* Lightbox de Zoom en pantalla completa para leer referencias bancarias pequeñas en celular */}
      {zoomOpen && isImageProof && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Comprobante en pantalla completa"
          className="fixed inset-0 z-50 flex flex-col bg-black/95 p-3"
        >
          <div className="flex justify-end pb-2">
            <button
              type="button"
              onClick={() => setZoomOpen(false)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-bold text-[#151515]"
            >
              <X className="h-5 w-5" aria-hidden="true" /> Cerrar Zoom
            </button>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-auto">
            <img
              src={withBasePath(displayProofUrl)}
              alt="Comprobante ampliado"
              className="max-h-full max-w-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
