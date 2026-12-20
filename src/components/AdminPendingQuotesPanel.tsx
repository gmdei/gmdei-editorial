'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CurrencyCode,
  EditorialProject,
  PricingSettings,
  convertUsdToCurrency,
  formatMoney,
  getExchangeRateForCurrency,
} from '@/lib/editorial-data';
import { withBasePath } from '@/lib/audiobooks-config';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  FileText,
  MessageCircle,
  PlusCircle,
  Search,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';

interface AdminPendingQuotesPanelProps {
  pendingQuotes: EditorialProject[];
  pricing: PricingSettings;
  displayCurrency: CurrencyCode;
  onSelectQuoteForDetail: (projectId: string) => void;
  onApprovePaymentAndActivate: (project: EditorialProject) => Promise<void>;
  onDownloadQuotePdf: (project: EditorialProject) => Promise<void>;
  onDeleteQuote: (project: EditorialProject) => Promise<void>;
  onOpenNewQuoteForm: () => void;
}

type QuoteFilter = 'all' | 'has_proof' | 'waiting_deposit' | 'human_review';

function formatShortDate(iso?: string): string {
  if (!iso) return 'Sin fecha';
  const datePart = iso.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return datePart;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export default function AdminPendingQuotesPanel({
  pendingQuotes,
  pricing,
  displayCurrency,
  onSelectQuoteForDetail,
  onApprovePaymentAndActivate,
  onDownloadQuotePdf,
  onDeleteQuote,
  onOpenNewQuoteForm,
}: AdminPendingQuotesPanelProps) {
  const [filter, setFilter] = useState<QuoteFilter>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [originUrl, setOriginUrl] = useState<string>('https://gmdei.github.io/gmdei-editorial');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOriginUrl(`${window.location.origin}${withBasePath('')}`.replace(/\/$/, ''));
    }
  }, []);

  const proofWaitingCount = pendingQuotes.filter(
    (q) =>
      q.projectStatus === 'pending_payment_validation' ||
      (Boolean(q.paymentProofUrl) && !q.paymentValidated && !q.paymentRejectionReason)
  ).length;

  const humanReviewCount = pendingQuotes.filter(
    (q) => q.projectStatus === 'pending_human_review'
  ).length;

  const waitingDepositCount = pendingQuotes.filter(
    (q) =>
      q.projectStatus !== 'pending_human_review' &&
      !(q.projectStatus === 'pending_payment_validation' || (Boolean(q.paymentProofUrl) && !q.paymentRejectionReason))
  ).length;

  // Suma total estimada de cotizaciones pendientes en la moneda de referencia
  const totalPipelineDisplay = pendingQuotes.reduce((acc, q) => {
    const qRate = q.exchangeRate || getExchangeRateForCurrency(q.currency, pricing.exchange_rates);
    const usdEq = q.totalCost / (qRate || 1);
    return acc + convertUsdToCurrency(usdEq, displayCurrency, pricing.exchange_rates);
  }, 0);

  const filteredQuotes = pendingQuotes.filter((q) => {
    if (filter === 'has_proof') {
      const hasProof =
        q.projectStatus === 'pending_payment_validation' ||
        (Boolean(q.paymentProofUrl) && !q.paymentRejectionReason);
      if (!hasProof) return false;
    } else if (filter === 'human_review') {
      if (q.projectStatus !== 'pending_human_review') return false;
    } else if (filter === 'waiting_deposit') {
      const isProof =
        q.projectStatus === 'pending_payment_validation' ||
        (Boolean(q.paymentProofUrl) && !q.paymentRejectionReason);
      if (isProof || q.projectStatus === 'pending_human_review') return false;
    }

    if (searchTerm.trim()) {
      const s = searchTerm.toLowerCase();
      const hay = `${q.bookTitle} ${q.clientName} ${q.code} ${q.clientEmail} ${q.clientPhone}`.toLowerCase();
      if (!hay.includes(s)) return false;
    }
    return true;
  });

  const buildFollowUpMessage = (q: EditorialProject) => {
    const portalUrl = `${originUrl}/mi-proyecto/`;
    return (
      `Hola ${q.clientName}, te saludamos de Editora gmDEI. ` +
      `Damos seguimiento a tu cotización ${q.code} para "${q.bookTitle}".\n\n` +
      `• Inversión total: ${formatMoney(q.totalCost, q.currency)}\n` +
      `• Depósito del 50 % para iniciar producción: ${formatMoney(q.deposit50, q.currency)}\n\n` +
      `Cuando realices tu transferencia, puedes subir la foto del comprobante aquí para activar tu proyecto de inmediato:\n` +
      `${portalUrl}\n\n` +
      `¿Tienes alguna consulta o deseas que te ayudemos con el proceso?`
    );
  };

  const buildWhatsAppFollowUpUrl = (q: EditorialProject) => {
    const cleanPhone = (q.clientPhone || '').replace(/\D/g, '');
    const msg = encodeURIComponent(buildFollowUpMessage(q));
    return cleanPhone ? `https://wa.me/${cleanPhone}?text=${msg}` : `https://wa.me/?text=${msg}`;
  };

  const handleCopyFollowUp = async (q: EditorialProject) => {
    try {
      await navigator.clipboard.writeText(buildFollowUpMessage(q));
      setCopiedId(q.id);
      setTimeout(() => setCopiedId((prev) => (prev === q.id ? null : prev)), 2500);
    } catch {
      // Sin acceso al portapapeles
    }
  };

  const handleActivateClick = async (q: EditorialProject) => {
    const confirmed = window.confirm(
      `¿Confirmas que ya ingresó el 50 % (${formatMoney(
        q.deposit50,
        q.currency
      )}) de "${q.bookTitle}" en el banco?\n\nAl confirmar, esta cotización se convertirá automáticamente en un PROYECTO ACTIVO en producción (Etapa 4 desbloqueada).`
    );
    if (!confirmed) return;
    setBusyId(q.id);
    try {
      await onApprovePaymentAndActivate(q);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-2xl border-2 border-[#07517A]/20 bg-white p-4 shadow-xs sm:p-6 lg:p-8 space-y-5">
      {/* Cabecera */}
      <div className="flex flex-col gap-4 border-b border-[#DCE4E4] pb-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF5F2] px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-widest text-[#E93416]">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            SEGUIMIENTO COMERCIAL · ANTES DEL 50 %
          </span>
          <h2 className="font-editorial mt-2 text-2xl font-bold text-[#07517A] sm:text-3xl">
            Panel de Cotizaciones Pendientes
          </h2>
          <p className="mt-1 text-xs text-[#526C7A] sm:text-sm">
            Los proyectos nacen aquí. Una vez apruebes el ingreso del <strong>50 %</strong>, pasan
            automáticamente a <strong>Proyectos Activos</strong>.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNewQuoteForm}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#07517A] px-4 py-3 text-sm font-bold text-white hover:bg-[#07517A]/90 sm:w-auto"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          + Registrar Cotización Manual
        </button>
      </div>

      {/* Tarjetas resumen compactas (2x2 en móvil, 4 cols en desktop) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-[#DCE4E4] bg-[#F7F4EE] p-3.5">
          <span className="block text-[11px] font-bold uppercase text-[#526C7A]">
            Cotizaciones pendientes
          </span>
          <span className="mt-1 block font-mono text-2xl font-extrabold text-[#07517A]">
            {pendingQuotes.length}
          </span>
        </div>

        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5">
          <span className="block text-[11px] font-bold uppercase text-amber-900">
            50 % por validar
          </span>
          <span className="mt-1 block font-mono text-2xl font-extrabold text-amber-800">
            {proofWaitingCount}
          </span>
        </div>

        <div className="rounded-xl border border-[#DCE4E4] bg-[#F0F6FA] p-3.5">
          <span className="block text-[11px] font-bold uppercase text-[#07517A]">
            Esperando depósito
          </span>
          <span className="mt-1 block font-mono text-2xl font-extrabold text-[#07517A]">
            {waitingDepositCount}
          </span>
        </div>

        <div className="rounded-xl border border-[#28765A]/30 bg-[#E8F2ED] p-3.5">
          <span className="block text-[11px] font-bold uppercase text-[#1E634B]">
            Potencial ({displayCurrency})
          </span>
          <span className="mt-1 block truncate font-mono text-lg font-extrabold text-[#1E634B] sm:text-xl">
            {formatMoney(totalPipelineDisplay, displayCurrency)}
          </span>
        </div>
      </div>

      {/* Buscador y filtros táctiles */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#526C7A]"
            aria-hidden="true"
          />
          <label htmlFor="searchPendingQuotes" className="sr-only">
            Buscar cotización pendiente
          </label>
          <input
            id="searchPendingQuotes"
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por cliente, libro, teléfono o código..."
            className="min-h-[46px] w-full rounded-xl border border-[#DCE4E4] bg-[#FBFCFD] pl-10 pr-4 text-sm text-[#193847] focus:border-[#07517A] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: `Todas (${pendingQuotes.length})` },
              { id: 'has_proof', label: `Validar 50 % (${proofWaitingCount})` },
              { id: 'waiting_deposit', label: `Sin depósito (${waitingDepositCount})` },
              ...(humanReviewCount > 0
                ? [{ id: 'human_review' as const, label: `Revisión (${humanReviewCount})` }]
                : []),
            ] as Array<{ id: QuoteFilter; label: string }>
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                aria-pressed={active}
                className={`min-h-[42px] rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-[#07517A] text-white shadow-xs'
                    : 'border border-[#DCE4E4] bg-white text-[#425B69] hover:border-[#07517A] hover:text-[#07517A]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Lista de tarjetas de cotizaciones pendientes */}
      {filteredQuotes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DCE4E4] bg-[#FBFCFD] p-8 text-center space-y-3">
          <CheckCircle2 className="mx-auto h-9 w-9 text-[#28765A]" aria-hidden="true" />
          <p className="font-editorial text-xl font-bold text-[#07517A]">
            {pendingQuotes.length === 0
              ? 'No tienes cotizaciones pendientes ahora mismo'
              : 'Ninguna cotización coincide con este filtro'}
          </p>
          <p className="mx-auto max-w-md text-xs text-[#526C7A] sm:text-sm">
            Todas las cotizaciones nuevas que generes en el cotizador público o registres aquí
            aparecerán en este tablero listas para seguimiento hasta confirmar el 50 %.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {filteredQuotes.map((q) => {
            const hasProofToValidate =
              (q.projectStatus === 'pending_payment_validation' || Boolean(q.paymentProofUrl)) &&
              !q.paymentValidated &&
              !q.paymentRejectionReason;
            const isHumanReview = q.projectStatus === 'pending_human_review';
            const isRejected = Boolean(q.paymentRejectionReason) && !q.paymentValidated;

            return (
              <article
                key={q.id}
                className={`flex flex-col justify-between rounded-2xl border-2 p-4 sm:p-5 transition ${
                  hasProofToValidate
                    ? 'border-amber-400 bg-amber-50/40'
                    : isHumanReview
                    ? 'border-purple-300 bg-purple-50/40'
                    : isRejected
                    ? 'border-[#E93416]/50 bg-[#FFF5F2]/60'
                    : 'border-[#DCE4E4] bg-[#FBFCFD]'
                }`}
              >
                <div className="space-y-3">
                  {/* Encabezado tarjeta: Código + Badge Estado */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-[#07517A] px-2.5 py-1 font-mono text-[11px] font-bold text-white">
                        {q.code}
                      </span>
                      <span className="font-mono text-[11px] text-[#526C7A]">
                        Emitida: {formatShortDate(q.createdAt)}
                      </span>
                    </div>

                    {hasProofToValidate ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-3 py-1 text-[11px] font-extrabold text-amber-950">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        Comprobante 50 % por validar
                      </span>
                    ) : isHumanReview ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-purple-200 px-3 py-1 text-[11px] font-extrabold text-purple-950">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        Revisión humana (Etapa 2)
                      </span>
                    ) : isRejected ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E93416] px-3 py-1 text-[11px] font-extrabold text-white">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Pago negado · Esperando reenvío
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F2ED] px-3 py-1 text-[11px] font-bold text-[#1E634B]">
                        Esperando ingreso del 50 %
                      </span>
                    )}
                  </div>

                  {/* Título y datos del cliente */}
                  <div>
                    <h3 className="font-editorial text-xl font-bold leading-snug text-[#07517A]">
                      {q.bookTitle}
                    </h3>
                    <p className="mt-1 text-sm font-semibold text-[#193847]">{q.clientName}</p>
                    <p className="mt-0.5 text-xs text-[#526C7A] break-all">
                      {q.clientPhone ? `Tel: ${q.clientPhone}` : 'Sin teléfono registrado'} ·{' '}
                      {q.clientEmail}
                    </p>
                  </div>

                  {/* Montos claros para móvil */}
                  <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-[#DCE4E4] bg-white p-3">
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-[#526C7A]">
                        Total cotizado ({q.currency})
                      </span>
                      <span className="font-mono text-base font-extrabold text-[#07517A]">
                        {formatMoney(q.totalCost, q.currency)}
                      </span>
                    </div>
                    <div className="border-l border-[#EEF2F6] pl-2.5">
                      <span className="block text-[10px] font-bold uppercase text-[#E93416]">
                        50 % para activar
                      </span>
                      <span className="font-mono text-base font-extrabold text-[#E93416]">
                        {formatMoney(q.deposit50, q.currency)}
                      </span>
                    </div>
                  </div>

                  {/* Aviso si el comprobante fue negado anteriormente */}
                  {isRejected && q.paymentRejectionReason && (
                    <div className="rounded-xl border border-[#E93416]/30 bg-white p-2.5 text-xs text-[#A23A1F]">
                      <strong>Motivo del rechazo anterior:</strong> {q.paymentRejectionReason}
                    </div>
                  )}
                </div>

                {/* Botones táctiles grandes (100% funcionales en iPhone y Android) */}
                <div className="mt-4 space-y-2.5 border-t border-[#DCE4E4]/80 pt-4">
                  {/* Acción principal según el estado */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {hasProofToValidate ? (
                      <Link
                        href={`/admin/validar-pago?codigo=${encodeURIComponent(q.code)}`}
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#E93416] px-4 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-[#c82a10]"
                      >
                        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                        Ver Foto y Validar 50 % →
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === q.id}
                        onClick={() => handleActivateClick(q)}
                        className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1E634B] px-4 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-[#174f3b] disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {busyId === q.id
                          ? 'Activando...'
                          : 'Confirmar 50 % y Crear Proyecto'}
                      </button>
                    )}

                    <a
                      href={buildWhatsAppFollowUpUrl(q)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 py-2.5 text-xs font-extrabold text-[#0B2B18] shadow-xs hover:bg-[#20bd5b]"
                    >
                      <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Seguimiento WhatsApp
                    </a>
                  </div>

                  {/* Acciones secundarias en fila táctil */}
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <button
                      type="button"
                      onClick={() => onSelectQuoteForDetail(q.id)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#07517A]/30 bg-white px-2.5 py-2 text-xs font-bold text-[#07517A] hover:bg-[#F0F6FA]"
                    >
                      <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Editar / Ver
                    </button>

                    <button
                      type="button"
                      onClick={() => onDownloadQuotePdf(q)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE4E4] bg-white px-2.5 py-2 text-xs font-bold text-[#193847] hover:border-[#07517A]"
                    >
                      <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      PDF ({q.currency})
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyFollowUp(q)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DCE4E4] bg-white px-2.5 py-2 text-xs font-bold text-[#193847] hover:border-[#07517A]"
                    >
                      {copiedId === q.id ? '✓ Copiado' : 'Copiar texto'}
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteQuote(q)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#E93416]/40 bg-white px-2.5 py-2 text-xs font-bold text-[#C82A10] hover:bg-[#FFF5F2]"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Eliminar
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
