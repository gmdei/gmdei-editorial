'use client';

import React from 'react';
import Link from 'next/link';
import EditorialHero from '@/components/EditorialHero';
import BookJourneyScroll from '@/components/BookJourneyScroll';
import DynamicQuoter from '@/components/DynamicQuoter';
import { withBasePath } from '@/lib/audiobooks-config';

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#FFFFFF] text-[#193847]">
      {/* BARRA SUPERIOR EDITORIAL LIMPIA */}
      <header className="fixed inset-x-0 top-0 z-40 border-b border-[#DCE4E4] bg-white/95 backdrop-blur-md">
        <nav
          aria-label="Principal"
          className="mx-auto grid h-[68px] max-w-[1440px] grid-cols-3 items-center px-[var(--gutter)]"
        >
          <div className="flex items-center gap-4 sm:gap-5">
            <a href="#viaje-editorial" className="link-wipe type-label text-[#07517A]">
              11 Etapas
            </a>
            <a
              href="#cotizador"
              className="link-wipe type-label hidden md:inline-block text-[#07517A]"
            >
              Cotizador & Firma
            </a>
            <Link
              href="/aplicar-descuento"
              className="link-wipe type-label hidden sm:inline-block font-bold text-[#1E634B]"
            >
              Aplicar Descuento
            </Link>
            <Link
              href="/audiolibros"
              className="link-wipe type-label font-bold text-[#E93416]"
            >
              Audiolibros
            </Link>
          </div>

          <Link href="/" className="justify-self-center flex items-center gap-2.5">
            <img
              src={withBasePath('/assets/gmdei.png')}
              alt="gmDEI Editorial"
              className="h-10 w-auto object-contain"
            />
          </Link>

          <div className="flex items-center justify-end gap-2 sm:gap-2.5">
            <Link
              href="/aplicar-descuento"
              className="inline-flex items-center rounded-lg border border-[#28765A] bg-[#E8F2ED] px-2.5 py-2 text-[11px] font-bold text-[#1E634B] transition hover:bg-[#28765A] hover:text-white sm:px-3 sm:text-xs"
            >
              Descuento
            </Link>
            <Link
              href="/mi-proyecto"
              className="inline-flex items-center rounded-lg border border-[#07517A] bg-white px-2.5 py-2 text-[11px] font-bold text-[#07517A] transition hover:bg-[#07517A] hover:text-white sm:px-3.5 sm:text-xs"
            >
              Mi Proyecto
            </Link>
            <Link
              href="/admin"
              className="inline-flex items-center rounded-lg bg-[#E93416] px-2.5 py-2 text-[11px] font-bold text-white transition hover:bg-[#c82a10] sm:px-3.5 sm:text-xs"
            >
              Admin
            </Link>
          </div>
        </nav>
      </header>

      <main className="flex-1">
        {/* 1. NUEVO HERO PRINCIPAL EN PANTALLA DIVIDIDA */}
        <EditorialHero />

        {/* 2. SCROLL INMERSIVO "MODO AGENTE" Y RECORRIDO DE LAS 11 ETAPAS */}
        <BookJourneyScroll />

        {/* 3. COTIZADOR DINÁMICO, ETAPAS 1-3, INSPECTOR .DOCX/.PDF, FIRMA Y PAGO 50 % */}
        <DynamicQuoter />
      </main>

      {/* FOOTER EDITORIAL LIMPIO */}
      <footer className="overflow-hidden border-t border-[#DCE4E4] bg-[#F7F4EE] px-[var(--gutter)] pt-14 pb-8 text-[#193847]">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-start justify-between gap-10">
          <div>
            <p className="font-editorial text-2xl font-bold text-[#07517A]">gmDEI Editorial</p>
            <p className="mt-2 max-w-[38ch] text-sm text-[#526C7A]">
              Del manuscrito al libro listo para imprenta y lectura digital. Diagnóstico en
              segundos, 11 etapas auditables, pruebas físicas e ISBN.
            </p>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href="/aplicar-descuento"
              className="rounded-xl border border-[#28765A] bg-[#E8F2ED] px-4 py-2.5 text-xs font-bold text-[#1E634B] transition hover:bg-[#28765A] hover:text-white"
            >
              Aplicar Descuento a Cotización
            </Link>
            <Link
              href="/audiolibros"
              className="rounded-xl border border-[#E93416] bg-[#FFF5F2] px-4 py-2.5 text-xs font-bold text-[#E93416] transition hover:bg-[#E93416] hover:text-white"
            >
              Audiolibros
            </Link>
            <Link
              href="/mi-proyecto"
              className="rounded-xl border border-[#07517A] bg-white px-4 py-2.5 text-xs font-bold text-[#07517A] transition hover:bg-[#07517A] hover:text-white"
            >
              Portal del Cliente (/mi-proyecto)
            </Link>
            <Link
              href="/admin"
              className="rounded-xl bg-[#07517A] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#07517A]/90"
            >
              Panel Administrativo (/admin)
            </Link>
          </div>
        </div>

        <p
          aria-hidden="true"
          className="type-poster mt-12 text-center text-[9.5vw] leading-[0.84] whitespace-nowrap select-none text-[#07517A]/15"
        >
          gmDEI Editorial
        </p>
      </footer>
    </div>
  );
}
