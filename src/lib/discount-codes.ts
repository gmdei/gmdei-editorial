import {
  CurrencyCode,
  PricingSettings,
  convertUsdToCurrency,
  formatMoney,
  getExchangeRateForCurrency,
} from './editorial-data';
import { isSupabaseConfigured, supabase } from './supabase';

export type PromoDiscountType = 'percent' | 'amount';

export interface DiscountCodeRecord {
  id: string;
  code: string;
  discountType: PromoDiscountType;
  discountValue: number;
  currency: CurrencyCode;
  reason: string;
  clientName?: string;
  active: boolean;
  createdAt: string;
  usedCount: number;
  lastUsedAt?: string;
}

export interface DiscountValidationResult {
  valid: boolean;
  code: string;
  discountType: PromoDiscountType;
  discountValueInQuoteCurrency: number;
  originalValue: number;
  originalCurrency: CurrencyCode;
  reason: string;
  error?: string;
}

const STORAGE_DISCOUNT_CODES_KEY = 'gmdei_discount_codes_v1';
const CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const CURRENCY_ORDER: CurrencyCode[] = ['USD', 'DOP', 'EUR', 'BOB', 'MXN', 'COP'];
const CODE_SALT = 'GMDEI_EDITORIAL_PROMO_2026_V1';

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function computeChecksum4(core: string): string {
  const h1 = fnv1a32(`${CODE_SALT}:${core}:A`, 0x811c9dc5);
  const h2 = fnv1a32(`${core}:${CODE_SALT}:B`, 0x9e3779b9);
  const combined = ((h1 ^ (h2 >>> 7)) >>> 0) % (36 ** 4);
  return combined.toString(36).toUpperCase().padStart(4, '0');
}

function obfuscateAlphaNum(raw: string, nonce: string, decode = false): string {
  const nVal = parseInt(nonce, 36) || 17;
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const idx = CODE_ALPHABET.indexOf(raw[i]);
    if (idx < 0) return '';
    const shift = (nVal + (i + 1) * 11 + 7) % 36;
    const nextIdx = decode ? (idx - shift + 360) % 36 : (idx + shift) % 36;
    out += CODE_ALPHABET[nextIdx];
  }
  return out;
}

/**
 * Parsea de forma segura un número escrito con comas o puntos (ej. "2,500" -> 2500, "2500.50" -> 2500.5).
 */
export function parseDiscountNumberInput(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return 0;
  // Si tiene coma seguida de 3 dígitos (ej. 2,500 o 12,000.50), la coma es separador de miles
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    return Number(cleaned.replace(/,/g, '')) || 0;
  }
  // Si tiene solo una coma decimal (ej. 10,5), convertirla a punto decimal
  return Number(cleaned.replace(',', '.')) || 0;
}

/**
 * Genera un código alfanumérico único, opaco y verificable en cualquier dispositivo:
 * - GMP-XXXX-XXXXXX -> Porcentaje (%)
 * - GMM-XXXX-XXXXXX -> Monto fijo en dinero
 */
export function generateAlphanumericDiscountCode(params: {
  discountType: PromoDiscountType;
  discountValue: number;
  currency: CurrencyCode;
}): string {
  const safeValue =
    params.discountType === 'percent'
      ? Math.min(100, Math.max(0.5, Number(params.discountValue) || 0))
      : Math.max(1, Number(params.discountValue) || 0);

  const typeFlag = params.discountType === 'percent' ? 1 : 2;
  const prefix = params.discountType === 'percent' ? 'GMP' : 'GMM';
  const currencyIdx = Math.max(0, CURRENCY_ORDER.indexOf(params.currency));
  const metaNum = typeFlag * 6 + currencyIdx; // 6..17 -> 1 char Base36
  const metaChar = metaNum.toString(36).toUpperCase();
  const valueCents = Math.min(36 ** 5 - 1, Math.max(1, Math.round(safeValue * 100)));
  const valueB36 = valueCents.toString(36).toUpperCase();

  const randomNonceNum = Math.floor(Math.random() * (36 ** 2));
  const nonce = randomNonceNum.toString(36).toUpperCase().padStart(2, '0');

  const rawPayload = `${metaChar}${valueB36}`;
  const obfuscated = obfuscateAlphaNum(rawPayload, nonce, false);
  const core = `${nonce}${obfuscated}`;
  const check = computeChecksum4(core);
  const fullBody = `${core}${check}`;

  // Formato limpio alfanumérico: GMP-XXXX-XXXXXX (%) o GMM-XXXX-XXXXXX (Monto fijo)
  return `${prefix}-${fullBody.slice(0, 4)}-${fullBody.slice(4)}`;
}

