/**
 * ============================================================================
 * gmDEI Editorial — Calendario Oficial de Feriados de Santo Domingo (RD),
 * Compensación de Horas Trabajadas y Programador en Cascada de Proyectos
 * ============================================================================
 * Basado en la Ley 139-97 y el calendario oficial del Ministerio de Trabajo
 * de la República Dominicana (Santo Domingo).
 */

export interface DRHoliday {
  dateKey: string; // YYYY-MM-DD
  name: string;
  movable: boolean;
}

export interface ScheduledProjectWindow {
  projectNumber: number; // Privacidad estricta: solo número (#1, #2, #3...), nunca nombres
  startKey: string;      // YYYY-MM-DD
  endKey: string;        // YYYY-MM-DD (fecha de entrega)
  status: 'in_progress' | 'queued' | 'awaiting_client';
}

export interface CalendarDayInfo {
  date: Date;
  dateKey: string;
  dayOfMonth: number;
  dayOfWeek: number; // 0 = Dom, 6 = Sáb
  isWeekend: boolean;
  holiday: DRHoliday | null;
  isWorkingDay: boolean;
  activeProjectsCount: number; // Privacidad: solo la cantidad, nunca nombres
  activeProjectNumbers: number[]; // Privacidad: solo números (#1, #2...), nunca nombres
  deliveryProjectNumbers: number[]; // Números de proyectos cuya entrega cae este día
  startProjectNumbers: number[]; // Números de proyectos que inician este día
  dailyCapacityHours: number;
  workedHoursOnDay: number; // Horas trabajadas registradas ese mismo día
  compensatedHoursOnDay: number; // Horas compensadas de días no laborables previos / horas extra
  scheduledHoursOnDay: number; // Horas reservadas por proyectos en cola ese día
  occupiedHoursOnDay: number; // Total horas ocupadas (trabajadas + compensadas + reservadas)
  occupancyRatio: number; // 0 a 1 (porcentaje visual de ocupación del día)
  occupancyLevel: 'free' | 'partial' | 'full';
  nonWorkingExtraHours: number; // Horas trabajadas en día no laborable (se compensan en días siguientes)
  estimatedAvailableHours: number;
  isToday: boolean;
}

export interface QueueProjectInput {
  id: string;
  createdAt: string;
  projectStatus: string;
  budgetedHours: number;
  workedSeconds: number;
  workSessions?: Array<{ startedAt: string; durationSeconds: number }>;
  estimatedStartDate?: string;
  /** Fecha ISO en que el admin envió un archivo y quedó esperando respuesta/aprobación del cliente */
  awaitingClientResponseSince?: string;
}

export interface ProjectScheduleAssignment {
  projectId: string;
  projectNumber: number;
  startKey: string;
  endKey: string;
  workingDaysRemaining: number;
  status: 'in_progress' | 'queued' | 'awaiting_client';
  clientWaitDays: number;
}

export interface QueueScheduleResult {
  windows: ScheduledProjectWindow[];
  byProjectId: Record<string, ProjectScheduleAssignment>;
  workedByDate: Record<string, number>;
  compensatedByDate: Record<string, number>;
  nonWorkingWorkedDates: Record<string, number>;
  scheduledHoursByDate: Record<string, number>;
}

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

/**
 * Algoritmo anónimo gregoriano para calcular el Domingo de Resurrección (Pascua).
 */
function getEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=Marzo, 4=Abril
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12, 0, 0);
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setDate(copy.getDate() + days);
  return copy;
}

/**
 * Regla de la Ley 139-97 de República Dominicana para feriados trasladables:
 * - Si cae martes o miércoles -> se traslada al lunes anterior.
 * - Si cae jueves o viernes -> se traslada al lunes siguiente.
 * - Si cae sábado, domingo o lunes -> se celebra en su fecha original.
 */
function applyLey13997Move(year: number, monthIndex: number, day: number): Date {
  const base = new Date(year, monthIndex, day, 12, 0, 0);
  const dow = base.getDay();
  if (dow === 2) return addDays(base, -1); // Martes -> Lunes anterior
  if (dow === 3) return addDays(base, -2); // Miércoles -> Lunes anterior
  if (dow === 4) return addDays(base, 4); // Jueves -> Lunes siguiente
  if (dow === 5) return addDays(base, 3); // Viernes -> Lunes siguiente
  return base;
}

