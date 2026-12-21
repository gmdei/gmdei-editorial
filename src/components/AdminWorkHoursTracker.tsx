'use client';

import React, { useEffect, useRef, useState } from 'react';
import { EditorialProject, WorkHourSession } from '@/lib/editorial-data';
import {
  Activity,
  AlertTriangle,
  Bell,
  BellRing,
  Clock,
  Laptop,
  Pause,
  Play,
  ShieldAlert,
  Square,
  Timer,
  Wifi,
  WifiOff,
} from 'lucide-react';

const ONE_HOUR_SECONDS = 3600;
const IDLE_CUTOFF_SECONDS = 60; // 1 minuto sin teclado ni mouse -> desactiva y exige confirmación manual
const LOCAL_AGENT_URL = 'http://127.0.0.1:47891/status';
const ACTIVE_TIMER_STORAGE_KEY = 'gmdei_admin_active_work_timer_v2';

interface StoredActiveTimer {
  projectId: string;
  armed: boolean;
  autoTrackAdobeOffice: boolean;
}

interface DesktopAgentStatus {
  ok: boolean;
  activeExe: string;
  activeApp: string | null;
  windowTitle: string;
  isMinimized: boolean;
  isTargetAppFocused: boolean;
  idleSeconds: number;
  isIdleOver60s: boolean;
  trackedActiveSeconds?: number;
  lastDetectedApp?: string | null;
  idleCrossed60sSeq?: number;
}

type TrackerState =
  | 'stopped' // Apagado manualmente
  | 'running' // Contando activamente
  | 'paused_minimized' // Pausado temporalmente (ventana minimizada o fuera de Adobe/Office) -> se reactiva solo al volver
  | 'locked_idle_60s' // Desactivado por 1 minuto sin teclado ni mouse -> SOLO continúa si el admin lo indica
  | 'locked_hourly_alert'; // Detenido automáticamente al cumplir 1 hora -> SOLO continúa si el admin lo indica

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

function playAlertChime(urgent = false) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = urgent ? [659.25, 523.25, 659.25] : [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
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
    // Fallback silencioso
  }
}

function sendBrowserNotification(title: string, body: string) {
  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      new Notification(title, { body });
    } catch {
      // Fallback visual en pantalla
    }
  }
}

interface AdminWorkHoursTrackerProps {
  project: EditorialProject;
  onUpdateBudgetedHours: (hours: number) => Promise<void>;
  onRecordWorkSession: (session: WorkHourSession) => Promise<void>;
}

/**
 * Control Inteligente de Horas de Trabajo para /admin:
 * 1) Trackea automáticamente cuando Adobe (InDesign, Photoshop, Illustrator, Acrobat...)
 *    o Microsoft Office (Word, Excel, PowerPoint...) están activos mediante el agente local Windows.
 * 2) Se pausa al minimizar o cambiar de app y se reactiva automáticamente al volver al trabajo.
 * 3) Se desactiva tras 1 minuto (60s) sin usar teclado ni mouse, y SOLO continúa cuando el
 *    administrador hace clic explícitamente en "Confirmar y Continuar".
 * 4) Se detiene cada 1 hora (60 min) enviando notificación y campanada sobre la cuenta regresiva.
 */
