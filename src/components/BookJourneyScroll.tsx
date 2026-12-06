'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { EDITORIAL_STAGES_11, EditorialStageDefinition } from '@/lib/editorial-data';
import { withBasePath } from '@/lib/audiobooks-config';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  MessageSquareHeart,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';

/**
 * Reproductor de transición sobre fondo blanco puro (#FFFFFF) usando `mix-blend-multiply`
 * para integrarse con la estética limpia de la plataforma.
 * Incluye botón de Pausa/Reproducir accesible (WCAG 2.2.2).
 */
function StageVisualBlendPlayer({
  stage,
  isPaused,
  onTogglePause,
}: {
  stage: EditorialStageDefinition;
  isPaused: boolean;
  onTogglePause: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = 0;
    if (!isPaused) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [stage.id, stage.videoUrl, isPaused]);

  return (
    <div className="relative flex flex-col overflow-hidden rounded-3xl border border-[#DCE4E4] bg-[#FFFFFF] p-4 shadow-[0_20px_50px_rgba(7,81,122,0.08)] sm:p-6">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F0F6FA] px-3 py-1 font-mono text-[11px] font-bold text-[#07517A]">
          <Sparkles className="h-3.5 w-3.5 text-[#E93416]" aria-hidden="true" />
          {stage.videoBadge}
        </span>

        <button
          type="button"
          onClick={onTogglePause}
          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#DCE4E4] bg-white px-2.5 py-1 text-[11px] font-bold text-[#07517A] transition hover:border-[#07517A] hover:bg-[#F0F6FA]"
        >
          {isPaused ? (
            <>
              <Play className="h-3 w-3" aria-hidden="true" /> Reproducir
            </>
          ) : (
            <>
              <Pause className="h-3 w-3" aria-hidden="true" /> Pausar
            </>
          )}
        </button>
      </div>

      {/* Superficie blanco puro (#FFFFFF) + mix-blend-multiply para fundir el video/imagen */}
      <div className="relative aspect-[16/11] w-full overflow-hidden rounded-2xl bg-[#FFFFFF]">
        <video
          ref={videoRef}
          key={`${stage.id}-${stage.videoUrl}`}
          src={withBasePath(stage.videoUrl)}
          muted
          loop
          playsInline
          autoPlay={!isPaused}
          className="h-full w-full bg-[#FFFFFF] object-cover mix-blend-multiply"
        />
      </div>

      {/* Pie discreto con entregable y sellos protectores */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F5F9] pt-3">
        <span className="text-xs font-semibold text-[#425B69]">
          <strong className="text-[#07517A]">Entregable:</strong> {stage.deliverable}
        </span>

        {stage.requiresCoverApproved && (
          <span className="rounded-full bg-[#E8F2ED] px-2.5 py-1 text-[11px] font-bold text-[#1E634B]">
            🔒 Protegida hasta aprobar portada
          </span>
        )}
        {stage.requires20WordsUppercase && (
          <span className="rounded-full bg-[#FFF5F2] px-2.5 py-1 text-[11px] font-bold text-[#C82A10]">
            ✍️ Declaración 20 palabras MAYÚSCULAS + ISBN
          </span>
        )}
      </div>
    </div>
  );
}

