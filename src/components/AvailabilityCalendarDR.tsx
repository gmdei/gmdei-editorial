'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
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
  activeProjectsWindows: Array<{ startKey: string; endKey: string }>;
  dailyCapacityHours?: number;
  saturdayHours?: number;
  estimatedDeliveryDateKey?: string;
  estimatedWorkingDays?: number;
  budgetedHours?: number;
  compact?: boolean;
}

/**
 * Calendario de Días y Horas Disponibles actualizado con los feriados oficiales
 * de Santo Domingo, República Dominicana (Ley 139-97).
 *
 * PRIVACIDAD ESTRICTA: Nunca muestra nombres de clientes ni títulos de proyectos;
 * únicamente muestra la cantidad de proyectos activos en taller por día y las horas disponibles.
 */
export default function AvailabilityCalendarDR({
  activeProjectsWindows,
  dailyCapacityHours = 8,
  saturdayHours = 0,
  estimatedDeliveryDateKey,
  estimatedWorkingDays,
  budgetedHours,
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

  const days = useMemo(
    () =>
      buildMonthAvailabilityDR({
        year: viewYear,
        monthIndex: viewMonth,
        activeProjectsWindows,
        dailyCapacityHours,
        saturdayHours,
        todayKey,
      }),
    [viewYear, viewMonth, activeProjectsWindows, dailyCapacityHours, saturdayHours, todayKey]
  );

  const monthHolidays = useMemo(() => {
    const all = getDominicanRepublicHolidays(viewYear);
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-`;
    return all.filter((h) => h.dateKey.startsWith(prefix));
  }, [viewYear, viewMonth]);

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
    <div className="rounded-2xl border border-[#DCE4E4] bg-white p-5 shadow-xs space-y-4">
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

      {/* Resumen de carga actual y entrega estimada */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] p-3">
          <span className="text-[10px] font-bold uppercase text-[#526C7A]">
            Proyectos en taller hoy
          </span>
          <p className="mt-1 font-editorial text-xl font-bold text-[#07517A]">
            {activeProjectsWindows.length} proyecto{activeProjectsWindows.length === 1 ? '' : 's'}
          </p>
          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#1E634B]">
            <ShieldCheck className="h-3 w-3" aria-hidden="true" /> Nombres confidenciales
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
        </div>

        {formattedDeliveryLabel && (
          <div className="rounded-xl border-2 border-[#28765A]/40 bg-[#E8F2ED] p-3">
            <span className="text-[10px] font-bold uppercase text-[#1E634B]">
              Entrega estimada (sin feriados RD)
            </span>
            <p className="mt-0.5 text-xs font-bold capitalize text-[#07517A]">
              {formattedDeliveryLabel}
            </p>
            <span className="block text-[10px] font-semibold text-[#1E634B]">
              ~{estimatedWorkingDays || 5} días laborables
              {budgetedHours ? ` (${budgetedHours}h estimadas)` : ''}
            </span>
          </div>
        )}
      </div>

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
            const isDelivery = Boolean(
              estimatedDeliveryDateKey && d.dateKey === estimatedDeliveryDateKey
            );
            return (
              <div
                key={d.dateKey}
                title={
                  d.holiday
                    ? `Feriado Santo Domingo: ${d.holiday.name}`
                    : !d.isWorkingDay
                    ? 'Fin de semana (no laborable)'
                    : `${d.activeProjectsCount} proyecto(s) activo(s) · ${d.estimatedAvailableHours}h disponibles`
                }
                className={`flex flex-col justify-between rounded-lg border p-1.5 text-left transition ${
                  compact ? 'min-h-[54px]' : 'min-h-[66px]'
                } ${
                  isDelivery
                    ? 'border-2 border-[#28765A] bg-[#E8F2ED] ring-1 ring-[#28765A]'
                    : d.holiday
                    ? 'border-[#E93416]/40 bg-[#FFF5F2]'
                    : !d.isWorkingDay
                    ? 'border-slate-200 bg-slate-100/80 opacity-65'
                    : d.isToday
                    ? 'border-2 border-[#07517A] bg-[#F0F6FA]'
                    : 'border-[#DCE4E4] bg-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      d.holiday
                        ? 'text-[#C82A10]'
                        : isDelivery
                        ? 'text-[#1E634B]'
                        : 'text-[#07517A]'
                    }`}
                  >
                    {d.dayOfMonth}
                  </span>
                  {isDelivery && (
                    <span className="rounded bg-[#28765A] px-1 text-[8px] font-bold text-white">
                      META
                    </span>
                  )}
                  {d.isToday && !isDelivery && (
                    <span className="rounded bg-[#07517A] px-1 text-[8px] font-bold text-white">
                      HOY
                    </span>
                  )}
                </div>

                {d.holiday ? (
                  <span className="truncate text-[9px] font-bold leading-tight text-[#C82A10]">
                    Feriado RD
                  </span>
                ) : !d.isWorkingDay ? (
                  <span className="text-[9px] text-slate-400">Libre</span>
                ) : (
                  <div className="space-y-0.5">
                    <span className="block font-mono text-[9px] font-bold text-[#1E634B]">
                      {d.estimatedAvailableHours}h disp.
                    </span>
                    <span className="block rounded bg-[#F0F6FA] px-1 text-[8px] font-bold text-[#07517A]">
                      {d.activeProjectsCount} {d.activeProjectsCount === 1 ? 'proy.' : 'proys.'}
                    </span>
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
            <span className="h-2.5 w-2.5 rounded-xs bg-[#FFF5F2] border border-[#E93416]" />
            Feriado Santo Domingo
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#E8F2ED] border border-[#28765A]" />
            Entrega estimada
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-xs bg-[#F0F6FA] border border-[#07517A]" />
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
