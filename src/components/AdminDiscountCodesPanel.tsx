'use client';

import React, { useEffect, useState } from 'react';
import {
  CurrencyCode,
  SUPPORTED_CURRENCIES,
  formatMoney,
} from '@/lib/editorial-data';
import {
  DiscountCodeRecord,
  PromoDiscountType,
  createDiscountCode,
  deleteDiscountCode,
  fetchDiscountCodes,
  parseDiscountNumberInput,
  toggleDiscountCodeActive,
} from '@/lib/discount-codes';
import { withBasePath } from '@/lib/audiobooks-config';
import {
  Check,
  Copy,
  Link2,
  MessageCircle,
  Power,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';

interface AdminDiscountCodesPanelProps {
  defaultCurrency: CurrencyCode;
}

function formatShortDate(iso?: string): string {
  if (!iso) return '';
  const datePart = iso.slice(0, 10);
  const parts = datePart.split('-');
  if (parts.length !== 3) return datePart;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export default function AdminDiscountCodesPanel({
  defaultCurrency,
}: AdminDiscountCodesPanelProps) {
  const [codes, setCodes] = useState<DiscountCodeRecord[]>([]);
  const [discountType, setDiscountType] = useState<PromoDiscountType>('amount');
  const [discountValue, setDiscountValue] = useState<string>('');
  const [currency, setCurrency] = useState<CurrencyCode>('DOP');
  const [clientName, setClientName] = useState<string>('');
  const [clientPhone, setClientPhone] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [isCreating, setIsCreating] = useState<boolean>(false);
  const [lastCreated, setLastCreated] = useState<DiscountCodeRecord | null>(null);
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [originUrl, setOriginUrl] = useState<string>('https://gmdei.github.io/gmdei-editorial');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOriginUrl(`${window.location.origin}${withBasePath('')}`.replace(/\/$/, ''));
    }
    fetchDiscountCodes().then(setCodes);
  }, []);

  const parsedPreviewValue = parseDiscountNumberInput(discountValue);

  const handleSwitchDiscountType = (nextType: PromoDiscountType) => {
    setDiscountType(nextType);
    setFormError('');
    if (nextType === 'percent' && parsedPreviewValue > 100) {
      setDiscountValue('10');
    }
  };

  const handleGenerateCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const numVal = parseDiscountNumberInput(discountValue);
    if (!Number.isFinite(numVal) || numVal <= 0) {
      setFormError('Ingresa un valor de descuento válido mayor que 0.');
      return;
    }
    if (discountType === 'percent' && numVal > 100) {
      setFormError(
        'El porcentaje de descuento no puede superar el 100 %. Si deseas rebajar dinero fijo, selecciona "Monto fijo".'
      );
      return;
    }

    setIsCreating(true);
    try {
      const created = await createDiscountCode({
        discountType,
        discountValue: numVal,
        currency,
        clientName,
        reason,
      });
      setLastCreated(created);
      const refreshed = await fetchDiscountCodes();
      setCodes(refreshed);
      setClientName('');
      setReason('');
    } finally {
      setIsCreating(false);
    }
  };

  const buildDirectQuoteLink = (rec: DiscountCodeRecord) => {
    return `${originUrl}/?descuento=${encodeURIComponent(rec.code)}&moneda=${rec.currency}#cotizador`;
  };

  const buildWhatsAppUrl = (rec: DiscountCodeRecord, phoneOverride?: string) => {
    const label =
      rec.discountType === 'percent'
        ? `${rec.discountValue} %`
        : formatMoney(rec.discountValue, rec.currency);
    const quoteLink = buildDirectQuoteLink(rec);
    const greeting = rec.clientName ? `Hola ${rec.clientName}, ` : 'Hola, ';
    const msg =
      `${greeting}desde Editora gmDEI te hemos autorizado un descuento especial de *${label}*.\n\n` +
      `🎟️ *Tu código alfanumérico:* ${rec.code}\n\n` +
      `Puedes aplicarlo en el cotizador o entrar directamente con el descuento ya activado aquí:\n` +
      `${quoteLink}`;
    const cleanPhone = (phoneOverride || '').replace(/\D/g, '');
    return cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2200);
    } catch {
      // Sin portapapeles
    }
  };

  const handleToggleActive = async (rec: DiscountCodeRecord) => {
    const updated = await toggleDiscountCodeActive(rec.id, !rec.active);
    setCodes(updated);
    if (lastCreated && lastCreated.id === rec.id) {
      setLastCreated({ ...lastCreated, active: !rec.active });
    }
  };

  const handleDelete = async (rec: DiscountCodeRecord) => {
    if (!window.confirm(`¿Eliminar el código de descuento ${rec.code}?`)) return;
    const remaining = await deleteDiscountCode(rec.id);
    setCodes(remaining);
    if (lastCreated && lastCreated.id === rec.id) {
      setLastCreated(null);
    }
  };

  return (
    <section className="rounded-2xl border-2 border-[#28765A]/30 bg-white p-4 shadow-xs sm:p-6 lg:p-8 space-y-5">
      {/* Cabecera */}
      <div className="border-b border-[#DCE4E4] pb-4">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F2ED] px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-widest text-[#1E634B]">
          <Tag className="h-3.5 w-3.5" aria-hidden="true" />
          EXCLUSIVO ADMINISTRADOR · CÓDIGOS DE DESCUENTO
        </span>
        <h2 className="font-editorial mt-2 text-2xl font-bold text-[#07517A] sm:text-3xl">
          Generador de Códigos Alfanuméricos de Descuento
        </h2>
        <p className="mt-1 text-xs text-[#526C7A] sm:text-sm">
          El cliente no puede colocar descuentos en la página pública. Genera aquí un{' '}
          <strong>código alfanumérico único</strong> para que lo coloque al cotizar, o envíaselo
          listo por WhatsApp.
        </p>
      </div>

      {/* Formulario generador */}
      <form
        onSubmit={handleGenerateCode}
        className="rounded-2xl border border-[#DCE4E4] bg-[#F8FAFC] p-4 sm:p-5 space-y-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* Tipo de descuento */}
          <div>
            <span className="block text-[11px] font-bold uppercase text-[#07517A]">
              Tipo de rebaja
            </span>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleSwitchDiscountType('amount')}
                aria-pressed={discountType === 'amount'}
                className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition ${
                  discountType === 'amount'
                    ? 'bg-[#1E634B] text-white shadow-xs'
                    : 'border border-[#DCE4E4] bg-white text-[#526C7A]'
                }`}
              >
                Monto fijo ($)
              </button>
              <button
                type="button"
                onClick={() => handleSwitchDiscountType('percent')}
                aria-pressed={discountType === 'percent'}
                className={`min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold transition ${
                  discountType === 'percent'
                    ? 'bg-[#07517A] text-white shadow-xs'
                    : 'border border-[#DCE4E4] bg-white text-[#526C7A]'
                }`}
              >
                Porcentaje (%)
              </button>
            </div>
          </div>

          {/* Valor y moneda */}
          <div>
            <label
              htmlFor="adminGenDiscountVal"
              className="block text-[11px] font-bold uppercase text-[#07517A]"
            >
              {discountType === 'percent'
                ? 'Porcentaje a descontar (%)'
                : `Monto fijo a descontar (${currency})`}
            </label>
            <div className="mt-1.5 flex gap-2">
              {discountType === 'amount' && (
                <select
                  aria-label="Moneda del descuento"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className="min-h-[44px] rounded-xl border-2 border-[#1E634B]/40 bg-white px-2.5 py-2 text-xs font-extrabold text-[#1E634B]"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} ({c.symbol})
                    </option>
                  ))}
                </select>
              )}
              <input
                id="adminGenDiscountVal"
                type="text"
                inputMode="decimal"
                required
                value={discountValue}
                onChange={(e) => {
                  setDiscountValue(e.target.value);
                  if (formError) setFormError('');
                }}
                placeholder={discountType === 'percent' ? 'Ej. 15' : `Ej. 2500 (${currency})`}
                className="min-h-[44px] w-full rounded-xl border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold text-[#1E634B]"
              />
            </div>
            {parsedPreviewValue > 0 && (
              <span className="mt-1 block text-[11px] font-bold text-[#1E634B]">
                Vista previa: restará{' '}
                {discountType === 'percent'
                  ? `${Math.min(100, parsedPreviewValue)} % (porcentaje)`
                  : `${formatMoney(parsedPreviewValue, currency)} (monto fijo en ${currency})`}
              </span>
            )}
          </div>

          {/* Cliente opcional */}
          <div>
            <label
              htmlFor="adminGenDiscountClient"
              className="block text-[11px] font-bold uppercase text-[#07517A]"
            >
              Cliente / Autor (opcional)
            </label>
            <input
              id="adminGenDiscountClient"
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Ej. María Gómez"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#767676] bg-white px-3 py-2 text-sm"
            />
          </div>

          {/* Motivo / WhatsApp opcional */}
          <div>
            <label
              htmlFor="adminGenDiscountReason"
              className="block text-[11px] font-bold uppercase text-[#07517A]"
            >
              Motivo / Nota interna (opcional)
            </label>
            <input
              id="adminGenDiscountReason"
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ej. Cortesía pronto pago"
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-[#767676] bg-white px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1 sm:max-w-xs">
            <label htmlFor="adminGenDiscountPhone" className="sr-only">
              WhatsApp del cliente (opcional)
            </label>
            <input
              id="adminGenDiscountPhone"
              type="tel"
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder="WhatsApp cliente opcional (ej. 1809...)"
              className="min-h-[44px] w-full rounded-xl border border-[#DCE4E4] bg-white px-3 py-2 text-xs"
            />
          </div>

          <button
            type="submit"
            disabled={isCreating}
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1E634B] px-5 py-3 text-sm font-extrabold text-white shadow-xs hover:bg-[#174f3b] disabled:opacity-50 sm:w-auto"
          >
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {isCreating ? 'Generando...' : 'Generar Código Alfanumérico'}
          </button>
        </div>

        {formError && (
          <p role="alert" className="text-xs font-bold text-[#C82A10]">
            {formError}
          </p>
        )}
      </form>

      {/* Tarjeta destacada del código recién generado */}
      {lastCreated && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-2xl border-2 border-[#28765A] bg-[#E8F2ED] p-4 sm:p-5 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="block text-[11px] font-bold uppercase tracking-wider text-[#1E634B]">
                ✓ Código alfanumérico listo para compartir
              </span>
              <div className="mt-1 flex flex-wrap items-center gap-2.5">
                <span className="rounded-xl bg-[#07517A] px-3.5 py-2 font-mono text-lg font-extrabold tracking-widest text-white sm:text-xl">
                  {lastCreated.code}
                </span>
                <span className="rounded-lg bg-white px-3 py-1.5 font-mono text-sm font-extrabold text-[#1E634B]">
                  -
                  {lastCreated.discountType === 'percent'
                    ? `${lastCreated.discountValue} %`
                    : formatMoney(lastCreated.discountValue, lastCreated.currency)}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => handleCopy(lastCreated.code, `last-code-${lastCreated.id}`)}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#07517A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#07517A]/90"
            >
              {copiedKey === `last-code-${lastCreated.id}` ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" /> ¡Código copiado!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" /> Copiar código
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() =>
                handleCopy(buildDirectQuoteLink(lastCreated), `last-link-${lastCreated.id}`)
              }
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#07517A] bg-white px-4 py-2.5 text-xs font-bold text-[#07517A] hover:bg-[#F0F6FA]"
            >
              {copiedKey === `last-link-${lastCreated.id}` ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" /> ¡Enlace copiado!
                </>
              ) : (
                <>
                  <Link2 className="h-4 w-4" aria-hidden="true" /> Copiar enlace directo
                </>
              )}
            </button>

            <a
              href={buildWhatsAppUrl(lastCreated, clientPhone)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 py-2.5 text-xs font-extrabold text-[#0B2B18] hover:bg-[#20bd5b]"
            >
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              Enviar por WhatsApp
            </a>
          </div>
        </div>
      )}

      {/* Historial de códigos generados */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#526C7A]">
          Códigos generados ({codes.length})
        </h3>

        {codes.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#DCE4E4] bg-[#FBFCFD] p-5 text-center text-xs text-[#526C7A]">
            Todavía no has generado códigos de descuento. Crea el primero arriba cuando desees
            otorgar una rebaja a un cliente.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {codes.map((rec) => (
              <div
                key={rec.id}
                className={`rounded-xl border p-3.5 space-y-2.5 ${
                  rec.active
                    ? 'border-[#DCE4E4] bg-[#FBFCFD]'
                    : 'border-[#DCE4E4] bg-slate-100/80 opacity-75'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-[#07517A] px-2.5 py-1 font-mono text-xs font-extrabold tracking-wider text-white">
                      {rec.code}
                    </span>
                    <span className="rounded-lg bg-[#E8F2ED] px-2 py-1 font-mono text-xs font-extrabold text-[#1E634B]">
                      -
                      {rec.discountType === 'percent'
                        ? `${rec.discountValue} %`
                        : formatMoney(rec.discountValue, rec.currency)}
                    </span>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                      rec.active
                        ? 'bg-[#E8F2ED] text-[#1E634B]'
                        : 'bg-slate-300 text-slate-700'
                    }`}
                  >
                    {rec.active ? 'Activo' : 'Desactivado'}
                  </span>
                </div>

                <p className="text-xs text-[#193847]">
                  {rec.clientName && <strong>{rec.clientName} · </strong>}
                  {rec.reason}
                  <span className="block text-[11px] text-[#526C7A]">
                    Creado: {formatShortDate(rec.createdAt)} · Usos registrados: {rec.usedCount}
                  </span>
                </p>

                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => handleCopy(rec.code, `code-${rec.id}`)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-[#07517A]/30 bg-white px-2 py-1.5 text-[11px] font-bold text-[#07517A]"
                  >
                    {copiedKey === `code-${rec.id}` ? '✓ Copiado' : 'Copiar'}
                  </button>

                  <a
                    href={buildWhatsAppUrl(rec)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg bg-[#25D366] px-2 py-1.5 text-[11px] font-extrabold text-[#0B2B18]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    WhatsApp
                  </a>

                  <button
                    type="button"
                    onClick={() => handleToggleActive(rec)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-[#DCE4E4] bg-white px-2 py-1.5 text-[11px] font-bold text-[#193847]"
                  >
                    <Power className="h-3.5 w-3.5" aria-hidden="true" />
                    {rec.active ? 'Desactivar' : 'Activar'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(rec)}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-[#E93416]/40 bg-white px-2 py-1.5 text-[11px] font-bold text-[#C82A10]"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Borrar
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
