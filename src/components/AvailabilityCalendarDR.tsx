'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  ScheduledProjectWindow,
  buildMonthAvailabilityDR,
  getDominicanRepublicHolidays,
  parseDateKey,
  toDateKey,
} from '@/lib/dr-calendar';
import { Calendar, ChevronLeft, ChevronRight, Clock, ShieldCheck } from 'lucide-react';

const MONTH_NAMES_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const WEEKDAY_HEADERS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

// Paleta diferenciada para numeración anónima de proyectos (#1, #2, #3...) sin revelar nombres
const PROJECT_NUMBER_PALETTE = [
  { bg: 'bg-[#07517A]', soft: 'bg-[#E1EFF7] text-[#07517A] border-[#07517A]/35' },
  { bg: 'bg-[#6D28D9]', soft: 'bg-[#EFE9FE] text-[#5B21B6] border-[#7C3AED]/35' },
  { bg: 'bg-[#0F766E]', soft: 'bg-[#E0F5F2] text-[#0F766E] border-[#0F766E]/35' },
  { bg: 'bg-[#C2410C]', soft: 'bg-[#FFECE4] text-[#9A3412] border-[#C2410C]/35' },
  { bg: 'bg-[#1D4ED8]', soft: 'bg-[#E6EEFE] text-[#1E40AF] border-[#1D4ED8]/35' },
];

function getProjectBadgeColors(projectNumber: number) {
  const idx = Math.max(0, projectNumber - 1) % PROJECT_NUMBER_PALETTE.length;
  return PROJECT_NUMBER_PALETTE[idx];
}

interface AvailabilityCalendarDRProps {
  activeProjectsWindows: Array<{
    startKey: string;
    endKey: string;
    projectNumber?: number;
    status?: 'in_progress' | 'queued' | 'awaiting_client';
  }>;
  workedByDate?: Record<string, number>;
  compensatedByDate?: Record<string, number>;
  nonWorkingWorkedDates?: Record<string, number>;
  scheduledHoursByDate?: Record<string, number>;
  dailyCapacityHours?: number;
  saturdayHours?: number;
  estimatedDeliveryDateKey?: string;
  estimatedWorkingDays?: number;
  /** Solo para uso interno del Administrador. Nunca mostrar horas presupuestadas al cliente. */
  budgetedHours?: number;
  showBudgetedHours?: boolean;
  compact?: boolean;
}

function formatShortDayMonth(dateKey: string): string {
  const parts = dateKey.split('-');
  if (parts.length !== 3) return dateKey;
  const mIdx = Math.max(0, Math.min(11, Number(parts[1]) - 1));
  return `${Number(parts[2])} ${MONTH_NAMES_ES[mIdx].slice(0, 3).toLowerCase()}`;
}

/**
 * Calendario de Días y Horas Disponibles actualizado con los feriados oficiales
 * de Santo Domingo, República Dominicana (Ley 139-97).
 *
 * PRIVACIDAD ESTRICTA:
 * - Nunca muestra nombres de clientes ni títulos de proyectos: solo números (#1, #2, #3...).
 * - Destaca las fechas de entrega de cada proyecto en color violeta diferenciado.
 * - Descuenta las horas trabajadas en su día exacto y compensa las de días no laborables
 *   en los días laborables siguientes.
 * - Nunca muestra horas presupuestadas al cliente (solo si showBudgetedHours=true en /admin).
 */
