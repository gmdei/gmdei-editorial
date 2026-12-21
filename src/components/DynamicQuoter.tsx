'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CorrectionChannel,
  CurrencyCode,
  DEFAULT_PRICING_SETTINGS,
  DiscountType,
  ENTRY_CONDITIONS_LADDER,
  EntryConditionId,
  PricingSettings,
  ProjectSpecsSnapshot,
  SUPPORTED_CURRENCIES,
  convertUsdToCurrency,
  formatMoney,
} from '@/lib/editorial-data';
import { analyzeEditorialFile, FileAnalysisResult } from '@/lib/file-analyzer';
import { calculateQuoteBreakdown, generateContractPdfBytes } from '@/lib/pdf-contract';
import {
  buildAdminPaymentReviewUrl,
  buildWhatsAppSendUrl,
  createProjectPendingHumanReview,
  fetchAllProjects,
  fetchPricingSettings,
  fetchPublicCalendarScheduleContext,
  getCalendarScheduleContext,
  normalizeWhatsAppPhone,
  registerClientAndCreateProjectAfterPayment,
  saveEmittedQuoteProject,
  uploadEvidenceFile,
} from '@/lib/supabase';
import {
  QueueScheduleResult,
  calculateEstimatedDeliveryDR,
  estimateBudgetedHours,
} from '@/lib/dr-calendar';
import {
  markDiscountCodeUsed,
  parseDiscountNumberInput,
  validateDiscountCode,
} from '@/lib/discount-codes';
import AvailabilityCalendarDR from '@/components/AvailabilityCalendarDR';
import { withBasePath } from '@/lib/audiobooks-config';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eraser,
  FileCheck,
  FileSearch,
  Lock,
  Mail,
  MessageCircle,
  PenTool,
  ShieldCheck,
  Sparkles,
  Tag,
  Upload,
  UserCheck,
} from 'lucide-react';