export default function AdminWorkHoursTracker({
  project,
  onUpdateBudgetedHours,
  onRecordWorkSession,
}: AdminWorkHoursTrackerProps) {
  const [trackerState, setTrackerState] = useState<TrackerState>('stopped');
  const [autoTrackAdobeOffice, setAutoTrackAdobeOffice] = useState<boolean>(true);
  const [includeGeminiChrome, setIncludeGeminiChrome] = useState<boolean>(true);
  const [agentConnected, setAgentConnected] = useState<boolean>(false);
  const [agentStatus, setAgentStatus] = useState<DesktopAgentStatus | null>(null);

  const [sessionElapsedSec, setSessionElapsedSec] = useState<number>(0);
  const [sessionStartedAtIso, setSessionStartedAtIso] = useState<string>('');
  const [sessionNote, setSessionNote] = useState<string>('');
  const [alertBanner, setAlertBanner] = useState<{
    type: 'hourly' | 'idle';
    message: string;
  } | null>(null);
  const [notifPermission, setNotifPermission] = useState<string>('default');

  // Refs para precisión sin cierres obsoletos dentro del intervalo de 1 segundo
  const trackerStateRef = useRef<TrackerState>('stopped');
  const elapsedRef = useRef<number>(0);
  const sessionStartRef = useRef<string>('');
  const lastBrowserActivityMsRef = useRef<number>(0);
  const lastAppLabelRef = useRef<string>('');
  const savingLockRef = useRef<boolean>(false);
  const lastTrackedCounterRef = useRef<number | null>(null);
  const lastIdleSeqRef = useRef<number | null>(null);

  trackerStateRef.current = trackerState;
  elapsedRef.current = sessionElapsedSec;
  sessionStartRef.current = sessionStartedAtIso;

  // Reiniciar estado visual al cambiar de proyecto
  useEffect(() => {
    setTrackerState('stopped');
    setSessionElapsedSec(0);
    setSessionStartedAtIso('');
    setAlertBanner(null);
    lastBrowserActivityMsRef.current = Date.now();
    lastTrackedCounterRef.current = null;
    lastIdleSeqRef.current = null;
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPermission(Notification.permission);
    }
  }, [project.id]);

  // Al cambiar la preferencia de Gemini, reanclar el contador del agente para evitar saltos
  useEffect(() => {
    lastTrackedCounterRef.current = null;
  }, [includeGeminiChrome]);

  // Escuchar teclado/mouse en el navegador (respaldo cuando el agente local no está activo)
  useEffect(() => {
    lastBrowserActivityMsRef.current = Date.now();
    const markActive = () => {
      lastBrowserActivityMsRef.current = Date.now();
    };
    window.addEventListener('mousemove', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });
    window.addEventListener('mousedown', markActive, { passive: true });
    window.addEventListener('touchstart', markActive, { passive: true });
    return () => {
      window.removeEventListener('mousemove', markActive);
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('mousedown', markActive);
      window.removeEventListener('touchstart', markActive);
    };
  }, []);

  const requestNotificationPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const res = await Notification.requestPermission();
      setNotifPermission(res);
    } catch {
      // Ignorar
    }
  };

  const commitSessionIfAny = async (
    reason: 'manual' | 'hourly' | 'idle',
    durationOverrideSec?: number
  ) => {
    if (savingLockRef.current) return;
    const secToSave = durationOverrideSec ?? elapsedRef.current;
    if (secToSave < 2) {
      setSessionElapsedSec(0);
      setSessionStartedAtIso('');
      return;
    }

    savingLockRef.current = true;
    try {
      const nowIso = new Date().toISOString();
      const started = sessionStartRef.current || new Date(Date.now() - secToSave * 1000).toISOString();
      const appTag = lastAppLabelRef.current ? ` [${lastAppLabelRef.current}]` : '';
      const defaultNote =
        reason === 'hourly'
          ? `Bloque de 1 hora completado (auto-pausa horaria)${appTag}`
          : reason === 'idle'
          ? `Sesión detenida automáticamente tras 1 min de inactividad${appTag}`
          : `Sesión registrada manualmente${appTag}`;

      const newSession: WorkHourSession = {
        id: `ws-${Date.now()}`,
        startedAt: started,
        endedAt: nowIso,
        durationSeconds: secToSave,
        autoPausedAtHour: reason === 'hourly',
        note: sessionNote.trim() || defaultNote,
      };

      setSessionElapsedSec(0);
      setSessionStartedAtIso('');
      setSessionNote('');
      await onRecordWorkSession(newSession);
    } finally {
      savingLockRef.current = false;
    }
  };

  // Bucle maestro cada 1 segundo: consulta agente Windows (Adobe/Office + idle global) y aplica las 4 reglas
  useEffect(() => {
    let cancelled = false;

    const tick = async () => {
      // 1. Consultar agente local de Windows (127.0.0.1:47891/status) si está activo
      let desktop: DesktopAgentStatus | null = null;
      try {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 1500);
        const agentQueryUrl = `${LOCAL_AGENT_URL}?includeGemini=${includeGeminiChrome ? '1' : '0'}`;
        const res = await fetch(agentQueryUrl, {
          cache: 'no-store',
          signal: controller.signal,
        });
        window.clearTimeout(timeout);
        if (res.ok) {
          desktop = (await res.json()) as DesktopAgentStatus;
        }
      } catch {
        desktop = null;
      }

      if (cancelled) return;

      const connected = Boolean(desktop && desktop.ok);
      setAgentConnected(connected);
      setAgentStatus(desktop);
      if (desktop?.activeApp) {
        lastAppLabelRef.current = desktop.activeApp;
      } else if (desktop?.lastDetectedApp) {
        lastAppLabelRef.current = desktop.lastDetectedApp;
      }

      const state = trackerStateRef.current;
      const agentCounter =
        connected && typeof desktop?.trackedActiveSeconds === 'number'
          ? desktop.trackedActiveSeconds
          : null;
      const agentIdleSeq =
        connected && typeof desktop?.idleCrossed60sSeq === 'number'
          ? desktop.idleCrossed60sSeq
          : null;

      // Si está bloqueado por inactividad (60s) o por pausa horaria (60 min),
      // NUNCA se reactiva solo: espera confirmación explícita del administrador.
      if (state === 'locked_idle_60s' || state === 'locked_hourly_alert') {
        if (agentCounter !== null) lastTrackedCounterRef.current = agentCounter;
        if (agentIdleSeq !== null) lastIdleSeqRef.current = agentIdleSeq;
        return;
      }

      // Determinar inactividad (global Windows si hay agente; del navegador como respaldo)
      const idleSec = connected
        ? desktop!.idleSeconds
        : Math.floor((Date.now() - lastBrowserActivityMsRef.current) / 1000);
      const idleSeqAdvanced =
        agentIdleSeq !== null &&
        lastIdleSeqRef.current !== null &&
        agentIdleSeq > lastIdleSeqRef.current;
      if (agentIdleSeq !== null) {
        lastIdleSeqRef.current = agentIdleSeq;
      }
      const isIdleOver60 = idleSec >= IDLE_CUTOFF_SECONDS || idleSeqAdvanced;

      // Determinar si el usuario está trabajando en una ventana activa (no minimizada)
      const isWindowMinimizedOrAway = connected
        ? !desktop!.isTargetAppFocused || desktop!.isMinimized
        : document.visibilityState === 'hidden';

      // A) MODO AUTO-TRACKING CON AGENTE WINDOWS (Adobe, Office y Gemini en Chrome)
      if (autoTrackAdobeOffice && connected) {
        if (state === 'stopped') {
          if (agentCounter !== null) lastTrackedCounterRef.current = agentCounter;
          if (desktop!.isTargetAppFocused && !isIdleOver60) {
            setSessionStartedAtIso(new Date().toISOString());
            setTrackerState('running');
          }
          return;
        }
      }

      // Si está apagado manualmente (y no se auto-activó), mantener ancla sincronizada y salir
      if (state === 'stopped') {
        if (agentCounter !== null) lastTrackedCounterRef.current = agentCounter;
        return;
      }

      // A.2) SUMAR SEGUNDOS VERIFICADOS POR EL AGENTE WINDOWS (inmune al throttling en 2do plano)
      let addedSeconds = 0;
      if (connected && agentCounter !== null) {
        if (
          lastTrackedCounterRef.current !== null &&
          agentCounter >= lastTrackedCounterRef.current
        ) {
          addedSeconds = Math.min(ONE_HOUR_SECONDS, agentCounter - lastTrackedCounterRef.current);
        }
        lastTrackedCounterRef.current = agentCounter;
      } else if (!isIdleOver60 && !isWindowMinimizedOrAway) {
        addedSeconds = 1;
      }

      if (addedSeconds > 0) {
        const nextElapsed = elapsedRef.current + addedSeconds;
        if (nextElapsed >= ONE_HOUR_SECONDS) {
          setTrackerState('locked_hourly_alert');
          const remainingAfter = Math.max(
            0,
            Math.round((project.budgetedHours || 16) * 3600) -
              ((project.workedSeconds || 0) + ONE_HOUR_SECONDS)
          );
          const msg = `⏰ Se completó 1 hora de trabajo en "${project.bookTitle}". El cronómetro se detuvo automáticamente. Cuenta regresiva restante: ${formatHMS(
            remainingAfter
          )} de ${project.budgetedHours}h presupuestadas.`;
          setAlertBanner({ type: 'hourly', message: msg });
          playAlertChime(false);
          sendBrowserNotification('gmDEI · 1 hora completada (Cuenta regresiva)', msg);
          await commitSessionIfAny('hourly', ONE_HOUR_SECONDS);
          return;
        } else {
          elapsedRef.current = nextElapsed;
          setSessionElapsedSec(nextElapsed);
        }
      }

      // B) REGLA DE INACTIVIDAD DE 1 MINUTO (60s sin teclado ni mouse)
      // Desactiva el contador, guarda lo trabajado y BLOQUEA hasta que el administrador confirme continuar
      if (isIdleOver60 && (state === 'running' || state === 'paused_minimized')) {
        setTrackerState('locked_idle_60s');
        const msg =
          '⏸ Contador desactivado por 1 minuto sin uso de teclado ni mouse. Por precisión de horas presupuestadas, solo continuará cuando presiones "Confirmar y Continuar".';
        setAlertBanner({ type: 'idle', message: msg });
        playAlertChime(true);
        sendBrowserNotification('gmDEI · Contador detenido por inactividad (1 min)', msg);
        await commitSessionIfAny('idle');
        return;
      }

      // C) REGLA DE VENTANA MINIMIZADA / CAMBIO DE APP
      // Se pausa al minimizar o salir de Adobe/Office/Gemini, y se reactiva automáticamente al volver
      if (isWindowMinimizedOrAway) {
        if (state === 'running') {
          setTrackerState('paused_minimized');
        }
        return;
      } else if (state === 'paused_minimized') {
        setTrackerState('running');
      }
    };

    const interval = window.setInterval(tick, 1000);
    tick();
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoTrackAdobeOffice, includeGeminiChrome, project.id, project.budgetedHours, project.workedSeconds, project.bookTitle]);

  const handleStartOrConfirmContinue = () => {
    setAlertBanner(null);
    lastBrowserActivityMsRef.current = Date.now();
    lastTrackedCounterRef.current =
      typeof agentStatus?.trackedActiveSeconds === 'number'
        ? agentStatus.trackedActiveSeconds
        : null;
    lastIdleSeqRef.current =
      typeof agentStatus?.idleCrossed60sSeq === 'number'
        ? agentStatus.idleCrossed60sSeq
        : null;
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'default'
    ) {
      requestNotificationPermission();
    }
    if (!sessionStartedAtIso) {
      setSessionStartedAtIso(new Date().toISOString());
    }
    setTrackerState('running');
    localStorage.setItem(
      ACTIVE_TIMER_STORAGE_KEY,
      JSON.stringify({
        projectId: project.id,
        armed: true,
        autoTrackAdobeOffice,
      } satisfies StoredActiveTimer)
    );
  };

  const handleManualStop = async () => {
    setTrackerState('stopped');
    setAlertBanner(null);
    localStorage.removeItem(ACTIVE_TIMER_STORAGE_KEY);
    await commitSessionIfAny('manual');
  };

  const budgetedSeconds = Math.max(3600, Math.round((project.budgetedHours || 16) * 3600));
  const totalWorkedSeconds = (project.workedSeconds || 0) + sessionElapsedSec;
  const remainingSeconds = budgetedSeconds - totalWorkedSeconds;
  const progressPct = Math.min(100, Math.round((totalWorkedSeconds / budgetedSeconds) * 100));
  const nextAutoStopRemaining = Math.max(0, ONE_HOUR_SECONDS - sessionElapsedSec);

  const isLockedAwaitingAdmin =
    trackerState === 'locked_idle_60s' || trackerState === 'locked_hourly_alert';

  return (
    <div className="rounded-2xl border-2 border-[#07517A]/25 bg-[#F8FAFC] p-5 space-y-4">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE4E4] pb-3.5">
        <div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-widest text-[#E93416]">
            <Timer className="h-3.5 w-3.5" aria-hidden="true" />
            SEGUIMIENTO AUTOMÁTICO ADOBE, OFFICE, PDF & GEMINI (CHROME) · INACTIVIDAD 1 MIN · ALERTA 1 HORA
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
            {notifPermission === 'granted' ? 'Avisos activos ✓' : 'Activar avisos'}
          </button>
        </div>
      </div>

      {/* BARRA DE ESTADO DEL AGENTE LOCAL WINDOWS (ADOBE & MICROSOFT OFFICE) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE4E4] bg-white p-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-bold ${
              agentConnected
                ? 'bg-[#E8F2ED] text-[#1E634B]'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {agentConnected ? (
              <>
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
                Agente Windows Conectado (Adobe, Office, PDF y Gemini)
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
                Modo Navegador (Ejecuta iniciar-tracker-adobe-office.bat para Adobe/Office/Gemini)
              </>
            )}
          </span>

          {agentConnected && agentStatus && (
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F0F6FA] px-2.5 py-1 font-mono text-[11px] font-bold text-[#07517A]">
              <Laptop className="h-3.5 w-3.5 text-[#E93416]" aria-hidden="true" />
              {agentStatus.isTargetAppFocused
                ? `Activo: ${agentStatus.activeApp}`
                : agentStatus.isMinimized
                ? 'Ventana minimizada (Pausado)'
                : agentStatus.lastDetectedApp
                ? `En pausa · Última app: ${agentStatus.lastDetectedApp}`
                : agentStatus.activeExe
                ? `Otra app: ${agentStatus.activeExe}`
                : 'Sin app Adobe/Office/Gemini en foco'}
              {' · '}Inactivo: {Math.floor(agentStatus.idleSeconds)}s / 60s
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3.5">
          <label className="flex cursor-pointer items-center gap-2 font-bold text-[#07517A]">
            <input
              type="checkbox"
              checked={autoTrackAdobeOffice}
              onChange={(e) => setAutoTrackAdobeOffice(e.target.checked)}
              className="h-4 w-4 accent-[#28765A]"
            />
            Auto-track Adobe y Office
          </label>
          <label className="flex cursor-pointer items-center gap-2 font-bold text-[#07517A]">
            <input
              type="checkbox"
              checked={includeGeminiChrome}
              onChange={(e) => setIncludeGeminiChrome(e.target.checked)}
              className="h-4 w-4 accent-[#E93416]"
            />
            Incluir Gemini / PDF (Chrome)
          </label>
        </div>
      </div>

      {!agentConnected && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-3.5 py-2.5 text-xs text-amber-950">
          <strong className="font-bold">Monitor local de Windows desconectado:</strong> sin{' '}
          <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold">
            iniciar-tracker-adobe-office.bat
          </code>{' '}
          abierto en tu PC, el contador se pausará al cambiar a <strong>Chrome (Gemini)</strong>,{' '}
          <strong>Adobe</strong> u <strong>Office</strong> porque el navegador no puede ver otras ventanas.
        </div>
      )}

      {/* ALERTA DE BLOQUEO (INACTIVIDAD 1 MIN O PARADA AUTOMÁTICA CADA 1 HORA) */}
      {alertBanner && (
        <div
          role="alert"
          className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 p-4 ${
            alertBanner.type === 'idle'
              ? 'border-amber-500 bg-amber-50 text-amber-950'
              : 'border-[#E93416] bg-[#FFF5F2] text-[#A23A1F]'
          }`}
        >
          <div className="flex items-start gap-2.5 text-xs font-bold sm:text-sm">
            {alertBanner.type === 'idle' ? (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
            ) : (
              <BellRing className="mt-0.5 h-5 w-5 shrink-0 text-[#E93416]" aria-hidden="true" />
            )}
            <span>{alertBanner.message}</span>
          </div>
          <button
            type="button"
            onClick={handleStartOrConfirmContinue}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#07517A] px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-[#07517A]/90"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            Confirmar y Continuar Trabajo →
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
            Bloque Actual (Auto-pausa 1h / Inact. 1m)
          </span>
          <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[#E93416]">
            {formatHMS(sessionElapsedSec)}
          </p>
          <span className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#526C7A]">
            <Clock className="h-3.5 w-3.5 text-[#07517A]" aria-hidden="true" />
            {trackerState === 'running'
              ? `Próximo aviso en ${formatHMS(nextAutoStopRemaining)}`
              : trackerState === 'paused_minimized'
              ? 'Pausado (ventana minimizada / fuera de Adobe-Office-Gemini)'
              : trackerState === 'locked_idle_60s'
              ? 'Bloqueado por 1 min inactivo (requiere tu clic)'
              : trackerState === 'locked_hourly_alert'
              ? '1 hora cumplida (requiere tu clic)'
              : 'Detenido'}
          </span>
        </div>
      </div>

      {/* CONTROLES PRINCIPALES */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={sessionNote}
          onChange={(e) => setSessionNote(e.target.value)}
          placeholder="Nota opcional de sesión (ej. Maquetación en InDesign págs. 1–60)..."
          className="min-w-[220px] flex-1 rounded-xl border border-[#767676] bg-white px-3.5 py-2.5 text-xs"
        />

        {trackerState === 'stopped' || isLockedAwaitingAdmin ? (
          <button
            type="button"
            onClick={handleStartOrConfirmContinue}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#28765A] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#1e634b]"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            {isLockedAwaitingAdmin
              ? 'Confirmar y Continuar Trabajo'
              : 'Iniciar Trabajo (Cuenta Regresiva)'}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleManualStop}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#E93416] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#c82a10]"
          >
            <Square className="h-4 w-4" aria-hidden="true" /> Parar y Guardar Horas
          </button>
        )}

        {trackerState === 'running' && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F2ED] px-3 py-1.5 text-[11px] font-bold text-[#1E634B]">
            <Activity className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
            Contando activamente
          </span>
        )}

        {trackerState === 'paused_minimized' && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1.5 text-[11px] font-bold text-amber-900">
            <Pause className="h-3.5 w-3.5" aria-hidden="true" />
            Pausado (vuelve a Adobe / Office / Gemini para reactivar)
          </span>
        )}
      </div>

      {/* Historial de sesiones */}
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
