'use client';

import React, { useMemo, useState } from 'react';
import {
  CurrencyCode,
  EditorialProject,
  PricingSettings,
  SUPPORTED_CURRENCIES,
  formatMoney,
  getExchangeRateForCurrency,
} from '@/lib/editorial-data';
import { AdminPrivateGoalSettings } from '@/lib/supabase';
import {
  Clock,
  Lock,
  Save,
  Target,
  TrendingUp,
} from 'lucide-react';

interface AdminGoalClockGaugeProps {
  projects: EditorialProject[];
  pricing: PricingSettings;
  goalSettings: AdminPrivateGoalSettings;
  onSaveGoalSettings: (next: AdminPrivateGoalSettings) => Promise<void>;
}

/**
 * Reloj / Velocímetro Privado de Meta Financiera y Precio por Hora Interno (EXCLUSIVO /admin).
 * - Nunca se muestra en la página pública (/) ni en el portal del cliente (/mi-proyecto).
 * - El precio por hora es 100 % independiente del tarifario público.
 * - Calcula automáticamente en qué nivel de la meta estamos y cuánto falta según
 *   proyectos confirmados y cotizaciones emitidas (convirtiendo cualquier moneda a la moneda de la meta).
 */
export default function AdminGoalClockGauge({
  projects,
  pricing,
  goalSettings,
  onSaveGoalSettings,
}: AdminGoalClockGaugeProps) {
  const [draft, setDraft] = useState<AdminPrivateGoalSettings>(goalSettings);
  const [includeQuotesInNeedle, setIncludeQuotesInNeedle] = useState<boolean>(true);
  const [savedToast, setSavedToast] = useState<string>('');

  // Sincronizar si el padre recarga desde localStorage/Supabase
  React.useEffect(() => {
    setDraft(goalSettings);
  }, [goalSettings]);

  const metrics = useMemo(() => {
    const goalRate = getExchangeRateForCurrency(draft.goalCurrency, pricing.exchange_rates);

    const toGoalCurrency = (amount: number, fromCurrency: CurrencyCode, projectRate?: number) => {
      if (fromCurrency === draft.goalCurrency) return amount;
      const fromRate =
        projectRate && projectRate > 0
          ? projectRate
          : getExchangeRateForCurrency(fromCurrency, pricing.exchange_rates);
      const inUsd = amount / (fromRate || 1);
      return Number((inUsd * goalRate).toFixed(2));
    };

    let paidTotal = 0; // Dinero ya ingresado al banco (50 % validado o 100 % finalizado)
    let unpaidActiveTotal = 0; // Saldo faltante por pagar de proyectos activos
    let activeCount = 0;
    let pendingQuotesTotal = 0; // Cotizaciones pendientes (aún sin 50 % validado)
    let pendingQuotesCount = 0;
    let discountsTotal = 0; // Total rebajado por cupones / descuentos (impacto en la meta)
    let discountedProjectsCount = 0;
    let totalWorkedSecondsAll = 0;
    let contractedHoursTotal = 0; // Horas contratadas de proyectos activos / finalizados
    let quotedHoursTotal = 0; // Horas estimadas de cotizaciones pendientes
    let totalBudgetedHoursAll = 0;

    for (const p of projects) {
      const convertedTotal = toGoalCurrency(p.totalCost || 0, p.currency || 'USD', p.exchangeRate);
      const convertedDeposit50 = toGoalCurrency(
        p.deposit50 || (p.totalCost || 0) * 0.5,
        p.currency || 'USD',
        p.exchangeRate
      );
      let rawDiscountInProjectCurrency = p.discountAmountApplied || 0;
      if (rawDiscountInProjectCurrency <= 0 && p.discountValue && p.discountValue > 0) {
        if (p.discountType === 'amount') {
          rawDiscountInProjectCurrency = p.discountValue;
        } else if (p.discountType === 'percent' && p.discountValue > 0 && p.discountValue < 100) {
          const reconstructedGross = (p.totalCost || 0) / (1 - p.discountValue / 100);
          rawDiscountInProjectCurrency = Math.max(
            0,
            Number((reconstructedGross - (p.totalCost || 0)).toFixed(2))
          );
        }
      }
      const convertedDiscount = toGoalCurrency(
        rawDiscountInProjectCurrency,
        p.currency || 'USD',
        p.exchangeRate
      );

      totalWorkedSecondsAll += p.workedSeconds || 0;
      const projHours = p.budgetedHours || 0;
      totalBudgetedHoursAll += projHours;

      if (convertedDiscount > 0) {
        // Solo contar en el reloj los descuentos de proyectos activos, o también de cotizaciones si están incluidas
        const isConfirmedProj =
          p.paymentValidated || p.projectStatus === 'active' || p.projectStatus === 'completed';
        if (isConfirmedProj || includeQuotesInNeedle) {
          discountsTotal += convertedDiscount;
          discountedProjectsCount += 1;
        }
      }

      if (p.paymentValidated || p.projectStatus === 'active' || p.projectStatus === 'completed') {
        activeCount += 1;
        contractedHoursTotal += projHours;
        const paidForProject =
          p.balancePaid || p.projectStatus === 'completed'
            ? convertedTotal
            : Math.min(convertedTotal, convertedDeposit50);
        const unpaidForProject = Math.max(0, Number((convertedTotal - paidForProject).toFixed(2)));
        paidTotal += paidForProject;
        unpaidActiveTotal += unpaidForProject;
      } else {
        // quoted, pending_human_review, pending_payment_validation
        pendingQuotesTotal += convertedTotal;
        pendingQuotesCount += 1;
        quotedHoursTotal += projHours;
      }
    }

    const confirmedTotal = Number((paidTotal + unpaidActiveTotal).toFixed(2));
    const combinedTotal = Number((confirmedTotal + pendingQuotesTotal).toFixed(2));
    const activeGaugeAmount = includeQuotesInNeedle ? combinedTotal : confirmedTotal;
    const goalTarget = Math.max(1, draft.goalAmount || 1);

    // Fracciones acumuladas (0..1) para los 4 segmentos de color del reloj.
    // Si la suma de ingresos + descuentos supera la meta, escalamos visualmente para que
    // el segmento magenta de cupones/descuentos SIEMPRE sea visible en el reloj.
    const visualScaleTotal = Math.max(goalTarget, activeGaugeAmount + discountsTotal);
    const paidFrac = Math.min(1, Math.max(0, paidTotal / visualScaleTotal));
    const unpaidFrac = Math.min(1 - paidFrac, Math.max(0, unpaidActiveTotal / visualScaleTotal));
    const quotesFrac = includeQuotesInNeedle
      ? Math.min(1 - paidFrac - unpaidFrac, Math.max(0, pendingQuotesTotal / visualScaleTotal))
      : 0;
    const netFilledFrac = Math.min(1, paidFrac + unpaidFrac + quotesFrac);
    const rawDiscountFrac = discountsTotal > 0 ? discountsTotal / visualScaleTotal : 0;
    const discountFrac =
      discountsTotal > 0
        ? Math.min(1 - netFilledFrac, Math.max(0.03, rawDiscountFrac))
        : 0;

    const activeRawPct = (activeGaugeAmount / goalTarget) * 100;
    const grossWithoutDiscountsPct = ((activeGaugeAmount + discountsTotal) / goalTarget) * 100;
    const clampedNeedlePct = Math.min(100, Math.max(0, activeRawPct));

    const missingAmount = Math.max(0, Number((goalTarget - activeGaugeAmount).toFixed(2)));
    const exceededAmount = Math.max(0, Number((activeGaugeAmount - goalTarget).toFixed(2)));

    const hourlyRate = Math.max(1, draft.internalHourlyRate || 1);
    const hoursNeededForRemaining =
      missingAmount > 0 ? Number((missingAmount / hourlyRate).toFixed(1)) : 0;
    const hoursLostToDiscounts =
      discountsTotal > 0 ? Number((discountsTotal / hourlyRate).toFixed(1)) : 0;
    const totalHoursForGoal = Number((goalTarget / hourlyRate).toFixed(1));
    const workedHoursTotal = Number((totalWorkedSecondsAll / 3600).toFixed(2));
    const workedValueAtInternalRate = Number((workedHoursTotal * hourlyRate).toFixed(2));

    // Escala y fracciones para el arco interior y barra de Rango de Horas (Contratadas vs Trabajadas vs Meta)
    const hoursScaleMax = Math.max(
      1,
      totalHoursForGoal,
      contractedHoursTotal + (includeQuotesInNeedle ? quotedHoursTotal : 0),
      workedHoursTotal
    );
    const contractedHoursFrac = Math.min(1, Math.max(0, contractedHoursTotal / hoursScaleMax));
    const quotedHoursFrac = includeQuotesInNeedle
      ? Math.min(1 - contractedHoursFrac, Math.max(0, quotedHoursTotal / hoursScaleMax))
      : 0;
    const workedHoursFrac = Math.min(1, Math.max(0, workedHoursTotal / hoursScaleMax));
    const contractedRemainingToWork = Math.max(
      0,
      Number((contractedHoursTotal - workedHoursTotal).toFixed(1))
    );
    const workedOfContractedPct =
      contractedHoursTotal > 0
        ? Math.min(100, Math.round((workedHoursTotal / contractedHoursTotal) * 100))
        : 0;

    return {
      paidTotal: Number(paidTotal.toFixed(2)),
      unpaidActiveTotal: Number(unpaidActiveTotal.toFixed(2)),
      confirmedTotal,
      confirmedCount: activeCount,
      quotedTotal: Number(pendingQuotesTotal.toFixed(2)),
      quotedCount: pendingQuotesCount,
      discountsTotal: Number(discountsTotal.toFixed(2)),
      discountedProjectsCount,
      combinedTotal,
      activeGaugeAmount,
      goalTarget,
      paidFrac,
      unpaidFrac,
      quotesFrac,
      netFilledFrac,
      discountFrac,
      activeRawPct,
      grossWithoutDiscountsPct,
      clampedNeedlePct,
      missingAmount,
      exceededAmount,
      hoursNeededForRemaining,
      hoursLostToDiscounts,
      totalHoursForGoal,
      workedHoursTotal,
      contractedHoursTotal: Number(contractedHoursTotal.toFixed(1)),
      quotedHoursTotal: Number(quotedHoursTotal.toFixed(1)),
      contractedRemainingToWork,
      workedOfContractedPct,
      hoursScaleMax: Number(hoursScaleMax.toFixed(1)),
      contractedHoursFrac,
      quotedHoursFrac,
      workedHoursFrac,
      workedValueAtInternalRate,
      totalBudgetedHoursAll,
    };
  }, [projects, pricing.exchange_rates, draft, includeQuotesInNeedle]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveGoalSettings(draft);
    setSavedToast('✓ Meta privada y precio por hora interno guardados.');
    window.setTimeout(() => setSavedToast(''), 3500);
  };

  // Geometría del reloj semicircular (180°: de -90° izquierda a +90° derecha)
  const radius = 104;
  const circumferenceHalf = Math.PI * radius; // ~326.73
  const segStart = (frac: number) => -(frac * circumferenceHalf);
  const segLen = (frac: number) => Math.max(0, frac * circumferenceHalf);

  // Anillo interior de Horas (Contratadas vs Trabajadas sobre el rango de la meta)
  const innerRadius = 74;
  const innerCircHalf = Math.PI * innerRadius; // ~232.48
  const innerStart = (frac: number) => -(frac * innerCircHalf);
  const innerLen = (frac: number) => Math.max(0, frac * innerCircHalf);

  const needleAngleDeg = -90 + (metrics.clampedNeedlePct / 100) * 180;

  return (
    <section
      aria-labelledby="admin-goal-clock-heading"
      className="rounded-2xl border-2 border-[#07517A]/30 bg-white p-6 shadow-sm sm:p-7"
    >
      {/* Cabecera privada */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F6] pb-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#193847] px-3 py-1 font-mono text-[10px] font-bold uppercase tracking-widest text-[#FFC0AE]">
            <Lock className="h-3 w-3" aria-hidden="true" />
            SOLO ADMINISTRADOR · PRIVADO (NO VISIBLE EN LA WEB PÚBLICA)
          </span>
          <h2
            id="admin-goal-clock-heading"
            className="font-editorial mt-2 text-2xl font-bold text-[#07517A]"
          >
            Reloj de Meta Financiera y Precio por Hora Interno
          </h2>
        </div>

        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] px-3.5 py-2 text-xs font-bold text-[#07517A]">
          <input
            type="checkbox"
            checked={includeQuotesInNeedle}
            onChange={(e) => setIncludeQuotesInNeedle(e.target.checked)}
            className="h-4 w-4 accent-[#E93416]"
          />
          Incluir cotizaciones emitidas en el reloj
        </label>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-center">
        {/* COLUMNA IZQUIERDA (6 cols): RELOJ / VELOCÍMETRO DE META */}
        <div className="flex flex-col items-center rounded-2xl border border-[#DCE4E4] bg-gradient-to-b from-[#F8FAFC] to-white p-6 lg:col-span-6">
          <p className="font-mono text-xs font-bold uppercase tracking-widest text-[#526C7A]">
            {draft.goalPeriodLabel || 'Meta gmDEI'} · {draft.goalCurrency}
          </p>

          {/* SVG Reloj Semicircular con Aguja y 2 arcos (Confirmados + Cotizaciones) */}
          <div className="relative mt-2 w-full max-w-[320px]">
            <svg
              viewBox="0 0 260 155"
              role="img"
              aria-label={`Nivel de meta alcanzado: ${Math.round(metrics.activeRawPct)} por ciento`}
              className="w-full overflow-visible"
            >
              {/* Fondo del arco (0% a 100% — meta restante por cubrir) */}
              <path
                d="M 26 132 A 104 104 0 0 1 234 132"
                fill="none"
                stroke="#E2E8F0"
                strokeWidth="22"
                strokeLinecap="butt"
              />

              {/* Segmento 1 (VERDE): Dinero pagado ya ingresado al banco */}
              {metrics.paidFrac > 0 && (
                <path
                  d="M 26 132 A 104 104 0 0 1 234 132"
                  fill="none"
                  stroke="#16A34A"
                  strokeWidth="22"
                  strokeLinecap="butt"
                  strokeDasharray={`${segLen(metrics.paidFrac)} ${circumferenceHalf * 2}`}
                  strokeDashoffset={segStart(0)}
                />
              )}

              {/* Segmento 2 (AZUL): Faltante por pagar de proyectos activos (saldo 50 %) */}
              {metrics.unpaidFrac > 0 && (
                <path
                  d="M 26 132 A 104 104 0 0 1 234 132"
                  fill="none"
                  stroke="#0284C7"
                  strokeWidth="22"
                  strokeLinecap="butt"
                  strokeDasharray={`${segLen(metrics.unpaidFrac)} ${circumferenceHalf * 2}`}
                  strokeDashoffset={segStart(metrics.paidFrac)}
                />
              )}

              {/* Segmento 3 (ÁMBAR): Cotizaciones pendientes por cerrar */}
              {includeQuotesInNeedle && metrics.quotesFrac > 0 && (
                <path
                  d="M 26 132 A 104 104 0 0 1 234 132"
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="22"
                  strokeLinecap="butt"
                  strokeDasharray={`${segLen(metrics.quotesFrac)} ${circumferenceHalf * 2}`}
                  strokeDashoffset={segStart(metrics.paidFrac + metrics.unpaidFrac)}
                />
              )}

              {/* Segmento 4 (MAGENT/ROSA FUERTE): Impacto de cupones / descuentos aplicados */}
              {metrics.discountFrac > 0 && (
                <path
                  d="M 26 132 A 104 104 0 0 1 234 132"
                  fill="none"
                  stroke="#DB2777"
                  strokeOpacity="0.85"
                  strokeWidth="22"
                  strokeLinecap="butt"
                  strokeDasharray={`${segLen(metrics.discountFrac)} ${circumferenceHalf * 2}`}
                  strokeDashoffset={segStart(metrics.netFilledFrac)}
                />
              )}

              {/* ANILLO INTERIOR DE HORAS (Contratadas en índigo vs Trabajadas en turquesa) */}
              <path
                d="M 56 132 A 74 74 0 0 1 204 132"
                fill="none"
                stroke="#EEF2F6"
                strokeWidth="10"
                strokeLinecap="butt"
              />
              {metrics.quotedHoursFrac > 0 && (
                <path
                  d="M 56 132 A 74 74 0 0 1 204 132"
                  fill="none"
                  stroke="#C7D2FE"
                  strokeWidth="10"
                  strokeLinecap="butt"
                  strokeDasharray={`${innerLen(metrics.quotedHoursFrac)} ${innerCircHalf * 2}`}
                  strokeDashoffset={innerStart(metrics.contractedHoursFrac)}
                />
              )}
              {metrics.contractedHoursFrac > 0 && (
                <path
                  d="M 56 132 A 74 74 0 0 1 204 132"
                  fill="none"
                  stroke="#6366F1"
                  strokeWidth="10"
                  strokeLinecap="butt"
                  strokeDasharray={`${innerLen(metrics.contractedHoursFrac)} ${innerCircHalf * 2}`}
                  strokeDashoffset={innerStart(0)}
                />
              )}
              {metrics.workedHoursFrac > 0 && (
                <path
                  d="M 56 132 A 74 74 0 0 1 204 132"
                  fill="none"
                  stroke="#0D9488"
                  strokeWidth="10"
                  strokeLinecap="butt"
                  strokeDasharray={`${innerLen(metrics.workedHoursFrac)} ${innerCircHalf * 2}`}
                  strokeDashoffset={innerStart(0)}
                />
              )}

              {/* Marcas del reloj (0%, 25%, 50%, 75%, 100%) */}
              {[0, 25, 50, 75, 100].map((pct) => {
                const rad = ((-180 + (pct / 100) * 180) * Math.PI) / 180;
                const x1 = 130 + Math.cos(rad) * 84;
                const y1 = 132 + Math.sin(rad) * 84;
                const x2 = 130 + Math.cos(rad) * 92;
                const y2 = 132 + Math.sin(rad) * 92;
                return (
                  <line
                    key={pct}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#64748B"
                    strokeWidth="2"
                  />
                );
              })}

              {/* Aguja del reloj */}
              <g
                transform={`translate(130, 132) rotate(${needleAngleDeg})`}
                style={{ transition: 'transform 0.55s cubic-bezier(0.16, 1, 0.3, 1)' }}
              >
                <line
                  x1="0"
                  y1="8"
                  x2="0"
                  y2="-86"
                  stroke="#E93416"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <circle cx="0" cy="0" r="8" fill="#07517A" stroke="#FFFFFF" strokeWidth="3" />
              </g>

              {/* Etiquetas 0% y 100% */}
              <text x="20" y="150" fontSize="10" fontWeight="700" fill="#64748B">
                0%
              </text>
              <text x="119" y="18" fontSize="10" fontWeight="700" fill="#64748B">
                50%
              </text>
              <text x="218" y="150" fontSize="10" fontWeight="700" fill="#1E634B">
                100%
              </text>
            </svg>

            {/* Lectura central debajo de la aguja */}
            <div className="mt-1 text-center">
              <p className="font-editorial text-4xl font-bold text-[#07517A]">
                {Math.round(metrics.activeRawPct)} %
              </p>
              <p className="mt-0.5 text-xs font-bold text-[#425B69]">
                {formatMoney(metrics.activeGaugeAmount, draft.goalCurrency)} de{' '}
                {formatMoney(metrics.goalTarget, draft.goalCurrency)}
              </p>
            </div>
          </div>

          {/* Tarjeta destacada: Qué nos falta para la meta */}
          <div
            className={`mt-4 w-full rounded-xl border-2 p-4 text-center ${
              metrics.missingAmount === 0
                ? 'border-[#28765A] bg-[#E8F2ED]'
                : 'border-[#E93416]/35 bg-[#FFF5F2]'
            }`}
          >
            {metrics.missingAmount === 0 ? (
              <>
                <p className="text-xs font-bold uppercase tracking-wider text-[#1E634B]">
                  🎉 ¡META ALCANZADA!
                </p>
                <p className="font-editorial mt-0.5 text-xl font-bold text-[#1E634B]">
                  Superada por + {formatMoney(metrics.exceededAmount, draft.goalCurrency)}
                </p>
              </>
            ) : (
              <>
                <p className="text-xs font-bold uppercase tracking-wider text-[#C82A10]">
                  Lo que nos falta para llegar a la meta
                </p>
                <p className="font-editorial mt-0.5 text-2xl font-bold text-[#E93416]">
                  {formatMoney(metrics.missingAmount, draft.goalCurrency)}
                </p>
                <p className="mt-1 text-xs font-semibold text-[#193847]">
                  Equivale a <strong>~{metrics.hoursNeededForRemaining} horas</strong> de trabajo a tu
                  valor interno de{' '}
                  <strong>{formatMoney(draft.internalHourlyRate, draft.goalCurrency)}/h</strong>
                </p>
              </>
            )}
          </div>

          {/* Desglose por colores del reloj (Pagado / Faltante por pagar / Cotizaciones pendientes / Cupones) */}
          <div className="mt-4 grid w-full grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5">
              <span className="flex items-center gap-1.5 font-bold text-emerald-900">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#16A34A]" />
                Dinero pagado
              </span>
              <span className="mt-0.5 block font-mono text-sm font-extrabold text-emerald-800">
                {formatMoney(metrics.paidTotal, draft.goalCurrency)}
              </span>
            </div>

            <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-2.5">
              <span className="flex items-center gap-1.5 font-bold text-sky-900">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#0284C7]" />
                Faltante por pagar
              </span>
              <span className="mt-0.5 block font-mono text-sm font-extrabold text-sky-800">
                {formatMoney(metrics.unpaidActiveTotal, draft.goalCurrency)}
              </span>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
              <span className="flex items-center gap-1.5 font-bold text-amber-900">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#F59E0B]" />
                Cotiz. pendientes ({metrics.quotedCount})
              </span>
              <span className="mt-0.5 block font-mono text-sm font-extrabold text-amber-800">
                {formatMoney(metrics.quotedTotal, draft.goalCurrency)}
              </span>
            </div>

            <div className="rounded-xl border border-pink-200 bg-pink-50/70 p-2.5">
              <span className="flex items-center gap-1.5 font-bold text-pink-900">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#DB2777]" />
                Cupones / desc. ({metrics.discountedProjectsCount})
              </span>
              <span className="mt-0.5 block font-mono text-sm font-extrabold text-pink-800">
                - {formatMoney(metrics.discountsTotal, draft.goalCurrency)}
              </span>
            </div>
          </div>

          {/* Rango visual de Horas Contratadas vs Horas Trabajadas (Anillo interior del reloj) */}
          <div className="mt-3 w-full rounded-xl border border-indigo-200 bg-[#F8FAFF] p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold uppercase tracking-wider text-indigo-950">
                Rango de Horas (Anillo interior)
              </span>
              <span className="font-mono font-extrabold text-[#0D9488]">
                {metrics.workedHoursTotal}h trabajadas / {metrics.contractedHoursTotal}h contratadas
              </span>
            </div>

            {/* Barra de rango: fondo = meta en horas, índigo = contratadas, teal = trabajadas */}
            <div
              className="relative h-3.5 w-full overflow-hidden rounded-full bg-slate-200"
              title={`Trabajadas: ${metrics.workedHoursTotal}h · Contratadas: ${metrics.contractedHoursTotal}h · Meta: ${metrics.totalHoursForGoal}h`}
            >
              {metrics.quotedHoursFrac > 0 && (
                <div
                  className="absolute inset-y-0 bg-[#C7D2FE] transition-all duration-500"
                  style={{
                    left: `${metrics.contractedHoursFrac * 100}%`,
                    width: `${metrics.quotedHoursFrac * 100}%`,
                  }}
                />
              )}
              <div
                className="absolute inset-y-0 left-0 bg-[#6366F1] transition-all duration-500"
                style={{ width: `${metrics.contractedHoursFrac * 100}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-[#0D9488] transition-all duration-500"
                style={{ width: `${metrics.workedHoursFrac * 100}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-semibold text-[#425B69]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-[#0D9488]" />
                Trabajadas: <strong>{metrics.workedHoursTotal}h</strong> ({metrics.workedOfContractedPct}%)
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-[#6366F1]" />
                Contratadas: <strong>{metrics.contractedHoursTotal}h</strong> (faltan{' '}
                <strong>{metrics.contractedRemainingToWork}h</strong>)
              </span>
              {metrics.quotedHoursTotal > 0 && (
                <span className="inline-flex items-center gap-1">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#C7D2FE]" />
                  Cotizadas: <strong>{metrics.quotedHoursTotal}h</strong>
                </span>
              )}
              <span className="font-mono text-[#526C7A]">
                Rango meta: <strong>{metrics.totalHoursForGoal}h</strong>
              </span>
            </div>
          </div>

          {metrics.discountsTotal > 0 && (
            <p className="mt-2.5 w-full rounded-xl border border-pink-200 bg-pink-50 px-3 py-2 text-center text-[11px] font-semibold text-pink-900">
              Impacto de cupones: sin descuentos estarías en{' '}
              <strong>{Math.round(metrics.grossWithoutDiscountsPct)} %</strong>; con descuentos
              estás en <strong>{Math.round(metrics.activeRawPct)} %</strong> (~
              <strong>{metrics.hoursLostToDiscounts}h</strong> adicionales para compensar los
              cupones).
            </p>
          )}
        </div>

        {/* COLUMNA DERECHA (6 cols): CONFIGURACIÓN PRIVADA + MÉTRICAS POR HORA */}
        <div className="space-y-5 lg:col-span-6">
          <form
            onSubmit={handleSave}
            className="rounded-2xl border border-[#DCE4E4] bg-[#F7F4EE]/70 p-5 space-y-4"
          >
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#07517A]">
              <Target className="h-4 w-4 text-[#E93416]" aria-hidden="true" />
              Configurar Meta y Precio por Hora (Independiente al Tarifario)
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="goalCurrencyInput" className="block text-xs font-bold text-[#07517A]">
                  Moneda de la Meta
                </label>
                <select
                  id="goalCurrencyInput"
                  value={draft.goalCurrency}
                  onChange={(e) =>
                    setDraft({ ...draft, goalCurrency: e.target.value as CurrencyCode })
                  }
                  className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 text-xs font-bold text-[#07517A]"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name} ({c.symbol})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="goalPeriodLabel" className="block text-xs font-bold text-[#07517A]">
                  Nombre / Período de la Meta
                </label>
                <input
                  id="goalPeriodLabel"
                  type="text"
                  value={draft.goalPeriodLabel}
                  onChange={(e) => setDraft({ ...draft, goalPeriodLabel: e.target.value })}
                  placeholder="Ej. Meta Diciembre 2026"
                  className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 text-xs font-bold"
                />
              </div>

              <div>
                <label htmlFor="goalAmountInput" className="block text-xs font-bold text-[#07517A]">
                  Monto Meta ({draft.goalCurrency}) *
                </label>
                <input
                  id="goalAmountInput"
                  type="number"
                  min="1"
                  step="100"
                  value={draft.goalAmount}
                  onChange={(e) =>
                    setDraft({ ...draft, goalAmount: Math.max(1, Number(e.target.value)) })
                  }
                  className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold text-[#07517A]"
                />
              </div>

              <div>
                <label
                  htmlFor="internalHourlyRateInput"
                  className="block text-xs font-bold text-[#E93416]"
                >
                  Precio por Hora Interno ({draft.goalCurrency}/h) *
                </label>
                <input
                  id="internalHourlyRateInput"
                  type="number"
                  min="1"
                  step="10"
                  value={draft.internalHourlyRate}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      internalHourlyRate: Math.max(1, Number(e.target.value)),
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-[#E93416]/60 bg-white px-3 py-2 font-mono text-sm font-bold text-[#E93416]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] font-semibold text-[#526C7A]">
                Independiente del tarifario · Invisible para clientes
              </span>
              <button
                type="submit"
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#07517A] px-4 py-2 text-xs font-bold text-white hover:bg-[#07517A]/90"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" /> Guardar Meta Privada
              </button>
            </div>

            {savedToast && (
              <p role="status" className="text-xs font-bold text-[#1E634B]">
                {savedToast}
              </p>
            )}
          </form>

          {/* Tarjetas de lectura rápida basadas en tu precio por hora interno */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-xl border border-[#DCE4E4] bg-white p-4">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-[#526C7A]">
                <Clock className="h-3.5 w-3.5 text-[#07517A]" aria-hidden="true" />
                Horas para cumplir la meta
              </span>
              <p className="mt-1 font-editorial text-2xl font-bold text-[#07517A]">
                {metrics.totalHoursForGoal} h totales
              </p>
              <span className="block text-[11px] text-[#526C7A]">
                Horas registradas en cronómetro: <strong>{metrics.workedHoursTotal} h</strong>
              </span>
            </div>

            <div className="rounded-xl border border-[#DCE4E4] bg-white p-4">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase text-[#526C7A]">
                <TrendingUp className="h-3.5 w-3.5 text-[#28765A]" aria-hidden="true" />
                Valor de tus horas trabajadas
              </span>
              <p className="mt-1 font-editorial text-2xl font-bold text-[#1E634B]">
                {formatMoney(metrics.workedValueAtInternalRate, draft.goalCurrency)}
              </p>
              <span className="block text-[11px] text-[#526C7A]">
                Calculado a {formatMoney(draft.internalHourlyRate, draft.goalCurrency)}/hora
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
