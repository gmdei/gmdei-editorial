'use client';

import React, { useEffect, useRef, useState } from 'react';
import { EditorialProject, WorkHourSession } from '@/lib/editorial-data';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Clock,
  Pause,
  Play,
  Square,
  Timer,
} from 'lucide-react';

const ONE_HOUR_SECONDS = 3600;
const ACTIVE_TIMER_STORAGE_KEY = 'gmdei_admin_active_work_timer_v1';

interface StoredActiveTimer {
  projectId: string;
  startedAtMs: number;
}

function formatHMS(totalSeconds: number): string {
  const negative = totalSeconds < 0;
  const abs = Math.floor(Math.abs(totalSeconds));
  const hrs = Math.floor(abs / 3600);
  const mins = Math.floor((abs % 3600) / 60);
  const secs = abs % 60;
  return `${negative ? '-' : ''}${String(hrs).padStart(2, '0')}:${String(mins).padStart(
    2,
    '0'
  )}:${String(secs).padStart(2, '0')}`;
}

/**
 * Emite una campanada suave usando Web Audio API (sin archivos externos) cuando se completa 1 hora.
 */
function playHourlyChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.16 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.16 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.16);
      osc.stop(ctx.currentTime + i * 0.16 + 0.48);
    });
  } catch {
    // Fallback silencioso si el navegador bloquea autoplay
  }
}

interface AdminWorkHoursTrackerProps {
  project: EditorialProject;
  onUpdateBudgetedHours: (hours: number) => Promise<void>;
  onRecordWorkSession: (session: WorkHourSession) => Promise<void>;
}

/**
 * Control de Horas de Trabajo para /admin:
 * - Activar al iniciar y parar al finalizar.
 * - Cuenta regresiva en tiempo real contra las horas presupuestadas del proyecto.
 * - Se detiene automáticamente cada 1 hora (60 min) y envía notificación nativa del navegador,
 *   campanada sonora y alerta visual en pantalla para mantener al administrador pendiente.
 */