/**
 * Decodifica y verifica la firma de un código alfanumérico GMP-... / GMM-... / GMD-...
 */
export function decodeAlphanumericDiscountCode(rawInput: string): {
  valid: boolean;
  normalizedCode: string;
  discountType?: PromoDiscountType;
  discountValue?: number;
  currency?: CurrencyCode;
} {
  const cleaned = rawInput.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const prefix = cleaned.slice(0, 3);
  if ((prefix !== 'GMD' && prefix !== 'GMP' && prefix !== 'GMM') || cleaned.length < 10) {
    return { valid: false, normalizedCode: rawInput.trim().toUpperCase() };
  }

  const body = cleaned.slice(3);
  if (body.length < 7) {
    return { valid: false, normalizedCode: rawInput.trim().toUpperCase() };
  }

  const core = body.slice(0, -4);
  const check = body.slice(-4);
  const expectedCheck = computeChecksum4(core);
  if (check !== expectedCheck) {
    return { valid: false, normalizedCode: rawInput.trim().toUpperCase() };
  }

  const nonce = core.slice(0, 2);
  const obfuscated = core.slice(2);
  const decoded = obfuscateAlphaNum(obfuscated, nonce, true);
  if (decoded.length < 2) {
    return { valid: false, normalizedCode: rawInput.trim().toUpperCase() };
  }

  const metaNum = parseInt(decoded[0], 36);
  const valueCents = parseInt(decoded.slice(1), 36);
  if (!Number.isFinite(metaNum) || !Number.isFinite(valueCents) || valueCents <= 0) {
    return { valid: false, normalizedCode: rawInput.trim().toUpperCase() };
  }

  const typeFlag = Math.floor(metaNum / 6);
  const currencyIdx = metaNum % 6;
  if ((typeFlag !== 1 && typeFlag !== 2) || currencyIdx < 0 || currencyIdx >= CURRENCY_ORDER.length) {
    return { valid: false, normalizedCode: rawInput.trim().toUpperCase() };
  }

  const discountType: PromoDiscountType =
    prefix === 'GMM' ? 'amount' : prefix === 'GMP' ? 'percent' : typeFlag === 1 ? 'percent' : 'amount';
  const discountValue = Number((valueCents / 100).toFixed(2));
  if (discountType === 'percent' && discountValue > 100) {
    return { valid: false, normalizedCode: rawInput.trim().toUpperCase() };
  }

  const normalizedCode = `${prefix}-${body.slice(0, 4)}-${body.slice(4)}`;
  return {
    valid: true,
    normalizedCode,
    discountType,
    discountValue,
    currency: CURRENCY_ORDER[currencyIdx],
  };
}

export function getLocalDiscountCodes(): DiscountCodeRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_DISCOUNT_CODES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DiscountCodeRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalDiscountCodes(list: DiscountCodeRecord[]): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(STORAGE_DISCOUNT_CODES_KEY, JSON.stringify(list));
}

export async function fetchDiscountCodes(): Promise<DiscountCodeRecord[]> {
  const local = getLocalDiscountCodes();
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('discount_codes')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && Array.isArray(data)) {
        const mapped: DiscountCodeRecord[] = data.map((row: Record<string, unknown>) => ({
          id: String(row.id),
          code: String(row.code),
          discountType: row.discount_type === 'amount' ? 'amount' : 'percent',
          discountValue: Number(row.discount_value || 0),
          currency: (String(row.currency || 'DOP') as CurrencyCode) || 'DOP',
          reason: String(row.reason || ''),
          clientName: row.client_name ? String(row.client_name) : undefined,
          active: row.active !== false,
          createdAt: String(row.created_at || new Date().toISOString()),
          usedCount: Number(row.used_count || 0),
          lastUsedAt: row.last_used_at ? String(row.last_used_at) : undefined,
        }));
        saveLocalDiscountCodes(mapped);
        return mapped;
      }
    } catch {
      // Fallback local
    }
  }
  return local;
}

