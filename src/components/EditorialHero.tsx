'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import gsap from 'gsap';
import {
  ArrowRight,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  Lock,
  ShieldCheck,
  Sparkles,
  Table2,
  Tag,
} from 'lucide-react';

export default function EditorialHero() {
  const heroRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion || !heroRef.current) return;

    const ctx = gsap.context(() => {
      // Secuencia rápida < 0.8s total: entrada de archivo -> barra de progreso -> despliegue de doble página + 3 etiquetas
      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

      tl.from('.hero-copy-stagger', {
        y: 16,
        opacity: 0,
        duration: 0.42,
        stagger: 0.06,
      })
        .from(
          '.hero-file-chip',
          {
            y: -14,
            opacity: 0,
            scale: 0.96,
            duration: 0.28,
          },
          0.08
        )
        .fromTo(
          '.hero-progress-fill',
          { scaleX: 0 },
          { scaleX: 1, duration: 0.38, ease: 'power2.inOut', transformOrigin: 'left center' },
          0.16
        )
        .from(
          '.hero-spread-card',
          {
            y: 18,
            opacity: 0,
            scale: 0.97,
            duration: 0.38,
          },
          0.34
        )
        .from(
          '.hero-float-badge',
          {
            y: 10,
            opacity: 0,
            scale: 0.94,
            duration: 0.28,
            stagger: 0.06,
          },
          0.46
        );
    }, heroRef);

    return () => ctx.revert();
  }, []);

  return (
    <section
      ref={heroRef}
      aria-labelledby="hero-title"
      className="relative overflow-hidden border-b border-[#DCE4E4] bg-[#FFFFFF] pt-[84px] pb-16 lg:pt-[104px] lg:pb-24"
    >
      {/* Acento sutil arquitectónico de fondo sin ruido visual */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 hidden w-[44%] bg-gradient-to-l from-[#F7F4EE]/80 to-transparent lg:block"
      />

      <div className="relative mx-auto grid max-w-[1360px] grid-cols-1 items-center gap-12 px-[var(--gutter)] lg:grid-cols-12 lg:gap-10">
        {/* COLUMNA IZQUIERDA (6 cols): Mensaje editorial profesional + CTAs + Micro-barra */}
        <div className="lg:col-span-6 space-y-6">
          <div className="hero-copy-stagger inline-flex items-center gap-2 rounded-full border border-[#07517A]/20 bg-[#F0F6FA] px-4 py-1.5 text-xs font-bold tracking-wide text-[#07517A]">
            <Sparkles className="h-3.5 w-3.5 text-[#E93416]" aria-hidden="true" />
            <span>Diagramación editorial · Diagnóstico en segundos</span>
          </div>

          <h1
            id="hero-title"
            className="hero-copy-stagger font-editorial text-4xl font-bold leading-[1.08] tracking-tight text-[#07517A] sm:text-5xl xl:text-[3.35rem]"
          >
            Tu libro, listo para imprenta y lectura digital, sin esperas ni procesos confusos.
          </h1>

          <p className="hero-copy-stagger max-w-[54ch] text-base leading-relaxed text-[#425B69] sm:text-lg">
            Sube tu manuscrito, recibe una cotización exacta al instante y sigue cada etapa de tu
            diagramación desde un portal privado.
          </p>

          <div className="hero-copy-stagger flex flex-wrap items-center gap-3.5 pt-2">
            <a
              href="#cotizador"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#E93416] px-6 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-[#c82a10]"
            >
              Cotizar mi manuscrito ahora
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>

            <Link
              href="/mi-proyecto"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#07517A] bg-white px-6 py-3.5 text-sm font-bold text-[#07517A] transition hover:bg-[#07517A] hover:text-white"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              Entrar a mi portal
            </Link>

            <Link
              href="/aplicar-descuento"
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#28765A] bg-[#E8F2ED] px-5 py-3.5 text-sm font-bold text-[#1E634B] transition hover:bg-[#28765A] hover:text-white"
            >
              <Tag className="h-4 w-4" aria-hidden="true" />
              Aplicar descuento a cotización emitida
            </Link>
          </div>

          {/* Micro-barra de respaldo */}
          <div className="hero-copy-stagger flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#DCE4E4] pt-5 text-xs font-semibold text-[#526C7A]">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#28765A]" aria-hidden="true" />
              Análisis automático de archivo
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#28765A]" aria-hidden="true" />
              Cotización PDF con firma
            </span>
            <span aria-hidden="true" className="text-[#CBD5E1]">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#28765A]" aria-hidden="true" />
              Seguimiento por etapas
            </span>
          </div>
        </div>

        {/* COLUMNA DERECHA (6 cols): Tarjeta flotante animada (< 0.8s) simulando Manuscrito.docx -> Doble página */}
        <div className="lg:col-span-6">
          <div className="relative mx-auto max-w-[560px]">
            {/* Tarjeta principal flotante */}
            <div className="rounded-3xl border border-[#DCE4E4] bg-white p-5 shadow-[0_24px_60px_rgba(7,81,122,0.12)] sm:p-7">
              {/* 1. Entrada del archivo Manuscrito.docx + barra de progreso rápida */}
              <div className="hero-file-chip rounded-2xl border border-[#DCE4E4] bg-[#F7F4EE]/70 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#07517A] text-white shadow-xs">
                      <FileText className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-[#07517A]">Manuscrito.docx</p>
                      <p className="text-[11px] font-medium text-[#526C7A]">
                        164 páginas · 6 imágenes · 4 tablas · Formato 15 × 21 cm
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-[#E8F2ED] px-2.5 py-1 text-[11px] font-bold text-[#1E634B]">
                    Listo · 0.6s
                  </span>
                </div>

                {/* Barra de progreso rápida */}
                <div
                  className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#DCE4E4]"
                  aria-hidden="true"
                >
                  <div className="hero-progress-fill h-full w-full rounded-full bg-gradient-to-r from-[#07517A] via-[#28765A] to-[#E93416]" />
                </div>
              </div>

              {/* 2. Despliegue de doble página diagramada limpia */}
              <div className="hero-spread-card mt-5 rounded-2xl border border-[#DCE4E4] bg-[#FBF9F5] p-4 shadow-inner sm:p-5">
                <div className="mb-3 flex items-center justify-between text-[10px] font-bold uppercase tracking-widest text-[#526C7A]">
                  <span>Vista previa · Doble página diagramada gmDEI</span>
                  <span className="font-mono text-[#07517A]">CAJA 15 × 21 CM</span>
                </div>

                {/* Libro abierto en 2 columnas */}
                <div className="grid grid-cols-2 divide-x divide-[#DCE4E4] overflow-hidden rounded-xl border border-[#DCE4E4] bg-white shadow-sm">
                  {/* Página Izquierda */}
                  <div className="flex flex-col justify-between p-4 sm:p-5">
                    <div>
                      <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-[#94A3B8]">
                        Capítulo I
                      </p>
                      <h2 className="font-editorial mt-1.5 text-base font-bold leading-snug text-[#07517A] sm:text-lg">
                        La arquitectura de un libro memorable
                      </h2>
                      <div className="mt-2 h-0.5 w-8 bg-[#E93416]" />
                      <p className="font-editorial mt-3 text-[10px] leading-relaxed text-[#334155] sm:text-[11px]">
                        <span className="float-left mr-1.5 font-editorial text-2xl font-bold leading-none text-[#07517A]">
                          C
                        </span>
                        ada página equilibra márgenes, interlineado y jerarquía tipográfica para
                        ofrecer una lectura serena tanto en papel impreso como en pantalla digital.
                      </p>
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2 font-mono text-[9px] text-slate-400">
                      <span>14</span>
                      <span>gmDEI</span>
                    </div>
                  </div>

                  {/* Página Derecha: Tabla + Imagen editorial maquetadas */}
                  <div className="flex flex-col justify-between p-4 sm:p-5">
                    <div className="space-y-3">
                      <p className="text-[9px] font-semibold uppercase tracking-[0.18em] text-[#94A3B8] text-right">
                        Maquetación limpia
                      </p>

                      {/* Mini caja de imagen editorial */}
                      <div className="flex items-center gap-2 rounded-lg border border-[#DCE4E4] bg-[#F0F6FA]/70 p-2">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-[#07517A]/10 text-[#07517A]">
                          <ImageIcon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[9px] font-bold text-[#07517A]">
                            Fig. 1.2 · Retoque 300 DPI
                          </p>
                          <p className="text-[8px] text-[#526C7A]">Perfil CMYK imprenta</p>
                        </div>
                      </div>

                      {/* Mini tabla diagramada */}
                      <div className="rounded-lg border border-[#DCE4E4] p-2">
                        <div className="mb-1.5 flex items-center gap-1 text-[9px] font-bold text-[#07517A]">
                          <Table2 className="h-3 w-3 text-[#E93416]" aria-hidden="true" />
                          <span>Tabla 1 · Cronología</span>
                        </div>
                        <div className="space-y-1 text-[8px] text-[#475569]">
                          <div className="flex justify-between border-b border-slate-100 pb-0.5 font-semibold text-[#07517A]">
                            <span>Etapa</span>
                            <span>Estado</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Jerarquía</span>
                            <span className="font-bold text-[#28765A]">Aprobada</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Pliegos</span>
                            <span className="font-bold text-[#07517A]">Listos</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-2 font-mono text-[9px] text-slate-400">
                      <span>EDICIÓN OFICIAL</span>
                      <span>15</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Las 3 etiquetas requeridas */}
              <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="hero-float-badge flex items-center gap-2 rounded-xl border border-[#07517A]/20 bg-[#F0F6FA] px-3 py-2.5 text-xs font-bold text-[#07517A]">
                  <Table2 className="h-4 w-4 shrink-0 text-[#E93416]" aria-hidden="true" />
                  <span>Tablas e imágenes detectadas</span>
                </div>
                <div className="hero-float-badge flex items-center gap-2 rounded-xl border border-[#28765A]/25 bg-[#E8F2ED] px-3 py-2.5 text-xs font-bold text-[#1E634B]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[#28765A]" aria-hidden="true" />
                  <span>Tarifa transparente</span>
                </div>
                <div className="hero-float-badge flex items-center gap-2 rounded-xl border border-[#E93416]/25 bg-[#FFF5F2] px-3 py-2.5 text-xs font-bold text-[#A23A1F]">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-[#E93416]" aria-hidden="true" />
                  <span>Portal privado al instante</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