export default function DynamicQuoter() {
  const router = useRouter();
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING_SETTINGS);
  const [selectedCurrency, setSelectedCurrency] = useState<CurrencyCode>('USD');

  // Datos del cliente y proyecto
  const [projectCode, setProjectCode] = useState<string>('GMDEI-2026-4810');
  const [clientName, setClientName] = useState<string>('');
  const [clientEmail, setClientEmail] = useState<string>('');
  const [clientPhone, setClientPhone] = useState<string>('');
  const [clientPassword, setClientPassword] = useState<string>('GMDEI-2026!');
  const [bookTitle, setBookTitle] = useState<string>('');
  const [bookSize, setBookSize] = useState<string>('15 x 21 cm (Estándar Editorial)');

  // ETAPA 1: Detección automática (detected_specs)
  const [entryCondition, setEntryCondition] = useState<EntryConditionId>('word_ready');
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analysisResult, setAnalysisResult] = useState<FileAnalysisResult | null>(null);
  const [detectedPages, setDetectedPages] = useState<number>(120);
  const [detectedImages, setDetectedImages] = useState<number>(0);
  const [wantsImageEditing, setWantsImageEditing] = useState<boolean>(false);
  const [wantsToAddImagesWhenZero, setWantsToAddImagesWhenZero] = useState<boolean>(false);
  const [imagesToAdd, setImagesToAdd] = useState<number>(0);
  const [detectedTables, setDetectedTables] = useState<number>(0);
  const [tableSpecifications, setTableSpecifications] = useState<string>('');
  const [includeEbookFluidLayout, setIncludeEbookFluidLayout] = useState<boolean>(false);

  // Descuento autorizado únicamente mediante código alfanumérico emitido desde /admin
  const [promoCodeInput, setPromoCodeInput] = useState<string>('');
  const [appliedPromoCode, setAppliedPromoCode] = useState<string>('');
  const [promoCodeError, setPromoCodeError] = useState<string>('');
  const [isValidatingPromo, setIsValidatingPromo] = useState<boolean>(false);
  const [discountType, setDiscountType] = useState<DiscountType>('none');
  const [discountValue, setDiscountValue] = useState<string>('');
  const [discountReason, setDiscountReason] = useState<string>('');

  // ETAPA 1 -> Confirmación obligatoria de coincidencia (specs_match) + formulario manual ante discrepancia (client_specs)
  const [specsAgreement, setSpecsAgreement] = useState<'pending' | 'agree' | 'disagree'>('pending');
  const [manualCondition, setManualCondition] = useState<EntryConditionId>('word_ready');
  const [manualPages, setManualPages] = useState<number>(120);
  const [manualTables, setManualTables] = useState<number>(0);
  const [manualTableSpecs, setManualTableSpecs] = useState<string>('');
  const [manualImages, setManualImages] = useState<number>(0);
  const [manualWantsEditImages, setManualWantsEditImages] = useState<boolean>(false);
  const [manualWantsAddImages, setManualWantsAddImages] = useState<boolean>(false);
  const [manualImagesToAdd, setManualImagesToAdd] = useState<number>(0);
  const [manualBookSize, setManualBookSize] = useState<string>('15 x 21 cm (Estándar Editorial)');
  const [manualClientNotes, setManualClientNotes] = useState<string>('');

  // Canal único obligatorio
  const [correctionChannel, setCorrectionChannel] = useState<CorrectionChannel | null>(null);

  // ETAPA 3: Firma electrónica en pantalla (canvas) + PDF
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const [hasSignatureStrokes, setHasSignatureStrokes] = useState<boolean>(false);
  const [signatureStampedUrl, setSignatureStampedUrl] = useState<string>('');
  const [pdfBlobUrl, setPdfBlobUrl] = useState<string>('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [quoteSavedMsg, setQuoteSavedMsg] = useState<string>('');
  const [clientToday, setClientToday] = useState<Date | null>(null);
  const [calendarSchedule, setCalendarSchedule] = useState<QueueScheduleResult>({
    windows: [],
    byProjectId: {},
    workedByDate: {},
    compensatedByDate: {},
    nonWorkingWorkedDates: {},
    scheduledHoursByDate: {},
  });

  // ETAPA 3: Confirmación estricta del depósito del 50 % + Foto de transferencia
  const [reportedDepositAmount, setReportedDepositAmount] = useState<string>('');
  const [strict50Confirmed, setStrict50Confirmed] = useState<boolean>(false);
  const [transferProofFile, setTransferProofFile] = useState<File | null>(null);
  const [transferProofPreview, setTransferProofPreview] = useState<string>('');

  // Estados de envío y modal resultado
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [formError, setFormError] = useState<string>('');
  const [resultModal, setResultModal] = useState<{
    mode: 'human_review' | 'payment_validation';
    email: string;
    password: string;
    code: string;
    deposit50?: number;
    currency?: CurrencyCode;
    whatsappUrl?: string;
    whatsappPhoneDisplay?: string;
    whatsappMessage?: string;
  } | null>(null);
  const [waMsgCopied, setWaMsgCopied] = useState<boolean>(false);

  useEffect(() => {
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    setProjectCode(`GMDEI-2026-${randomNum}`);
    const urlParams =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const urlCurrency = urlParams?.get('moneda')?.toUpperCase() as CurrencyCode | undefined;
    const urlDiscountCode = (
      urlParams?.get('d') ||
      urlParams?.get('descuento') ||
      urlParams?.get('codigo') ||
      ''
    ).trim();
    const isValidUrlCurrency = SUPPORTED_CURRENCIES.some((c) => c.code === urlCurrency);

    fetchPricingSettings().then(async (s) => {
      setPricing(s);
      await fetchAllProjects();
      const pubSchedule = await fetchPublicCalendarScheduleContext(
        s.daily_available_hours || 8,
        s.saturday_available_hours || 0
      );
      setCalendarSchedule(pubSchedule);
      const effectiveCurrency: CurrencyCode =
        isValidUrlCurrency && urlCurrency
          ? urlCurrency
          : s.default_currency || 'USD';
      setSelectedCurrency(effectiveCurrency);

      if (urlDiscountCode) {
        setPromoCodeInput(urlDiscountCode.toUpperCase());
        const validation = await validateDiscountCode({
          rawCode: urlDiscountCode,
          targetCurrency: effectiveCurrency,
          pricing: s,
        });
        if (validation.valid) {
          setAppliedPromoCode(validation.code);
          setDiscountType(validation.discountType);
          setDiscountValue(String(validation.discountValueInQuoteCurrency));
          setDiscountReason(validation.reason);
          setPromoCodeError('');
        }
      }
    });
    setClientToday(new Date());
  }, []);

  // Si el usuario cambia de moneda con un código de descuento aplicado, reconvertir el monto automáticamente
  useEffect(() => {
    if (!appliedPromoCode) return;
    let active = true;
    validateDiscountCode({
      rawCode: appliedPromoCode,
      targetCurrency: selectedCurrency,
      pricing,
    }).then((res) => {
      if (!active) return;
      if (res.valid) {
        setDiscountType(res.discountType);
        setDiscountValue(String(res.discountValueInQuoteCurrency));
        setDiscountReason(res.reason);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedCurrency, appliedPromoCode, pricing]);

  const handleApplyPromoCode = async () => {
    setPromoCodeError('');
    if (!promoCodeInput.trim()) {
      setPromoCodeError('Escribe el código alfanumérico que te envió gmDEI.');
      return;
    }
    setIsValidatingPromo(true);
    try {
      const result = await validateDiscountCode({
        rawCode: promoCodeInput,
        targetCurrency: selectedCurrency,
        pricing,
      });
      if (!result.valid) {
        setPromoCodeError(result.error || 'Código inválido o desactivado.');
        return;
      }
      setAppliedPromoCode(result.code);
      setPromoCodeInput(result.code);
      setDiscountType(result.discountType);
      setDiscountValue(String(result.discountValueInQuoteCurrency));
      setDiscountReason(result.reason);
      setPdfBlobUrl('');
    } finally {
      setIsValidatingPromo(false);
    }
  };

  const handleRemovePromoCode = () => {
    setAppliedPromoCode('');
    setPromoCodeInput('');
    setPromoCodeError('');
    setDiscountType('none');
    setDiscountValue('');
    setDiscountReason('');
    setPdfBlobUrl('');
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#07517A';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, [specsAgreement]);

  const syncManualFromDetected = (vals: {
    condition: EntryConditionId;
    pages: number;
    images: number;
    tables: number;
    size: string;
  }) => {
    setManualCondition(vals.condition);
    setManualPages(vals.pages);
    setManualImages(vals.images);
    setManualTables(vals.tables);
    setManualBookSize(vals.size);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsAnalyzing(true);
    setFormError('');
    setSpecsAgreement('pending');
    try {
      const result = await analyzeEditorialFile(file);
      setAnalysisResult(result);
      setDetectedPages(result.pageCount);
      setDetectedImages(result.imageCount);
      setDetectedTables(result.tableCount);

      const inferredCond: EntryConditionId =
        result.fileType === 'pdf' && entryCondition === 'word_ready' ? 'pdf' : entryCondition;
      setEntryCondition(inferredCond);

      if (result.imageCount > 0) {
        setWantsToAddImagesWhenZero(false);
        setImagesToAdd(0);
      } else {
        setWantsImageEditing(false);
      }

      syncManualFromDetected({
        condition: inferredCond,
        pages: result.pageCount,
        images: result.imageCount,
        tables: result.tableCount,
        size: bookSize,
      });
    } catch {
      setFormError(
        'No se pudo analizar el archivo automáticamente. Puedes ajustar los valores y confirmar tus características reales.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const loadSampleFileForAnalysis = async (sampleType: 'docx' | 'pdf' | 'rich_demo') => {
    setIsAnalyzing(true);
    setFormError('');
    setSpecsAgreement('pending');
    try {
      if (sampleType === 'rich_demo') {
        setAnalysisResult({
          fileName: 'Manuscrito_Historia_Ocoa_Con_Tablas_e_Imagenes.docx',
          fileType: 'docx',
          fileSizeKB: 1420,
          pageCount: 164,
          wordCount: 41200,
          imageCount: 6,
          tableCount: 4,
          details: [
            'Estructura XML Word (.docx) inspeccionada con JSZip',
            '164 páginas estimadas (41.200 palabras)',
            '6 imágenes embebidas detectadas en word/media y nodos <w:drawing>',
            '4 tablas detectadas en nodos <w:tbl> de word/document.xml',
          ],
        });
        setDetectedPages(164);
        setDetectedImages(6);
        setWantsImageEditing(true);
        setImagesToAdd(0);
        setDetectedTables(4);
        if (!tableSpecifications) {
          setTableSpecifications('4 tablas estadísticas e históricas de media página a una tinta.');
        }
        if (!bookTitle) {
          setBookTitle('Crónicas y Genealogía del Valle');
        }
        syncManualFromDetected({
          condition: entryCondition,
          pages: 164,
          images: 6,
          tables: 4,
          size: bookSize,
        });
      } else {
        const url =
          sampleType === 'docx'
            ? withBasePath('/assets/muestra-manuscrito.docx')
            : withBasePath('/assets/muestra-libro.pdf');
        const res = await fetch(url);
        const blob = await res.blob();
        const fileName =
          sampleType === 'docx'
            ? 'pasos_para_diagramar_con_nosotros.docx'
            : 'tentable_original.pdf';
        const file = new File([blob], fileName, { type: blob.type });
        const result = await analyzeEditorialFile(file);
        setAnalysisResult(result);
        setDetectedPages(result.pageCount);
        setDetectedImages(result.imageCount);
        setDetectedTables(result.tableCount);
        const cond: EntryConditionId = sampleType === 'pdf' ? 'pdf' : 'word_ready';
        setEntryCondition(cond);
        syncManualFromDetected({
          condition: cond,
          pages: result.pageCount,
          images: result.imageCount,
          tables: result.tableCount,
          size: bookSize,
        });
      }
    } catch {
      setFormError('Error al cargar el archivo de muestra.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const effectiveImagesToAdd =
    detectedImages === 0 && wantsToAddImagesWhenZero ? imagesToAdd : 0;

  const detectedSpecsSnapshot: ProjectSpecsSnapshot = {
    fileName: analysisResult?.fileName || 'Entrada_manual',
    fileType: analysisResult?.fileType || entryCondition,
    entryCondition,
    pages: detectedPages,
    images: detectedImages,
    wantsImageEditing,
    imagesToAdd: effectiveImagesToAdd,
    tables: detectedTables,
    tableSpecifications,
    bookSize,
    includeEbookFluidLayout,
  };

  const clientSpecsSnapshot: ProjectSpecsSnapshot =
    specsAgreement === 'disagree'
      ? {
          fileName: analysisResult?.fileName || 'Declaracion_manual_cliente',
          fileType: analysisResult?.fileType || manualCondition,
          entryCondition: manualCondition,
          pages: manualPages,
          images: manualImages,
          wantsImageEditing: manualWantsEditImages,
          imagesToAdd: manualWantsAddImages ? manualImagesToAdd : 0,
          tables: manualTables,
          tableSpecifications: manualTableSpecs,
          bookSize: manualBookSize,
          includeEbookFluidLayout,
          clientNotes: manualClientNotes,
        }
      : detectedSpecsSnapshot;

  const activeSpecs = specsAgreement === 'disagree' ? clientSpecsSnapshot : detectedSpecsSnapshot;

  const parsedDiscountValue = Math.max(0, parseDiscountNumberInput(discountValue));

  const breakdown = calculateQuoteBreakdown({
    clientName: clientName || 'Autor gmDEI',
    clientEmail: clientEmail || 'autor@ejemplo.com',
    clientPhone: clientPhone || '59170000000',
    bookTitle: bookTitle || 'Obra Editorial en Diagramación',
    bookSize: activeSpecs.bookSize,
    entryCondition: activeSpecs.entryCondition,
    detectedPages: activeSpecs.pages,
    detectedImages: activeSpecs.images,
    wantsImageEditing: activeSpecs.wantsImageEditing,
    imagesToAdd: activeSpecs.imagesToAdd,
    detectedTables: activeSpecs.tables,
    tableSpecifications: activeSpecs.tableSpecifications,
    includeEbookFluidLayout,
    discountType,
    discountValue: parsedDiscountValue,
    discountReason,
    correctionChannel: correctionChannel || 'whatsapp',
    currency: selectedCurrency,
    pricing,
  });

  const estimatedBudgetHours = estimateBudgetedHours({
    pages: activeSpecs.pages,
    entryCondition: activeSpecs.entryCondition,
    images: activeSpecs.images,
    tables: activeSpecs.tables,
    includeEbookFluidLayout,
  });

  const deliveryProjection = calculateEstimatedDeliveryDR({
    startDate: clientToday || new Date(2026, 11, 20, 12, 0, 0),
    budgetedHours: estimatedBudgetHours,
    dailyCapacityHours: pricing.daily_available_hours || 8,
    saturdayHours: pricing.saturday_available_hours || 0,
    activeProjectsInQueue: calendarSchedule.windows.length,
  });

  // Prellenar o actualizar monto exacto 50% al cambiar cotización o moneda
  useEffect(() => {
    setReportedDepositAmount(breakdown.deposit50.toFixed(2));
  }, [breakdown.deposit50, selectedCurrency]);

  const parsedReportedAmount = parseDiscountNumberInput(reportedDepositAmount);
  const isStrict50AmountValid =
    reportedDepositAmount.trim() !== '' &&
    Number.isFinite(parsedReportedAmount) &&
    parsedReportedAmount > 0 &&
    Math.abs(parsedReportedAmount - breakdown.deposit50) < 0.01;

  // Helpers del canvas de firma
  const getCoordinates = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;

    if ('touches' in e) {
      const touch = e.touches[0];
      return {
        x: (touch.clientX - rect.left) * scaleX,
        y: (touch.clientY - rect.top) * scaleY,
      };
    }
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const startDrawing = (
    e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>
  ) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoordinates(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    setIsDrawing(true);
    setHasSignatureStrokes(true);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const { x, y } = getCoordinates(e);
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => setIsDrawing(false);

  const clearSignature = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasSignatureStrokes(false);
    setSignatureStampedUrl('');
  };

  const handleTransferProofChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setTransferProofFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setTransferProofPreview(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleGenerateAndStampPdf = async (_stampSignature: boolean) => {
    setFormError('');
    setQuoteSavedMsg('');

    setIsGeneratingPdf(true);
    try {
      const latestPricing = await fetchPricingSettings();
      setPricing(latestPricing);

      const pdfBytes = await generateContractPdfBytes({
        projectCode,
        clientName: clientName.trim() || 'Autor / Cliente gmDEI',
        clientEmail: clientEmail.trim() || 'cliente@ejemplo.com',
        clientPhone: clientPhone.trim() || '59170000000',
        bookTitle: bookTitle.trim() || 'Obra en Diagramación Editorial',
        bookSize: activeSpecs.bookSize,
        entryCondition: activeSpecs.entryCondition,
        detectedPages: activeSpecs.pages,
        detectedImages: activeSpecs.images,
        wantsImageEditing: activeSpecs.wantsImageEditing,
        imagesToAdd: activeSpecs.imagesToAdd,
        detectedTables: activeSpecs.tables,
        tableSpecifications: activeSpecs.tableSpecifications,
        includeEbookFluidLayout,
        discountType,
        discountValue: parsedDiscountValue,
        discountReason,
        correctionChannel: correctionChannel || 'whatsapp',
        currency: selectedCurrency,
        pricing: latestPricing,
      });

      const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      setPdfBlobUrl(url);

      // Registrar automáticamente la cotización emitida en /admin para que nunca se pierda
      await saveEmittedQuoteProject({
        projectCode,
        clientName: clientName.trim() || 'Cliente Cotizado',
        clientEmail: clientEmail.trim() || `${projectCode.toLowerCase()}@cliente.gmdei`,
        clientPhone: clientPhone.trim() || '',
        password: clientPassword || 'GMDEI-2026!',
        bookTitle: bookTitle.trim() || 'Cotización Editorial gmDEI',
        bookSize: activeSpecs.bookSize,
        entryCondition: activeSpecs.entryCondition,
        detectedPages: activeSpecs.pages,
        detectedImages: activeSpecs.images,
        wantsImageEditing: activeSpecs.wantsImageEditing,
        imagesToAdd: activeSpecs.imagesToAdd,
        detectedTables: activeSpecs.tables,
        tableSpecifications: activeSpecs.tableSpecifications,
        includeEbookFluidLayout,
        detectedSpecs: detectedSpecsSnapshot,
        clientSpecs: clientSpecsSnapshot,
        specsMatch: specsAgreement !== 'disagree',
        correctionChannel: correctionChannel || 'whatsapp',
        currency: selectedCurrency,
        exchangeRate: breakdown.exchangeRate,
        discountType,
        discountValue: parsedDiscountValue,
        discountReason,
        discountAmountApplied: breakdown.discountAmount,
        totalCost: breakdown.totalCost,
        deposit50: breakdown.deposit50,
        estimatedDeliveryDate: deliveryProjection.estimatedDeliveryDateKey,
        budgetedHours: estimatedBudgetHours,
      });
      if (appliedPromoCode) {
        await markDiscountCodeUsed(appliedPromoCode);
      }
      setCalendarSchedule(
        getCalendarScheduleContext(
          latestPricing.daily_available_hours || 8,
          latestPricing.saturday_available_hours || 0
        )
      );
      setQuoteSavedMsg(
        `✓ Cotización ${projectCode} registrada automáticamente en el Panel Administrativo (/admin).`
      );
    } catch {
      setFormError('Ocurrió un problema al generar o registrar el PDF con pdf-lib.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // ETAPA 2 -> Discrepancia detectada -> Enviar a revisión humana (pending_human_review)
  const handleSendToHumanReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!clientName.trim() || !clientEmail.trim() || !clientPhone.trim() || !bookTitle.trim()) {
      setFormError(
        'Por favor completa tu nombre, correo, WhatsApp y título del libro para que el equipo humano de gmDEI pueda contactarte.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const { project } = await createProjectPendingHumanReview({
        projectCode,
        clientName,
        clientEmail,
        clientPhone,
        password: clientPassword || 'GMDEI-2026!',
        bookTitle,
        bookSize: manualBookSize,
        detectedSpecs: detectedSpecsSnapshot,
        clientSpecs: clientSpecsSnapshot,
        correctionChannel: correctionChannel || 'whatsapp',
        currency: selectedCurrency,
        exchangeRate: breakdown.exchangeRate,
        discountType,
        discountValue: parsedDiscountValue,
        discountReason,
        discountAmountApplied: breakdown.discountAmount,
        totalCost: breakdown.totalCost,
        deposit50: breakdown.deposit50,
      });

      setResultModal({
        mode: 'human_review',
        email: project.clientEmail,
        password: clientPassword || 'GMDEI-2026!',
        code: project.code,
      });
    } catch {
      setFormError('No se pudo registrar la solicitud de revisión humana. Intenta nuevamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ETAPA 3 -> Confirmar pago ESTRICTO del 50 % + foto comprobante + despacho a WhatsApp gmDEI
  const handleSubmitStrict50Payment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (specsAgreement !== 'agree') {
      setFormError('Completa primero la confirmación de la Etapa 1.');
      return;
    }
    if (!correctionChannel) {
      setFormError('Selecciona tu canal único obligatorio de correcciones (WhatsApp o Email).');
      return;
    }
    if (!clientName.trim() || !clientEmail.trim() || !clientPhone.trim() || !bookTitle.trim()) {
      setFormError('Completa los datos del autor (nombre, teléfono, correo) y el título del libro.');
      return;
    }
    if (!isStrict50AmountValid) {
      setFormError(
        `El monto del depósito debe coincidir exactamente con el 50 % calculado en la cotización: ${formatMoney(
          breakdown.deposit50,
          selectedCurrency
        )}.`
      );
      return;
    }
    if (!strict50Confirmed) {
      setFormError('Marca la casilla de confirmación explícita del depósito estricto del 50 %.');
      return;
    }
    if (!transferProofFile) {
      setFormError('Adjunta la foto o comprobante de tu transferencia bancaria para continuar.');
      return;
    }

    setIsSubmitting(true);
    try {
      const latestPricing = await fetchPricingSettings();
      setPricing(latestPricing);
      const uploaded = await uploadEvidenceFile(transferProofFile, `payment-proofs/${projectCode}`);

      const { project } = await registerClientAndCreateProjectAfterPayment({
        projectCode,
        clientName,
        clientEmail,
        clientPhone,
        password: clientPassword || 'GMDEI-2026!',
        bookTitle,
        bookSize,
        entryCondition,
        detectedPages,
        detectedImages,
        wantsImageEditing,
        imagesToAdd: effectiveImagesToAdd,
        detectedTables,
        tableSpecifications,
        includeEbookFluidLayout,
        detectedSpecs: detectedSpecsSnapshot,
        clientSpecs: detectedSpecsSnapshot,
        specsMatch: true,
        correctionChannel,
        currency: selectedCurrency,
        exchangeRate: breakdown.exchangeRate,
        discountType,
        discountValue: parsedDiscountValue,
        discountReason,
        discountAmountApplied: breakdown.discountAmount,
        totalCost: breakdown.totalCost,
        deposit50: breakdown.deposit50,
        paymentAmountReported: parsedReportedAmount,
        paymentProofUrl: uploaded.url,
        paymentProofName: uploaded.fileName,
        signatureDataUrl: signatureStampedUrl,
      });

      const confirmedDeposit50 =
        project.deposit50 > 0
          ? project.deposit50
          : parsedReportedAmount > 0
          ? parsedReportedAmount
          : breakdown.deposit50;

      const reviewLink = buildAdminPaymentReviewUrl({
        projectCode: project.code,
        clientName: project.clientName,
        clientPhone: project.clientPhone,
        clientEmail: project.clientEmail,
        bookTitle: project.bookTitle,
        currency: project.currency,
        deposit50: confirmedDeposit50,
        amountReported: parsedReportedAmount > 0 ? parsedReportedAmount : confirmedDeposit50,
        proofUrl: uploaded.url,
        proofName: uploaded.fileName,
      });

      const waMessage = [
        `📘 *NUEVO COMPROBANTE DE TRANSFERENCIA 50 % — gmDEI EDITORIAL*`,
        `• Código: ${project.code}`,
        `• Autor: ${project.clientName}`,
        `• Teléfono: ${project.clientPhone}`,
        `• Libro: "${project.bookTitle}"`,
        `• Monto 50 % transferido: ${formatMoney(confirmedDeposit50, project.currency)}`,
        `• Archivo: ${uploaded.fileName}`,
        ``,
        `🔎 *Ver imagen y APROBAR o NEGAR ingreso al banco:*`,
        reviewLink,
      ].join('\n');

      const rawAdminPhone = latestPricing.whatsapp_official || pricing.whatsapp_official;
      const normalizedAdminPhone = normalizeWhatsAppPhone(rawAdminPhone);
      const waUrl = buildWhatsAppSendUrl(rawAdminPhone, waMessage);

      // Intentar abrir WhatsApp (en móviles Safari/Chrome el modal ofrece además el botón directo)
      try {
        window.open(waUrl, '_blank', 'noopener,noreferrer');
      } catch {
        // El usuario puede pulsar el botón directo en el modal
      }

      setWaMsgCopied(false);
      setResultModal({
        mode: 'payment_validation',
        email: project.clientEmail,
        password: clientPassword || 'GMDEI-2026!',
        code: project.code,
        deposit50: confirmedDeposit50,
        currency: project.currency,
        whatsappUrl: waUrl,
        whatsappPhoneDisplay: normalizedAdminPhone ? `+${normalizedAdminPhone}` : 'Sin número configurado',
        whatsappMessage: waMessage,
      });
    } catch (err) {
      setFormError(
        err instanceof Error && err.message
          ? `No se pudo registrar el comprobante: ${err.message}`
          : 'No se pudo registrar el comprobante de transferencia. Intenta nuevamente.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      id="cotizador"
      aria-labelledby="quoter-heading"
      className="relative z-20 border-b border-[#DCE4E4] bg-[#F7F4EE] py-20"
    >
      <div className="mx-auto max-w-7xl px-6 lg:px-10">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#07517A]/20 bg-white px-4 py-1.5 text-xs font-bold uppercase tracking-[0.16em] text-[#07517A] shadow-2xs">
            <Sparkles className="h-3.5 w-3.5 text-[#E93416]" aria-hidden="true" />
            ETAPAS 1, 2 Y 3 · DIAGNÓSTICO, RUTA Y COTIZACIÓN CON FIRMA
          </span>
          <h2
            id="quoter-heading"
            className="font-editorial mt-4 text-3xl font-bold text-[#07517A] sm:text-5xl"
          >
            Cotiza tu manuscrito en segundos y protege cada detalle.
          </h2>
          <p className="mt-3 text-base text-[#425B69]">
            Detectamos tu archivo automáticamente, confirmamos contigo que todo coincida y definimos
            tu ruta editorial con transparencia total.
          </p>

          {/* SELECTOR MULTIMONEDA (DOP, USD, EUR, BOB, MXN, COP) */}
          <div className="mt-6 inline-flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-[#DCE4E4] bg-white p-2 shadow-xs">
            <span className="px-2 text-xs font-bold uppercase tracking-wider text-[#526C7A]">
              Moneda:
            </span>
            {SUPPORTED_CURRENCIES.map((cur) => {
              const active = selectedCurrency === cur.code;
              return (
                <button
                  key={cur.code}
                  type="button"
                  onClick={() => {
                    setSelectedCurrency(cur.code);
                    setPdfBlobUrl('');
                  }}
                  aria-pressed={active}
                  className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-[#07517A] text-white shadow-xs'
                      : 'bg-[#F8FAFC] text-[#07517A] hover:bg-[#F0F6FA]'
                  }`}
                >
                  {cur.code} ({cur.symbol})
                </button>
              );
            })}
          </div>
          {selectedCurrency !== 'USD' && (
            <p className="mt-2 text-xs font-semibold text-[#526C7A]">
              Cotizando en <strong>{breakdown.currencyDef.name} ({selectedCurrency})</strong> ·
              Tasa configurada: 1 USD = {breakdown.exchangeRate.toFixed(2)} {selectedCurrency}
            </p>
          )}

          {/* Acceso directo para clientes que ya emitieron su cotización y recibieron un código de descuento */}
          <div className="mt-4">
            <Link
              href="/aplicar-descuento"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full border border-[#28765A]/40 bg-[#E8F2ED] px-4 py-2 text-xs font-bold text-[#1E634B] shadow-2xs transition hover:bg-[#28765A] hover:text-white"
            >
              <Tag className="h-3.5 w-3.5" aria-hidden="true" />
              ¿Ya emitiste una cotización y recibiste un código de descuento? Aplícalo aquí →
            </Link>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          {/* COLUMNA IZQUIERDA (7 cols): ETAPA 1, ETAPA 2 y ETAPA 3 */}
          <div className="space-y-6 lg:col-span-7">
            {/* ==============================================================
                ETAPA 1: DETECCIÓN AUTOMÁTICA + CONFIRMACIÓN OBLIGATORIA
               ============================================================== */}
            <div className="rounded-2xl border border-[#DCE4E4] bg-white p-6 shadow-xs sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2F6] pb-4">
                <div>
                  <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#E93416]">
                    ETAPA 01 · DETECCIÓN + CONFIRMACIÓN OBLIGATORIA
                  </span>
                  <h3 className="font-editorial mt-0.5 text-xl font-bold text-[#07517A]">
                    1. Sube tu archivo y verifica el resultado detectado
                  </h3>
                </div>
                <span className="rounded-full bg-[#F0F6FA] px-3 py-1 text-xs font-bold text-[#07517A]">
                  {detectedPages} págs · {detectedImages} img · {detectedTables} tablas
                </span>
              </div>

              {/* Escalera de Entrada */}
              <div className="mt-5">
                <fieldset>
                  <legend className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#526C7A]">
                    Formato de tu archivo original (Escalera hacia Word Listo +4):
                  </legend>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {ENTRY_CONDITIONS_LADDER.map((cond) => {
                      const isSelected = entryCondition === cond.id;
                      const surchargeUsd = Number(pricing[cond.surchargeKey] || 0);
                      const surchargeConverted = convertUsdToCurrency(
                        surchargeUsd,
                        selectedCurrency,
                        pricing.exchange_rates
                      );
                      return (
                        <label
                          key={cond.id}
                          htmlFor={`cond-${cond.id}`}
                          className={`flex cursor-pointer flex-col justify-between rounded-xl border p-3.5 transition ${
                            isSelected
                              ? 'border-2 border-[#E93416] bg-[#FFF6F3]'
                              : 'border-[#DCE4E4] bg-white hover:border-[#07517A]/50'
                          }`}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex h-6 w-8 items-center justify-center rounded text-xs font-bold ${
                                  cond.badge === '+4'
                                    ? 'bg-[#28765A] text-white'
                                    : cond.badge === '0'
                                    ? 'bg-[#E93416] text-white'
                                    : 'bg-[#07517A] text-white'
                                }`}
                              >
                                {cond.badge}
                              </span>
                              <input
                                id={`cond-${cond.id}`}
                                type="radio"
                                name="entryCondition"
                                value={cond.id}
                                checked={isSelected}
                                onChange={() => {
                                  setEntryCondition(cond.id);
                                  setSpecsAgreement('pending');
                                }}
                                className="h-4 w-4 accent-[#E93416]"
                              />
                            </div>
                            <p className="mt-2 text-xs font-bold text-[#07517A]">{cond.title}</p>
                          </div>
                          <div className="mt-2 flex items-center justify-between border-t border-[#EEF2F6] pt-1.5 text-[11px] font-bold">
                            <span className="text-[#526C7A]">
                              {cond.prerequisiteSteps.length} paso(s)
                            </span>
                            <span className="text-[#E93416]">
                              {surchargeConverted === 0
                                ? `Base (+${selectedCurrency} 0)`
                                : `+ ${formatMoney(surchargeConverted, selectedCurrency)}`}
                            </span>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              </div>

              {/* Zona de carga y análisis automático */}
              <div className="mt-5 rounded-xl border-2 border-dashed border-[#07517A]/30 bg-[#F7F4EE]/60 p-5 text-center">
                <FileSearch className="mx-auto h-7 w-7 text-[#07517A]" aria-hidden="true" />
                <label
                  htmlFor="manuscriptFile"
                  className="mt-2 block cursor-pointer text-sm font-bold text-[#07517A] hover:underline"
                >
                  Sube tu archivo .docx o .pdf para análisis automático
                </label>
                <input
                  id="manuscriptFile"
                  name="manuscriptFile"
                  type="file"
                  accept=".docx,.pdf"
                  onChange={handleFileUpload}
                  className="mt-2 text-xs text-[#526C7A] file:mr-3 file:rounded-lg file:border-0 file:bg-[#07517A] file:px-4 file:py-2 file:text-xs file:font-bold file:text-white"
                />

                <div className="mt-3 flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => loadSampleFileForAnalysis('docx')}
                    className="rounded-lg border border-[#07517A]/30 bg-white px-2.5 py-1.5 text-xs font-bold text-[#07517A] hover:bg-[#07517A] hover:text-white"
                  >
                    Probar .docx real
                  </button>
                  <button
                    type="button"
                    onClick={() => loadSampleFileForAnalysis('pdf')}
                    className="rounded-lg border border-[#07517A]/30 bg-white px-2.5 py-1.5 text-xs font-bold text-[#07517A] hover:bg-[#07517A] hover:text-white"
                  >
                    Probar .pdf real
                  </button>
                  <button
                    type="button"
                    onClick={() => loadSampleFileForAnalysis('rich_demo')}
                    className="rounded-lg border border-[#E93416]/40 bg-[#FFF5F2] px-2.5 py-1.5 text-xs font-bold text-[#E93416] hover:bg-[#E93416] hover:text-white"
                  >
                    Simular 6 imágenes + 4 tablas
                  </button>
                </div>
              </div>

              {isAnalyzing && (
                <div role="status" className="mt-4 rounded-xl bg-[#07517A] p-3 text-xs font-bold text-white">
                  Analizando estructura XML / PDF del documento...
                </div>
              )}

              {analysisResult && (
                <div className="mt-4 rounded-xl border border-[#28765A]/40 bg-[#E8F2ED] p-3.5 text-xs text-[#193847]">
                  <strong className="text-[#1E634B]">✓ Detectado en {analysisResult.fileName}:</strong>{' '}
                  {analysisResult.details.join(' · ')}
                </div>
              )}

              {/* Resumen editable de detección inicial */}
              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] p-3">
                  <label htmlFor="detectedPages" className="block text-[11px] font-bold text-[#07517A]">
                    Páginas detectadas
                  </label>
                  <input
                    id="detectedPages"
                    name="detectedPages"
                    type="number"
                    min={1}
                    value={detectedPages}
                    onChange={(e) => {
                      setDetectedPages(Math.max(1, Number(e.target.value)));
                      setSpecsAgreement('pending');
                    }}
                    className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-2.5 py-1.5 text-sm font-bold text-[#07517A]"
                  />
                </div>
                <div className="rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] p-3">
                  <label htmlFor="detectedImages" className="block text-[11px] font-bold text-[#07517A]">
                    Imágenes detectadas
                  </label>
                  <input
                    id="detectedImages"
                    name="detectedImages"
                    type="number"
                    min={0}
                    value={detectedImages}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value));
                      setDetectedImages(val);
                      if (val > 0) {
                        setWantsToAddImagesWhenZero(false);
                        setImagesToAdd(0);
                      }
                      setSpecsAgreement('pending');
                    }}
                    className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-2.5 py-1.5 text-sm font-bold text-[#07517A]"
                  />
                </div>
                <div className="rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] p-3">
                  <label htmlFor="detectedTables" className="block text-[11px] font-bold text-[#07517A]">
                    Tablas detectadas
                  </label>
                  <input
                    id="detectedTables"
                    name="detectedTables"
                    type="number"
                    min={0}
                    value={detectedTables}
                    onChange={(e) => {
                      setDetectedTables(Math.max(0, Number(e.target.value)));
                      setSpecsAgreement('pending');
                    }}
                    className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-2.5 py-1.5 text-sm font-bold text-[#07517A]"
                  />
                </div>
              </div>

              {/* Opciones condicionales sobre lo detectado */}
              {detectedImages > 0 && (
                <div className="mt-4 rounded-xl border border-[#07517A]/25 bg-[#F0F6FA] p-3.5">
                  <label className="flex cursor-pointer items-center gap-3 text-xs font-bold text-[#07517A] sm:text-sm">
                    <input
                      type="checkbox"
                      checked={wantsImageEditing}
                      onChange={(e) => setWantsImageEditing(e.target.checked)}
                      className="h-4 w-4 accent-[#E93416]"
                    />
                    <span>
                      Detectamos {detectedImages} imágenes. ¿Deseas edición y retoque profesional? (+{' '}
                      {formatMoney(
                        detectedImages * breakdown.imageEditUnitCost,
                        selectedCurrency
                      )})
                    </span>
                  </label>
                </div>
              )}

              {detectedImages === 0 && (
                <div className="mt-4 space-y-2.5 rounded-xl border border-[#E93416]/25 bg-[#FFF6F3] p-3.5">
                  <label className="flex cursor-pointer items-center gap-3 text-xs font-bold text-[#07517A] sm:text-sm">
                    <input
                      type="checkbox"
                      checked={wantsToAddImagesWhenZero}
                      onChange={(e) => {
                        setWantsToAddImagesWhenZero(e.target.checked);
                        if (e.target.checked && imagesToAdd === 0) setImagesToAdd(4);
                        if (!e.target.checked) setImagesToAdd(0);
                      }}
                      className="h-4 w-4 accent-[#E93416]"
                    />
                    <span>
                      No se detectaron imágenes. ¿Deseas agregar imágenes nuevas? (
                      {formatMoney(breakdown.imageInsertUnitCost, selectedCurrency)}/img)
                    </span>
                  </label>
                  {wantsToAddImagesWhenZero && (
                    <div className="flex items-center gap-3 pl-7">
                      <label htmlFor="imagesToAddInput" className="text-xs font-bold text-[#193847]">
                        ¿Cuántas imágenes agregarás?:
                      </label>
                      <input
                        id="imagesToAddInput"
                        type="number"
                        min={1}
                        value={imagesToAdd}
                        onChange={(e) => setImagesToAdd(Math.max(1, Number(e.target.value)))}
                        className="w-24 rounded-lg border border-[#767676] bg-white px-2.5 py-1 text-sm font-bold"
                      />
                    </div>
                  )}
                </div>
              )}

              {detectedTables > 0 && (
                <div className="mt-4 rounded-xl border border-[#07517A]/30 bg-[#F7F4EE] p-3.5">
                  <label htmlFor="tableSpecifications" className="block text-xs font-bold text-[#07517A]">
                    Especificación de las {detectedTables} tablas detectadas (+{' '}
                    {formatMoney(
                      detectedTables * breakdown.tableLayoutUnitCost,
                      selectedCurrency
                    )}): *
                  </label>
                  <textarea
                    id="tableSpecifications"
                    rows={2}
                    value={tableSpecifications}
                    onChange={(e) => setTableSpecifications(e.target.value)}
                    placeholder="Indica estructura, columnas o estilo deseado para las tablas..."
                    className="mt-1.5 w-full rounded-lg border border-[#767676] bg-white p-2.5 text-xs"
                  />
                </div>
              )}

              {/* SERVICIO ADICIONAL EN ÁREA DE MAQUETACIÓN: EBOOK FLUIDO (55 % DE LA DIAGRAMACIÓN) */}
              <div
                className={`mt-4 rounded-xl border-2 p-4 transition ${
                  includeEbookFluidLayout
                    ? 'border-[#07517A] bg-[#F0F6FA]'
                    : 'border-[#DCE4E4] bg-[#FBFCFD] hover:border-[#07517A]/40'
                }`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#E93416]">
                    ÁREA DE MAQUETACIÓN · SERVICIO ADICIONAL ({breakdown.ebookFluidPercent} % DE LA
                    DIAGRAMACIÓN)
                  </span>
                </div>
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={includeEbookFluidLayout}
                    onChange={(e) => {
                      setIncludeEbookFluidLayout(e.target.checked);
                      setPdfBlobUrl('');
                    }}
                    className="mt-1 h-4 w-4 accent-[#E93416]"
                  />
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#07517A] sm:text-sm">
                        Incluir Diagramación Fluida para eBook (EPUB / Kindle Reflowable)
                      </span>
                      <span className="rounded-full bg-[#E93416]/10 px-2.5 py-0.5 text-xs font-bold text-[#E93416]">
                        + {formatMoney(breakdown.ebookFluidUnitCost, selectedCurrency)} (
                        {breakdown.ebookFluidPercent} %)
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#526C7A]">
                      Servicio adicional de maquetación calculado automáticamente como el{' '}
                      <strong>{breakdown.ebookFluidPercent} % del costo de diagramación</strong> (
                      {formatMoney(breakdown.pagesCost, selectedCurrency)}). Incluye versión fluida
                      adaptable a Kindle, Apple Books, Kobo, tablets y móviles con índice
                      interactivo.
                    </p>
                  </div>
                </label>
              </div>

              {/* CONFIRMACIÓN OBLIGATORIA DE ETAPA 1 */}
              <div className="mt-6 rounded-2xl border-2 border-[#07517A] bg-[#F0F6FA] p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#E93416]">
                  Confirmación obligatoria · Etapa 1
                </p>
                <p className="mt-1 text-sm font-bold text-[#07517A]">
                  ¿Estás de acuerdo con el resultado detectado ({detectedPages} páginas,{' '}
                  {detectedImages} imágenes, {detectedTables} tablas y formato{' '}
                  {breakdown.conditionObj.badge})?
                </p>

                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSpecsAgreement('agree');
                      setFormError('');
                    }}
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 px-4 py-3 text-xs font-bold transition ${
                      specsAgreement === 'agree'
                        ? 'border-[#28765A] bg-[#28765A] text-white shadow-sm'
                        : 'border-[#28765A]/40 bg-white text-[#1E634B] hover:border-[#28765A]'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Sí, estoy de acuerdo con lo detectado
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSpecsAgreement('disagree');
                      syncManualFromDetected({
                        condition: entryCondition,
                        pages: detectedPages,
                        images: detectedImages,
                        tables: detectedTables,
                        size: bookSize,
                      });
                      setFormError('');
                    }}
                    className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 px-4 py-3 text-xs font-bold transition ${
                      specsAgreement === 'disagree'
                        ? 'border-purple-700 bg-purple-700 text-white shadow-sm'
                        : 'border-purple-400 bg-white text-purple-800 hover:border-purple-700'
                    }`}
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    No estoy de acuerdo · Indicar datos reales
                  </button>
                </div>

                {/* FORMULARIO MANUAL ANTE DISCREPANCIA (client_specs) */}
                {specsAgreement === 'disagree' && (
                  <div className="mt-5 space-y-4 rounded-xl border border-purple-300 bg-white p-5">
                    <div>
                      <h4 className="text-sm font-bold text-purple-900">
                        Especifica las características reales de tu proyecto
                      </h4>
                      <p className="mt-0.5 text-xs text-[#526C7A]">
                        Guardaremos tanto lo detectado automáticamente como tus datos reales para
                        que el equipo humano de gmDEI lo analice antes de cotizar.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="manualCondition"
                          className="block text-xs font-bold text-[#07517A]"
                        >
                          Formato / Condición real del archivo:
                        </label>
                        <select
                          id="manualCondition"
                          value={manualCondition}
                          onChange={(e) => setManualCondition(e.target.value as EntryConditionId)}
                          className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 text-xs font-bold"
                        >
                          {ENTRY_CONDITIONS_LADDER.map((c) => (
                            <option key={c.id} value={c.id}>
                              [{c.badge}] {c.title}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="manualBookSize"
                          className="block text-xs font-bold text-[#07517A]"
                        >
                          Tamaño real del libro:
                        </label>
                        <select
                          id="manualBookSize"
                          value={manualBookSize}
                          onChange={(e) => setManualBookSize(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 text-xs font-bold"
                        >
                          <option value="14 x 21 cm (Novela / Ensayo)">14 × 21 cm (Novela / Ensayo)</option>
                          <option value="15 x 21 cm (Estándar Editorial)">15 × 21 cm (Estándar Editorial)</option>
                          <option value="17 x 24 cm (Académico / Técnico)">17 × 24 cm (Académico / Técnico)</option>
                          <option value="eBook Fluido (EPUB / Kindle Reflowable)">
                            eBook Fluido (EPUB / Kindle Reflowable)
                          </option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="manualPages" className="block text-xs font-bold text-[#07517A]">
                          Páginas reales estimadas:
                        </label>
                        <input
                          id="manualPages"
                          type="number"
                          min={1}
                          value={manualPages}
                          onChange={(e) => setManualPages(Math.max(1, Number(e.target.value)))}
                          className="mt-1 w-full rounded-lg border border-[#767676] px-3 py-2 text-xs font-bold"
                        />
                      </div>

                      <div>
                        <label htmlFor="manualTables" className="block text-xs font-bold text-[#07517A]">
                          Cantidad real de tablas:
                        </label>
                        <input
                          id="manualTables"
                          type="number"
                          min={0}
                          value={manualTables}
                          onChange={(e) => setManualTables(Math.max(0, Number(e.target.value)))}
                          className="mt-1 w-full rounded-lg border border-[#767676] px-3 py-2 text-xs font-bold"
                        />
                      </div>

                      <div>
                        <label htmlFor="manualImages" className="block text-xs font-bold text-[#07517A]">
                          Imágenes existentes en tu archivo:
                        </label>
                        <input
                          id="manualImages"
                          type="number"
                          min={0}
                          value={manualImages}
                          onChange={(e) => setManualImages(Math.max(0, Number(e.target.value)))}
                          className="mt-1 w-full rounded-lg border border-[#767676] px-3 py-2 text-xs font-bold"
                        />
                      </div>

                      <div className="flex flex-col justify-center gap-2 pt-2">
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#193847]">
                          <input
                            type="checkbox"
                            checked={manualWantsEditImages}
                            onChange={(e) => setManualWantsEditImages(e.target.checked)}
                            className="h-4 w-4 accent-purple-700"
                          />
                          Tiene imágenes para editar / retocar
                        </label>
                        <label className="flex cursor-pointer items-center gap-2 text-xs font-bold text-[#193847]">
                          <input
                            type="checkbox"
                            checked={manualWantsAddImages}
                            onChange={(e) => {
                              setManualWantsAddImages(e.target.checked);
                              if (e.target.checked && manualImagesToAdd === 0) setManualImagesToAdd(3);
                            }}
                            className="h-4 w-4 accent-purple-700"
                          />
                          Deseo agregar imágenes nuevas
                        </label>
                      </div>
                    </div>

                    {manualWantsAddImages && (
                      <div>
                        <label
                          htmlFor="manualImagesToAdd"
                          className="block text-xs font-bold text-[#07517A]"
                        >
                          ¿Cuántas imágenes nuevas deseas agregar?
                        </label>
                        <input
                          id="manualImagesToAdd"
                          type="number"
                          min={1}
                          value={manualImagesToAdd}
                          onChange={(e) => setManualImagesToAdd(Math.max(1, Number(e.target.value)))}
                          className="mt-1 w-32 rounded-lg border border-[#767676] px-3 py-1.5 text-xs font-bold"
                        />
                      </div>
                    )}

                    {manualTables > 0 && (
                      <div>
                        <label
                          htmlFor="manualTableSpecs"
                          className="block text-xs font-bold text-[#07517A]"
                        >
                          Detalle real de tus tablas:
                        </label>
                        <input
                          id="manualTableSpecs"
                          type="text"
                          value={manualTableSpecs}
                          onChange={(e) => setManualTableSpecs(e.target.value)}
                          placeholder="Ej. 6 tablas financieras y cronológicas a dos columnas"
                          className="mt-1 w-full rounded-lg border border-[#767676] px-3 py-2 text-xs"
                        />
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="manualClientNotes"
                        className="block text-xs font-bold text-[#07517A]"
                      >
                        Explica brevemente la diferencia detectada:
                      </label>
                      <textarea
                        id="manualClientNotes"
                        rows={2}
                        value={manualClientNotes}
                        onChange={(e) => setManualClientNotes(e.target.value)}
                        placeholder="Ej. El PDF tiene fotos escaneadas y cuadros en imagen que no se contaron automáticamente..."
                        className="mt-1 w-full rounded-lg border border-[#767676] p-2.5 text-xs"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* ==============================================================
                ETAPA 2: DEFINICIÓN DE RUTA Y ANÁLISIS HUMANO ANTE DISCREPANCIA
               ============================================================== */}
            <div className="rounded-2xl border border-[#DCE4E4] bg-white p-6 shadow-xs sm:p-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2F6] pb-4">
                <div>
                  <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#E93416]">
                    ETAPA 02 · RUTA EDITORIAL Y VALIDACIÓN
                  </span>
                  <h3 className="font-editorial mt-0.5 text-xl font-bold text-[#07517A]">
                    2. Ruta de Pre-requisitos y Datos del Proyecto
                  </h3>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    specsAgreement === 'agree'
                      ? 'bg-[#E8F2ED] text-[#1E634B]'
                      : specsAgreement === 'disagree'
                      ? 'bg-purple-100 text-purple-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {specsAgreement === 'agree'
                    ? '✓ Ruta lista para Etapa 3'
                    : specsAgreement === 'disagree'
                    ? 'En análisis humano (pending_human_review)'
                    : 'Pendiente confirmación Etapa 1'}
                </span>
              </div>

              {/* Escalera calculada dinámicamente */}
              <div className="mt-4 rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-[#526C7A]">
                  Ruta calculada desde Etapa 1 ({breakdown.conditionObj.badge}):
                </p>
                <ol className="mt-2 flex flex-wrap items-center gap-2 text-xs font-bold text-[#07517A]">
                  {breakdown.conditionObj.prerequisiteSteps.map((step, i) => (
                    <li
                      key={step}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#07517A]/20 bg-white px-2.5 py-1"
                    >
                      <span className="text-[#E93416]">{i + 1}.</span> {step}
                    </li>
                  ))}
                  <li className="inline-flex items-center gap-1 rounded-lg bg-[#07517A] px-2.5 py-1 text-white">
                    → Etapas 4 a 11 hasta Imprenta & ISBN
                  </li>
                </ol>
              </div>

              {/* Mensaje amable y bloqueo de avance automático si specs_match === false */}
              {specsAgreement === 'disagree' && (
                <div
                  role="status"
                  className="mt-5 rounded-2xl border-2 border-purple-300 bg-purple-50 p-5"
                >
                  <div className="flex items-start gap-3">
                    <UserCheck
                      className="mt-0.5 h-6 w-6 shrink-0 text-purple-700"
                      aria-hidden="true"
                    />
                    <div>
                      <h4 className="font-editorial text-lg font-bold text-purple-950">
                        En análisis por el equipo humano de gmDEI
                      </h4>
                      <p className="mt-1 text-xs leading-relaxed text-purple-900 sm:text-sm">
                        Hemos pausado el avance automático a la cotización y firma para proteger tu
                        presupuesto y la calidad de tu libro. Un editor de <strong>gmDEI</strong>{' '}
                        revisará personalmente la diferencia entre lo detectado automáticamente y tus
                        especificaciones reales, ajustará la ruta exacta y aprobará tu paso a la
                        Etapa 3.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Datos del Autor + Canal Único Obligatorio */}
              <div className="mt-5 space-y-5">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="bookTitle" className="block text-xs font-bold text-[#193847]">
                      Título del libro *
                    </label>
                    <input
                      id="bookTitle"
                      name="bookTitle"
                      type="text"
                      required
                      value={bookTitle}
                      onChange={(e) => setBookTitle(e.target.value)}
                      placeholder="Ej. El jardín de las voces"
                      className="mt-1 w-full rounded-lg border border-[#767676] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="clientName" className="block text-xs font-bold text-[#193847]">
                      Nombre completo del Autor *
                    </label>
                    <input
                      id="clientName"
                      name="clientName"
                      type="text"
                      autoComplete="name"
                      required
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder="Ej. Camila Mendoza"
                      className="mt-1 w-full rounded-lg border border-[#767676] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="clientEmail" className="block text-xs font-bold text-[#193847]">
                      Correo electrónico (Usuario /mi-proyecto) *
                    </label>
                    <input
                      id="clientEmail"
                      name="clientEmail"
                      type="email"
                      autoComplete="email"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      required
                      value={clientEmail}
                      onChange={(e) => setClientEmail(e.target.value)}
                      placeholder="autor@correo.com"
                      className="mt-1 w-full rounded-lg border border-[#767676] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="clientPhone" className="block text-xs font-bold text-[#193847]">
                      Teléfono / WhatsApp *
                    </label>
                    <input
                      id="clientPhone"
                      name="clientPhone"
                      type="tel"
                      autoComplete="tel"
                      required
                      value={clientPhone}
                      onChange={(e) => setClientPhone(e.target.value)}
                      placeholder="59171234567"
                      className="mt-1 w-full rounded-lg border border-[#767676] px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="bookSize" className="block text-xs font-bold text-[#193847]">
                      Formato del Libro
                    </label>
                    <select
                      id="bookSize"
                      name="bookSize"
                      value={bookSize}
                      onChange={(e) => {
                        setBookSize(e.target.value);
                        if (e.target.value.includes('eBook Fluido')) {
                          setIncludeEbookFluidLayout(true);
                        }
                      }}
                      className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 text-sm"
                    >
                      <option value="14 x 21 cm (Novela / Ensayo)">14 × 21 cm (Novela / Ensayo)</option>
                      <option value="15 x 21 cm (Estándar Editorial)">15 × 21 cm (Estándar Editorial)</option>
                      <option value="17 x 24 cm (Académico / Técnico)">17 × 24 cm (Académico / Técnico)</option>
                      <option value="eBook Fluido (EPUB / Kindle Reflowable)">
                        eBook Fluido (EPUB / Kindle Reflowable)
                      </option>
                    </select>
                  </div>
                </div>

                {/* Selector de Canal Único Bloqueado */}
                <fieldset>
                  <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-[#E93416]">
                    Canal Único Obligatorio de Correcciones (al elegir uno, el otro queda bloqueado):
                  </legend>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label
                      htmlFor="channel-whatsapp"
                      className={`flex cursor-pointer flex-col justify-between rounded-xl border-2 p-4 transition ${
                        correctionChannel === 'whatsapp'
                          ? 'border-[#28765A] bg-[#E8F2ED]'
                          : correctionChannel === 'email'
                          ? 'border-[#DCE4E4] bg-slate-100 opacity-60'
                          : 'border-[#DCE4E4] hover:border-[#07517A]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-sm font-bold text-[#07517A]">
                          <MessageCircle className="h-4 w-4 text-[#28765A]" aria-hidden="true" />
                          WhatsApp Exclusivo
                        </span>
                        <input
                          id="channel-whatsapp"
                          type="radio"
                          name="correctionChannel"
                          checked={correctionChannel === 'whatsapp'}
                          onChange={() => setCorrectionChannel('whatsapp')}
                          className="h-4 w-4 accent-[#28765A]"
                        />
                      </div>
                      {correctionChannel === 'email' && (
                        <span className="mt-2 inline-flex w-fit items-center gap-1 rounded bg-[#193847] px-2 py-0.5 text-[10px] font-bold text-white">
                          <Lock className="h-3 w-3" aria-hidden="true" /> BLOQUEADO
                        </span>
                      )}
                    </label>

                    <label
                      htmlFor="channel-email"
                      className={`flex cursor-pointer flex-col justify-between rounded-xl border-2 p-4 transition ${
                        correctionChannel === 'email'
                          ? 'border-[#07517A] bg-[#F0F6FA]'
                          : correctionChannel === 'whatsapp'
                          ? 'border-[#DCE4E4] bg-slate-100 opacity-60'
                          : 'border-[#DCE4E4] hover:border-[#07517A]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-sm font-bold text-[#07517A]">
                          <Mail className="h-4 w-4 text-[#07517A]" aria-hidden="true" />
                          Email Exclusivo
                        </span>
                        <input
                          id="channel-email"
                          type="radio"
                          name="correctionChannel"
                          checked={correctionChannel === 'email'}
                          onChange={() => setCorrectionChannel('email')}
                          className="h-4 w-4 accent-[#07517A]"
                        />
                      </div>
                      {correctionChannel === 'whatsapp' && (
                        <span className="mt-2 inline-flex w-fit items-center gap-1 rounded bg-[#193847] px-2 py-0.5 text-[10px] font-bold text-white">
                          <Lock className="h-3 w-3" aria-hidden="true" /> BLOQUEADO
                        </span>
                      )}
                    </label>
                  </div>
                </fieldset>
              </div>
            </div>

            {/* ==============================================================
                ETAPA 3: FIRMA ELECTRÓNICA + PAGO ESTRICTO 50 % + FOTO TRANSFERENCIA
                (Solo desbloqueada si Etapa 1 y Etapa 2 concuerdan)
               ============================================================== */}
            {specsAgreement === 'agree' ? (
              <div className="rounded-2xl border border-[#DCE4E4] bg-white p-6 shadow-xs sm:p-7 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EEF2F6] pb-4">
                  <div>
                    <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#E93416]">
                      ETAPA 03 · COTIZACIÓN PDF + DEPÓSITO ESTRICTO DEL 50 %
                    </span>
                    <h3 className="font-editorial mt-0.5 text-xl font-bold text-[#07517A]">
                      3. Cotización PDF (con espacio de firma en blanco) y Transferencia
                    </h3>
                  </div>
                  <span className="rounded-full bg-[#E8F2ED] px-3 py-1 text-xs font-bold text-[#1E634B]">
                    Sin firma requerida para cotizar
                  </span>
                </div>

                {/* Emisión directa de Cotización PDF con espacio de firma en blanco */}
                <div className="rounded-2xl border border-[#DCE4E4] bg-[#F8FAFC] p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-[#07517A]">
                        Cotización PDF lista al instante en {selectedCurrency}
                      </p>
                      <p className="mt-1 text-xs text-[#526C7A]">
                        La firma no es prerrequisito para generar ni descargar tu cotización. El
                        documento PDF incluye un <strong>espacio limpio en blanco</strong> con
                        líneas de firma al pie para cuando desees firmarlo.
                      </p>
                    </div>
                  </div>

                  {/* Vista simbólica del espacio en blanco de firma */}
                  <div className="rounded-xl border border-dashed border-[#07517A]/35 bg-white p-4">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#526C7A]">
                      Espacio en blanco reservado para firma en el PDF:
                    </p>
                    <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2">
                      <div className="border-t border-[#193847]/60 pt-1.5 text-[11px] font-semibold text-[#526C7A]">
                        Firma del Autor / Cliente ({clientName || 'En blanco'})
                      </div>
                      <div className="border-t border-[#193847]/60 pt-1.5 text-[11px] font-semibold text-[#526C7A]">
                        Por Editora gmDEI
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleGenerateAndStampPdf(false)}
                      disabled={isGeneratingPdf}
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#07517A] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#07517A]/90 disabled:opacity-50 sm:text-sm"
                    >
                      <FileCheck className="h-4 w-4" aria-hidden="true" />
                      {isGeneratingPdf
                        ? 'Generando Cotización PDF...'
                        : `Generar Cotización PDF en ${selectedCurrency}`}
                    </button>
                  </div>
                </div>

                {/* FORMULARIO OBLIGATORIO DE CONFIRMACIÓN DE PAGO ESTRICTO 50 % + COMPROBANTE */}
                <form
                  onSubmit={handleSubmitStrict50Payment}
                  aria-label="Confirmación obligatoria de pago 50 %"
                  className="space-y-4 rounded-2xl border-2 border-[#E93416]/35 bg-[#FFFBF9] p-5"
                >
                  <div>
                    <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#E93416]">
                      FORMULARIO OBLIGATORIO DE PAGO INICIAL (50 % EXACTO)
                    </span>
                    <h4 className="font-editorial mt-1 text-lg font-bold text-[#07517A]">
                      Registra tu transferencia estricta del 50 % (
                      {formatMoney(breakdown.deposit50, selectedCurrency)})
                    </h4>
                    <p className="mt-0.5 text-xs text-[#526C7A]">
                      Una vez enviado el comprobante, se guardará en tu expediente, se notificará en{' '}
                      <code>/admin</code> para validación y podrás despacharlo directo al WhatsApp
                      oficial de gmDEI.
                    </p>
                  </div>

                  {/* 1 y 2. Confirmación de datos del autor y título */}
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#DCE4E4] bg-white p-3.5 text-xs sm:grid-cols-2">
                    <div>
                      <span className="font-bold text-[#526C7A]">Autor:</span>{' '}
                      <strong className="text-[#07517A]">{clientName || 'Completa en Etapa 2'}</strong>
                    </div>
                    <div>
                      <span className="font-bold text-[#526C7A]">Teléfono / Correo:</span>{' '}
                      <strong className="text-[#07517A]">
                        {clientPhone || '—'} · {clientEmail || '—'}
                      </strong>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="font-bold text-[#526C7A]">Título del libro:</span>{' '}
                      <strong className="text-[#07517A]">{bookTitle || 'Completa en Etapa 2'}</strong>
                    </div>
                  </div>

                  {/* 3. Validación estricta del 50 % */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="reportedDepositAmount"
                        className="block text-xs font-bold text-[#07517A]"
                      >
                        Monto exacto transferido (50 % requerido:{' '}
                        {formatMoney(breakdown.deposit50, selectedCurrency)}) *
                      </label>
                      <input
                        id="reportedDepositAmount"
                        name="reportedDepositAmount"
                        type="text"
                        inputMode="decimal"
                        required
                        value={reportedDepositAmount}
                        onChange={(e) => setReportedDepositAmount(e.target.value)}
                        placeholder={breakdown.deposit50.toFixed(2)}
                        aria-invalid={
                          reportedDepositAmount.trim() !== '' && !isStrict50AmountValid
                        }
                        className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold text-[#07517A]"
                      />
                      {reportedDepositAmount.trim() !== '' && !isStrict50AmountValid && (
                        <p className="mt-1 text-[11px] font-bold text-[#C82A10]">
                          Debe coincidir exactamente con{' '}
                          {formatMoney(breakdown.deposit50, selectedCurrency)} (50 %).
                        </p>
                      )}
                    </div>

                    {/* 4. Carga de foto/comprobante */}
                    <div>
                      <label
                        htmlFor="transferProofInput"
                        className="block text-xs font-bold text-[#07517A]"
                      >
                        Foto o comprobante de transferencia bancaria *
                      </label>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          id="transferProofInput"
                          name="transferProofInput"
                          type="file"
                          accept="image/*,.pdf"
                          required
                          onChange={handleTransferProofChange}
                          className="w-full text-xs text-[#526C7A] file:mr-2 file:rounded-lg file:border-0 file:bg-[#E93416] file:px-3 file:py-2 file:text-xs file:font-bold file:text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {transferProofPreview && transferProofFile && (
                    <div className="flex items-center gap-3 rounded-xl border border-[#28765A]/30 bg-[#E8F2ED] p-3">
                      {transferProofFile.type.startsWith('image/') ? (
                        <img
                          src={transferProofPreview}
                          alt="Vista previa del comprobante de transferencia"
                          className="h-14 w-14 rounded-lg border border-white object-cover shadow-xs"
                        />
                      ) : (
                        <Upload className="h-6 w-6 text-[#1E634B]" aria-hidden="true" />
                      )}
                      <div className="text-xs">
                        <p className="font-bold text-[#1E634B]">Comprobante listo para enviar</p>
                        <p className="text-[#425B69]">{transferProofFile.name}</p>
                      </div>
                    </div>
                  )}

                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#DCE4E4] bg-white p-3 text-xs font-semibold text-[#193847]">
                    <input
                      type="checkbox"
                      checked={strict50Confirmed}
                      onChange={(e) => setStrict50Confirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-[#E93416]"
                    />
                    <span>
                      Confirmo explícitamente haber depositado el <strong>50 % estricto</strong> de la
                      cotización (
                      <strong>{formatMoney(breakdown.deposit50, selectedCurrency)}</strong>) y entiendo
                      que el portal de producción quedará activo en cuanto el equipo de gmDEI valide la
                      transferencia.
                    </span>
                  </label>

                  <div>
                    <label
                      htmlFor="clientPassword"
                      className="block text-xs font-bold uppercase tracking-wider text-[#07517A]"
                    >
                      Contraseña para tu cuenta en /mi-proyecto
                    </label>
                    <input
                      id="clientPassword"
                      name="clientPassword"
                      type="text"
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={clientPassword}
                      onChange={(e) => setClientPassword(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#767676] bg-white px-3.5 py-2 font-mono text-sm font-bold"
                    />
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-[#E93416] bg-[#FFF5F2] p-3.5 text-xs font-bold text-[#A23A1F]"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 text-[#E93416]" aria-hidden="true" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#E93416] px-6 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-[#c82a10] disabled:opacity-45"
                  >
                    <MessageCircle className="h-5 w-5" aria-hidden="true" />
                    {isSubmitting
                      ? 'Registrando comprobante y expediente...'
                      : `Enviar Comprobante 50 % (${formatMoney(
                          breakdown.deposit50,
                          selectedCurrency
                        )}) a gmDEI →`}
                  </button>
                </form>
              </div>
            ) : specsAgreement === 'disagree' ? (
              /* BLOQUE DE ENVÍO A ANÁLISIS HUMANO (ETAPA 3 BLOQUEADA) */
              <form
                onSubmit={handleSendToHumanReview}
                className="rounded-2xl border-2 border-purple-300 bg-white p-6 shadow-xs space-y-4"
              >
                <div className="flex items-center gap-2 text-purple-800">
                  <Lock className="h-5 w-5" aria-hidden="true" />
                  <h3 className="font-editorial text-lg font-bold">
                    Etapa 3 (Cotización y Pago) pausada hasta revisión humana
                  </h3>
                </div>
                <p className="text-xs leading-relaxed text-[#425B69] sm:text-sm">
                  Crea tu expediente ahora y nuestro equipo en <code>/admin</code> revisará la
                  discrepancia entre lo detectado automáticamente y tus datos reales para liberarte
                  la cotización exacta.
                </p>

                <div>
                  <label
                    htmlFor="humanReviewPassword"
                    className="block text-xs font-bold uppercase tracking-wider text-[#07517A]"
                  >
                    Contraseña para consultar tu estado en /mi-proyecto
                  </label>
                  <input
                    id="humanReviewPassword"
                    type="text"
                    required
                    minLength={6}
                    value={clientPassword}
                    onChange={(e) => setClientPassword(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#767676] bg-white px-3.5 py-2 font-mono text-sm font-bold"
                  />
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[#E93416] bg-[#FFF5F2] p-3.5 text-xs font-bold text-[#A23A1F]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 text-[#E93416]" aria-hidden="true" />
                    <span>{formError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-purple-700 px-6 py-3.5 text-sm font-bold text-white shadow-md transition hover:bg-purple-800 disabled:opacity-50"
                >
                  <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                  {isSubmitting
                    ? 'Enviando a análisis humano...'
                    : 'Enviar archivo a revisión del equipo humano de gmDEI →'}
                </button>
              </form>
            ) : (
              <div className="rounded-2xl border border-dashed border-[#07517A]/35 bg-white/80 p-6 text-center">
                <Lock className="mx-auto h-6 w-6 text-[#07517A]" aria-hidden="true" />
                <p className="mt-2 text-sm font-bold text-[#07517A]">
                  Confirma el diagnóstico en la Etapa 1 para desbloquear tu ruta y cotización PDF
                </p>
                <p className="mt-1 text-xs text-[#526C7A]">
                  Si los datos coinciden pasarás a firma y depósito del 50 %; si hay diferencias,
                  activaremos revisión humana para proteger tu obra.
                </p>
              </div>
            )}
          </div>

          {/* COLUMNA DERECHA STICKY (5 cols): Resumen en vivo + Vista previa PDF */}
          <aside className="lg:sticky lg:top-24 lg:col-span-5">
            <div className="space-y-5 rounded-3xl border border-[#DCE4E4] bg-white p-6 shadow-xl sm:p-7">
              <div className="flex items-center justify-between border-b border-[#EEF2F6] pb-4">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-widest text-[#E93416]">
                    COTIZACIÓN TRANSPARENTE EN TIEMPO REAL
                  </span>
                  <h3 className="font-editorial text-2xl font-bold text-[#07517A]">
                    Resumen gmDEI
                  </h3>
                </div>
                <span className="rounded-lg bg-[#F7F4EE] px-2.5 py-1 font-mono text-xs font-bold text-[#07517A]">
                  {projectCode}
                </span>
              </div>

              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#526C7A]">
                    Diagramación ({activeSpecs.pages} págs ×{' '}
                    {formatMoney(breakdown.ratePerPageConverted, selectedCurrency)})
                  </span>
                  <span className="font-bold">
                    {formatMoney(breakdown.pagesCost, selectedCurrency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#526C7A]">
                    Condición de entrada ({breakdown.conditionObj.badge})
                  </span>
                  <span className="font-bold">
                    {formatMoney(breakdown.conditionSurcharge, selectedCurrency)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#526C7A]">Tratamiento de imágenes / tablas</span>
                  <span className="font-bold">
                    {formatMoney(
                      breakdown.imageEditCost +
                        breakdown.imageInsertCost +
                        breakdown.tableCost,
                      selectedCurrency
                    )}
                  </span>
                </div>
                {includeEbookFluidLayout && (
                  <div className="flex justify-between text-[#07517A]">
                    <span className="font-semibold">
                      eBook fluido adicional ({breakdown.ebookFluidPercent} % diagramación)
                    </span>
                    <span className="font-bold">
                      {formatMoney(breakdown.ebookFluidCost, selectedCurrency)}
                    </span>
                  </div>
                )}

                {/* CÓDIGO DE DESCUENTO ALFANUMÉRICO (EMITIDO EXCLUSIVAMENTE DESDE /admin) */}
                <div className="mt-3 rounded-2xl border border-[#DCE4E4] bg-[#F8FAFC] p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#07517A]">
                      <Tag className="h-3.5 w-3.5 text-[#E93416]" aria-hidden="true" />
                      ¿Tienes un código de descuento?
                    </span>
                    {appliedPromoCode && (
                      <button
                        type="button"
                        onClick={handleRemovePromoCode}
                        className="text-[11px] font-bold text-[#E93416] hover:underline"
                      >
                        Quitar
                      </button>
                    )}
                  </div>

                  {appliedPromoCode ? (
                    <div className="rounded-xl border border-[#28765A]/40 bg-[#E8F2ED] px-3 py-2.5 text-xs text-[#1E634B]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-extrabold">{appliedPromoCode}</span>
                        <span className="rounded-full bg-[#1E634B] px-2 py-0.5 text-[10px] font-bold text-white">
                          ✓ Verificado
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] font-semibold">
                        {discountReason || 'Descuento autorizado por Editora gmDEI.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex gap-2">
                        <label htmlFor="quotePromoCodeInput" className="sr-only">
                          Código alfanumérico de descuento
                        </label>
                        <input
                          id="quotePromoCodeInput"
                          type="text"
                          value={promoCodeInput}
                          onChange={(e) => {
                            setPromoCodeInput(e.target.value.toUpperCase());
                            if (promoCodeError) setPromoCodeError('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleApplyPromoCode();
                            }
                          }}
                          placeholder="Ej. GMD-XXXX-XXXXXX"
                          className="min-h-[42px] flex-1 rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-xs font-bold uppercase tracking-wider text-[#07517A]"
                        />
                        <button
                          type="button"
                          disabled={isValidatingPromo}
                          onClick={handleApplyPromoCode}
                          className="min-h-[42px] shrink-0 rounded-lg bg-[#07517A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#07517A]/90 disabled:opacity-50"
                        >
                          {isValidatingPromo ? '...' : 'Aplicar'}
                        </button>
                      </div>
                      {promoCodeError && (
                        <p role="alert" className="text-[11px] font-bold text-[#C82A10]">
                          {promoCodeError}
                        </p>
                      )}
                      <p className="text-[10px] text-[#526C7A]">
                        Los descuentos son autorizados y emitidos únicamente por Administración
                        gmDEI mediante código alfanumérico.
                      </p>
                    </>
                  )}
                </div>

                {breakdown.discountAmount > 0 && (
                  <div className="space-y-1 pt-1 text-xs">
                    <div className="flex justify-between text-[#526C7A]">
                      <span>Subtotal antes de descuento</span>
                      <span className="line-through">
                        {formatMoney(breakdown.subtotalBeforeDiscount, selectedCurrency)}
                      </span>
                    </div>
                    <div className="flex justify-between font-bold text-[#1E634B]">
                      <span>
                        Descuento aplicado
                        {discountType === 'percent'
                          ? ` (${breakdown.discountValue} %)`
                          : ' (Monto fijo)'}
                      </span>
                      <span>- {formatMoney(breakdown.discountAmount, selectedCurrency)}</span>
                    </div>
                  </div>
                )}

                <div className="border-t border-[#DCE4E4] pt-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-bold text-[#07517A]">
                      {specsAgreement === 'disagree'
                        ? 'Estimado preliminar (sujeto a revisión)'
                        : `Total Proyecto (${selectedCurrency})`}
                    </span>
                    <span className="font-editorial text-2xl font-bold text-[#07517A] sm:text-3xl">
                      {formatMoney(breakdown.totalCost, selectedCurrency)}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-between rounded-2xl bg-[#07517A] px-5 py-3.5 text-white">
                    <span className="text-xs font-bold uppercase tracking-wider">
                      Anticipo estricto 50 %
                    </span>
                    <span className="font-editorial text-xl font-bold text-[#FFC0AE] sm:text-2xl">
                      {formatMoney(breakdown.deposit50, selectedCurrency)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Reglas protegidas 3/6/3 */}
              <div className="rounded-2xl border border-[#DCE4E4] bg-[#F8FAFC] p-4 text-xs text-[#425B69] space-y-1.5">
                <p className="font-bold text-[#07517A]">Garantías incluidas en tu proyecto:</p>
                <p>• Límites claros 3 / 6 / 3 (3 rondas generales · 6 en Digitación/JPG · 3 muestras físicas).</p>
                <p>• Canal único bloqueado para que ninguna corrección se pierda.</p>
                <p>• Bloqueo secuencial: ninguna etapa avanza sin tu aprobación explícita.</p>
              </div>

              {/* Botón directo de emisión de Cotización PDF sin prerequisito de firma */}
              <button
                type="button"
                onClick={() => handleGenerateAndStampPdf(false)}
                disabled={isGeneratingPdf}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#07517A] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#07517A]/90 disabled:opacity-50"
              >
                <FileCheck className="h-4 w-4" aria-hidden="true" />
                {isGeneratingPdf
                  ? 'Generando y guardando Cotización PDF...'
                  : `Generar Cotización PDF (${selectedCurrency})`}
              </button>

              {quoteSavedMsg && (
                <div
                  role="status"
                  className="rounded-xl border border-[#28765A]/40 bg-[#E8F2ED] p-3 text-xs font-bold text-[#1E634B]"
                >
                  {quoteSavedMsg}
                </div>
              )}

              {pdfBlobUrl && (
                <div className="rounded-2xl border border-[#07517A]/30 bg-[#F0F6FA] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#07517A]">
                      ✓ Cotización PDF lista ({selectedCurrency})
                    </span>
                    <a
                      href={pdfBlobUrl}
                      download={`Cotizacion_${projectCode}_${selectedCurrency}.pdf`}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#07517A] px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Descargar PDF
                    </a>
                  </div>
                  <iframe
                    src={pdfBlobUrl}
                    title="Vista previa de la Cotización Editorial PDF"
                    className="mt-3 h-48 w-full rounded-xl border border-[#DCE4E4] bg-white"
                  />
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* CALENDARIO DE DÍAS Y HORAS DISPONIBLES (FERIADOS SANTO DOMINGO RD · SIN NOMBRES DE PROYECTOS) */}
        <div className="mt-12">
          <AvailabilityCalendarDR
            activeProjectsWindows={calendarSchedule.windows}
            workedByDate={calendarSchedule.workedByDate}
            compensatedByDate={calendarSchedule.compensatedByDate}
            nonWorkingWorkedDates={calendarSchedule.nonWorkingWorkedDates}
            scheduledHoursByDate={calendarSchedule.scheduledHoursByDate}
            dailyCapacityHours={pricing.daily_available_hours || 8}
            saturdayHours={pricing.saturday_available_hours || 0}
            estimatedDeliveryDateKey={deliveryProjection.estimatedDeliveryDateKey}
            estimatedWorkingDays={deliveryProjection.workingDaysRemaining}
            showBudgetedHours={false}
          />
        </div>

        {/* MODAL DE CONFIRMACIÓN (Revisión Humana o Validación de Transferencia + Envío WhatsApp gmDEI) */}
        {resultModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="result-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#193847]/75 p-4"
          >
            <div className="w-full max-w-md rounded-2xl border border-[#DCE4E4] bg-white p-7 shadow-2xl">
              {resultModal.mode === 'human_review' ? (
                <>
                  <div className="flex items-center gap-2 text-purple-700">
                    <UserCheck className="h-6 w-6" aria-hidden="true" />
                    <span className="text-xs font-bold uppercase tracking-widest">
                      EN ANÁLISIS POR EL EQUIPO HUMANO DE GMDEI
                    </span>
                  </div>
                  <h3
                    id="result-modal-title"
                    className="font-editorial mt-2 text-2xl font-bold text-[#07517A]"
                  >
                    ¡Recibimos tus especificaciones reales!
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#425B69]">
                    Nuestro equipo revisará personalmente la diferencia reportada antes de emitir la
                    cotización definitiva. Puedes consultar el estado en tu portal privado:
                  </p>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2 text-[#28765A]">
                    <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                    <span className="text-xs font-bold uppercase tracking-widest">
                      COMPROBANTE 50 % REGISTRADO · PENDIENTE VALIDACIÓN ADMIN
                    </span>
                  </div>
                  <h3
                    id="result-modal-title"
                    className="font-editorial mt-2 text-2xl font-bold text-[#07517A]"
                  >
                    ¡Comprobante guardado con éxito!
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#425B69]">
                    Tu comprobante del 50 % (
                    {formatMoney(resultModal.deposit50 || 0, resultModal.currency || selectedCurrency)})
                    ya aparece en <code>/admin</code> para validación. Envía también el resumen
                    directo al WhatsApp oficial de gmDEI para agilizar la activación de tu portal:
                  </p>
                </>
              )}

              <div className="mt-4 space-y-1.5 rounded-xl bg-[#F7F4EE] p-4 font-mono text-xs">
                <div>
                  Código: <strong className="text-[#07517A]">{resultModal.code}</strong>
                </div>
                <div>
                  Usuario: <strong className="text-[#07517A]">{resultModal.email}</strong>
                </div>
                <div>
                  Clave: <strong className="text-[#E93416]">{resultModal.password}</strong>
                </div>
              </div>

              <div className="mt-5 flex flex-col gap-2.5">
                {resultModal.whatsappUrl && (
                  <>
                    <a
                      href={resultModal.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 py-3 text-sm font-extrabold text-[#0B2B18] transition hover:bg-[#20bd5b]"
                    >
                      <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                      Enviar comprobante por WhatsApp ({resultModal.whatsappPhoneDisplay}) →
                    </a>
                    {resultModal.whatsappMessage && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(resultModal.whatsappMessage || '');
                            setWaMsgCopied(true);
                          } catch {
                            // Sin portapapeles
                          }
                        }}
                        className="min-h-[42px] w-full rounded-xl border border-[#DCE4E4] bg-[#F8FAFC] py-2 text-xs font-bold text-[#07517A] hover:bg-[#F0F6FA]"
                      >
                        {waMsgCopied
                          ? '✓ Mensaje copiado (pégalo en WhatsApp)'
                          : 'Copiar mensaje para enviar manualmente por WhatsApp'}
                      </button>
                    )}
                  </>
                )}

                <button
                  type="button"
                  onClick={() => router.push('/mi-proyecto')}
                  className="min-h-[46px] w-full rounded-xl bg-[#07517A] py-3 text-sm font-bold text-white transition hover:bg-[#07517A]/90"
                >
                  Ir a /mi-proyecto →
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