export async function createDiscountCode(params: {
  discountType: PromoDiscountType;
  discountValue: number;
  currency: CurrencyCode;
  reason?: string;
  clientName?: string;
}): Promise<DiscountCodeRecord> {
  const code = generateAlphanumericDiscountCode({
    discountType: params.discountType,
    discountValue: params.discountValue,
    currency: params.currency,
  });

  const record: DiscountCodeRecord = {
    id: `disc-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    code,
    discountType: params.discountType,
    discountValue:
      params.discountType === 'percent'
        ? Math.min(100, Math.max(0.5, Number(params.discountValue.toFixed(2))))
        : Math.max(1, Number(params.discountValue.toFixed(2))),
    currency: params.currency,
    reason: (params.reason || '').trim() || 'Descuento autorizado por Administración gmDEI',
    clientName: (params.clientName || '').trim() || undefined,
    active: true,
    createdAt: new Date().toISOString(),
    usedCount: 0,
  };

  const current = getLocalDiscountCodes();
  saveLocalDiscountCodes([record, ...current]);

  if (isSupabaseConfigured && supabase) {
    try {
      await supabase.from('discount_codes').insert({
        code: record.code,
        discount_type: record.discountType,
        discount_value: record.discountValue,
        currency: record.currency,
        reason: record.reason,
        client_name: record.clientName || null,
        active: true,
        used_count: 0,
      });
    } catch {
      // Ya persistido en localStorage
    }
  }

  return record;
}

export async function toggleDiscountCodeActive(
  id: string,
  active: boolean
): Promise<DiscountCodeRecord[]> {
  const current = getLocalDiscountCodes();
  const target = current.find((c) => c.id === id);
  const updated = current.map((c) => (c.id === id ? { ...c, active } : c));
  saveLocalDiscountCodes(updated);

  if (isSupabaseConfigured && supabase && target) {
    try {
      await supabase.from('discount_codes').update({ active }).eq('code', target.code);
    } catch {
      // Fallback local
    }
  }
  return updated;
}

export async function deleteDiscountCode(id: string): Promise<DiscountCodeRecord[]> {
  const current = getLocalDiscountCodes();
  const target = current.find((c) => c.id === id);
  const remaining = current.filter((c) => c.id !== id);
  saveLocalDiscountCodes(remaining);

  if (isSupabaseConfigured && supabase && target) {
    try {
      await supabase.from('discount_codes').delete().eq('code', target.code);
    } catch {
      // Fallback local
    }
  }
  return remaining;
}

/**
 * Valida un código ingresado por el cliente en el cotizador público.
 * Verifica primero Supabase / registro local (para respetar desactivaciones)
 * y luego la firma criptográfica alfanumérica para funcionamiento entre dispositivos.
 */
export async function validateDiscountCode(params: {
  rawCode: string;
  targetCurrency: CurrencyCode;
  pricing: PricingSettings;
}): Promise<DiscountValidationResult> {
  const trimmed = params.rawCode.trim().toUpperCase();
  if (!trimmed) {
    return {
      valid: false,
      code: '',
      discountType: 'percent',
      discountValueInQuoteCurrency: 0,
      originalValue: 0,
      originalCurrency: params.targetCurrency,
      reason: '',
      error: 'Ingresa un código de descuento.',
    };
  }

  const decoded = decodeAlphanumericDiscountCode(trimmed);
  const normalized = decoded.valid ? decoded.normalizedCode : trimmed;

  // 1) Buscar en Supabase si está configurado
  let foundRecord: DiscountCodeRecord | null = null;
  if (isSupabaseConfigured && supabase) {
    try {
      const { data } = await supabase
        .from('discount_codes')
        .select('*')
        .eq('code', normalized)
        .maybeSingle();
      if (data) {
        foundRecord = {
          id: String(data.id),
          code: String(data.code),
          discountType: data.discount_type === 'amount' ? 'amount' : 'percent',
          discountValue: Number(data.discount_value || 0),
          currency: (String(data.currency || 'DOP') as CurrencyCode) || 'DOP',
          reason: String(data.reason || ''),
          clientName: data.client_name ? String(data.client_name) : undefined,
          active: data.active !== false,
          createdAt: String(data.created_at || ''),
          usedCount: Number(data.used_count || 0),
        };
      }
    } catch {
      // Continuar con local/firma
    }
  }

  // 2) Buscar en registro local si no vino de Supabase
  if (!foundRecord) {
    const localList = getLocalDiscountCodes();
    foundRecord =
      localList.find((c) => c.code.toUpperCase() === normalized) ||
      localList.find(
        (c) => c.code.replace(/[^A-Z0-9]/g, '') === normalized.replace(/[^A-Z0-9]/g, '')
      ) ||
      null;
  }

  if (foundRecord && !foundRecord.active) {
    return {
      valid: false,
      code: normalized,
      discountType: foundRecord.discountType,
      discountValueInQuoteCurrency: 0,
      originalValue: foundRecord.discountValue,
      originalCurrency: foundRecord.currency,
      reason: foundRecord.reason,
      error: 'Este código de descuento fue desactivado por la editorial.',
    };
  }

  const effectiveType: PromoDiscountType | undefined =
    foundRecord?.discountType || decoded.discountType;
  const effectiveValue: number | undefined = foundRecord?.discountValue ?? decoded.discountValue;
  const effectiveCurrency: CurrencyCode | undefined = foundRecord?.currency || decoded.currency;

  if (!effectiveType || !effectiveValue || !effectiveCurrency) {
    return {
      valid: false,
      code: normalized,
      discountType: 'percent',
      discountValueInQuoteCurrency: 0,
      originalValue: 0,
      originalCurrency: params.targetCurrency,
      reason: '',
      error:
        'Código no válido. Verifica los caracteres o solicita un código vigente al equipo de gmDEI.',
    };
  }

  let valueInQuoteCurrency = effectiveValue;
  if (effectiveType === 'amount' && effectiveCurrency !== params.targetCurrency) {
    const srcRate = getExchangeRateForCurrency(effectiveCurrency, params.pricing.exchange_rates);
    const usdEq = effectiveValue / (srcRate || 1);
    valueInQuoteCurrency = convertUsdToCurrency(
      usdEq,
      params.targetCurrency,
      params.pricing.exchange_rates
    );
  }

  const labelDetail =
    effectiveType === 'percent'
      ? `${effectiveValue} %`
      : `Monto fijo ${formatMoney(effectiveValue, effectiveCurrency)}`;

  const reasonText = foundRecord?.reason
    ? `${foundRecord.reason} · ${labelDetail} (${normalized})`
    : `Código autorizado ${normalized} (-${labelDetail})`;

  return {
    valid: true,
    code: normalized,
    discountType: effectiveType,
    discountValueInQuoteCurrency: valueInQuoteCurrency,
    originalValue: effectiveValue,
    originalCurrency: effectiveCurrency,
    reason: reasonText,
  };
}

export async function markDiscountCodeUsed(code: string): Promise<void> {
  const normalized = code.trim().toUpperCase();
  if (!normalized) return;
  const nowIso = new Date().toISOString();
  const current = getLocalDiscountCodes();
  const updated = current.map((c) =>
    c.code.toUpperCase() === normalized
      ? { ...c, usedCount: (c.usedCount || 0) + 1, lastUsedAt: nowIso }
      : c
  );
  saveLocalDiscountCodes(updated);

  if (isSupabaseConfigured && supabase) {
    try {
      const target = updated.find((c) => c.code.toUpperCase() === normalized);
      if (target) {
        await supabase
          .from('discount_codes')
          .update({ used_count: target.usedCount, last_used_at: nowIso })
          .eq('code', normalized);
      }
    } catch {
      // Silencioso
    }
  }
}
