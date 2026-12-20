import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  CorrectionChannel,
  CurrencyCode,
  DiscountType,
  EDITORIAL_STAGES_11,
  ENTRY_CONDITIONS_LADDER,
  EditorialProject,
  EntryConditionId,
  PricingSettings,
  STAGE_STATUS_META,
  formatMoney,
  getCurrencyDefinition,
  getExchangeRateForCurrency,
} from './editorial-data';

export interface QuoteContractPayload {
  projectCode: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  bookTitle: string;
  bookSize: string;
  entryCondition: EntryConditionId;
  detectedPages: number;
  detectedImages: number;
  wantsImageEditing: boolean;
  imagesToAdd: number;
  detectedTables: number;
  tableSpecifications: string;
  includeEbookFluidLayout?: boolean;
  discountType?: DiscountType;
  discountValue?: number;
  discountReason?: string;
  correctionChannel: CorrectionChannel;
  currency?: CurrencyCode;
  pricing: PricingSettings;
  stagePrices?: Record<number, number>;
  signatureDataUrl?: string; // PNG base64 del canvas de firma
}

export function calculateQuoteBreakdown(
  payload: Omit<QuoteContractPayload, 'projectCode' | 'signatureDataUrl'>
) {
  const {
    entryCondition,
    detectedPages,
    detectedImages,
    wantsImageEditing,
    imagesToAdd,
    detectedTables,
    includeEbookFluidLayout,
    discountType = 'none',
    discountValue = 0,
    pricing,
    stagePrices,
  } = payload;

  const currency: CurrencyCode = payload.currency || pricing.default_currency || 'USD';
  const exchangeRate = getExchangeRateForCurrency(currency, pricing.exchange_rates);
  const toCur = (usdVal: number) => Number((usdVal * exchangeRate).toFixed(2));

  const conditionObj =
    ENTRY_CONDITIONS_LADDER.find((c) => c.id === entryCondition) || ENTRY_CONDITIONS_LADDER[0];

  const ratePerPageConverted = toCur(pricing.base_rate_per_page);
  const imageEditUnitCost = toCur(pricing.image_edit_cost);
  const imageInsertUnitCost = toCur(pricing.image_insert_cost);
  const tableLayoutUnitCost = toCur(pricing.table_layout_cost);
  const ebookFluidPercent =
    typeof pricing.ebook_fluid_percent === 'number' && pricing.ebook_fluid_percent > 0
      ? pricing.ebook_fluid_percent
      : 55;

  const pagesCost = toCur(Math.max(1, detectedPages) * pricing.base_rate_per_page);
  const conditionSurcharge = toCur(Number(pricing[conditionObj.surchargeKey] || 0));

  const imageEditCost =
    detectedImages > 0 && wantsImageEditing
      ? toCur(detectedImages * pricing.image_edit_cost)
      : 0;
  const imageInsertCost =
    detectedImages === 0 && imagesToAdd > 0
      ? toCur(imagesToAdd * pricing.image_insert_cost)
      : 0;
  const tableCost =
    detectedTables > 0 ? toCur(detectedTables * pricing.table_layout_cost) : 0;
  const ebookFluidUnitCost = Number((pagesCost * (ebookFluidPercent / 100)).toFixed(2));
  const ebookFluidCost = includeEbookFluidLayout ? ebookFluidUnitCost : 0;

  let customStagesDelta = 0;
  if (stagePrices) {
    EDITORIAL_STAGES_11.forEach((st) => {
      if (typeof stagePrices[st.id] === 'number') {
        customStagesDelta += stagePrices[st.id] - toCur(st.defaultStagePrice);
      }
    });
  }

  const minTotal = toCur(50);
  const subtotalBeforeDiscount = Math.max(
    minTotal,
    Number(
      (
        pagesCost +
        conditionSurcharge +
        imageEditCost +
        imageInsertCost +
        tableCost +
        ebookFluidCost +
        customStagesDelta
      ).toFixed(2)
    )
  );

  const safeDiscountVal =
    typeof discountValue === 'number' && Number.isFinite(discountValue) && discountValue > 0
      ? discountValue
      : 0;

  let discountAmount = 0;
  if (discountType === 'percent' && safeDiscountVal > 0) {
    const pct = Math.min(100, safeDiscountVal);
    discountAmount = Number((subtotalBeforeDiscount * (pct / 100)).toFixed(2));
  } else if (discountType === 'amount' && safeDiscountVal > 0) {
    discountAmount = Number(Math.min(subtotalBeforeDiscount, safeDiscountVal).toFixed(2));
  }

  const totalCost = Math.max(0, Number((subtotalBeforeDiscount - discountAmount).toFixed(2)));
  const deposit50 = Number((totalCost * 0.5).toFixed(2));

  return {
    currency,
    exchangeRate,
    currencyDef: getCurrencyDefinition(currency),
    ratePerPageConverted,
    imageEditUnitCost,
    imageInsertUnitCost,
    tableLayoutUnitCost,
    ebookFluidPercent,
    ebookFluidUnitCost,
    conditionObj,
    pagesCost,
    conditionSurcharge,
    imageEditCost,
    imageInsertCost,
    tableCost,
    ebookFluidCost,
    subtotalBeforeDiscount,
    discountType,
    discountValue: safeDiscountVal,
    discountAmount,
    totalCost,
    deposit50,
  };
}

