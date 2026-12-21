'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  DEFAULT_PRICING_SETTINGS,
  EditorialProject,
  PricingSettings,
  formatMoney,
} from '@/lib/editorial-data';
import {
  fetchPricingSettings,
  lookupEmittedQuoteForDiscount,
  persistDiscountOnEmittedQuote,
} from '@/lib/supabase';
import {
  DiscountValidationResult,
  markDiscountCodeUsed,
  validateDiscountCode,
} from '@/lib/discount-codes';
import { generateContractPdfBytes } from '@/lib/pdf-contract';
import { withBasePath } from '@/lib/audiobooks-config';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Search,
  Sparkles,
  Tag,
} from 'lucide-react';

export default function AplicarDescuentoCotizacionPage() {
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING_SETTINGS);
  const [quoteCodeInput, setQuoteCodeInput] = useState<string>('');
  const [quote, setQuote] = useState<EditorialProject | null>(null);
  const [isSearchingQuote, setIsSearchingQuote] = useState<boolean>(false);
  const [quoteError, setQuoteError] = useState<string>('');

  const [promoCodeInput, setPromoCodeInput] = useState<string>('');
  const [validatedDiscount, setValidatedDiscount] = useState<DiscountValidationResult | null>(null);
  const [isValidatingCode, setIsValidatingCode] = useState<boolean>(false);
  const [promoError, setPromoError] = useState<string>('');

  const [isApplying, setIsApplying] = useState<boolean>(false);
  const [appliedSuccess, setAppliedSuccess] = useState<boolean>(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState<boolean>(false);

  useEffect(() => {
    fetchPricingSettings().then(async (loadedPricing) => {
      setPricing(loadedPricing);
      if (typeof window === 'undefined') return;
      const params = new URLSearchParams(window.location.search);
      const qCode = (params.get('codigo') || params.get('cotizacion') || '').trim().toUpperCase();
      const dCode = (params.get('descuento') || '').trim().toUpperCase();

      if (qCode) {
        setQuoteCodeInput(qCode);
        setIsSearchingQuote(true);
        try {
          const lookup = await lookupEmittedQuoteForDiscount(qCode);
          if (lookup.alreadyPaid) {
            setQuoteError(
              `La cotización ${lookup.paidCode || qCode} ("${lookup.paidBookTitle || ''}") ya tiene el 50 % validado como proyecto activo. Cualquier ajuste adicional lo aplica el administrador en /admin.`
            );
          } else if (lookup.quote) {
            const found = lookup.quote;
            setQuote(found);
            if (dCode) {
              setPromoCodeInput(dCode);
              const res = await validateDiscountCode({
                rawCode: dCode,
                targetCurrency: found.currency,
                pricing: loadedPricing,
              });
              if (res.valid) {
                setValidatedDiscount(res);
              } else {
                setPromoError(res.error || 'Código de descuento inválido.');
              }
            }
          } else {
            setQuoteError(
              `No se encontró una cotización pendiente con el código "${qCode}". Verifica que hayas pulsado "Generar Cotización PDF" y escribe el código completo (ej. GMDEI-2026-4821) o los últimos 4 dígitos.`
            );
          }
        } finally {
          setIsSearchingQuote(false);
        }
      } else if (dCode) {
        setPromoCodeInput(dCode);
      }
    });
  }, []);

  const handleSearchQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuoteError('');
    setPromoError('');
    setValidatedDiscount(null);
    setAppliedSuccess(false);

    const clean = quoteCodeInput.trim().toUpperCase();
    if (!clean) {
      setQuoteError('Ingresa el código de tu cotización (ej. GMDEI-2026-4821).');
      return;
    }

    setIsSearchingQuote(true);
    try {
      const lookup = await lookupEmittedQuoteForDiscount(clean);
      if (lookup.alreadyPaid) {
        setQuote(null);
        setQuoteError(
          `La cotización ${lookup.paidCode || clean} ("${lookup.paidBookTitle || ''}") ya tiene el 50 % validado y está en producción activa. Cualquier descuento posterior se aplica desde /admin.`
        );
        return;
      }
      if (!lookup.quote) {
        setQuote(null);
        setQuoteError(
          `No encontramos una cotización pendiente con el código "${clean}". Asegúrate de haber pulsado "Generar Cotización PDF" al emitirla (puedes escribir el código completo ej. GMDEI-2026-4821 o solo los últimos 4 dígitos).`
        );
        return;
      }
      setQuote(lookup.quote);
      setQuoteCodeInput(lookup.quote.code);
    } finally {
      setIsSearchingQuote(false);
    }
  };

  const handleValidateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quote) return;
    setPromoError('');
    setValidatedDiscount(null);

    if (!promoCodeInput.trim()) {
      setPromoError('Ingresa el código alfanumérico de descuento que te envió gmDEI.');
      return;
    }

    setIsValidatingCode(true);
    try {
      const res = await validateDiscountCode({
        rawCode: promoCodeInput,
        targetCurrency: quote.currency,
        pricing,
      });
      if (!res.valid) {
        setPromoError(res.error || 'Código de descuento inválido o desactivado.');
        return;
      }
      setPromoCodeInput(res.code);
      setValidatedDiscount(res);
    } finally {
      setIsValidatingCode(false);
    }
  };

  // Vista previa exacta del descuento sobre la cotización encontrada
  const grossSubtotal = quote
    ? Number((quote.totalCost + (quote.discountAmountApplied || 0)).toFixed(2))
    : 0;
  const previewDiscountAmount =
    quote && validatedDiscount
      ? validatedDiscount.discountType === 'percent'
        ? Number((grossSubtotal * (Math.min(100, validatedDiscount.discountValueInQuoteCurrency) / 100)).toFixed(2))
        : Number(Math.min(grossSubtotal, validatedDiscount.discountValueInQuoteCurrency).toFixed(2))
      : 0;
  const previewNewTotal = quote
    ? Math.max(0, Number((grossSubtotal - previewDiscountAmount).toFixed(2)))
    : 0;
  const previewNewDeposit50 = Number((previewNewTotal * 0.5).toFixed(2));

  const handleApplyDiscountToQuote = async () => {
    if (!quote || !validatedDiscount) return;
    setPromoError('');
    setIsApplying(true);
    try {
      const res = await persistDiscountOnEmittedQuote({
        quote,
        discountCode: validatedDiscount.code,
        discountType: validatedDiscount.discountType,
        discountValue: validatedDiscount.discountValueInQuoteCurrency,
        discountReason: validatedDiscount.reason,
      });
      if (!res.ok || !res.updatedQuote) {
        setPromoError(res.error || 'No se pudo guardar el descuento en la cotización.');
        return;
      }
      await markDiscountCodeUsed(validatedDiscount.code);
      setQuote(res.updatedQuote);
      setAppliedSuccess(true);
    } finally {
      setIsApplying(false);
    }
  };

  const handleDownloadUpdatedPdf = async () => {
    if (!quote) return;
    setIsDownloadingPdf(true);
    try {
      const latestPricing = await fetchPricingSettings();
      const pdfBytes = await generateContractPdfBytes({
        projectCode: quote.code,
        clientName: quote.clientName,
        clientEmail: quote.clientEmail,
        clientPhone: quote.clientPhone,
        bookTitle: quote.bookTitle,
        bookSize: quote.bookSize,
        entryCondition: quote.entryCondition,
        detectedPages: quote.detectedPages,
        detectedImages: quote.detectedImages,
        wantsImageEditing: quote.wantsImageEditing,
        imagesToAdd: quote.imagesToAdd,
        detectedTables: quote.detectedTables,
        tableSpecifications: quote.tableSpecifications,
        includeEbookFluidLayout: Boolean(quote.includeEbookFluidLayout),
        discountType: quote.discountType || 'none',
        discountValue: quote.discountValue || 0,
        discountReason: quote.discountReason || '',
        correctionChannel: quote.correctionChannel,
        currency: quote.currency,
        pricing: latestPricing,
      });
      const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Cotizacion_${quote.code}_ConDescuento_${quote.currency}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F4EE] text-[#193847]">
      {/* Header limpio con identidad gmDEI */}
      <header className="sticky top-0 z-40 border-b border-[#DCE4E4] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-[68px] max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <img
              src={withBasePath('/assets/gmdei.png')}
              alt="gmDEI Editorial"
              className="h-9 w-auto object-contain sm:h-10"
            />
            <span className="hidden font-mono text-[11px] font-bold uppercase tracking-widest text-[#E93416] sm:inline">
              Aplicar Descuento a Cotización
            </span>
          </Link>

          <div className="flex items-center gap-2">
            <Link
              href="/#cotizador"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#DCE4E4] bg-white px-3 py-2 text-xs font-bold text-[#07517A] hover:bg-[#F0F6FA]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Volver al cotizador
            </Link>
            <Link
              href="/mi-proyecto"
              className="inline-flex min-h-[40px] items-center rounded-lg bg-[#07517A] px-3 py-2 text-xs font-bold text-white hover:bg-[#07517A]/90"
            >
              Mi Proyecto
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6 sm:py-12 space-y-6">
        {/* Título */}
        <div className="text-center space-y-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#28765A]/30 bg-[#E8F2ED] px-3.5 py-1 font-mono text-[11px] font-bold uppercase tracking-widest text-[#1E634B]">
            <Tag className="h-3.5 w-3.5" aria-hidden="true" />
            DESCUENTO SOBRE COTIZACIÓN EMITIDA
          </span>
          <h1 className="font-editorial text-3xl font-bold text-[#07517A] sm:text-4xl">
            Aplica tu código de descuento a tu misma cotización
          </h1>
          <p className="mx-auto max-w-xl text-sm text-[#526C7A]">
            Si ya generaste tu cotización y el equipo de <strong>gmDEI</strong> te envió un código
            alfanumérico de descuento, no necesitas volver a llenar el formulario. Ingrésalo aquí y
            descarga tu cotización actualizada al instante.
          </p>
        </div>

        {/* PASO 1: BUSCAR LA COTIZACIÓN EMITIDA */}
        <section className="rounded-2xl border border-[#DCE4E4] bg-white p-5 shadow-xs sm:p-7 space-y-4">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#07517A] font-mono text-xs font-extrabold text-white">
              1
            </span>
            <h2 className="font-editorial text-xl font-bold text-[#07517A]">
              Busca tu cotización emitida
            </h2>
          </div>

          <form onSubmit={handleSearchQuote} className="flex flex-col gap-2.5 sm:flex-row">
            <label htmlFor="quoteCodeLookup" className="sr-only">
              Código de cotización
            </label>
            <input
              id="quoteCodeLookup"
              type="text"
              value={quoteCodeInput}
              onChange={(e) => {
                setQuoteCodeInput(e.target.value.toUpperCase());
                if (quoteError) setQuoteError('');
              }}
              placeholder="Código de cotización (ej. GMDEI-2026-4821)"
              className="min-h-[48px] flex-1 rounded-xl border border-[#767676] bg-[#FBFCFD] px-4 py-2.5 font-mono text-sm font-bold uppercase tracking-wider text-[#07517A]"
            />
            <button
              type="submit"
              disabled={isSearchingQuote}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#07517A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#07517A]/90 disabled:opacity-50"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              {isSearchingQuote ? 'Buscando...' : 'Buscar cotización'}
            </button>
          </form>

          {quoteError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#E93416] bg-[#FFF5F2] p-3.5 text-xs font-bold text-[#A23A1F]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-[#E93416]" aria-hidden="true" />
              <span>{quoteError}</span>
            </div>
          )}

          {quote && (
            <div className="rounded-xl border border-[#07517A]/25 bg-[#F0F6FA] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-lg bg-[#07517A] px-2.5 py-1 font-mono text-xs font-bold text-white">
                  {quote.code}
                </span>
                <span className="text-xs font-bold text-[#1E634B]">✓ Cotización encontrada</span>
              </div>
              <div>
                <h3 className="font-editorial text-xl font-bold text-[#07517A]">
                  {quote.bookTitle}
                </h3>
                <p className="text-xs text-[#425B69]">
                  Autor: <strong>{quote.clientName}</strong> · {quote.detectedPages} páginas ·
                  Moneda: <strong>{quote.currency}</strong>
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3 rounded-xl bg-white p-3 text-xs border border-[#DCE4E4]">
                <div>
                  <span className="block text-[10px] font-bold uppercase text-[#526C7A]">
                    Total actual ({quote.currency})
                  </span>
                  <span className="font-mono text-base font-extrabold text-[#07517A]">
                    {formatMoney(quote.totalCost, quote.currency)}
                  </span>
                </div>
                <div className="border-l border-[#EEF2F6] pl-3">
                  <span className="block text-[10px] font-bold uppercase text-[#E93416]">
                    Anticipo 50 % actual
                  </span>
                  <span className="font-mono text-base font-extrabold text-[#E93416]">
                    {formatMoney(quote.deposit50, quote.currency)}
                  </span>
                </div>
              </div>
              {quote.discountAmountApplied && quote.discountAmountApplied > 0 ? (
                <p className="text-[11px] font-semibold text-[#1E634B]">
                  Descuento actual aplicado: -
                  {formatMoney(quote.discountAmountApplied, quote.currency)}{' '}
                  {quote.discountReason ? `(${quote.discountReason})` : ''}
                </p>
              ) : null}
            </div>
          )}
        </section>

        {/* PASO 2: INGRESAR Y APLICAR EL CÓDIGO ALFANUMÉRICO DE DESCUENTO */}
        {quote && (
          <section className="rounded-2xl border-2 border-[#28765A]/35 bg-white p-5 shadow-xs sm:p-7 space-y-4">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1E634B] font-mono text-xs font-extrabold text-white">
                2
              </span>
              <h2 className="font-editorial text-xl font-bold text-[#07517A]">
                Ingresa tu código alfanumérico de descuento
              </h2>
            </div>

            <form onSubmit={handleValidateCode} className="flex flex-col gap-2.5 sm:flex-row">
              <label htmlFor="existingQuotePromoInput" className="sr-only">
                Código de descuento
              </label>
              <input
                id="existingQuotePromoInput"
                type="text"
                value={promoCodeInput}
                onChange={(e) => {
                  setPromoCodeInput(e.target.value.toUpperCase());
                  if (promoError) setPromoError('');
                  setAppliedSuccess(false);
                }}
                placeholder="Ej. GMM-XXXX-XXXXXX o GMP-XXXX-XXXXXX"
                className="min-h-[48px] flex-1 rounded-xl border border-[#767676] bg-[#FBFCFD] px-4 py-2.5 font-mono text-sm font-bold uppercase tracking-wider text-[#1E634B]"
              />
              <button
                type="submit"
                disabled={isValidatingCode}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1E634B] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#174f3b] disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                {isValidatingCode ? 'Validando...' : 'Validar código'}
              </button>
            </form>

            {promoError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#E93416] bg-[#FFF5F2] p-3.5 text-xs font-bold text-[#A23A1F]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-[#E93416]" aria-hidden="true" />
                <span>{promoError}</span>
              </div>
            )}

            {validatedDiscount && !appliedSuccess && (
              <div className="rounded-2xl border-2 border-[#28765A] bg-[#E8F2ED] p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-sm font-extrabold text-[#1E634B]">
                    ✓ Código {validatedDiscount.code} válido
                  </span>
                  <span className="rounded-full bg-[#1E634B] px-3 py-0.5 text-[11px] font-bold text-white">
                    {validatedDiscount.discountType === 'percent'
                      ? `Porcentaje (-${validatedDiscount.discountValueInQuoteCurrency} %)`
                      : `Monto fijo (-${formatMoney(previewDiscountAmount, quote.currency)})`}
                  </span>
                </div>

                <div className="space-y-1.5 rounded-xl bg-white p-4 text-xs sm:text-sm border border-[#28765A]/25">
                  <div className="flex justify-between text-[#526C7A]">
                    <span>Subtotal original ({quote.currency})</span>
                    <span className="line-through font-mono">
                      {formatMoney(grossSubtotal, quote.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-[#1E634B]">
                    <span>Descuento aplicado</span>
                    <span className="font-mono">
                      - {formatMoney(previewDiscountAmount, quote.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-[#EEF2F6] pt-2 text-base font-extrabold text-[#07517A]">
                    <span>Nuevo Total ({quote.currency})</span>
                    <span className="font-mono">{formatMoney(previewNewTotal, quote.currency)}</span>
                  </div>
                  <div className="flex justify-between rounded-lg bg-[#07517A] px-3.5 py-2.5 text-white font-bold">
                    <span>Nuevo anticipo 50 % exacto</span>
                    <span className="font-mono text-base">
                      {formatMoney(previewNewDeposit50, quote.currency)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isApplying}
                  onClick={handleApplyDiscountToQuote}
                  className="min-h-[50px] w-full rounded-xl bg-[#E93416] px-5 py-3 text-sm font-extrabold text-white shadow-sm hover:bg-[#c82a10] disabled:opacity-50"
                >
                  {isApplying
                    ? 'Actualizando cotización...'
                    : 'Confirmar y aplicar descuento a mi cotización →'}
                </button>
              </div>
            )}

            {/* PASO 3: CONFIRMACIÓN + DESCARGA DE NUEVO PDF */}
            {appliedSuccess && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-2xl border-2 border-[#28765A] bg-[#E8F2ED] p-5 space-y-4"
              >
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-6 w-6 shrink-0 text-[#1E634B]" aria-hidden="true" />
                  <div>
                    <h3 className="font-editorial text-xl font-bold text-[#07517A]">
                      ¡Descuento aplicado y sincronizado con gmDEI!
                    </h3>
                    <p className="mt-1 text-xs text-[#1E634B] sm:text-sm">
                      Tu cotización <strong>{quote.code}</strong> ya tiene el nuevo total de{' '}
                      <strong>{formatMoney(quote.totalCost, quote.currency)}</strong> (anticipo
                      estricto 50 %:{' '}
                      <strong>{formatMoney(quote.deposit50, quote.currency)}</strong>).
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={isDownloadingPdf}
                    onClick={handleDownloadUpdatedPdf}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#07517A] px-4 py-3 text-xs font-extrabold text-white hover:bg-[#07517A]/90 disabled:opacity-50 sm:text-sm"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {isDownloadingPdf
                      ? 'Generando PDF...'
                      : 'Descargar Cotización PDF Actualizada'}
                  </button>

                  <Link
                    href="/mi-proyecto"
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-[#07517A] bg-white px-4 py-3 text-xs font-extrabold text-[#07517A] hover:bg-[#F0F6FA] sm:text-sm"
                  >
                    <FileText className="h-4 w-4" aria-hidden="true" />
                    Ir a /mi-proyecto (Subir 50 %) →
                  </Link>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
