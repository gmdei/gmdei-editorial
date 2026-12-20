/**
 * ============================================================================
 * gmDEI Editorial — Calendario Oficial de Feriados de Santo Domingo (RD)
 * y Motor de Cálculo de Disponibilidad y Fecha Estimada de Entrega
 * ============================================================================
 * Basado en la Ley 139-97 y el calendario oficial del Ministerio de Trabajo
 * de la República Dominicana (Santo Domingo).
 */

export interface DRHoliday {
  dateKey: string; // YYYY-MM-DD
  name: string;
  movable: boolean;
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
  dailyCapacityHours: number;
  estimatedAvailableHours: number;
  isToday: boolean;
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

  // Con proyectos simultáneos, repartimos capacidad diaria realista (mínimo 2h/día por proyecto)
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

  // Protección de bucle máximo 365 días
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
 * Privacidad estricta: solo cuenta cuántos proyectos activos hay cada día, nunca expone nombres.
 */
export function buildMonthAvailabilityDR(params: {
  year: number;
  monthIndex: number; // 0-11
  activeProjectsWindows: Array<{ startKey: string; endKey: string }>;
  dailyCapacityHours?: number;
  saturdayHours?: number;
  hoursPerActiveProjectPerDay?: number;
  todayKey?: string;
}): CalendarDayInfo[] {
  const {
    year,
    monthIndex,
    activeProjectsWindows,
    dailyCapacityHours = 8,
    saturdayHours = 0,
    hoursPerActiveProjectPerDay = 2.5,
    todayKey = '',
  } = params;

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

    // Contar solo cuántos proyectos activos coinciden en este día laborable (0 nombres expuestos)
    let activeCount = 0;
    if (isWorkingDay) {
      for (const win of activeProjectsWindows) {
        if (dateKey >= win.startKey && dateKey <= win.endKey) {
          activeCount += 1;
        }
      }
    }

    const availableHours = isWorkingDay
      ? Math.max(0, Number((cap - activeCount * hoursPerActiveProjectPerDay).toFixed(1)))
      : 0;

    result.push({
      date,
      dateKey,
      dayOfMonth: day,
      dayOfWeek: dow,
      isWeekend,
      holiday,
      isWorkingDay,
      activeProjectsCount: activeCount,
      dailyCapacityHours: cap,
      estimatedAvailableHours: availableHours,
      isToday: dateKey === todayKey,
    });
  }

  return result;
}