/**
 * Limpia caracteres fuera de WinAnsi para StandardFonts de pdf-lib
 */
function safePdfText(input: string): string {
  return input
    .replace(/↔/g, '<->')
    .replace(/→/g, '->')
    .replace(/✓/g, '[OK]')
    .replace(/•/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

/**
 * Genera el PDF oficial de Cotización y Contrato Editorial de gmDEI con pdf-lib.
 * Si recibe signatureDataUrl (del canvas de firma electrónica), estampa la firma en el documento.
 */
export async function generateContractPdfBytes(
  payload: QuoteContractPayload
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontSerifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

  const breakdown = calculateQuoteBreakdown(payload);
  const blueColor = rgb(7 / 255, 81 / 255, 122 / 255); // #07517A
  const orangeColor = rgb(233 / 255, 52 / 255, 22 / 255); // #E93416
  const inkColor = rgb(25 / 255, 56 / 255, 71 / 255);
  const mutedColor = rgb(101 / 255, 122 / 255, 131 / 255);
  const paperBg = rgb(247 / 255, 244 / 255, 238 / 255); // #F7F4EE

  // PÁGINA 1: Resumen Ejecutivo, Escalera de Entrada, Etapas Aplicables y Costos
  const page1 = pdfDoc.addPage([595.28, 841.89]); // A4
  const { width, height } = page1.getSize();

  // Banda lateral naranja gmDEI
  page1.drawRectangle({
    x: 0,
    y: 0,
    width: 12,
    height,
    color: orangeColor,
  });

  // Encabezado fondo papel cálido
  page1.drawRectangle({
    x: 12,
    y: height - 95,
    width: width - 12,
    height: 95,
    color: paperBg,
  });

  page1.drawText('gmDEI EDITORIAL', {
    x: 36,
    y: height - 42,
    size: 22,
    font: fontSerifBold,
    color: blueColor,
  });

  page1.drawText(
    safePdfText('CONTRATO Y COTIZACION DE DIAGRAMACION EDITORIAL DE LIBROS'),
    {
      x: 36,
      y: height - 62,
      size: 10,
      font: fontBold,
      color: orangeColor,
    }
  );

  page1.drawText(
    safePdfText(
      `Codigo de Proyecto: ${payload.projectCode}   |   Moneda: ${breakdown.currency} (${
        breakdown.currencyDef.name
      })${
        breakdown.currency !== 'USD'
          ? ` [1 USD = ${breakdown.exchangeRate.toFixed(2)} ${breakdown.currency}]`
          : ''
      }   |   Fecha: ${new Date().toLocaleDateString('es-DO')}`
    ),
    {
      x: 36,
      y: height - 78,
      size: 8.5,
      font: fontRegular,
      color: mutedColor,
    }
  );

  let y = height - 120;

  // Datos del Cliente y Obra
  page1.drawText(safePdfText('1. DATOS DEL AUTOR / CLIENTE Y OBRA'), {
    x: 36,
    y,
    size: 11,
    font: fontBold,
    color: blueColor,
  });
  y -= 16;

  const clientLines = [
    `Autor / Cliente: ${payload.clientName || 'Por definir'}   |   Email: ${payload.clientEmail || 'Por definir'}   |   Tel: ${payload.clientPhone || 'Por definir'}`,
    `Titulo de la Obra: "${payload.bookTitle || 'Obra en Diagramacion'}"   |   Formato: ${payload.bookSize}`,
    `Condicion de Entrada Elegida: ${breakdown.conditionObj.title}`,
    `Prerrequisitos que aplican: ${breakdown.conditionObj.prerequisiteSteps.join(' -> ')}`,
  ];

  for (const line of clientLines) {
    page1.drawText(safePdfText(line), {
      x: 36,
      y,
      size: 9,
      font: fontRegular,
      color: inkColor,
    });
    y -= 13;
  }

  y -= 6;

  // Canal único obligatorio y Límites de Revisión
  page1.drawRectangle({
    x: 36,
    y: y - 54,
    width: width - 72,
    height: 62,
    color: rgb(1, 0.96, 0.94),
    borderColor: orangeColor,
    borderWidth: 1,
  });

  const channelLabel =
    payload.correctionChannel === 'whatsapp'
      ? `WHATSAPP EXCLUSIVO (+${payload.pricing.whatsapp_official}) — Canal Email BLOQUEADO`
      : `EMAIL EXCLUSIVO (${payload.pricing.email_official}) — Canal WhatsApp BLOQUEADO`;

  page1.drawText(safePdfText(`2. CANAL UNICO OBLIGATORIO Y LIMITES DE REVISIONES`), {
    x: 44,
    y: y - 10,
    size: 10,
    font: fontBold,
    color: orangeColor,
  });
  page1.drawText(safePdfText(`Canal Unico Elegido: ${channelLabel}`), {
    x: 44,
    y: y - 24,
    size: 9,
    font: fontBold,
    color: blueColor,
  });
  page1.drawText(
    safePdfText(
      `- Maximo 3 rondas por etapa general. Hasta 6 correcciones en Digitación y condición JPG.`
    ),
    {
      x: 44,
      y: y - 37,
      size: 8.5,
      font: fontRegular,
      color: inkColor,
    }
  );
  page1.drawText(
    safePdfText(
      `- Hasta 3 correcciones generales de diagramación y hasta 3 muestras físicas impresas por proyecto.`
    ),
    {
      x: 44,
      y: y - 48,
      size: 8.5,
      font: fontRegular,
      color: inkColor,
    }
  );

  y -= 74;

  // Desglose económico
  page1.drawText(
    safePdfText(
      `3. DESGLOSE ECONOMICO EN ${breakdown.currency} Y DEPOSITO DEL 50 % INICIAL`
    ),
    {
      x: 36,
      y,
      size: 11,
      font: fontBold,
      color: blueColor,
    }
  );
  y -= 15;

  const cur = breakdown.currency;
  const costRows: Array<[string, string]> = [
    [
      `Diagramacion base (${payload.detectedPages} paginas x ${formatMoney(
        breakdown.ratePerPageConverted,
        cur
      )})`,
      formatMoney(breakdown.pagesCost, cur),
    ],
    [
      `Condicion de entrada: ${breakdown.conditionObj.title}`,
      formatMoney(breakdown.conditionSurcharge, cur),
    ],
  ];

  if (payload.detectedImages > 0) {
    costRows.push([
      `Imagenes detectadas en archivo (${payload.detectedImages}) — Edicion solicitada: ${
        payload.wantsImageEditing ? 'SI' : 'NO'
      }`,
      formatMoney(breakdown.imageEditCost, cur),
    ]);
  } else {
    costRows.push([
      `Inclusion de imagenes nuevas solicitadas (${payload.imagesToAdd} x ${formatMoney(
        breakdown.imageInsertUnitCost,
        cur
      )})`,
      formatMoney(breakdown.imageInsertCost, cur),
    ]);
  }

  if (payload.detectedTables > 0) {
    costRows.push([
      `Maquetacion de tablas detectadas (${payload.detectedTables} x ${formatMoney(
        breakdown.tableLayoutUnitCost,
        cur
      )})`,
      formatMoney(breakdown.tableCost, cur),
    ]);
  }

  if (payload.includeEbookFluidLayout) {
    costRows.push([
      `Servicio adicional de maquetacion: eBook fluido EPUB/Kindle (${breakdown.ebookFluidPercent}% de diagramacion)`,
      formatMoney(breakdown.ebookFluidCost, cur),
    ]);
  }

  if (breakdown.discountAmount > 0) {
    const discountLabelSuffix =
      breakdown.discountType === 'percent' ? ` (${breakdown.discountValue}%)` : '';
    const reasonSuffix = payload.discountReason?.trim()
      ? ` - ${payload.discountReason.trim().slice(0, 40)}`
      : '';
    costRows.push([
      `Subtotal antes de descuento`,
      formatMoney(breakdown.subtotalBeforeDiscount, cur),
    ]);
    costRows.push([
      `Descuento / Rebaja aplicada${discountLabelSuffix}${reasonSuffix}`,
      `- ${formatMoney(breakdown.discountAmount, cur)}`,
    ]);
  }

  for (const [label, amount] of costRows) {
    page1.drawText(safePdfText(label), {
      x: 40,
      y,
      size: 8.8,
      font: fontRegular,
      color: inkColor,
    });
    page1.drawText(safePdfText(amount), {
      x: width - 132,
      y,
      size: 8.8,
      font: fontBold,
      color: inkColor,
    });
    y -= 13;
  }

  if (payload.detectedTables > 0 && payload.tableSpecifications.trim()) {
    page1.drawText(
      safePdfText(
        `Especificacion de tablas: ${payload.tableSpecifications.trim().slice(0, 95)}`
      ),
      {
        x: 40,
        y,
        size: 8,
        font: fontRegular,
        color: mutedColor,
      }
    );
    y -= 13;
  }

  // Caja de Total y Depósito 50%
  page1.drawRectangle({
    x: 36,
    y: y - 34,
    width: width - 72,
    height: 36,
    color: blueColor,
  });

  page1.drawText(
    safePdfText(
      `COSTO TOTAL DEL PROYECTO: ${formatMoney(breakdown.totalCost, cur)}`
    ),
    {
      x: 46,
      y: y - 15,
      size: 10.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    }
  );

  page1.drawText(
    safePdfText(
      `DEPOSITO INICIAL REQUERIDO (50 %): ${formatMoney(breakdown.deposit50, cur)}`
    ),
    {
      x: 46,
      y: y - 28,
      size: 10,
      font: fontBold,
      color: rgb(1, 0.82, 0.72),
    }
  );

  y -= 52;

  // Las 11 Etapas Exactas que Aplican al Proyecto
  page1.drawText(
    safePdfText('4. LAS 11 ETAPAS EDITORIALES GMDEI QUE APLICAN AL PROYECTO'),
    {
      x: 36,
      y,
      size: 11,
      font: fontBold,
      color: blueColor,
    }
  );
  y -= 14;

  for (const stage of EDITORIAL_STAGES_11) {
    const maxR =
      stage.id === 3 && breakdown.conditionObj.isJpgOrDigitacion
        ? 'Hasta 6 rondas (Digitacion/JPG)'
        : `Max. ${stage.maxRoundsDefault} rondas`;
    const lineText = `${String(stage.id).padStart(2, '0')}. ${stage.title} [${maxR}]`;
    page1.drawText(safePdfText(lineText), {
      x: 40,
      y,
      size: 8.5,
      font: fontBold,
      color: inkColor,
    });
    y -= 11;
    page1.drawText(safePdfText(`     ${stage.subtitle}`), {
      x: 40,
      y,
      size: 7.8,
      font: fontRegular,
      color: mutedColor,
    });
    y -= 12;
  }

  // 5. Espacio limpio en blanco para firma de conformidad (sin ser prerrequisito para emitir la cotización)
  y -= 6;
  page1.drawRectangle({
    x: 36,
    y: 26,
    width: width - 72,
    height: 94,
    color: rgb(1, 1, 1),
    borderColor: blueColor,
    borderWidth: 1,
  });

  page1.drawText(safePdfText('5. CONFORMIDAD Y ESPACIO PARA FIRMA'), {
    x: 46,
    y: 106,
    size: 9.5,
    font: fontBold,
    color: blueColor,
  });

  page1.drawText(
    safePdfText(
      'Al firmar este documento, el autor acepta las 11 etapas, el canal unico de correcciones y los limites de rondas.'
    ),
    {
      x: 46,
      y: 94,
      size: 7.8,
      font: fontRegular,
      color: mutedColor,
    }
  );

  // Si se adjunta una firma digital opcional, se estampa; de lo contrario queda el espacio limpio en blanco con líneas de firma
  if (payload.signatureDataUrl && payload.signatureDataUrl.startsWith('data:image/png;base64,')) {
    try {
      const base64Data = payload.signatureDataUrl.replace(/^data:image\/png;base64,/, '');
      const pngImage = await pdfDoc.embedPng(base64Data);
      page1.drawImage(pngImage, {
        x: 56,
        y: 50,
        width: 150,
        height: 40,
      });
    } catch {
      // Mantiene el espacio en blanco limpio si falla el embebido
    }
  }

  // Línea izquierda: Firma del Autor / Cliente (espacio en blanco limpio encima)
  page1.drawLine({
    start: { x: 52, y: 50 },
    end: { x: 268, y: 50 },
    thickness: 0.9,
    color: inkColor,
  });
  page1.drawText(safePdfText(`Firma del Autor / Cliente: ${payload.clientName || ''}`), {
    x: 52,
    y: 39,
    size: 7.8,
    font: fontBold,
    color: inkColor,
  });
  page1.drawText(safePdfText('Documento / Fecha: ___________________________'), {
    x: 52,
    y: 30,
    size: 7.3,
    font: fontRegular,
    color: mutedColor,
  });

  // Línea derecha: Firma gmDEI Editorial (espacio en blanco limpio encima)
  page1.drawLine({
    start: { x: 318, y: 50 },
    end: { x: width - 52, y: 50 },
    thickness: 0.9,
    color: inkColor,
  });
  page1.drawText(safePdfText('Por Editora gmDEI'), {
    x: 318,
    y: 39,
    size: 7.8,
    font: fontBold,
    color: blueColor,
  });
  page1.drawText(safePdfText('Sello / Fecha: _______________________________'), {
    x: 318,
    y: 30,
    size: 7.3,
    font: fontRegular,
    color: mutedColor,
  });

  return pdfDoc.save();
}

/**
 * Envuelve texto largo en múltiples líneas para pdf-lib sin desbordar los márgenes.
 */
function wrapPdfLine(text: string, maxChars: number): string[] {
  const clean = safePdfText(text).replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxChars) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = (current + ' ' + word).trim();
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Genera la Bitácora Final del Proyecto en PDF al concluir la Etapa 11 (o para auditoría en /admin).
 * Consolida en un solo documento cronológico toda la información, métricas de rondas (3/6/3),
 * canal único utilizado, especificaciones, comprobantes y todas las evidencias de la Etapa 1 a la 11.
 */
export async function generateProjectLogbookPdfBytes(
  project: EditorialProject
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontSerifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

  const blueColor = rgb(7 / 255, 81 / 255, 122 / 255); // #07517A
  const orangeColor = rgb(233 / 255, 52 / 255, 22 / 255); // #E93416
  const greenColor = rgb(30 / 255, 99 / 255, 75 / 255);
  const inkColor = rgb(25 / 255, 56 / 255, 71 / 255);
  const mutedColor = rgb(95 / 255, 114 / 255, 126 / 255);
  const lightBg = rgb(247 / 255, 244 / 255, 238 / 255);

  const pageWidth = 595.28;
  const pageHeight = 841.89;
  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let y = pageHeight - 40;

  const ensureSpace = (needed: number) => {
    if (y - needed < 48) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      page.drawRectangle({ x: 0, y: 0, width: 10, height: pageHeight, color: blueColor });
      y = pageHeight - 44;
    }
  };

  // Banda lateral portada de bitácora
  page.drawRectangle({ x: 0, y: 0, width: 10, height: pageHeight, color: orangeColor });
  page.drawRectangle({
    x: 10,
    y: pageHeight - 102,
    width: pageWidth - 10,
    height: 102,
    color: lightBg,
  });

  page.drawText('gmDEI EDITORIAL', {
    x: 34,
    y: pageHeight - 40,
    size: 20,
    font: fontSerifBold,
    color: blueColor,
  });
  page.drawText(safePdfText('BITACORA FINAL Y EXPEDIENTE CRONOLOGICO DE PRODUCCION (ETAPAS 1 A 11)'), {
    x: 34,
    y: pageHeight - 60,
    size: 9.5,
    font: fontBold,
    color: orangeColor,
  });
  page.drawText(
    safePdfText(
      `Codigo: ${project.code}  |  Emitida: ${new Date().toLocaleString('es-BO')}  |  ISBN: ${
        project.isbnCode || 'Pendiente'
      }`
    ),
    {
      x: 34,
      y: pageHeight - 78,
      size: 8.5,
      font: fontRegular,
      color: mutedColor,
    }
  );

  y = pageHeight - 124;

  // 1. Resumen del Proyecto
  page.drawText(safePdfText('1. IDENTIFICACION DEL PROYECTO Y CANAL UNICO'), {
    x: 34,
    y,
    size: 11,
    font: fontBold,
    color: blueColor,
  });
  y -= 15;

  const summaryLines = [
    `Obra: "${project.bookTitle}"  |  Formato: ${project.bookSize}${
      project.includeEbookFluidLayout ? '  |  + eBook Fluido (EPUB/Kindle)' : ''
    }`,
    `Autor / Cliente: ${project.clientName}  |  Email: ${project.clientEmail}  |  Tel: ${project.clientPhone}`,
    `Condicion de entrada: ${project.entryCondition} (${project.entryLevelBadge})  |  Coincidencia Etapa 1: ${
      project.specsMatch ? 'SI (Automatico confirmado)' : 'NO (Validado por equipo humano)'
    }`,
    `Canal Unico Utilizado: ${
      project.correctionChannel === 'whatsapp'
        ? 'WHATSAPP EXCLUSIVO (Email bloqueado)'
        : 'EMAIL EXCLUSIVO (WhatsApp bloqueado)'
    }`,
    `Inversion Total: ${formatMoney(project.totalCost, project.currency)}${
      project.discountAmountApplied && project.discountAmountApplied > 0
        ? ` (Descuento aplicado: -${formatMoney(project.discountAmountApplied, project.currency)}${
            project.discountReason ? ` - ${project.discountReason}` : ''
          })`
        : ''
    }  |  Anticipo 50%: ${formatMoney(
      project.deposit50,
      project.currency
    )} (${project.paymentValidated ? 'VALIDADO' : 'PENDIENTE'})${
      project.currency !== 'USD'
        ? `  |  Tasa: 1 USD = ${project.exchangeRate.toFixed(2)} ${project.currency}`
        : ''
    }`,
  ];

  for (const line of summaryLines) {
    for (const wrapped of wrapPdfLine(line, 92)) {
      ensureSpace(14);
      page.drawText(wrapped, { x: 38, y, size: 8.8, font: fontRegular, color: inkColor });
      y -= 12.5;
    }
  }

  y -= 8;

  // 2. Métricas de Rondas y Límites 3/6/3
  ensureSpace(75);
  page.drawText(safePdfText('2. METRICAS DE RONDAS UTILIZADAS (LIMITES 3 / 6 / 3)'), {
    x: 34,
    y,
    size: 11,
    font: fontBold,
    color: blueColor,
  });
  y -= 15;

  const digUsed = Math.max(0, project.digitacionJpgChancesMax - project.digitacionJpgChancesLeft);
  const genUsed = Math.max(0, project.generalDiagramChancesMax - project.generalDiagramChancesLeft);
  const totalStageRounds = project.stages.reduce((acc, s) => acc + s.roundsUsed, 0);

  const metricLines = [
    `- Digitación / Condicion JPG (Limite 6): ${digUsed} usadas / ${project.digitacionJpgChancesMax} maximas (${project.digitacionJpgChancesLeft} restantes).`,
    `- Correcciones Generales de Diagramacion (Limite 3): ${genUsed} usadas / ${project.generalDiagramChancesMax} maximas (${project.generalDiagramChancesLeft} restantes).`,
    `- Muestras Fisicas Impresas (Limite 3): ${project.printedSamplesDelivered} entregadas / ${project.printedSamplesMax} maximas (${project.printedSamplesLeft} restantes).`,
    `- Total de rondas acumuladas por etapa: ${totalStageRounds}  |  Adendas aprobadas: ${
      project.addendums.filter((a) => a.status === 'approved_paid').length
    }`,
  ];
  for (const ml of metricLines) {
    ensureSpace(14);
    page.drawText(safePdfText(ml), { x: 38, y, size: 8.6, font: fontRegular, color: inkColor });
    y -= 12.5;
  }

  y -= 8;

  // 3. Evidencias Clave (Etapa 1, Etapa 3, Etapa 5, Etapa 9 y Etapa 10)
  ensureSpace(85);
  page.drawText(safePdfText('3. EVIDENCIAS CRITICAS DE CUMPLIMIENTO (ETAPAS 1 A 11)'), {
    x: 34,
    y,
    size: 11,
    font: fontBold,
    color: blueColor,
  });
  y -= 15;

  const evidenceLines = [
    `[Etapa 1] Detectado: ${project.detectedSpecs.pages} pags, ${project.detectedSpecs.images} img, ${project.detectedSpecs.tables} tablas | Cliente: ${project.clientSpecs.pages} pags, ${project.clientSpecs.images} img (+${project.clientSpecs.imagesToAdd} nuevas), ${project.clientSpecs.tables} tablas.`,
    `[Etapa 3] Comprobante 50%: ${project.paymentProofName || 'Registrado'} (Monto reportado: ${formatMoney(
      project.paymentAmountReported ?? project.deposit50,
      project.currency
    )}) | Validado: ${
      project.paymentValidatedAt
        ? new Date(project.paymentValidatedAt).toLocaleString('es-BO')
        : project.paymentValidated
        ? 'SI'
        : 'Pendiente'
    }`,
    `[Etapa 4] Correcciones geolocalizadas enviadas: ${project.stage4Corrections.length} rondas estructuradas.`,
    `[Etapa 5] Aprobacion tras metamorfosis editorial: ${
      project.stage5ApprovedAt
        ? new Date(project.stage5ApprovedAt).toLocaleString('es-BO')
        : 'Pendiente'
    }`,
    `[Etapa 9] Cubierta oficial aprobada: ${project.coverApproved ? 'SI (Desbloqueada)' : 'NO'}`,
    `[Etapa 10] Declaracion solemne (>= 20 palabras MAYUSCULAS): ${
      project.stage10UppercaseApproval
        ? `"${project.stage10UppercaseApproval}" (${
            project.stage10ApprovedAt
              ? new Date(project.stage10ApprovedAt).toLocaleString('es-BO')
              : 'Registrada'
          })`
        : 'Pendiente'
    }`,
  ];

  for (const ev of evidenceLines) {
    for (const wrapped of wrapPdfLine(ev, 92)) {
      ensureSpace(13);
      page.drawText(wrapped, { x: 38, y, size: 8.3, font: fontRegular, color: inkColor });
      y -= 11.8;
    }
  }

  y -= 10;

  // 4. Estado Secuencial Consolidado de las 11 Etapas
  ensureSpace(40);
  page.drawText(safePdfText('4. RESUMEN SECUENCIAL POR ETAPA (ETAPAS 1 A 11)'), {
    x: 34,
    y,
    size: 11,
    font: fontBold,
    color: blueColor,
  });
  y -= 15;

  for (const st of project.stages) {
    ensureSpace(26);
    const meta = STAGE_STATUS_META[st.status] || { label: st.status };
    const headerLine = `ETAPA ${String(st.id).padStart(2, '0')} · ${st.title} — [${meta.label.toUpperCase()}]`;
    page.drawText(safePdfText(headerLine), {
      x: 38,
      y,
      size: 8.5,
      font: fontBold,
      color: st.status === 'approved' ? greenColor : inkColor,
    });
    y -= 11;
    const subLine = `   Tarifa: ${formatMoney(st.customPrice, project.currency)} | Rondas: ${st.roundsUsed}/${
      st.maxRounds
    } | Aprobada: ${
      st.approvedAt ? new Date(st.approvedAt).toLocaleString('es-BO') : 'Pendiente'
    }${st.deliverableName ? ` | Archivo: ${st.deliverableName}` : ''}`;
    page.drawText(safePdfText(subLine), {
      x: 38,
      y,
      size: 7.8,
      font: fontRegular,
      color: mutedColor,
    });
    y -= 12.5;
  }

  y -= 8;

  // 5. Registro Cronológico Completo de Auditoría (stage_audit_logs)
  ensureSpace(40);
  page.drawText(safePdfText('5. HISTORIAL CRONOLOGICO DE AUDITORIA (STAGE_AUDIT_LOGS)'), {
    x: 34,
    y,
    size: 11,
    font: fontBold,
    color: blueColor,
  });
  y -= 15;

  const chronological = [...(project.auditLogs || [])].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  if (chronological.length === 0) {
    ensureSpace(16);
    page.drawText(safePdfText('Sin eventos de auditoria registrados.'), {
      x: 38,
      y,
      size: 8.5,
      font: fontRegular,
      color: mutedColor,
    });
  } else {
    for (const log of chronological) {
      ensureSpace(34);
      const stamp = new Date(log.createdAt).toLocaleString('es-BO');
      const titleLine = `[${stamp}] ETAPA ${String(log.stageNumber).padStart(2, '0')} | ${log.actorRole.toUpperCase()} (${log.actorName}) | ${log.eventType}`;
      page.drawText(safePdfText(titleLine), {
        x: 38,
        y,
        size: 8,
        font: fontBold,
        color: log.actorRole === 'admin' ? blueColor : orangeColor,
      });
      y -= 10.5;
      for (const wrapped of wrapPdfLine(log.notes, 94)) {
        ensureSpace(12);
        page.drawText(wrapped, { x: 44, y, size: 7.8, font: fontRegular, color: inkColor });
        y -= 10.5;
      }
      if (log.evidenceUrl) {
        ensureSpace(12);
        const evText = log.evidenceUrl.startsWith('data:')
          ? 'Evidencia adjunta (imagen/archivo almacenado en expediente)'
          : `Evidencia: ${log.evidenceUrl}`;
        page.drawText(safePdfText(evText), {
          x: 44,
          y,
          size: 7.5,
          font: fontRegular,
          color: mutedColor,
        });
        y -= 10.5;
      }
      y -= 3;
    }
  }

  return pdfDoc.save();
}