export default function AvailabilityCalendarDR({
  activeProjectsWindows,
  workedByDate = {},
  compensatedByDate = {},
  nonWorkingWorkedDates = {},
  scheduledHoursByDate,
  dailyCapacityHours = 8,
  saturdayHours = 0,
  estimatedDeliveryDateKey,
  estimatedWorkingDays,
  budgetedHours,
  showBudgetedHours = false,
  compact = false,
}: AvailabilityCalendarDRProps) {
  const [viewYear, setViewYear] = useState<number>(2026);
  const [viewMonth, setViewMonth] = useState<number>(11);
  const [todayKey, setTodayKey] = useState<string>('');

  useEffect(() => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    setTodayKey(toDateKey(now));
  }, []);

  const numberedWindows: ScheduledProjectWindow[] = useMemo(
    () =>
      activeProjectsWindows.map((w, idx) => ({
        projectNumber: w.projectNumber ?? idx + 1,
        startKey: w.startKey,
        endKey: w.endKey,
        status: w.status ?? (idx === 0 ? 'in_progress' : 'queued'),
      })),
    [activeProjectsWindows]
  );

  const days = useMemo(
    () =>
      buildMonthAvailabilityDR({
        year: viewYear,
        monthIndex: viewMonth,
        activeProjectsWindows: numberedWindows,
        workedByDate,
        compensatedByDate,
        nonWorkingWorkedDates,
        scheduledHoursByDate,
        dailyCapacityHours,
        saturdayHours,
        todayKey,
      }),
    [
      viewYear,
      viewMonth,
      numberedWindows,
      workedByDate,
      compensatedByDate,
      nonWorkingWorkedDates,
      scheduledHoursByDate,
      dailyCapacityHours,
      saturdayHours,
      todayKey,
    ]
  );

  // Detectar el próximo día laborable con horas disponibles (buscando en el mes actual y los 2 siguientes)
  const nextAvailableSlot = useMemo(() => {
    if (!todayKey) return null;
    const baseYear = Number(todayKey.slice(0, 4)) || viewYear;
    const baseMonth = (Number(todayKey.slice(5, 7)) || viewMonth + 1) - 1;
    for (let offset = 0; offset < 4; offset++) {
      const mTotal = baseMonth + offset;
      const y = baseYear + Math.floor(mTotal / 12);
      const m = mTotal % 12;
      const monthDays = buildMonthAvailabilityDR({
        year: y,
        monthIndex: m,
        activeProjectsWindows: numberedWindows,
        workedByDate,
        compensatedByDate,
        nonWorkingWorkedDates,
        scheduledHoursByDate,
        dailyCapacityHours,
        saturdayHours,
        todayKey,
      });
      const candidate = monthDays.find(
        (d) => d.dateKey >= todayKey && d.isWorkingDay && d.estimatedAvailableHours >= 0.5
      );
      if (candidate) {
        return {
          dateKey: candidate.dateKey,
          availableHours: candidate.estimatedAvailableHours,
          isFullDayFree: candidate.occupancyLevel === 'free',
        };
      }
    }
    return null;
  }, [
    todayKey,
    viewYear,
    viewMonth,
    numberedWindows,
    workedByDate,
    compensatedByDate,
    nonWorkingWorkedDates,
    scheduledHoursByDate,
    dailyCapacityHours,
    saturdayHours,
  ]);

  const monthHolidays = useMemo(() => {
    const all = getDominicanRepublicHolidays(viewYear);
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
    return all.filter((h) => h.dateKey.startsWith(prefix));
  }, [viewYear, viewMonth]);

  const totalCompensatedHoursThisMonth = useMemo(
    () =>
      Number(
        days
          .reduce((acc, d) => acc + (d.compensatedHoursOnDay || 0), 0)
          .toFixed(1)
      ),
    [days]
  );

  const firstDayOffset = days.length > 0 ? days[0].dayOfWeek : 0;

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const formattedDeliveryLabel = estimatedDeliveryDateKey
    ? parseDateKey(estimatedDeliveryDateKey).toLocaleDateString('es-DO', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : '';

  return (
    <div className="rounded-2xl border border-[#DCE4E4] bg-white p-4 shadow-xs sm:p-5 space-y-4">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EEF2F6] pb-3.5">
        <div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[#E93416]">
            <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            DISPONIBILIDAD EN VIVO · FERIADOS SANTO DOMINGO (RD)
          </span>
          <h3 className="font-editorial mt-0.5 text-lg font-bold text-[#07517A]">
            Calendario de Días y Horas Disponibles ({MONTH_NAMES_ES[viewMonth]} {viewYear})
          </h3>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={goPrevMonth}
            aria-label="Mes anterior"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4E4] bg-[#F8FAFC] text-[#07517A] hover:bg-[#07517A] hover:text-white"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[110px] text-center text-xs font-bold text-[#07517A]">
            {MONTH_NAMES_ES[viewMonth].slice(0, 3)} {viewYear}
          </span>
          <button
            type="button"
            onClick={goNextMonth}
            aria-label="Mes siguiente"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#DCE4E4] bg-[#F8FAFC] text-[#07517A] hover:bg-[#07517A] hover:text-white"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Resumen de contador numérico anónimo, horario y entrega estimada */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] p-3">
          <span className="text-[10px] font-bold uppercase text-[#526C7A]">
            Contador de proyectos en curso
          </span>
          <p className="mt-1 font-editorial text-xl font-bold text-[#07517A]">
            {numberedWindows.length} proyecto{numberedWindows.length === 1 ? '' : 's'}
          </p>
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#1E634B]">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Solo números · Sin nombres
          </span>
        </div>

        <div className="rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] p-3">
          <span className="text-[10px] font-bold uppercase text-[#526C7A]">
            Horario laboral RD
          </span>
          <p className="mt-1 font-editorial text-xl font-bold text-[#07517A]">
            {dailyCapacityHours}h / día
          </p>
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#526C7A]">
            <Clock className="h-3 w-3" aria-hidden="true" />
            Lun–Vie{saturdayHours > 0 ? ` · Sáb ${saturdayHours}h` : ' (Sin feriados RD)'}
          </span>
          {nextAvailableSlot && (
            <span className="mt-1 inline-flex items-center gap-1 rounded-md bg-[#E8F2ED] px-2 py-0.5 text-[10px] font-bold text-[#1E634B]">
              Próximo cupo: {formatShortDayMonth(nextAvailableSlot.dateKey)} ·{' '}
              {nextAvailableSlot.availableHours}h libres
            </span>
          )}
          {totalCompensatedHoursThisMonth > 0 && (
            <span className="mt-0.5 block text-[10px] font-bold text-[#7C3AED]">
              Compensación no laborable activa: {totalCompensatedHoursThisMonth}h
            </span>
          )}
        </div>

        {formattedDeliveryLabel && (
          <div className="rounded-xl border-2 border-[#28765A]/40 bg-[#E8F2ED] p-3">
            <span className="text-[10px] font-bold uppercase text-[#1E634B]">
              Meta estimada dinámica (sin feriados RD)
            </span>
            <p className="mt-0.5 text-xs font-bold capitalize text-[#07517A]">
              {formattedDeliveryLabel}
            </p>
            <span className="block text-[10px] font-semibold text-[#1E634B]">
              ~{estimatedWorkingDays || 5} días laborables
              {showBudgetedHours && budgetedHours ? ` (${budgetedHours}h presupuestadas)` : ''}
            </span>
            <span className="mt-0.5 block text-[10px] leading-tight text-[#425B69]">
              Puede adelantarse o ajustarse según el proceso y el tiempo de respuesta del autor.
            </span>
          </div>
        )}
      </div>

      {/* Lista numerada anónima de proyectos en curso y en espera (SOLO NÚMEROS Y FECHAS, 0 NOMBRES) */}
      {numberedWindows.length > 0 && (
        <div className="rounded-xl border border-[#7C3AED]/25 bg-[#FAF8FF] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#6D28D9]">
              COLA EN CASCADA (NUMERACIÓN CONFIDENCIAL · SE ACTUALIZA CON CADA AVANCE O ATRASO)
            </span>
            <span className="font-mono text-[10px] font-bold text-[#526C7A]">
              Total: {numberedWindows.length}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {numberedWindows.map((win) => {
              const palette = getProjectBadgeColors(win.projectNumber);
              return (
                <div
                  key={`slot-${win.projectNumber}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#DCE4E4] bg-white px-2.5 py-1.5 text-[11px]"
                >
                  <span
                    className={`flex h-5 min-w-[24px] items-center justify-center rounded-md px-1.5 font-mono text-[10px] font-extrabold text-white ${palette.bg}`}
                  >
                    #{win.projectNumber}
                  </span>
                  <span className="font-semibold text-[#193847]">
                    {win.status === 'in_progress'
                      ? 'En curso'
                      : win.status === 'awaiting_client'
                      ? 'Esp. respuesta'
                      : `Inicia ${formatShortDayMonth(win.startKey)}`}
                  </span>
                  <span className="rounded bg-[#F5F3FF] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#6D28D9]">
                    {formatShortDayMonth(win.startKey)} → {formatShortDayMonth(win.endKey)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Grilla del calendario */}
      <div>
        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold uppercase tracking-wider text-[#526C7A]">
          {WEEKDAY_HEADERS.map((h) => (
            <div key={h} className="py-1">
              {h}
            </div>
          ))}
        </div>

        <div className="mt-1 grid grid-cols-7 gap-1">
          {Array.from({ length: firstDayOffset }).map((_, i) => (
            <div key={`empty-${i}`} className="h-14 rounded-lg bg-slate-50/50" aria-hidden="true" />
          ))}

          {days.map((d) => {
            const isOwnDelivery = Boolean(
              estimatedDeliveryDateKey && d.dateKey === estimatedDeliveryDateKey
            );
            const hasQueueDelivery = d.deliveryProjectNumbers.length > 0;
            const deliveryTag = d.deliveryProjectNumbers.map((n) => `#${n}`).join(',');
            const isPastDay = Boolean(todayKey && d.dateKey < todayKey);
            const isFullOccupied = d.isWorkingDay && d.occupancyLevel === 'full';
            const isPartialOccupied = d.isWorkingDay && d.occupancyLevel === 'partial';
            const isFreeWorkingDay = d.isWorkingDay && d.occupancyLevel === 'free';
            const occupancyPct = Math.round((d.occupancyRatio || 0) * 100);

            const tooltipParts: string[] = [];
            if (d.holiday) {
              tooltipParts.push(`Feriado Santo Domingo: ${d.holiday.name}`);
            } else if (!d.isWorkingDay) {
              tooltipParts.push('Día no laborable');
            } else {
              if (isFullOccupied) {
                tooltipParts.push('Día completamente ocupado (0h disponibles)');
              } else if (isPartialOccupied) {
                tooltipParts.push(
                  `Ocupado parcialmente (${d.occupiedHoursOnDay}h ocup. · ${d.estimatedAvailableHours}h disponibles)`
                );
              } else {
                tooltipParts.push(`Día libre · ${d.estimatedAvailableHours}h disponibles`);
              }
              if (d.workedHoursOnDay > 0) {
                tooltipParts.push(`-${d.workedHoursOnDay}h trabajadas`);
              }
              if (d.compensatedHoursOnDay > 0) {
                tooltipParts.push(`-${d.compensatedHoursOnDay}h compensadas de día no laborable`);
              }
              if (d.activeProjectsCount > 0) {
                tooltipParts.push(
                  `Proyectos asignados: ${d.activeProjectNumbers.map((n) => `#${n}`).join(', ')}`
                );
              }
            }
            if (d.nonWorkingExtraHours > 0) {
              tooltipParts.push(
                `+${d.nonWorkingExtraHours}h trabajadas en día no laborable (compensadas en días siguientes)`
              );
            }
            if (hasQueueDelivery) {
              tooltipParts.push(`Fecha de entrega proyecto ${deliveryTag}`);
            }

            // Sombreado diagonal sutil en días 100 % ocupados por proyectos para distinguirlos de un vistazo
            const occupiedShadeStyle: React.CSSProperties | undefined =
              isFullOccupied && !isOwnDelivery
                ? {
                    backgroundImage:
                      'repeating-linear-gradient(-45deg, rgba(7,81,122,0.11), rgba(7,81,122,0.11) 6px, rgba(226,238,247,0.92) 6px, rgba(226,238,247,0.92) 12px)',
                  }
                : isPartialOccupied && !isOwnDelivery && !hasQueueDelivery
                ? {
                    backgroundImage:
                      'linear-gradient(180deg, rgba(254,243,199,0.65) 0%, rgba(255,251,235,0.95) 100%)',
                  }
                : undefined;

            const cellClassName = isOwnDelivery
              ? 'border-2 border-[#28765A] bg-[#E8F2ED] ring-1 ring-[#28765A]'
              : hasQueueDelivery
              ? 'border-2 border-[#7C3AED] bg-[#EFE9FE] ring-1 ring-[#7C3AED]/40'
              : d.holiday
              ? 'border-[#E93416]/40 bg-[#FFF5F2]'
              : !d.isWorkingDay
              ? d.nonWorkingExtraHours > 0
                ? 'border-amber-300 bg-amber-50/70'
                : 'border-slate-200 bg-slate-100/80 opacity-65'
              : isFullOccupied
              ? d.isToday
                ? 'border-2 border-[#07517A] bg-[#DCEAF5] ring-1 ring-[#07517A]/30'
                : 'border-[#07517A]/45 bg-[#E2EEF7]'
              : isPartialOccupied
              ? d.isToday
                ? 'border-2 border-[#07517A] bg-[#FEF5E2]'
                : 'border-amber-400/75 bg-[#FEF7E6]'
              : d.isToday
              ? 'border-2 border-[#07517A] bg-[#EFF8F4]'
              : 'border-[#28765A]/30 bg-[#F4FBF7]';

            return (
              <div
                key={d.dateKey}
                title={tooltipParts.join(' · ')}
                style={occupiedShadeStyle}
                className={`flex flex-col justify-between rounded-lg border p-1.5 text-left transition ${
                  compact ? 'min-h-[66px]' : 'min-h-[84px]'
                } ${cellClassName} ${isPastDay && !d.isToday ? 'opacity-70' : ''}`}
              >
                <div className="flex items-center justify-between gap-0.5">
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      d.holiday
                        ? 'text-[#C82A10]'
                        : isOwnDelivery
                        ? 'text-[#1E634B]'
                        : hasQueueDelivery
                        ? 'text-[#5B21B6]'
                        : isFullOccupied
                        ? 'text-[#07517A]'
                        : isPartialOccupied
                        ? 'text-amber-950'
                        : 'text-[#07517A]'
                    }`}
                  >
                    {d.dayOfMonth}
                  </span>
                  {isOwnDelivery ? (
                    <span className="rounded bg-[#28765A] px-1 text-[8px] font-bold text-white">
                      META
                    </span>
                  ) : hasQueueDelivery ? (
                    <span className="rounded bg-[#7C3AED] px-1 text-[8px] font-extrabold text-white">
                      ENT {deliveryTag}
                    </span>
                  ) : d.isToday ? (
                    <span className="rounded bg-[#07517A] px-1 text-[8px] font-bold text-white">
                      HOY
                    </span>
                  ) : isFullOccupied ? (
                    <span className="rounded bg-[#07517A]/85 px-1 text-[7px] font-extrabold uppercase text-white">
                      OCUP.
                    </span>
                  ) : isFreeWorkingDay && !isPastDay ? (
                    <span className="rounded bg-[#28765A]/15 px-1 text-[7px] font-extrabold uppercase text-[#1E634B]">
                      LIBRE
                    </span>
                  ) : null}
                </div>

                {d.holiday ? (
                  <div className="space-y-0.5">
                    <span className="block truncate text-[9px] font-bold leading-tight text-[#C82A10]">
                      Feriado RD
                    </span>
                    {d.nonWorkingExtraHours > 0 && (
                      <span className="block rounded bg-amber-200 px-1 font-mono text-[8px] font-bold text-amber-950">
                        +{d.nonWorkingExtraHours}h comp.
                      </span>
                    )}
                  </div>
                ) : !d.isWorkingDay ? (
                  <div className="space-y-0.5">
                    <span className="block text-[9px] text-slate-400">No lab.</span>
                    {d.nonWorkingExtraHours > 0 && (
                      <span className="block rounded bg-amber-200 px-1 font-mono text-[8px] font-bold text-amber-950">
                        +{d.nonWorkingExtraHours}h comp.
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1">
                    {/* Barra visual de ocupación del día (azul = lleno, ámbar = parcial, verde = libre) */}
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/80 ring-1 ring-black/5">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isFullOccupied
                            ? 'bg-[#07517A]'
                            : isPartialOccupied
                            ? 'bg-amber-500'
                            : 'bg-[#28765A]/30'
                        }`}
                        style={{ width: `${isFreeWorkingDay ? 0 : Math.max(12, occupancyPct)}%` }}
                      />
                    </div>

                    <div className="flex items-baseline justify-between gap-0.5">
                      <span
                        className={`font-mono text-[9px] font-extrabold ${
                          isFullOccupied
                            ? 'text-[#A23A1F]'
                            : isPartialOccupied
                            ? 'text-amber-900'
                            : 'text-[#1E634B]'
                        }`}
                      >
                        {isFullOccupied ? '0h disp.' : `${d.estimatedAvailableHours}h disp.`}
                      </span>
                      {isPartialOccupied && d.occupiedHoursOnDay > 0 && (
                        <span className="font-mono text-[7px] font-bold text-amber-800">
                          {d.occupiedHoursOnDay}h oc.
                        </span>
                      )}
                    </div>

                    {d.workedHoursOnDay > 0 && (
                      <span className="block font-mono text-[8px] font-bold text-[#07517A]">
                        -{d.workedHoursOnDay}h trab.
                      </span>
                    )}
                    {d.compensatedHoursOnDay > 0 && (
                      <span className="block font-mono text-[8px] font-bold text-[#6D28D9]">
                        Comp. -{d.compensatedHoursOnDay}h
                      </span>
                    )}
                    {d.activeProjectsCount > 0 && (
                      <div className="flex flex-wrap gap-0.5">
                        {d.activeProjectNumbers.map((num) => {
                          const pCol = getProjectBadgeColors(num);
                          return (
                            <span
                              key={`${d.dateKey}-p-${num}`}
                              className={`rounded border px-1 font-mono text-[8px] font-extrabold leading-tight ${pCol.soft}`}
                            >
                              #{num}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Leyenda y Feriados Oficiales de Santo Domingo en este mes */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF2F6] pt-3 text-[11px]">
        <div className="flex flex-wrap items-center gap-3 text-[#526C7A]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#07517A]">
            <span
              className="h-3 w-3 rounded-xs border border-[#07517A]/60"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(-45deg, rgba(7,81,122,0.22), rgba(7,81,122,0.22) 3px, #E2EEF7 3px, #E2EEF7 6px)',
              }}
            />
            Ocupado (0h)
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
            <span className="h-3 w-3 rounded-xs border border-amber-400 bg-[#FEF5E2]" />
            Parcial (con horas)
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#1E634B]">
            <span className="h-3 w-3 rounded-xs border border-[#28765A]/45 bg-[#F4FBF7]" />
            Día libre
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded-xs border border-[#7C3AED] bg-[#EFE9FE]" />
            Entrega (#1, #2…)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded-xs border border-[#28765A] bg-[#E8F2ED]" />
            Tu entrega estimada
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded-xs border border-[#E93416] bg-[#FFF5F2]" />
            Feriado Santo Domingo
          </span>
        </div>

        {monthHolidays.length > 0 ? (
          <div className="text-xs font-semibold text-[#C82A10]">
            Feriados RD este mes:{' '}
            {monthHolidays.map((h) => `${h.dateKey.slice(8)} (${h.name})`).join(' · ')}
          </div>
        ) : (
          <span className="text-[11px] text-[#526C7A]">
            Sin feriados oficiales en {MONTH_NAMES_ES[viewMonth]} ({viewYear}).
          </span>
        )}
      </div>
    </div>
  );
}
