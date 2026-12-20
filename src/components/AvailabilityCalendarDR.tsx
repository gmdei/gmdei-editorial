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
      dailyCapacityHours,
      saturdayHours,
      todayKey,
    ]
  );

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
            {numberedWindows.map((win) => (
              <div
                key={`slot-${win.projectNumber}`}
                className="inline-flex items-center gap-2 rounded-lg border border-[#7C3AED]/30 bg-white px-2.5 py-1.5 text-[11px]"
              >
                <span className="flex h-5 min-w-[24px] items-center justify-center rounded-md bg-[#7C3AED] px-1.5 font-mono text-[10px] font-extrabold text-white">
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
                  Entrega: {formatShortDayMonth(win.endKey)}
                </span>
              </div>
            ))}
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

            const tooltipParts: string[] = [];
            if (d.holiday) {
              tooltipParts.push(`Feriado Santo Domingo: ${d.holiday.name}`);
            } else if (!d.isWorkingDay) {
              tooltipParts.push('Día no laborable');
            } else {
              tooltipParts.push(`${d.estimatedAvailableHours}h disponibles`);
              if (d.workedHoursOnDay > 0) {
                tooltipParts.push(`-${d.workedHoursOnDay}h trabajadas hoy`);
              }
              if (d.compensatedHoursOnDay > 0) {
                tooltipParts.push(`-${d.compensatedHoursOnDay}h compensadas de día no laborable`);
              }
              if (d.activeProjectsCount > 0) {
                tooltipParts.push(
                  `Proyectos activos: ${d.activeProjectNumbers.map((n) => `#${n}`).join(', ')}`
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

            return (
              <div
                key={d.dateKey}
                title={tooltipParts.join(' · ')}
                className={`flex flex-col justify-between rounded-lg border p-1.5 text-left transition ${
                  compact ? 'min-h-[60px]' : 'min-h-[76px]'
                } ${
                  isOwnDelivery
                    ? 'border-2 border-[#28765A] bg-[#E8F2ED] ring-1 ring-[#28765A]'
                    : hasQueueDelivery
                    ? 'border-2 border-[#7C3AED] bg-[#F5F3FF] ring-1 ring-[#7C3AED]/40'
                    : d.holiday
                    ? 'border-[#E93416]/40 bg-[#FFF5F2]'
                    : !d.isWorkingDay
                    ? d.nonWorkingExtraHours > 0
                      ? 'border-amber-300 bg-amber-50/70'
                      : 'border-slate-200 bg-slate-100/80 opacity-65'
                    : d.isToday
                    ? 'border-2 border-[#07517A] bg-[#F0F6FA]'
                    : 'border-[#DCE4E4] bg-white'
                }`}
              >
                <div className="flex items-center justify-between gap-0.5">
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      d.holiday
                        ? 'text-[#C82A10]'
                        : isOwnDelivery
                        ? 'text-[#1E634B]'
                        : hasQueueDelivery
                        ? 'text-[#6D28D9]'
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
                    <span className="block text-[9px] text-slate-400">Libre</span>
                    {d.nonWorkingExtraHours > 0 && (
                      <span className="block rounded bg-amber-200 px-1 font-mono text-[8px] font-bold text-amber-950">
                        +{d.nonWorkingExtraHours}h comp.
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    <span className="block font-mono text-[9px] font-bold text-[#1E634B]">
                      {d.estimatedAvailableHours}h disp.
                    </span>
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
                      <span className="block truncate rounded bg-[#F0F6FA] px-1 font-mono text-[8px] font-bold text-[#07517A]">
                        {d.activeProjectNumbers.map((n) => `#${n}`).join(' ')}
                      </span>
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
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-[#7C3AED] bg-[#F5F3FF]" />
            Entrega (#1, #2…)
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-[#28765A] bg-[#E8F2ED]" />
            Tu entrega estimada
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-[#E93416] bg-[#FFF5F2]" />
            Feriado Santo Domingo
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs border border-[#07517A] bg-[#F0F6FA]" />
            Hoy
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