/**
 * Retorna todos los días feriados oficiales de Santo Domingo / República Dominicana para el año indicado.
 */
export function getDominicanRepublicHolidays(year: number): DRHoliday[] {
  const easter = getEasterSunday(year);
  const goodFriday = addDays(easter, -2);
  const corpusChristi = addDays(easter, 60);

  const reyes = applyLey13997Move(year, 0, 6);
  const duarte = applyLey13997Move(year, 0, 26);
  const trabajo = applyLey13997Move(year, 4, 1);
  const constitucion = applyLey13997Move(year, 10, 6);

  const holidays: DRHoliday[] = [
    { dateKey: toDateKey(new Date(year, 0, 1, 12)), name: 'Año Nuevo', movable: false },
    { dateKey: toDateKey(reyes), name: 'Día de los Santos Reyes', movable: true },
    {
      dateKey: toDateKey(new Date(year, 0, 21, 12)),
      name: 'Día de Nuestra Señora de la Altagracia',
      movable: false,
    },
    { dateKey: toDateKey(duarte), name: 'Día de Juan Pablo Duarte', movable: true },
    {
      dateKey: toDateKey(new Date(year, 1, 27, 12)),
      name: 'Día de la Independencia Nacional',
      movable: false,
    },
    { dateKey: toDateKey(goodFriday), name: 'Viernes Santo', movable: false },
    { dateKey: toDateKey(trabajo), name: 'Día Internacional del Trabajo', movable: true },
    { dateKey: toDateKey(corpusChristi), name: 'Corpus Christi', movable: false },
    {
      dateKey: toDateKey(new Date(year, 7, 16, 12)),
      name: 'Día de la Restauración de la República',
      movable: false,
    },
    {
      dateKey: toDateKey(new Date(year, 8, 24, 12)),
      name: 'Día de Nuestra Señora de las Mercedes',
      movable: false,
    },
    { dateKey: toDateKey(constitucion), name: 'Día de la Constitución', movable: true },
    { dateKey: toDateKey(new Date(year, 11, 25, 12)), name: 'Día de Navidad', movable: false },
  ];

  return holidays.sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

export function getDRHolidayMapForYears(years: number[]): Map<string, DRHoliday> {
  const map = new Map<string, DRHoliday>();
  years.forEach((y) => {
    getDominicanRepublicHolidays(y).forEach((h) => map.set(h.dateKey, h));
  });
  return map;
}

export function getDayBaseCapacityDR(
  date: Date,
  holidayMap: Map<string, DRHoliday>,
  dailyCapacityHours: number,
  saturdayHours: number
): number {
  const dow = date.getDay();
  if (dow === 0) return 0;
  if (holidayMap.has(toDateKey(date))) return 0;
  if (dow === 6) return saturdayHours > 0 ? saturdayHours : 0;
  return Math.max(1, dailyCapacityHours);
}

export function isDRWorkingDay(
  date: Date,
  holidayMap: Map<string, DRHoliday>,
  includeSaturdayHours = false
): boolean {
  const dow = date.getDay();
  if (dow === 0) return false;
  if (dow === 6 && !includeSaturdayHours) return false;
  if (holidayMap.has(toDateKey(date))) return false;
  return true;
}

/**
 * Calcula las horas trabajadas reales por fecha y la compensación automática:
 * - Las horas trabajadas en un día laborable se restan de ese mismo día.
 * - Las horas trabajadas en días NO laborables (fines de semana o feriados RD)
 *   o el excedente sobre la jornada diaria se compensan automáticamente en los
 *   días laborables siguientes.
 */
export function computeWorkedAndCompensatedHoursDR(params: {
  sessions: Array<{ startedAt: string; durationSeconds: number }>;
  dailyCapacityHours?: number;
  saturdayHours?: number;
}): {
  workedByDate: Record<string, number>;
  compensatedByDate: Record<string, number>;
  nonWorkingWorkedDates: Record<string, number>;
} {
  const dailyCap = Math.max(1, params.dailyCapacityHours ?? 8);
  const satHours = Math.max(0, params.saturdayHours ?? 0);

  const rawByDate: Record<string, number> = {};
  const yearsSet = new Set<number>();

  for (const s of params.sessions) {
    if (!s.startedAt || !Number.isFinite(s.durationSeconds) || s.durationSeconds <= 0) continue;
    const d = new Date(s.startedAt);
    if (Number.isNaN(d.getTime())) continue;
    const key = toDateKey(d);
    yearsSet.add(d.getFullYear());
    yearsSet.add(d.getFullYear() + 1);
    rawByDate[key] = Number(((rawByDate[key] || 0) + s.durationSeconds / 3600).toFixed(2));
  }

  const holidayMap = getDRHolidayMapForYears(Array.from(yearsSet));
  const workedByDate: Record<string, number> = {};
  const compensatedByDate: Record<string, number> = {};
  const nonWorkingWorkedDates: Record<string, number> = {};

  const sortedDateKeys = Object.keys(rawByDate).sort();

  for (const dateKey of sortedDateKeys) {
    const worked = rawByDate[dateKey];
    const dateObj = parseDateKey(dateKey);
    const cap = getDayBaseCapacityDR(dateObj, holidayMap, dailyCap, satHours);

    if (cap <= 0) {
      // Trabajo realizado en fecha NO laborable (fin de semana / feriado RD):
      // compensar esas horas en los días laborables inmediatamente siguientes
      nonWorkingWorkedDates[dateKey] = worked;
      let creditToCompensate = worked;
      let cursor = new Date(dateObj.getTime());

      for (let safety = 0; safety < 60 && creditToCompensate > 0.01; safety++) {
        cursor = addDays(cursor, 1);
        const nextKey = toDateKey(cursor);
        const nextCap = getDayBaseCapacityDR(cursor, holidayMap, dailyCap, satHours);
        if (nextCap <= 0) continue;

        const alreadyUsed = (workedByDate[nextKey] || 0) + (compensatedByDate[nextKey] || 0);
        const freeRoom = Math.max(0, nextCap - alreadyUsed);
        if (freeRoom <= 0) continue;

        const applied = Math.min(freeRoom, creditToCompensate);
        compensatedByDate[nextKey] = Number(
          ((compensatedByDate[nextKey] || 0) + applied).toFixed(2)
        );
        creditToCompensate = Number((creditToCompensate - applied).toFixed(2));
      }
    } else {
      // Trabajo realizado en día laborable: se resta del mismo día
      workedByDate[dateKey] = worked;
      // Si superó la jornada diaria, compensar el excedente en días siguientes
      if (worked > cap) {
        let overtime = Number((worked - cap).toFixed(2));
        let cursor = new Date(dateObj.getTime());
        for (let safety = 0; safety < 60 && overtime > 0.01; safety++) {
          cursor = addDays(cursor, 1);
          const nextKey = toDateKey(cursor);
          const nextCap = getDayBaseCapacityDR(cursor, holidayMap, dailyCap, satHours);
          if (nextCap <= 0) continue;
          const alreadyUsed = (workedByDate[nextKey] || 0) + (compensatedByDate[nextKey] || 0);
          const freeRoom = Math.max(0, nextCap - alreadyUsed);
          if (freeRoom <= 0) continue;
          const applied = Math.min(freeRoom, overtime);
          compensatedByDate[nextKey] = Number(
            ((compensatedByDate[nextKey] || 0) + applied).toFixed(2)
          );
          overtime = Number((overtime - applied).toFixed(2));
        }
      }
    }
  }

  return { workedByDate, compensatedByDate, nonWorkingWorkedDates };
}

/**
 * Programador automático en cascada para la cola de proyectos activos y en espera:
 * - Numera los proyectos de forma estrictamente anónima (#1, #2, #3...).
 * - Si el proyecto #1 avanza más rápido (o trabaja en días no laborables), su fecha
 *   de entrega se adelanta y los proyectos #2, #3... adelantan automáticamente su inicio.
 * - Si hay un atraso (más horas presupuestadas o días sin avance), los proyectos en
 *   espera actualizan su fecha de inicio y entrega automáticamente.
 */
export function scheduleProjectQueueDR(params: {
  projects: QueueProjectInput[];
  dailyCapacityHours?: number;
  saturdayHours?: number;
  todayDate?: Date;
}): QueueScheduleResult {
  const dailyCap = Math.max(1, params.dailyCapacityHours ?? 8);
  const satHours = Math.max(0, params.saturdayHours ?? 0);
  const today = params.todayDate ? new Date(params.todayDate.getTime()) : new Date();
  today.setHours(12, 0, 0, 0);
  const todayKey = toDateKey(today);

  // Recolectar TODAS las sesiones registradas para restar horas del día y compensar no laborables
  const allSessions: Array<{ startedAt: string; durationSeconds: number }> = [];
  for (const p of params.projects) {
    if (Array.isArray(p.workSessions)) {
      for (const s of p.workSessions) {
        allSessions.push(s);
      }
    }
  }

  const { workedByDate, compensatedByDate, nonWorkingWorkedDates } =
    computeWorkedAndCompensatedHoursDR({
      sessions: allSessions,
      dailyCapacityHours: dailyCap,
      saturdayHours: satHours,
    });

  // Filtrar proyectos en taller (activos o en espera de validación de pago / producción; no finalizados)
  // Orden inteligente: los proyectos listos para trabajar ahora tienen prioridad en el taller
  // frente a los que están pausados esperando respuesta/aprobación del cliente (así los demás se adelantan!).
  const queueEligible = params.projects
    .filter((p) => p.projectStatus === 'active' || p.projectStatus === 'pending_payment_validation')
    .slice()
    .sort((a, b) => {
      const rankA =
        a.projectStatus === 'active'
          ? a.awaitingClientResponseSince
            ? 1
            : 0
          : 2;
      const rankB =
        b.projectStatus === 'active'
          ? b.awaitingClientResponseSince
            ? 1
            : 0
          : 2;
      if (rankA !== rankB) return rankA - rankB;
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });

  const baseYear = today.getFullYear();
  const holidayMap = getDRHolidayMapForYears([baseYear - 1, baseYear, baseYear + 1, baseYear + 2]);

  // Libro diario de capacidad restante por día a partir de hoy (descontando lo trabajado hoy y compensaciones)
  const dayRemainingCapacity = new Map<string, number>();
  const getRemainingForDay = (d: Date): number => {
    const key = toDateKey(d);
    if (dayRemainingCapacity.has(key)) {
      return dayRemainingCapacity.get(key) || 0;
    }
    const baseCap = getDayBaseCapacityDR(d, holidayMap, dailyCap, satHours);
    if (baseCap <= 0) {
      dayRemainingCapacity.set(key, 0);
      return 0;
    }
    const deducted = (workedByDate[key] || 0) + (compensatedByDate[key] || 0);
    const free = Math.max(0, Number((baseCap - deducted).toFixed(2)));
    dayRemainingCapacity.set(key, free);
    return free;
  };

  // Cursor global de cascada: el proyecto siguiente arranca donde termina el anterior
  let cascadeCursor = new Date(today.getTime());
  const windows: ScheduledProjectWindow[] = [];
  const byProjectId: Record<string, ProjectScheduleAssignment> = {};
  const scheduledHoursByDate: Record<string, number> = {};

  queueEligible.forEach((proj, index) => {
    const projectNumber = index + 1;
    const workedHours = (proj.workedSeconds || 0) / 3600;
    let remainingHours = Math.max(0, Number(((proj.budgetedHours || 8) - workedHours).toFixed(2)));
    const isAwaitingClient = Boolean(proj.awaitingClientResponseSince);
    const clientWaitDays = isAwaitingClient && proj.awaitingClientResponseSince
      ? Math.max(
          0,
          Math.floor(
            (today.getTime() - new Date(proj.awaitingClientResponseSince).getTime()) /
              (1000 * 60 * 60 * 24)
          )
        )
      : 0;

    // Si este proyecto está esperando respuesta del cliente, su reanudación en taller
    // parte al menos desde el siguiente día laborable (dando paso a los que sí están listos)
    if (isAwaitingClient && toDateKey(cascadeCursor) <= todayKey) {
      cascadeCursor = addDays(today, 1);
    }

    // Buscar el primer día con horas disponibles a partir del cursor en cascada
    let startDateKey = '';
    let endDateKey = '';
    let workingDaysUsed = 0;

    // Si ya tiene trabajo previo, su inicio real puede ser anterior o igual a hoy
    const hasStartedAlready = workedHours > 0 || (index === 0 && proj.projectStatus === 'active');

    if (remainingHours <= 0.05) {
      // Proyecto al 100 % de sus horas: entrega hoy o próximo laborable
      let probe = new Date(cascadeCursor.getTime());
      for (let s = 0; s < 30; s++) {
        if (getDayBaseCapacityDR(probe, holidayMap, dailyCap, satHours) > 0) break;
        probe = addDays(probe, 1);
      }
      const key = toDateKey(probe);
      startDateKey = hasStartedAlready && proj.estimatedStartDate ? proj.estimatedStartDate : key;
      endDateKey = key;
      workingDaysUsed = 1;
    } else {
      let safety = 0;
      while (remainingHours > 0.01 && safety < 500) {
        safety += 1;
        const avail = getRemainingForDay(cascadeCursor);
        const key = toDateKey(cascadeCursor);

        if (avail > 0.01) {
          if (!startDateKey) {
            startDateKey =
              hasStartedAlready && proj.estimatedStartDate && proj.estimatedStartDate <= key
                ? proj.estimatedStartDate
                : key;
          }
          const consume = Math.min(avail, remainingHours);
          dayRemainingCapacity.set(key, Math.max(0, Number((avail - consume).toFixed(2))));
          scheduledHoursByDate[key] = Number(
            ((scheduledHoursByDate[key] || 0) + consume).toFixed(2)
          );
          remainingHours = Number((remainingHours - consume).toFixed(2));
          endDateKey = key;
          workingDaysUsed += 1;

          // Si se agotó la capacidad del día, avanzar al día siguiente; si quedó saldo libre,
          // el siguiente proyecto en cola puede iniciar ese mismo día en el turno restante
          if (avail - consume <= 0.01) {
            cascadeCursor = addDays(cascadeCursor, 1);
          }
        } else {
          cascadeCursor = addDays(cascadeCursor, 1);
        }
      }
    }

    if (!startDateKey) startDateKey = todayKey;
    if (!endDateKey) endDateKey = startDateKey;

    const status: 'in_progress' | 'queued' | 'awaiting_client' = isAwaitingClient
      ? 'awaiting_client'
      : hasStartedAlready || startDateKey <= todayKey
      ? 'in_progress'
      : 'queued';

    windows.push({
      projectNumber,
      startKey: startDateKey,
      endKey: endDateKey,
      status,
    });

    byProjectId[proj.id] = {
      projectId: proj.id,
      projectNumber,
      startKey: startDateKey,
      endKey: endDateKey,
      workingDaysRemaining: Math.max(1, workingDaysUsed),
      status,
      clientWaitDays,
    };
  });

  return {
    windows,
    byProjectId,
    workedByDate,
    compensatedByDate,
    nonWorkingWorkedDates,
    scheduledHoursByDate,
  };
}

/**
 * Estima las horas editoriales presupuestadas para un libro según páginas, condición de entrada,
 * tablas, imágenes y servicio adicional de eBook fluido.
 */
export function estimateBudgetedHours(params: {
  pages: number;
  entryCondition: string;
  images?: number;
  tables?: number;
  includeEbookFluidLayout?: boolean;
}): number {
  const baseHours = Math.max(4, Math.ceil((params.pages || 100) / 16));
  const condExtra: Record<string, number> = {
    word_ready: 0,
    pdf: 4,
    jpg_numbered: 8,
    loose_files: 6,
    jpg_unorganized: 12,
    manuscript: 20,
  };
  const imgHours = Math.ceil((params.images || 0) * 0.25);
  const tableHours = Math.ceil((params.tables || 0) * 0.5);
  const ebookHours = params.includeEbookFluidLayout ? Math.max(3, Math.ceil(baseHours * 0.55)) : 0;

  return Math.max(
    4,
    baseHours + (condExtra[params.entryCondition] || 0) + imgHours + tableHours + ebookHours
  );
}

/**
 * Calcula la fecha estimada de entrega saltando fines de semana y feriados oficiales de Santo Domingo (RD),
 * tomando en cuenta las horas presupuestadas del proyecto y la carga de proyectos activos en taller.
 */
export function calculateEstimatedDeliveryDR(params: {
  startDate?: Date;
  budgetedHours: number;
  workedHours?: number;
  dailyCapacityHours?: number;
  activeProjectsInQueue?: number;
  workHoursPerProjectPerDay?: number;
  saturdayHours?: number;
}): {
  estimatedDeliveryDate: Date;
  estimatedDeliveryDateKey: string;
  workingDaysRemaining: number;
  remainingHours: number;
  skippedHolidays: DRHoliday[];
} {
  const start = params.startDate ? new Date(params.startDate.getTime()) : new Date();
  start.setHours(12, 0, 0, 0);

  const dailyCap = Math.max(2, params.dailyCapacityHours ?? 8);
  const satHours = Math.max(0, params.saturdayHours ?? 0);
  const activeCount = Math.max(0, params.activeProjectsInQueue ?? 0);
  const remainingHours = Math.max(1, (params.budgetedHours || 8) - (params.workedHours || 0));

  const effectiveHoursPerDay = Math.max(
    2,
    Math.min(
      params.workHoursPerProjectPerDay ?? 4,
      dailyCap / Math.max(1, activeCount + 1)
    )
  );

  const year = start.getFullYear();
  const holidayMap = getDRHolidayMapForYears([year, year + 1, year + 2]);

  let hoursLeft = remainingHours;
  let workingDaysRemaining = 0;
  const skippedHolidays: DRHoliday[] = [];
  let cursor = new Date(start.getTime());

  for (let safety = 0; safety < 365 && hoursLeft > 0; safety++) {
    cursor = addDays(cursor, 1);
    const key = toDateKey(cursor);
    const hol = holidayMap.get(key);
    const dow = cursor.getDay();

    if (hol) {
      skippedHolidays.push(hol);
      continue;
    }
    if (dow === 0) continue;
    if (dow === 6 && satHours <= 0) continue;

    const dayAllocation = dow === 6 ? Math.min(satHours, effectiveHoursPerDay) : effectiveHoursPerDay;
    hoursLeft -= dayAllocation;
    workingDaysRemaining += 1;
  }

  return {
    estimatedDeliveryDate: cursor,
    estimatedDeliveryDateKey: toDateKey(cursor),
    workingDaysRemaining,
    remainingHours: Number(remainingHours.toFixed(1)),
    skippedHolidays,
  };
}

/**
 * Construye la grilla mensual del calendario de disponibilidad en Santo Domingo (RD).
 * Privacidad estricta: solo muestra números de proyecto (#1, #2...) y cantidad, nunca nombres.
 * Descuenta las horas trabajadas en su día exacto y compensa las de fechas no laborables
 * en los días laborables siguientes.
 */
export function buildMonthAvailabilityDR(params: {
  year: number;
  monthIndex: number; // 0-11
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
  hoursPerActiveProjectPerDay?: number;
  todayKey?: string;
}): CalendarDayInfo[] {
  const {
    year,
    monthIndex,
    activeProjectsWindows,
    workedByDate = {},
    compensatedByDate = {},
    nonWorkingWorkedDates = {},
    scheduledHoursByDate,
    dailyCapacityHours = 8,
    saturdayHours = 0,
    hoursPerActiveProjectPerDay = 2.5,
    todayKey = '',
  } = params;

  const hasExactScheduledMap = Boolean(
    scheduledHoursByDate && Object.keys(scheduledHoursByDate).length > 0
  );

  const holidayMap = getDRHolidayMapForYears([year]);
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const result: CalendarDayInfo[] = [];

  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, monthIndex, day, 12, 0, 0);
    const dateKey = toDateKey(date);
    const dow = date.getDay();
    const holiday = holidayMap.get(dateKey) || null;
    const isSunday = dow === 0;
    const isSaturday = dow === 6;
    const isWeekend = isSunday || (isSaturday && saturdayHours <= 0);
    const isWorkingDay = !holiday && !isWeekend;

    const cap = !isWorkingDay ? 0 : isSaturday ? saturdayHours : dailyCapacityHours;
    const workedHoursOnDay = Number((workedByDate[dateKey] || 0).toFixed(1));
    const compensatedHoursOnDay = Number((compensatedByDate[dateKey] || 0).toFixed(1));
    const nonWorkingExtraHours = Number((nonWorkingWorkedDates[dateKey] || 0).toFixed(1));
    const rawScheduledHours = Number((scheduledHoursByDate?.[dateKey] || 0).toFixed(1));

    const activeProjectNumbers: number[] = [];
    const deliveryProjectNumbers: number[] = [];
    const startProjectNumbers: number[] = [];

    activeProjectsWindows.forEach((win, idx) => {
      const num = win.projectNumber ?? idx + 1;
      if (win.endKey === dateKey) {
        deliveryProjectNumbers.push(num);
      }
      if (win.startKey === dateKey) {
        startProjectNumbers.push(num);
      }
      if (isWorkingDay && dateKey >= win.startKey && dateKey <= win.endKey) {
        activeProjectNumbers.push(num);
      }
    });

    const activeCount = activeProjectNumbers.length;

    // Restar las horas efectivamente trabajadas ese día + compensaciones de no laborables
    // y horas reales reservadas por proyectos en cascada
    let availableHours = 0;
    let occupiedHoursOnDay = 0;
    let scheduledHoursOnDay = rawScheduledHours;
    let occupancyRatio = 0;
    let occupancyLevel: 'free' | 'partial' | 'full' = 'free';

    if (isWorkingDay && cap > 0) {
      const actualLoggedDeduction = workedHoursOnDay + compensatedHoursOnDay;
      let effectiveDeduction = 0;

      if (hasExactScheduledMap) {
        // scheduleProjectQueueDR ya calcula scheduledHoursByDate sobre la capacidad restante del día
        effectiveDeduction = actualLoggedDeduction + rawScheduledHours;
        // Si un proyecto activo abarca este día en el pasado (sin registro de horas), marcarlo ocupado
        if (effectiveDeduction <= 0.05 && activeCount > 0 && todayKey && dateKey < todayKey) {
          effectiveDeduction = cap;
        }
      } else {
        const plannedDeduction =
          activeCount > 0 ? Math.min(cap, Math.max(cap * 0.75, activeCount * hoursPerActiveProjectPerDay)) : 0;
        scheduledHoursOnDay = Number(plannedDeduction.toFixed(1));
        effectiveDeduction =
          actualLoggedDeduction > 0
            ? Math.max(
                actualLoggedDeduction,
                Math.min(cap, actualLoggedDeduction + Math.max(0, activeCount - 1) * 1.5)
              )
            : plannedDeduction;
      }

      occupiedHoursOnDay = Math.min(cap, Number(effectiveDeduction.toFixed(1)));
      availableHours = Math.max(0, Number((cap - occupiedHoursOnDay).toFixed(1)));
      occupancyRatio = Math.min(1, Number((occupiedHoursOnDay / cap).toFixed(2)));
      occupancyLevel =
        availableHours <= 0.1
          ? 'full'
          : occupiedHoursOnDay > 0.1 || activeCount > 0
          ? 'partial'
          : 'free';
    }

    result.push({
      date,
      dateKey,
      dayOfMonth: day,
      dayOfWeek: dow,
      isWeekend,
      holiday,
      isWorkingDay,
      activeProjectsCount: activeCount,
      activeProjectNumbers,
      deliveryProjectNumbers,
      startProjectNumbers,
      dailyCapacityHours: cap,
      workedHoursOnDay,
      compensatedHoursOnDay,
      scheduledHoursOnDay,
      occupiedHoursOnDay,
      occupancyRatio,
      occupancyLevel,
      nonWorkingExtraHours,
      estimatedAvailableHours: availableHours,
      isToday: dateKey === todayKey,
    });
  }

  return result;
}