export default function AdminWorkHoursTracker({
  project,
  onUpdateBudgetedHours,
  onRecordWorkSession,
}: AdminWorkHoursTrackerProps) {
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [sessionStartMs, setSessionStartMs] = useState<number | null>(null);
  const [sessionElapsedSec, setSessionElapsedSec] = useState<number>(0);
  const [sessionNote, setSessionNote] = useState<string>('');
  const [hourlyAlertMsg, setHourlyAlertMsg] = useState<string>('');
  const [notifPermission, setNotifPermission] = useState<string>('default');
  const autoStopHandledRef = useRef<boolean>(false);

  // Sincronizar estado de permisos de notificación y temporizador persistido
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if ('Notification' in window) {
      setNotifPermission(Notification.permission);
    }
    const raw = localStorage.getItem(ACTIVE_TIMER_STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as StoredActiveTimer;
        if (parsed.projectId === project.id && parsed.startedAtMs > 0) {
          setSessionStartMs(parsed.startedAtMs);
          setIsRunning(true);
          autoStopHandledRef.current = false;
        } else {
          setIsRunning(false);
          setSessionStartMs(null);
          setSessionElapsedSec(0);
        }
      } catch {
        setIsRunning(false);
      }
    } else {
      setIsRunning(false);
      setSessionStartMs(null);
      setSessionElapsedSec(0);
    }
  }, [project.id]);

  const requestNotificationPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const res = await Notification.requestPermission();
      setNotifPermission(res);
    } catch {
      // Ignorar si el navegador lo rechaza
    }
  };

  const stopAndPersistSession = async (autoPausedAtHour: boolean, customDurationSec?: number) => {
    if (!sessionStartMs) return;
    const endedAtMs = Date.now();
    const durationSec = Math.max(
      1,
      customDurationSec ?? Math.floor((endedAtMs - sessionStartMs) / 1000)
    );

    setIsRunning(false);
    setSessionStartMs(null);
    setSessionElapsedSec(0);
    localStorage.removeItem(ACTIVE_TIMER_STORAGE_KEY);

    const newSession: WorkHourSession = {
      id: `ws-${Date.now()}`,
      startedAt: new Date(sessionStartMs).toISOString(),
      endedAt: new Date(endedAtMs).toISOString(),
      durationSeconds: durationSec,
      autoPausedAtHour,
      note:
        sessionNote.trim() ||
        (autoPausedAtHour
          ? 'Bloque de 1 hora completado (pausa automática con notificación)'
          : 'Sesión de trabajo registrada manualmente'),
    };
    setSessionNote('');
    await onRecordWorkSession(newSession);

    if (autoPausedAtHour) {
      const remainingAfter = Math.max(
        0,
        project.budgetedHours * 3600 - (project.workedSeconds + durationSec)
      );
      const alertText = `⏰ Se completó 1 hora de trabajo en "${project.bookTitle}". El cronómetro se detuvo automáticamente. Cuenta regresiva restante: ${formatHMS(
        remainingAfter
      )} de ${project.budgetedHours}h presupuestadas.`;
      setHourlyAlertMsg(alertText);
      playHourlyChime();

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('gmDEI · 1 hora de trabajo completada', {
            body: `Proyecto "${project.bookTitle}" pausado automáticamente. Restan ${formatHMS(
              remainingAfter
            )} presupuestadas.`,
          });
        } catch {
          // Fallback visual ya mostrado
        }
      }
    }
  };

  // Reloj en vivo + parada automática exacta al cumplir 1 hora (3600 s)
  useEffect(() => {
    if (!isRunning || !sessionStartMs) return;
    const tick = () => {
      const elapsed = Math.floor((Date.now() - sessionStartMs) / 1000);
      if (elapsed >= ONE_HOUR_SECONDS) {
        if (!autoStopHandledRef.current) {
          autoStopHandledRef.current = true;
          stopAndPersistSession(true, ONE_HOUR_SECONDS);
        }
      } else {
        setSessionElapsedSec(elapsed);
      }
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning, sessionStartMs, project.id, project.workedSeconds, project.budgetedHours]);

  const handleStartTimer = async () => {
    setHourlyAlertMsg('');
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      requestNotificationPermission();
    }
    const nowMs = Date.now();
    autoStopHandledRef.current = false;
    setSessionStartMs(nowMs);
    setSessionElapsedSec(0);
    setIsRunning(true);
    localStorage.setItem(
      ACTIVE_TIMER_STORAGE_KEY,
      JSON.stringify({ projectId: project.id, startedAtMs: nowMs } satisfies StoredActiveTimer)
    );
  };

  const budgetedSeconds = Math.max(3600, Math.round((project.budgetedHours || 16) * 3600));
  const totalWorkedSeconds = (project.workedSeconds || 0) + (isRunning ? sessionElapsedSec : 0);
  const remainingSeconds = budgetedSeconds - totalWorkedSeconds;
  const progressPct = Math.min(100, Math.round((totalWorkedSeconds / budgetedSeconds) * 100));
  const nextAutoStopRemaining = Math.max(0, ONE_HOUR_SECONDS - sessionElapsedSec);

  return (
    <div className="rounded-2xl border-2 border-[#07517A]/25 bg-[#F8FAFC] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4E4] pb-3.5">
        <div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[#E93416]">
            <Timer className="h-3.5 w-3.5" aria-hidden="true" />
            SEGUIMIENTO DE HORAS DE TRABAJO · AUTO-PAUSA CADA 1 HORA
          </span>
          <h2 className="font-editorial mt-0.5 text-xl font-bold text-[#07517A]">
            Cuenta Regresiva de Horas Presupuestadas
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="budgetedHoursInput" className="text-xs font-bold text-[#07517A]">
            Horas presupuestadas:
          </label>
          <input
            id="budgetedHoursInput"
            type="number"
            min="1"
            step="1"
            value={project.budgetedHours}
            onChange={(e) => onUpdateBudgetedHours(Math.max(1, Number(e.target.value)))}
            className="w-20 rounded-lg border border-[#767676] bg-white px-2.5 py-1.5 text-right font-mono text-sm font-bold text-[#07517A]"
          />
          <button
            type="button"
            onClick={requestNotificationPermission}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${
              notifPermission === 'granted'
                ? 'border-[#28765A]/40 bg-[#E8F2ED] text-[#1E634B]'
                : 'border-[#07517A]/30 bg-white text-[#07517A] hover:bg-[#07517A] hover:text-white'
            }`}
          >
            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
            {notifPermission === 'granted' ? 'Notificaciones activas ✓' : 'Activar avisos'}
          </button>
        </div>
      </div>

      {/* ALERTA DE PARADA AUTOMÁTICA AL CUMPLIR 1 HORA */}
      {hourlyAlertMsg && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-[#E93416] bg-[#FFF5F2] p-4"
        >
          <div className="flex items-start gap-2.5 text-xs font-bold text-[#A23A1F] sm:text-sm">
            <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-[#E93416]" aria-hidden="true" />
            <span>{hourlyAlertMsg}</span>
          </div>
          <button
            type="button"
            onClick={handleStartTimer}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#E93416] px-4 py-2 text-xs font-bold text-white hover:bg-[#c82a10]"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" /> Reanudar nueva hora →
          </button>
        </div>
      )}

      {/* TABLERO DE CUENTA REGRESIVA */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div
          className={`rounded-xl border-2 p-4 ${
            remainingSeconds <= 0
              ? 'border-[#E93416] bg-[#FFF5F2]'
              : remainingSeconds <= 7200
              ? 'border-amber-400 bg-amber-50'
              : 'border-[#07517A] bg-[#07517A] text-white'
          }`}
        >
          <span
            className={`text-[10px] font-bold uppercase tracking-wider ${
              remainingSeconds <= 7200 ? 'text-[#A23A1F]' : 'text-[#FFC0AE]'
            }`}
          >
            Cuenta Regresiva Restante
          </span>
          <p
            className={`mt-1 font-mono text-3xl font-bold tabular-nums ${
              remainingSeconds <= 7200 ? 'text-[#C82A10]' : 'text-white'
            }`}
          >
            {formatHMS(remainingSeconds)}
          </p>
          <span
            className={`mt-1 block text-[11px] ${
              remainingSeconds <= 7200 ? 'text-[#A23A1F]' : 'text-white/80'
            }`}
          >
            {remainingSeconds <= 0
              ? '⚠ Horas presupuestadas superadas'
              : `De ${project.budgetedHours}h 00m presupuestadas`}
          </span>
        </div>

        <div className="rounded-xl border border-[#DCE4E4] bg-white p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#526C7A]">
            Tiempo Trabajado Acumulado
          </span>
          <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#07517A]">
            {formatHMS(totalWorkedSeconds)}
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200">
            <div
              className={`h-full rounded-full transition-all ${
                progressPct >= 90 ? 'bg-[#E93416]' : 'bg-[#28765A]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="mt-1 block text-[11px] font-semibold text-[#526C7A]">
            {progressPct} % consumido ({project.workSessions.length} sesiones)
          </span>
        </div>

        <div className="rounded-xl border border-[#DCE4E4] bg-white p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#526C7A]">
            Bloque Actual (Auto-pausa 1h)
          </span>
          <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#E93416]">
            {isRunning ? formatHMS(sessionElapsedSec) : '00:00:00'}
          </p>
          <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#526C7A]">
            <Clock className="h-3.5 w-3.5 text-[#07517A]" aria-hidden="true" />
            {isRunning
              ? `Se detiene y avisa en ${formatHMS(nextAutoStopRemaining)}`
              : 'Detenido · Presiona Iniciar para trabajar'}
          </span>
        </div>
      </div>

      {/* CONTROLES INICIAR / DETENER + NOTA DE SESIÓN */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={sessionNote}
          onChange={(e) => setSessionNote(e.target.value)}
          placeholder="Nota opcional de esta sesión (ej. Maquetación capítulos 1–4)..."
          className="min-w-[220px] flex-1 rounded-xl border border-[#767676] bg-white px-3.5 py-2.5 text-xs"
        />

        {!isRunning ? (
          <button
            type="button"
            onClick={handleStartTimer}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#28765A] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#1e634b]"
          >
            <Play className="h-4 w-4" aria-hidden="true" /> Iniciar Trabajo (Cuenta Regresiva)
          </button>
        ) : (
          <button
            type="button"
            onClick={() => stopAndPersistSession(false)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E93416] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#c82a10]"
          >
            <Square className="h-4 w-4" aria-hidden="true" /> Parar y Guardar Horas
          </button>
        )}

        {isRunning && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F2ED] px-3 py-1.5 text-[11px] font-bold text-[#1E634B]">
            <Pause className="h-3 w-3" aria-hidden="true" /> Activo (se pausará al cumplir 60 min)
          </span>
        )}
      </div>

      {/* Historial compacto de sesiones */}
      {project.workSessions.length > 0 && (
        <details className="editorial-disclosure rounded-xl border border-[#DCE4E4] bg-white p-3.5 text-xs">
          <summary className="font-bold text-[#07517A]">
            Ver historial de sesiones de trabajo ({project.workSessions.length})
          </summary>
          <ul className="mt-3 max-h-44 space-y-2 overflow-y-auto">
            {project.workSessions.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#EEF2F6] bg-[#F8FAFC] px-3 py-2"
              >
                <div>
                  <span className="font-mono font-bold text-[#07517A]">
                    {formatHMS(s.durationSeconds)}
                  </span>
                  {s.autoPausedAtHour && (
                    <span className="ml-2 inline-flex items-center gap-1 rounded bg-[#FFF5F2] px-1.5 py-0.5 text-[10px] font-bold text-[#E93416]">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" /> Auto-pausa 1h
                    </span>
                  )}
                  <span className="ml-2 text-[#425B69]">{s.note}</span>
                </div>
                <span className="text-[10px] text-[#526C7A]">
                  {new Date(s.startedAt).toLocaleString('es-DO')} →{' '}
                  {new Date(s.endedAt).toLocaleTimeString('es-DO')}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