export default function BookJourneyScroll() {
  const sectionRef = useRef<HTMLElement | null>(null);
  const pinContainerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<ScrollTrigger | null>(null);

  const [activeStage, setActiveStage] = useState<number>(1);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [selectedReplies, setSelectedReplies] = useState<Record<number, number>>({});

  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      setIsPaused(true);
    }

    if (!sectionRef.current || !pinContainerRef.current) return;

    const mm = gsap.matchMedia();

    // En escritorio (>= 1024px): pin inmersivo 100vh con snap suave por etapa
    mm.add('(min-width: 1024px)', () => {
      const st = ScrollTrigger.create({
        trigger: pinContainerRef.current,
        start: 'top top',
        end: () => `+=${(EDITORIAL_STAGES_11.length - 1) * 420}`,
        pin: true,
        scrub: 0.25,
        snap: prefersReducedMotion
          ? undefined
          : {
              snapTo: 1 / (EDITORIAL_STAGES_11.length - 1),
              duration: { min: 0.18, max: 0.42 },
              delay: 0.08,
              ease: 'power1.inOut',
            },
        onUpdate: (self) => {
          const idx = Math.min(
            EDITORIAL_STAGES_11.length,
            Math.max(1, Math.round(self.progress * (EDITORIAL_STAGES_11.length - 1)) + 1)
          );
          setActiveStage(idx);
        },
      });
      triggerRef.current = st;
      return () => {
        st.kill();
        triggerRef.current = null;
      };
    });

    return () => {
      mm.revert();
    };
  }, []);

  const currentStage =
    EDITORIAL_STAGES_11.find((s) => s.id === activeStage) || EDITORIAL_STAGES_11[0];
  const progressPercent = (activeStage / EDITORIAL_STAGES_11.length) * 100;
  const chosenReplyIndex = selectedReplies[activeStage];
  const chosenReplyObj =
    typeof chosenReplyIndex === 'number' ? currentStage.agentReplies[chosenReplyIndex] : null;

  const navigateToStage = (stageNum: number) => {
    const clamped = Math.min(EDITORIAL_STAGES_11.length, Math.max(1, stageNum));
    setActiveStage(clamped);

    // En escritorio, sincronizamos suavemente la posición del ScrollTrigger para no perder el hilo del pin
    const st = triggerRef.current;
    if (st && window.innerWidth >= 1024) {
      const targetProgress = (clamped - 1) / (EDITORIAL_STAGES_11.length - 1);
      const targetScroll = st.start + (st.end - st.start) * targetProgress;
      window.scrollTo({ top: targetScroll, behavior: 'smooth' });
    }
  };

  return (
    <section
      ref={sectionRef}
      id="viaje-editorial"
      aria-labelledby="agent-journey-title"
      className="relative z-10 border-b border-[#DCE4E4] bg-[#FFFFFF]"
    >
      {/* Escenario inmersivo 100vh en escritorio; transición natural ligera en móvil */}
      <div
        ref={pinContainerRef}
        className="relative flex min-h-[100svh] w-full flex-col justify-center bg-[#FFFFFF] pt-[80px] pb-10 lg:h-[100vh]"
      >
        <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-5 px-[var(--gutter)]">
          {/* BARRA SUPERIOR DISCRETA: Progreso + Botón fijo "Saltar al cotizador" */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EEF2F6] pb-3.5">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#07517A] px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white">
                <MessageSquareHeart className="h-3.5 w-3.5 text-[#FFC0AE]" aria-hidden="true" />
                Modo Agente Editorial
              </span>
              <div className="flex items-center gap-2.5" aria-live="polite">
                <span className="font-mono text-xs font-bold tabular-nums text-[#07517A]">
                  Etapa {String(activeStage).padStart(2, '0')} / 11
                </span>
                <div
                  className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-[#E2E8F0] sm:block"
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full bg-[#E93416] transition-all duration-300"
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>
            </div>

            <a
              href="#cotizador"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#E93416]/35 bg-[#FFF5F2] px-4 py-1.5 text-xs font-bold text-[#E93416] transition hover:bg-[#E93416] hover:text-white"
            >
              Saltar al cotizador
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>

          {/* CONTENIDO CENTRAL EN 2 COLUMNAS: Agente cercano (izquierda) + Video blend blanco (derecha) */}
          <div className="grid grid-cols-1 items-center gap-7 lg:grid-cols-12 lg:gap-10">
            {/* COLUMNA IZQUIERDA (7 cols): Conversación didáctica y amable del Agente */}
            <div className="space-y-4 lg:col-span-7">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#E93416]">
                    {currentStage.code}
                  </span>
                  <span className="rounded-full bg-[#F7F4EE] px-2.5 py-0.5 text-[11px] font-bold text-[#07517A]">
                    {currentStage.owner === 'cliente'
                      ? 'Participación del Autor'
                      : currentStage.owner === 'gmdei'
                      ? 'Taller Editorial gmDEI'
                      : 'Trabajo en Equipo (Autor + gmDEI)'}
                  </span>
                  <span className="rounded-full bg-[#E8F2ED] px-2.5 py-0.5 text-[11px] font-bold text-[#1E634B]">
                    {currentStage.usesDigitacionJpgPool
                      ? 'Hasta 6 rondas en Digitación/JPG'
                      : `Hasta ${currentStage.maxRoundsDefault} rondas`}
                  </span>
                </div>

                <h2
                  id="agent-journey-title"
                  className="font-editorial mt-2 text-2xl font-bold leading-tight text-[#07517A] sm:text-3xl lg:text-[2.15rem]"
                >
                  {currentStage.title}
                </h2>

                <p className="mt-2.5 text-sm leading-relaxed text-[#334155] sm:text-base">
                  {currentStage.description}
                </p>
              </div>

              {/* Regla protectora enfocada con tono amable */}
              <div className="rounded-2xl border border-[#28765A]/25 bg-[#F4FAF7] p-4">
                <div className="flex items-start gap-2.5">
                  <ShieldCheck
                    className="mt-0.5 h-5 w-5 shrink-0 text-[#28765A]"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#1E634B]">
                      Cómo te protege esta regla editorial
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-[#193847] sm:text-sm">
                      {currentStage.protectiveRule}
                    </p>
                  </div>
                </div>
              </div>

              {/* Bloque interactivo del Agente: pregunta breve + botones de respuesta rápida */}
              <div className="rounded-2xl border border-[#DCE4E4] bg-[#F8FAFC] p-4 sm:p-5">
                <p className="text-xs font-bold text-[#07517A] sm:text-sm">
                  💬 Tu agente gmDEI te pregunta: &ldquo;{currentStage.agentQuestion}&rdquo;
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  {currentStage.agentReplies.map((reply, idx) => {
                    const isPicked = chosenReplyIndex === idx;
                    return (
                      <button
                        key={reply.label}
                        type="button"
                        onClick={() =>
                          setSelectedReplies((prev) => ({ ...prev, [activeStage]: idx }))
                        }
                        className={`min-h-[40px] rounded-xl border px-3.5 py-2 text-left text-xs font-bold transition ${
                          isPicked
                            ? 'border-[#07517A] bg-[#07517A] text-white shadow-xs'
                            : 'border-[#CBD5E1] bg-white text-[#07517A] hover:border-[#E93416] hover:text-[#E93416]'
                        }`}
                      >
                        {reply.label}
                      </button>
                    );
                  })}
                </div>

                {chosenReplyObj && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-[#07517A]/20 bg-white p-3.5 text-xs leading-relaxed text-[#193847] shadow-2xs sm:text-sm"
                  >
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#28765A]"
                      aria-hidden="true"
                    />
                    <div className="flex-1">
                      <p>{chosenReplyObj.response}</p>
                      {activeStage < 11 ? (
                        <button
                          type="button"
                          onClick={() => navigateToStage(activeStage + 1)}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#E93416] hover:underline"
                        >
                          Avanzar a la Etapa {String(activeStage + 1).padStart(2, '0')} →
                        </button>
                      ) : (
                        <a
                          href="#cotizador"
                          className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[#E93416] hover:underline"
                        >
                          Ir ahora al cotizador automático ↓
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Controles de navegación rápida de etapas (útil en móvil y escritorio) */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigateToStage(activeStage - 1)}
                    disabled={activeStage === 1}
                    aria-label="Etapa anterior"
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#DCE4E4] bg-white px-3.5 py-2 text-xs font-bold text-[#07517A] transition hover:border-[#07517A] disabled:opacity-35"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Anterior
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateToStage(activeStage + 1)}
                    disabled={activeStage === 11}
                    aria-label="Siguiente etapa"
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#07517A] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#07517A]/90 disabled:opacity-35"
                  >
                    Siguiente <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {/* Indicadores discretos 01..11 */}
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Selector de etapas">
                  {EDITORIAL_STAGES_11.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => navigateToStage(st.id)}
                      aria-label={`Ir a etapa ${st.id}: ${st.title}`}
                      aria-current={st.id === activeStage ? 'step' : undefined}
                      className={`h-7 w-7 rounded-lg font-mono text-[11px] font-bold transition ${
                        st.id === activeStage
                          ? 'bg-[#E93416] text-white shadow-xs'
                          : st.id < activeStage
                          ? 'bg-[#E8F2ED] text-[#1E634B] hover:bg-[#07517A] hover:text-white'
                          : 'bg-[#F1F5F9] text-[#526C7A] hover:bg-[#07517A] hover:text-white'
                      }`}
                    >
                      {String(st.id).padStart(2, '0')}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* COLUMNA DERECHA (5 cols): Visual de transición en blanco puro (#FFFFFF) con mix-blend-multiply */}
            <div className="lg:col-span-5">
              <StageVisualBlendPlayer
                stage={currentStage}
                isPaused={isPaused}
                onTogglePause={() => setIsPaused((p) => !p)}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
