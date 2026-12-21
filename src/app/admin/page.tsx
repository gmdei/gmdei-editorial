'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CurrencyCode,
  DEFAULT_PRICING_SETTINGS,
  DiscountType,
  EDITORIAL_STAGES_11,
  EditorialProject,
  PaymentPlan,
  PricingSettings,
  ProjectOverallStatus,
  STAGE_STATUS_META,
  SUPPORTED_CURRENCIES,
  StageAuditLog,
  StageStatus,
  WorkHourSession,
  convertUsdToCurrency,
  formatMoney,
  getExchangeRateForCurrency,
  getProjectFinancialBalance,
} from '@/lib/editorial-data';
import {
  AdminPrivateGoalSettings,
  AuthSessionUser,
  DEFAULT_ADMIN_PRIVATE_GOAL,
  authenticateUser,
  buildWhatsAppSendUrl,
  createAuditLogEntry,
  deleteAllDemoProjects,
  deleteProjectById,
  fetchAdminPrivateGoalSettings,
  fetchPricingSettings,
  getActiveSession,
  getBlockingPreviousStage,
  getCalendarScheduleContext,
  getLocalProjects,
  hydrateSupabaseAuthSession,
  isStageUnlocked,
  isSupabaseConfigured,
  normalizeWhatsAppPhone,
  recalculateAndPersistQueueSchedule,
  registerSupabaseAccount,
  saveAdminPrivateGoalSettings,
  saveEmittedQuoteProject,
  saveLocalProjects,
  saveOrUpdateProject,
  savePricingSettings,
  setActiveSession,
  subscribeSupabaseAuthChanges,
  updateWhatsAppChangePassword,
  uploadEvidenceFile,
  verifyWhatsAppChangePassword,
} from '@/lib/supabase';
import { calculateEstimatedDeliveryDR } from '@/lib/dr-calendar';
import AdminWorkHoursTracker from '@/components/AdminWorkHoursTracker';
import AvailabilityCalendarDR from '@/components/AvailabilityCalendarDR';
import AdminGoalClockGauge from '@/components/AdminGoalClockGauge';
import AdminPendingQuotesPanel from '@/components/AdminPendingQuotesPanel';
import AdminDiscountCodesPanel from '@/components/AdminDiscountCodesPanel';
import AdminPaymentPlanPanel from '@/components/AdminPaymentPlanPanel';
import { createDiscountCode, parseDiscountNumberInput } from '@/lib/discount-codes';
import {
  generateContractPdfBytes,
  generateProjectLogbookPdfBytes,
} from '@/lib/pdf-contract';
import { withBasePath } from '@/lib/audiobooks-config';
import {
  AlertTriangle,
  ArrowLeft,
  BookCheck,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  FileCheck2,
  FileText,
  FolderKanban,
  Gauge,
  History,
  LayoutGrid,
  Lock,
  LogOut,
  PackageCheck,
  PlusCircle,
  ReceiptText,
  RefreshCw,
  Save,
  Send,
  Settings,
  ShieldAlert,
  Smartphone,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';

type AdminTab = 'all' | 'quotes' | 'projects' | 'meta' | 'calendar' | 'tariffs';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export default function AdminDashboardPage() {
  const [session, setSession] = useState<AuthSessionUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [adminEmail, setAdminEmail] = useState<string>(isSupabaseConfigured ? '' : 'admin@gmdei.com');
  const [adminPassword, setAdminPassword] = useState<string>(isSupabaseConfigured ? '' : 'admin123');
  const [adminAuthMode, setAdminAuthMode] = useState<'login' | 'signup'>('login');
  const [adminFullName, setAdminFullName] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');
  const [authInfo, setAuthInfo] = useState<string>('');

  // Datos Administrativos
  const [pricing, setPricing] = useState<PricingSettings>(DEFAULT_PRICING_SETTINGS);
  const [goalSettings, setGoalSettings] = useState<AdminPrivateGoalSettings>(
    DEFAULT_ADMIN_PRIVATE_GOAL
  );
  const [tarifarioCurrency, setTarifarioCurrency] = useState<CurrencyCode>('DOP');
  const [projects, setProjects] = useState<EditorialProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [expandedStageId, setExpandedStageId] = useState<number>(4);
  const [feedbackMsg, setFeedbackMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string>('');

  // Descuento editable por proyecto en /admin
  const [adminDiscountType, setAdminDiscountType] = useState<DiscountType>('none');
  const [adminDiscountValue, setAdminDiscountValue] = useState<string>('');
  const [adminDiscountReason, setAdminDiscountReason] = useState<string>('');

  // Registro rápido de cotización emitida manualmente desde /admin (ej. para cotizaciones ya enviadas a un cliente)
  const [showQuickQuoteForm, setShowQuickQuoteForm] = useState<boolean>(false);
  const [quickClientName, setQuickClientName] = useState<string>('');
  const [quickClientEmail, setQuickClientEmail] = useState<string>('');
  const [quickClientPhone, setQuickClientPhone] = useState<string>('');
  const [quickBookTitle, setQuickBookTitle] = useState<string>('');
  const [quickPages, setQuickPages] = useState<number>(150);
  const [quickTotalCost, setQuickTotalCost] = useState<string>('');
  const [quickCurrency, setQuickCurrency] = useState<CurrencyCode>('DOP');
  // Protección por contraseña para modificar el WhatsApp Oficial gmDEI
  const [waUnlockOpen, setWaUnlockOpen] = useState<boolean>(false);
  const [waUnlocked, setWaUnlocked] = useState<boolean>(false);
  const [waSecurityPwdInput, setWaSecurityPwdInput] = useState<string>('');
  const [waDraftNumber, setWaDraftNumber] = useState<string>('18296628912');
  const [waSecurityError, setWaSecurityError] = useState<string>('');
  const [waShowChangePwd, setWaShowChangePwd] = useState<boolean>(false);
  const [waCurrentPwdForChange, setWaCurrentPwdForChange] = useState<string>('');
  const [waNewPwdForChange, setWaNewPwdForChange] = useState<string>('');

  // Campos de envío por etapa (bidireccional Admin -> Cliente)
  const [stageUrlInputs, setStageUrlInputs] = useState<Record<number, string>>({});
  const [stageNoteInputs, setStageNoteInputs] = useState<Record<number, string>>({});
  const [stageFileInputs, setStageFileInputs] = useState<Record<number, File | null>>({});
  const [isSendingStage, setIsSendingStage] = useState<boolean>(false);
  const [isGeneratingLogbook, setIsGeneratingLogbook] = useState<boolean>(false);

  // Navegación estilo App móvil (iPhone / Android) y pestañas escritorio
  const [activeTab, setActiveTab] = useState<AdminTab>('all');
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandaloneApp, setIsStandaloneApp] = useState<boolean>(false);
  const [isIosDevice, setIsIosDevice] = useState<boolean>(false);
  const [showInstallHelpModal, setShowInstallHelpModal] = useState<boolean>(false);

  const loadAdminData = async () => {
    const currentPricing = await fetchPricingSettings();
    setPricing(currentPricing);
    if (currentPricing.default_currency) {
      setTarifarioCurrency(currentPricing.default_currency);
    }
    const currentGoal = await fetchAdminPrivateGoalSettings();
    setGoalSettings(currentGoal);
    const list = await recalculateAndPersistQueueSchedule(
      currentPricing.daily_available_hours || 8,
      currentPricing.saturday_available_hours || 0
    );
    setProjects(list);
    if (list.length > 0 && !selectedProjectId) {
      setSelectedProjectId(list[0].id);
      setExpandedStageId(list[0].currentStage || 1);
      setAdminDiscountType(list[0].discountType || 'none');
      setAdminDiscountValue(list[0].discountValue ? String(list[0].discountValue) : '');
      setAdminDiscountReason(list[0].discountReason || '');
    }
  };

  useEffect(() => {
    let mounted = true;
    hydrateSupabaseAuthSession()
      .then((verified) => {
        if (!mounted) return;
        setSession(verified);
        if (verified && verified.role === 'admin') {
          loadAdminData();
        }
      })
      .finally(() => {
        if (mounted) setAuthLoading(false);
      });

    const unsubscribeAuth = subscribeSupabaseAuthChanges((nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      if (nextSession && nextSession.role === 'admin') {
        loadAdminData();
      }
    });

    // Modo App móvil: en pantallas < 1024px abrir directamente en Cotizaciones Pendientes o Proyectos
    if (typeof window !== 'undefined') {
      if (window.innerWidth < 1024) {
        const currentList = getLocalProjects();
        const hasPending = currentList.some(
          (p) => !p.paymentValidated && p.projectStatus !== 'active' && p.projectStatus !== 'completed'
        );
        setActiveTab(hasPending ? 'quotes' : 'projects');
      }

      // Detectar si ya está abierta como App instalada (PWA standalone) y si es iPhone/iPad
      const nav = window.navigator as Navigator & { standalone?: boolean };
      const standalone =
        window.matchMedia('(display-mode: standalone)').matches || Boolean(nav.standalone);
      setIsStandaloneApp(standalone);
      setIsIosDevice(/iphone|ipad|ipod/i.test(window.navigator.userAgent));

      // Registrar Service Worker con updateViaCache: 'none' para que iPhone y Android
      // detecten nuevas versiones desplegadas en GitHub Pages automáticamente al abrir la App.
      if ('serviceWorker' in window.navigator) {
        let refreshing = false;
        const onControllerChange = () => {
          if (refreshing) return;
          refreshing = true;
          window.location.reload();
        };
        window.navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

        window.navigator.serviceWorker
          .register(withBasePath('/sw.js'), { updateViaCache: 'none' })
          .then((reg) => {
            reg.update().catch(() => {});
            const onVisible = () => {
              if (document.visibilityState === 'visible') {
                reg.update().catch(() => {});
              }
            };
            document.addEventListener('visibilitychange', onVisible);
          })
          .catch(() => {
            // Silencioso en entornos sin SW
          });
      }

      const handleBeforeInstall = (e: Event) => {
        e.preventDefault();
        setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
      };
      const handleAppInstalled = () => {
        setIsStandaloneApp(true);
        setDeferredInstallPrompt(null);
      };
      window.addEventListener('beforeinstallprompt', handleBeforeInstall);
      window.addEventListener('appinstalled', handleAppInstalled);
      return () => {
        mounted = false;
        unsubscribeAuth();
        window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
        window.removeEventListener('appinstalled', handleAppInstalled);
      };
    }
    return () => {
      mounted = false;
      unsubscribeAuth();
    };
  }, []);

  // Forzar actualización real de datos y caché de la App Web (útil en iPhone PWA donde no hay botón Recargar)
  const handleForceUpdateApp = async () => {
    await loadAdminData();
    if (typeof window !== 'undefined') {
      try {
        if ('caches' in window) {
          const keys = await window.caches.keys();
          await Promise.all(keys.map((k) => window.caches.delete(k)));
        }
        if ('serviceWorker' in window.navigator) {
          const regs = await window.navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.update()));
        }
      } catch {
        // Continuar recarga
      }
      const url = new URL(window.location.href);
      url.searchParams.set('v', String(Date.now()));
      window.location.replace(url.toString());
    }
  };

  const handleTriggerInstallApp = async () => {
    if (deferredInstallPrompt) {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredInstallPrompt(null);
        setIsStandaloneApp(true);
        setFeedbackMsg('✓ App gmDEI Admin instalada en tu dispositivo.');
      }
      return;
    }
    setShowInstallHelpModal(true);
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthInfo('');

    if (adminAuthMode === 'signup' && isSupabaseConfigured) {
      const reg = await registerSupabaseAccount({
        email: adminEmail,
        password: adminPassword,
        fullName: adminFullName || 'Administrador gmDEI',
      });
      if (reg.error) {
        setAuthError(reg.error);
        return;
      }
      setAuthInfo(
        reg.needsEmailConfirmation
          ? `✓ Cuenta creada (${adminEmail}). Confirma tu correo y luego ejecuta en Supabase SQL Editor: update public.profiles set role = 'admin' where email = '${adminEmail.trim().toLowerCase()}';`
          : `✓ Cuenta creada (${adminEmail}). Para otorgarle acceso de Administrador, ejecuta en Supabase SQL Editor: update public.profiles set role = 'admin' where email = '${adminEmail.trim().toLowerCase()}';`
      );
      setAdminAuthMode('login');
      return;
    }

    const res = await authenticateUser(adminEmail, adminPassword);
    if (res.error || !res.session) {
      setAuthError(
        res.error || 'No se pudo iniciar sesión. Verifica tu correo y contraseña.'
      );
      return;
    }
    if (res.session.role !== 'admin') {
      setSession(res.session);
      setAuthError(
        `Tu cuenta (${res.session.email}) tiene rol "cliente". Para habilitarla como Administrador ejecuta en Supabase SQL Editor: update public.profiles set role = 'admin' where email = '${res.session.email}';`
      );
      return;
    }
    setSession(res.session);
    loadAdminData();
  };

  const handleAdminLogout = () => {
    setActiveSession(null);
    setSession(null);
  };

  const handleUnlockWhatsAppEdit = () => {
    setWaSecurityError('');
    if (!verifyWhatsAppChangePassword(waSecurityPwdInput)) {
      setWaSecurityError('Contraseña incorrecta. No se desbloqueó el cambio de WhatsApp.');
      return;
    }
    setWaUnlocked(true);
    setWaUnlockOpen(false);
    setWaDraftNumber(pricing.whatsapp_official);
    setWaSecurityPwdInput('');
  };

  const handleSaveProtectedWhatsApp = async () => {
    setWaSecurityError('');
    const normalized = normalizeWhatsAppPhone(waDraftNumber);
    if (!normalized || normalized.length < 10) {
      setWaSecurityError(
        'Ingresa un número de WhatsApp válido con código de país (mínimo 10 dígitos, ej. 18296628912).'
      );
      return;
    }
    const nextPricing: PricingSettings = {
      ...pricing,
      whatsapp_official: normalized,
    };
    setPricing(nextPricing);
    await savePricingSettings(nextPricing);
    setWaUnlocked(false);
    setWaShowChangePwd(false);
    setFeedbackMsg(
      `✓ Número oficial de WhatsApp actualizado a +${normalized} y bloqueado nuevamente con contraseña.`
    );
  };

  const handleChangeWhatsAppSecurityPassword = () => {
    setWaSecurityError('');
    const res = updateWhatsAppChangePassword(waCurrentPwdForChange, waNewPwdForChange);
    if (!res.ok) {
      setWaSecurityError(res.error || 'No se pudo actualizar la contraseña.');
      return;
    }
    setWaCurrentPwdForChange('');
    setWaNewPwdForChange('');
    setWaShowChangePwd(false);
    setFeedbackMsg('✓ Contraseña de seguridad para cambiar WhatsApp actualizada correctamente.');
  };

  // Exportar / Importar respaldo completo JSON (para transferir datos entre PC e iPhone si aún no se conecta Supabase)
  const handleExportLocalBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      pricing,
      goalSettings,
      projects,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gmdei_respaldo_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setFeedbackMsg('✓ Respaldo JSON descargado. Puedes importarlo en tu otro dispositivo.');
  };

  const handleImportLocalBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (parsed.pricing) {
        await savePricingSettings(parsed.pricing);
        setPricing(parsed.pricing);
      }
      if (parsed.goalSettings) {
        await saveAdminPrivateGoalSettings(parsed.goalSettings);
        setGoalSettings(parsed.goalSettings);
      }
      if (Array.isArray(parsed.projects)) {
        saveLocalProjects(parsed.projects);
        setProjects(parsed.projects);
        setSelectedProjectId(parsed.projects[0]?.id || '');
      }
      setFeedbackMsg('✓ Datos importados y sincronizados correctamente en este dispositivo.');
    } catch {
      setErrorMsg('El archivo de respaldo JSON no tiene un formato válido.');
    }
    e.target.value = '';
  };

  const handleSaveGlobalPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    await savePricingSettings(pricing);
    setFeedbackMsg(
      '✓ Tarifario global y estándares actualizados correctamente. El cotizador público (/) ya utiliza estos valores.'
    );
    setErrorMsg('');
  };

  const selectedProject =
    projects.find((p) => p.id === selectedProjectId) || projects[0] || null;

  const updateSelectedProject = async (
    updater: (p: EditorialProject) => EditorialProject,
    auditEntries?: StageAuditLog[]
  ) => {
    if (!selectedProject) return false;
    setErrorMsg('');
    try {
      const updated = updater(selectedProject);
      await saveOrUpdateProject(updated, auditEntries);
      const refreshed = await recalculateAndPersistQueueSchedule(
        pricing.daily_available_hours || 8,
        pricing.saturday_available_hours || 0
      );
      setProjects(refreshed);
      return true;
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Operación bloqueada por control secuencial.'
      );
      return false;
    }
  };

  // ETAPA 2: Aprobar discrepancia humana y liberar paso a Etapa 3
  const handleApproveStage2HumanReview = async () => {
    if (!selectedProject) return;
    if (!isStageUnlocked(selectedProject, 2)) {
      setErrorMsg('Bloqueo secuencial: la Etapa 1 debe estar aprobada primero.');
      return;
    }
    const nowIso = new Date().toISOString();
    const ok = await updateSelectedProject(
      (p) => ({
        ...p,
        projectStatus: 'active',
        currentStage: Math.max(p.currentStage, 3),
        stages: p.stages.map((st) => {
          if (st.id === 2) {
            return {
              ...st,
              status: 'approved' as StageStatus,
              approvedAt: nowIso,
              approvedBy: 'Dirección Editorial gmDEI (Revisión Humana)',
            };
          }
          if (st.id === 3 && st.status === 'locked') {
            return { ...st, status: 'in_progress' as StageStatus };
          }
          return st;
        }),
      }),
      [
        createAuditLogEntry({
          stageNumber: 2,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: 'human_review_approved',
          notes: `Discrepancia analizada por el equipo humano. Cotización fijada en ${formatMoney(
            selectedProject.totalCost,
            selectedProject.currency
          )} (50 %: ${formatMoney(
            selectedProject.deposit50,
            selectedProject.currency
          )}). Paso a Etapa 3 habilitado.`,
        }),
      ]
    );
    if (ok) {
      setExpandedStageId(3);
      setFeedbackMsg(
        `✓ Etapa 2 aprobada tras análisis humano para "${selectedProject.bookTitle}". La Etapa 3 (Cotización y Pago 50 %) ha quedado habilitada.`
      );
    }
  };

  // ETAPA 3: Validar comprobante de transferencia 50 % y liberar Etapa 4
  const handleValidateStage3Payment = async () => {
    if (!selectedProject) return;
    if (!isStageUnlocked(selectedProject, 3)) {
      setErrorMsg('Bloqueo secuencial: la Etapa 2 debe estar aprobada antes de validar la Etapa 3.');
      return;
    }
    const nowIso = new Date().toISOString();
    const ok = await updateSelectedProject(
      (p) => ({
        ...p,
        depositPaid: true,
        paymentValidated: true,
        paymentValidatedAt: nowIso,
        projectStatus: 'active',
        currentStage: Math.max(p.currentStage, 4),
        stages: p.stages.map((st) => {
          if (st.id === 3) {
            return {
              ...st,
              status: 'approved' as StageStatus,
              approvedAt: nowIso,
              approvedBy: 'Validación de Transferencia 50 % Admin',
            };
          }
          if (st.id === 4 && st.status === 'locked') {
            return { ...st, status: 'in_progress' as StageStatus };
          }
          return st;
        }),
      }),
      [
        createAuditLogEntry({
          stageNumber: 3,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: 'payment_validated',
          notes: `Transferencia estricta del 50 % (${formatMoney(
            selectedProject.deposit50,
            selectedProject.currency
          )}) validada. Portal de producción (Etapa 4) desbloqueado.`,
          evidenceUrl: selectedProject.paymentProofUrl || '',
        }),
      ]
    );
    if (ok) {
      setExpandedStageId(4);
      setFeedbackMsg(
        `✓ Transferencia del 50 % validada para "${selectedProject.bookTitle}". Etapa 3 aprobada y Etapa 4 desbloqueada.`
      );
    }
  };

  // FLUJO BIDIRECCIONAL: Enviar archivo / nueva versión corregida desde /admin en cualquier Etapa activa
  const handleSendDeliverableToClient = async (stageId: number) => {
    if (!selectedProject) return;
    setErrorMsg('');

    // Control estricto de pre-requisitos
    if (!isStageUnlocked(selectedProject, stageId)) {
      const blocking = getBlockingPreviousStage(selectedProject, stageId);
      setErrorMsg(
        `PROHIBIDO SALTAR ETAPAS: No puedes enviar archivos en la Etapa ${stageId} mientras la Etapa ${
          blocking?.id || stageId - 1
        } no tenga estado Aprobada.`
      );
      return;
    }

    // CANDADO DE SALDO COMPLETO: Prohibido enviar archivos finales (Etapas 10 y 11) sin saldar el 100 % de la factura
    if (stageId === 10 || stageId === 11) {
      const finBalance = getProjectFinancialBalance(selectedProject);
      if (!finBalance.isFullyPaid) {
        setErrorMsg(
          `🔒 SALDO PENDIENTE: No se pueden enviar los archivos finales en la Etapa ${stageId} hasta que el cliente salde el 100 % de la factura. Falta por pagar: ${formatMoney(
            finBalance.remainingBalance,
            selectedProject.currency
          )}.`
        );
        return;
      }
    }

    const stState = selectedProject.stages.find((s) => s.id === stageId);
    if (!stState || stState.status === 'locked') {
      setErrorMsg(`La Etapa ${stageId} está bloqueada.`);
      return;
    }

    const fileObj = stageFileInputs[stageId] || null;
    const rawUrl = (stageUrlInputs[stageId] || '').trim();
    const note = (stageNoteInputs[stageId] || '').trim();

    if (!fileObj && !rawUrl) {
      setErrorMsg(
        `Sube un archivo o pega un enlace (PDF / Flipbook / archivo) para enviar en la Etapa ${stageId}.`
      );
      return;
    }

    setIsSendingStage(true);
    try {
      let finalUrl = rawUrl;
      let finalName = rawUrl ? rawUrl.split('/').pop() || `Entregable_Etapa_${stageId}` : '';

      if (fileObj) {
        const uploaded = await uploadEvidenceFile(
          fileObj,
          `stage-deliverables/${selectedProject.code}/stage-${stageId}`
        );
        finalUrl = uploaded.url;
        finalName = uploaded.fileName;
      }

      const nowIso = new Date().toISOString();
      const wasChangesRequested = stState.status === 'changes_requested';

      const auditEntry = createAuditLogEntry({
        stageNumber: stageId,
        actorRole: 'admin',
        actorName: session?.fullName || 'Admin gmDEI',
        eventType: wasChangesRequested ? 'version_resent' : 'file_sent',
        notes: `${
          wasChangesRequested ? 'Nueva versión corregida enviada' : 'Archivo enviado'
        } al portal del cliente (${finalName}). ${note}`,
        evidenceUrl: finalUrl,
      });

      const ok = await updateSelectedProject(
        (p) => ({
          ...p,
          stage4FileUrl: stageId === 4 ? finalUrl : p.stage4FileUrl,
          stage4FileName: stageId === 4 ? finalName : p.stage4FileName,
          proofPdfUrl: stageId === 6 ? finalUrl : p.proofPdfUrl,
          flipbookUrl: stageId === 7 ? finalUrl : p.flipbookUrl,
          finalFilesUrl: stageId === 10 || stageId === 11 ? finalUrl : p.finalFilesUrl,
          stages: p.stages.map((st) =>
            st.id === stageId
              ? {
                  ...st,
                  status: 'pending_client_approval' as StageStatus,
                  deliverableUrl: finalUrl,
                  deliverableName: finalName,
                  deliverableNote:
                    note || 'Nueva versión disponible en tu portal para revisión y aprobación.',
                  lastAdminSentAt: nowIso,
                }
              : st
          ),
        }),
        [auditEntry]
      );

      if (ok) {
        setStageFileInputs((prev) => ({ ...prev, [stageId]: null }));
        setStageNoteInputs((prev) => ({ ...prev, [stageId]: '' }));
        setStageUrlInputs((prev) => ({ ...prev, [stageId]: '' }));
        setFeedbackMsg(
          `✓ ${
            wasChangesRequested ? 'Nueva versión corregida reenviada' : 'Archivo enviado'
          } al portal del cliente en Etapa ${String(stageId).padStart(
            2,
            '0'
          )} (${finalName}). Estado actualizado a "Pendiente de aprobación del cliente".`
        );
      }
    } finally {
      setIsSendingStage(false);
    }
  };

  // Aprobación manual desde Admin (solo si la etapa previa ya está aprobada y el cliente ya cumplió sus candados)
  const handleAdminMarkStageApproved = async (stageId: number) => {
    if (!selectedProject) return;
    if (!isStageUnlocked(selectedProject, stageId)) {
      setErrorMsg(
        `PROHIBIDO SALTAR ETAPAS: la Etapa ${stageId - 1} debe estar aprobada antes de aprobar la Etapa ${stageId}.`
      );
      return;
    }
    if (stageId === 9 && !selectedProject.coverApproved) {
      setErrorMsg('No se puede aprobar la Etapa 9 mientras la portada no esté marcada como aprobada.');
      return;
    }
    if (stageId === 10 && !selectedProject.stage10UppercaseApproval) {
      setErrorMsg(
        'La Etapa 10 requiere la declaración solemne de al menos 20 palabras en MAYÚSCULAS del cliente.'
      );
      return;
    }
    if (stageId === 11) {
      const finBalance = getProjectFinancialBalance(selectedProject);
      if (!finBalance.isFullyPaid) {
        setErrorMsg(
          `🔒 SALDO PENDIENTE: No se puede finalizar la Etapa 11 mientras el cliente tenga saldo pendiente (${formatMoney(
            finBalance.remainingBalance,
            selectedProject.currency
          )}). Confirma todas las cuotas / saldo final primero.`
        );
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const isClosing = stageId === 11;
    const nextId = Math.min(11, stageId + 1);

    const ok = await updateSelectedProject(
      (p) => ({
        ...p,
        projectStatus: isClosing ? 'completed' : p.projectStatus,
        currentStage: isClosing ? 11 : Math.max(p.currentStage, nextId),
        finalLogbookGeneratedAt: isClosing ? nowIso : p.finalLogbookGeneratedAt,
        stages: p.stages.map((st) => {
          if (st.id === stageId) {
            return {
              ...st,
              status: 'approved' as StageStatus,
              approvedAt: nowIso,
              approvedBy: 'Dirección Editorial gmDEI',
            };
          }
          if (!isClosing && st.id === nextId && st.status === 'locked') {
            return { ...st, status: 'in_progress' as StageStatus };
          }
          return st;
        }),
      }),
      [
        createAuditLogEntry({
          stageNumber: stageId,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: isClosing ? 'project_closed' : 'stage_approved',
          notes: isClosing
            ? 'Cierre oficial de Etapa 11 ejecutado por Administración. Bitácora Final consolidada.'
            : `Etapa ${String(stageId).padStart(2, '0')} marcada como aprobada por Administración.`,
        }),
      ]
    );

    if (ok) {
      if (!isClosing) setExpandedStageId(nextId);
      setFeedbackMsg(
        isClosing
          ? '✓ Proyecto cerrado en Etapa 11. ¡Bitácora Final del Proyecto lista para descargar en PDF!'
          : `✓ Etapa ${String(stageId).padStart(2, '0')} aprobada y Etapa ${String(nextId).padStart(
              2,
              '0'
            )} desbloqueada.`
      );
    }
  };

  // ACUERDOS DE PAGO EN CUOTAS (> 2 PAGOS CON +5 % EN CADA CUOTA) Y CONTROL DE SALDO COMPLETO
  const handleSavePaymentPlan = async (
    nextPlan: PaymentPlan | null,
    newTotalCost: number,
    newDeposit50: number
  ) => {
    if (!selectedProject) return;
    const allPaid = nextPlan ? nextPlan.installments.every((q) => q.paid) : selectedProject.balancePaid;
    const firstPaid = nextPlan ? Boolean(nextPlan.installments[0]?.paid) : selectedProject.depositPaid;
    const ok = await updateSelectedProject(
      (p) => ({
        ...p,
        paymentPlan: nextPlan,
        totalCost: newTotalCost,
        deposit50: newDeposit50,
        depositPaid: nextPlan ? firstPaid || p.depositPaid : p.depositPaid,
        balancePaid: allPaid,
      }),
      [
        createAuditLogEntry({
          stageNumber: selectedProject.currentStage || 3,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: 'file_sent',
          notes: nextPlan
            ? `Acuerdo especial de pago configurado en ${nextPlan.installmentCount} cuotas (+${nextPlan.surchargePercentPerQuota} % en cada cuota). Nuevo total factura: ${formatMoney(
                newTotalCost,
                selectedProject.currency
              )} (${formatMoney(
                nextPlan.installments[0]?.totalAmount || 0,
                selectedProject.currency
              )} por cuota).`
            : `Proyecto devuelto al plan estándar de 2 pagos (50 % / 50 %). Total restaurado: ${formatMoney(
                newTotalCost,
                selectedProject.currency
              )}.`,
        }),
      ]
    );
    if (ok) {
      setFeedbackMsg(
        nextPlan
          ? `✓ Acuerdo de ${nextPlan.installmentCount} cuotas (+5 % c/u) guardado. Total actualizado a ${formatMoney(
              newTotalCost,
              selectedProject.currency
            )}.`
          : `✓ Plan estándar de 2 pagos restaurado (${formatMoney(
              newTotalCost,
              selectedProject.currency
            )}).`
      );
    }
  };

  const handleToggleInstallmentPaid = async (installmentNumber: number) => {
    if (!selectedProject?.paymentPlan?.enabled) return;
    const nowIso = new Date().toISOString();
    const targetQ = selectedProject.paymentPlan.installments.find(
      (q) => q.number === installmentNumber
    );
    if (!targetQ) return;
    const nextPaid = !targetQ.paid;

    const updatedInstallments = selectedProject.paymentPlan.installments.map((q) =>
      q.number === installmentNumber
        ? { ...q, paid: nextPaid, paidAt: nextPaid ? nowIso : undefined }
        : q
    );
    const updatedPlan: PaymentPlan = {
      ...selectedProject.paymentPlan,
      installments: updatedInstallments,
      updatedAt: nowIso,
    };
    const anyPaid = updatedInstallments.some((q) => q.paid);
    const allPaid = updatedInstallments.every((q) => q.paid);

    const ok = await updateSelectedProject(
      (p) => ({
        ...p,
        paymentPlan: updatedPlan,
        depositPaid: anyPaid,
        paymentValidated: anyPaid || p.paymentValidated,
        paymentValidatedAt: anyPaid ? p.paymentValidatedAt || nowIso : p.paymentValidatedAt,
        projectStatus:
          anyPaid && p.projectStatus === 'quoted' ? 'active' : p.projectStatus,
        balancePaid: allPaid,
        stages:
          anyPaid && p.currentStage < 4
            ? p.stages.map((st) => {
                if (st.id <= 3) {
                  return {
                    ...st,
                    status: 'approved' as StageStatus,
                    approvedAt: st.approvedAt || nowIso,
                    approvedBy: st.approvedBy || 'Cuota confirmada en banco (Admin)',
                  };
                }
                if (st.id === 4 && st.status === 'locked') {
                  return { ...st, status: 'in_progress' as StageStatus };
                }
                return st;
              })
            : p.stages,
      }),
      [
        createAuditLogEntry({
          stageNumber: 3,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: 'payment_validated',
          notes: nextPaid
            ? `${targetQ.label} (${formatMoney(
                targetQ.totalAmount,
                selectedProject.currency
              )}) marcada como PAGADA en banco.${
                allPaid ? ' ¡Factura 100 % saldada! Envío de archivos finales habilitado.' : ''
              }`
            : `${targetQ.label} desmarcada como pendiente.`,
        }),
      ]
    );
    if (ok) {
      setFeedbackMsg(
        nextPaid
          ? allPaid
            ? `✓ ${targetQ.label} pagada. ¡Factura 100 % saldada! Ya puedes enviar los archivos finales.`
            : `✓ ${targetQ.label} (${formatMoney(
                targetQ.totalAmount,
                selectedProject.currency
              )}) marcada como pagada y reflejada en el Reloj de Meta.`
          : `${targetQ.label} marcada como pendiente.`
      );
    }
  };

  const handleUpdateInstallmentDueDate = async (installmentNumber: number, dueDate: string) => {
    if (!selectedProject?.paymentPlan?.enabled) return;
    const updatedPlan: PaymentPlan = {
      ...selectedProject.paymentPlan,
      installments: selectedProject.paymentPlan.installments.map((q) =>
        q.number === installmentNumber ? { ...q, dueDate } : q
      ),
      updatedAt: new Date().toISOString(),
    };
    await updateSelectedProject((p) => ({
      ...p,
      paymentPlan: updatedPlan,
    }));
  };

  const handleToggleStandardBalancePaid = async () => {
    if (!selectedProject) return;
    const nextBalancePaid = !selectedProject.balancePaid;
    const ok = await updateSelectedProject(
      (p) => ({
        ...p,
        balancePaid: nextBalancePaid,
        depositPaid: nextBalancePaid ? true : p.depositPaid,
        paymentValidated: nextBalancePaid ? true : p.paymentValidated,
      }),
      [
        createAuditLogEntry({
          stageNumber: 10,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: 'payment_validated',
          notes: nextBalancePaid
            ? `Saldo final de la factura (${formatMoney(
                selectedProject.totalCost,
                selectedProject.currency
              )}) confirmado 100 % PAGADO en banco. Archivos finales habilitados.`
            : 'Saldo final desmarcado como pendiente. Envío de archivos finales bloqueado.',
        }),
      ]
    );
    if (ok) {
      setFeedbackMsg(
        nextBalancePaid
          ? `✓ Factura 100 % saldada para "${selectedProject.bookTitle}". Ya puedes enviar los archivos finales en Etapas 10 y 11.`
          : 'Saldo final marcado como pendiente. El envío de archivos finales quedó bloqueado.'
      );
    }
  };

  // Control Portada (Candado Etapa 9)
  const handleToggleCoverApproval = async () => {
    if (!selectedProject) return;
    const nextState = !selectedProject.coverApproved;
    const ok = await updateSelectedProject(
      (p) => ({ ...p, coverApproved: nextState }),
      [
        createAuditLogEntry({
          stageNumber: 9,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: 'cover_approved',
          notes: nextState
            ? 'Portada oficial marcada como APROBADA. Candado de Etapa 9 liberado.'
            : 'Aprobación de portada revocada. Candado de Etapa 9 reactivado.',
        }),
      ]
    );
    if (ok) {
      setFeedbackMsg(
        nextState
          ? `✓ Portada APROBADA para "${selectedProject.bookTitle}". Candado de Etapa 9 desbloqueado.`
          : 'Portada marcada como pendiente. Candado de Etapa 9 activado.'
      );
    }
  };

  // Control Muestras Físicas Entregadas (Etapas 8 y 9)
  const handleRegisterPhysicalSampleDelivered = async (stageId: number) => {
    if (!selectedProject) return;
    const ok = await updateSelectedProject(
      (p) => ({
        ...p,
        printedSamplesDelivered: p.printedSamplesDelivered + 1,
        printedSamplesLeft: Math.max(0, p.printedSamplesLeft - 1),
      }),
      [
        createAuditLogEntry({
          stageNumber: stageId,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: 'sample_delivered',
          notes: `Muestra física impresa #${
            selectedProject.printedSamplesDelivered + 1
          } registrada como entregada al autor.`,
        }),
      ]
    );
    if (ok) {
      setFeedbackMsg(`✓ Muestra física impresa registrada como entregada.`);
    }
  };

  // Editar precio individual por etapa
  const handleStagePriceChange = async (stageId: number, newPrice: number) => {
    if (!selectedProject) return;
    await updateSelectedProject((p) => {
      const updatedStages = p.stages.map((st) =>
        st.id === stageId ? { ...st, customPrice: Math.max(0, newPrice) } : st
      );
      const stagesSum = updatedStages.reduce((acc, s) => acc + s.customPrice, 0);
      return {
        ...p,
        stages: updatedStages,
        totalCost: Number(stagesSum.toFixed(2)),
        deposit50: Number((stagesSum * 0.5).toFixed(2)),
      };
    });
    setFeedbackMsg(
      `✓ Tarifa de la Etapa ${String(stageId).padStart(
        2,
        '0'
      )} actualizada y total del proyecto recalculado.`
    );
  };

  // Aprobar Adenda de Costo Extra
  const handleApproveAddendum = async (addendumId: string) => {
    if (!selectedProject) return;
    await updateSelectedProject((p) => {
      const target = p.addendums.find((a) => a.id === addendumId);
      if (!target || target.status === 'approved_paid') return p;
      return {
        ...p,
        totalCost: Number((p.totalCost + target.amount).toFixed(2)),
        digitacionJpgChancesLeft:
          target.stageId === 3 ? p.digitacionJpgChancesLeft + 1 : p.digitacionJpgChancesLeft,
        generalDiagramChancesLeft:
          target.type === 'extra_round'
            ? p.generalDiagramChancesLeft + 1
            : p.generalDiagramChancesLeft,
        printedSamplesLeft:
          target.type === 'extra_sample' ? p.printedSamplesLeft + 1 : p.printedSamplesLeft,
        printedSamplesMax:
          target.type === 'extra_sample' ? p.printedSamplesMax + 1 : p.printedSamplesMax,
        stages: p.stages.map((st) =>
          st.id === target.stageId ? { ...st, maxRounds: st.maxRounds + 1 } : st
        ),
        addendums: p.addendums.map((a) =>
          a.id === addendumId
            ? { ...a, status: 'approved_paid' as const, approvedAt: new Date().toISOString() }
            : a
        ),
      };
    });
    setFeedbackMsg('✓ Adenda aprobada y +1 chance adicional habilitada al cliente.');
  };

  const handleCreateAdminAddendum = async () => {
    if (!selectedProject) return;
    const extraCost = convertUsdToCurrency(
      pricing.extra_round_cost,
      selectedProject.currency,
      pricing.exchange_rates
    );
    await updateSelectedProject((p) => ({
      ...p,
      addendums: [
        {
          id: `add-adm-${Date.now()}`,
          type: 'extra_round',
          stageId: p.currentStage,
          stageTitle: `Etapa ${p.currentStage}`,
          description: `Ronda extra autorizada desde Administración (+1 chance)`,
          amount: extraCost,
          status: 'approved_paid',
          requestedAt: new Date().toISOString(),
          approvedAt: new Date().toISOString(),
        },
        ...p.addendums,
      ],
      totalCost: Number((p.totalCost + extraCost).toFixed(2)),
      generalDiagramChancesLeft: p.generalDiagramChancesLeft + 1,
      stages: p.stages.map((st) =>
        st.id === p.currentStage ? { ...st, maxRounds: st.maxRounds + 1 } : st
      ),
    }));
    setFeedbackMsg('✓ Ronda extra acreditada directamente al proyecto.');
  };

  // Eliminar todos los proyectos de ejemplo (proj-demo-*) permanentemente
  const handleDeleteAllDemoProjects = async () => {
    if (
      !window.confirm(
        '¿Eliminar los proyectos de ejemplo (Camila Mendoza y Roberto Salvatierra)? No volverán a aparecer.'
      )
    ) {
      return;
    }
    const remaining = await deleteAllDemoProjects();
    setProjects(remaining);
    setSelectedProjectId(remaining[0]?.id || '');
    setFeedbackMsg(
      '✓ Proyectos de ejemplo eliminados permanentemente. Tu Reloj de Meta y Calendario reflejan ahora solo tus proyectos reales.'
    );
  };

  // Eliminar el proyecto seleccionado actualmente
  const handleDeleteSelectedProject = async () => {
    if (!selectedProject) return;
    if (
      !window.confirm(
        `¿Seguro que deseas eliminar el proyecto "${selectedProject.bookTitle}" (${selectedProject.code})? Esta acción no se puede deshacer.`
      )
    ) {
      return;
    }
    const deletedTitle = selectedProject.bookTitle;
    const remaining = await deleteProjectById(selectedProject.id);
    setProjects(remaining);
    setSelectedProjectId(remaining[0]?.id || '');
    setFeedbackMsg(`✓ Proyecto "${deletedTitle}" eliminado correctamente.`);
  };

  // Actualizar horas presupuestadas del proyecto y recalcular en cascada toda la cola de proyectos RD
  const handleUpdateBudgetedHours = async (newHours: number) => {
    if (!selectedProject) return;
    const safeHours = Math.max(1, newHours);
    await updateSelectedProject((p) => ({
      ...p,
      budgetedHours: safeHours,
    }));
    const cascaded = await recalculateAndPersistQueueSchedule(
      pricing.daily_available_hours || 8,
      pricing.saturday_available_hours || 0
    );
    setProjects(cascaded);
    const updatedSelf = cascaded.find((p) => p.id === selectedProject.id);
    setFeedbackMsg(
      `✓ Horas presupuestadas actualizadas (${safeHours}h). Fechas de inicio y entrega recalculadas en cascada para toda la cola (Entrega: ${
        updatedSelf?.estimatedDeliveryDate || 'actualizada'
      }).`
    );
  };

  // Registrar una sesión de trabajo del cronómetro (descuenta horas del día, compensa no laborables y recalcula la cascada)
  const handleRecordWorkSession = async (workSession: WorkHourSession) => {
    if (!selectedProject) return;
    const nextWorkedSeconds = (selectedProject.workedSeconds || 0) + workSession.durationSeconds;

    await updateSelectedProject(
      (p) => ({
        ...p,
        workedSeconds: nextWorkedSeconds,
        workSessions: [workSession, ...(p.workSessions || [])],
      }),
      [
        createAuditLogEntry({
          stageNumber: selectedProject.currentStage || 4,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: 'file_sent',
          notes: `Sesión de trabajo registrada: ${Math.round(
            workSession.durationSeconds / 60
          )} min (${workSession.autoPausedAtHour ? 'Auto-pausa 1h' : 'Manual'}). ${
            workSession.note || ''
          }`,
        }),
      ]
    );
    const cascaded = await recalculateAndPersistQueueSchedule(
      pricing.daily_available_hours || 8,
      pricing.saturday_available_hours || 0
    );
    setProjects(cascaded);
    const updatedSelf = cascaded.find((p) => p.id === selectedProject.id);
    setFeedbackMsg(
      `✓ Sesión guardada en "${selectedProject.bookTitle}". Horas restadas en el calendario (y compensadas si fue día no laborable). Cola en cascada actualizada (Entrega: ${
        updatedSelf?.estimatedDeliveryDate || 'actualizada'
      }).`
    );
  };

  // Crear / registrar rápidamente una cotización emitida desde /admin (útil para cotizaciones ya enviadas)
  const handleCreateQuickQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickClientName.trim() || !quickBookTitle.trim()) {
      setErrorMsg('Completa al menos el nombre del cliente y el título del libro.');
      return;
    }
    const rate = getExchangeRateForCurrency(quickCurrency, pricing.exchange_rates);
    const total = Math.max(
      1,
      Number(quickTotalCost.replace(',', '.')) ||
        convertUsdToCurrency(quickPages * pricing.base_rate_per_page, quickCurrency, pricing.exchange_rates)
    );
    const dep50 = Number((total * 0.5).toFixed(2));
    const code = `GMDEI-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const snapshot = {
      entryCondition: 'word_ready' as const,
      pages: quickPages,
      images: 0,
      wantsImageEditing: false,
      imagesToAdd: 0,
      tables: 0,
      tableSpecifications: '',
      bookSize: '15 x 21 cm (Estándar Editorial)',
    };

    const created = await saveEmittedQuoteProject({
      projectCode: code,
      clientName: quickClientName,
      clientEmail: quickClientEmail || `${code.toLowerCase()}@cliente.gmdei`,
      clientPhone: quickClientPhone,
      bookTitle: quickBookTitle,
      bookSize: snapshot.bookSize,
      entryCondition: 'word_ready',
      detectedPages: quickPages,
      detectedImages: 0,
      wantsImageEditing: false,
      imagesToAdd: 0,
      detectedTables: 0,
      tableSpecifications: '',
      detectedSpecs: snapshot,
      clientSpecs: snapshot,
      specsMatch: true,
      correctionChannel: 'whatsapp',
      currency: quickCurrency,
      exchangeRate: rate,
      totalCost: total,
      deposit50: dep50,
    });

    const refreshed = getLocalProjects();
    setProjects(refreshed);
    setSelectedProjectId(created.id);
    setExpandedStageId(3);
    setShowQuickQuoteForm(false);
    setQuickClientName('');
    setQuickClientEmail('');
    setQuickClientPhone('');
    setQuickBookTitle('');
    setQuickTotalCost('');
    setFeedbackMsg(
      `✓ Cotización ${created.code} registrada para ${created.clientName} (${formatMoney(
        created.totalCost,
        created.currency
      )}). El cliente ya puede subir su comprobante del 50 % desde /mi-proyecto.`
    );
  };

  // Aplicar descuento (% o monto) al proyecto seleccionado en /admin
  const handleApplyProjectDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProject) return;
    setErrorMsg('');

    const rawVal = Math.max(0, parseDiscountNumberInput(adminDiscountValue));
    if (adminDiscountType === 'percent' && rawVal > 100) {
      setErrorMsg(
        'Un descuento en Porcentaje (%) no puede superar 100 %. Si deseas descontar una cantidad fija de dinero, selecciona "Monto fijo".'
      );
      return;
    }

    // Usar SIEMPRE el total real bruto del proyecto (totalCost + descuento previo aplicado),
    // nunca sobrescribirlo con la suma por defecto de etapas.
    const currentGross = Number(
      (selectedProject.totalCost + (selectedProject.discountAmountApplied || 0)).toFixed(2)
    );

    let applied = 0;
    if (adminDiscountType === 'percent' && rawVal > 0) {
      applied = Number((currentGross * (Math.min(100, rawVal) / 100)).toFixed(2));
    } else if (adminDiscountType === 'amount' && rawVal > 0) {
      applied = Number(Math.min(currentGross, rawVal).toFixed(2));
    }

    const finalTotal = Math.max(0, Number((currentGross - applied).toFixed(2)));
    const finalDeposit50 = Number((finalTotal * 0.5).toFixed(2));

    let generatedCode = '';
    if (applied > 0 && (adminDiscountType === 'percent' || adminDiscountType === 'amount')) {
      const rec = await createDiscountCode({
        discountType: adminDiscountType,
        discountValue: rawVal,
        currency: selectedProject.currency,
        clientName: selectedProject.clientName,
        reason: adminDiscountReason.trim() || `Descuento aplicado a ${selectedProject.bookTitle}`,
      });
      generatedCode = rec.code;
    }

    const reasonWithCode =
      applied > 0
        ? [adminDiscountReason.trim(), generatedCode ? `Código ${generatedCode}` : '']
            .filter(Boolean)
            .join(' · ')
        : '';

    await updateSelectedProject((p) => ({
      ...p,
      discountType: applied > 0 ? adminDiscountType : 'none',
      discountValue: applied > 0 ? rawVal : 0,
      discountReason: reasonWithCode,
      discountAmountApplied: applied,
      totalCost: finalTotal,
      deposit50: finalDeposit50,
    }));

    setFeedbackMsg(
      applied > 0
        ? `✓ Descuento de ${formatMoney(applied, selectedProject.currency)} aplicado (Código alfanumérico generado: ${generatedCode}). Nuevo total: ${formatMoney(
            finalTotal,
            selectedProject.currency
          )}.`
        : '✓ Descuento eliminado y total del proyecto restaurado.'
    );
  };

  // Cambiar moneda de un proyecto existente (recalcula todos sus montos con la tasa configurada)
  const handleChangeProjectCurrency = async (newCurrency: CurrencyCode) => {
    if (!selectedProject || selectedProject.currency === newCurrency) return;
    const oldRate = selectedProject.exchangeRate || getExchangeRateForCurrency(selectedProject.currency, pricing.exchange_rates);
    const newRate = getExchangeRateForCurrency(newCurrency, pricing.exchange_rates);
    const factor = newRate / (oldRate || 1);
    const convertAmount = (val: number) => Number((val * factor).toFixed(2));

    await updateSelectedProject((p) => ({
      ...p,
      currency: newCurrency,
      exchangeRate: newRate,
      discountValue:
        p.discountType === 'amount' && typeof p.discountValue === 'number'
          ? convertAmount(p.discountValue)
          : p.discountValue,
      discountAmountApplied:
        typeof p.discountAmountApplied === 'number'
          ? convertAmount(p.discountAmountApplied)
          : p.discountAmountApplied,
      totalCost: convertAmount(p.totalCost),
      deposit50: convertAmount(p.deposit50),
      paymentAmountReported:
        typeof p.paymentAmountReported === 'number'
          ? convertAmount(p.paymentAmountReported)
          : p.paymentAmountReported,
      stages: p.stages.map((st) => ({
        ...st,
        customPrice: convertAmount(st.customPrice),
      })),
      addendums: p.addendums.map((ad) => ({
        ...ad,
        amount: convertAmount(ad.amount),
      })),
    }));
    setFeedbackMsg(
      `✓ Moneda del proyecto cambiada a ${newCurrency} (Tasa: 1 USD = ${newRate.toFixed(
        2
      )} ${newCurrency}). Todos los montos fueron actualizados.`
    );
  };

  // Seleccionar un proyecto o cotización y sincronizar estados auxiliares
  const handleSelectProjectById = (projectId: string, switchToProjectsTab = false) => {
    const nextProj = projects.find((p) => p.id === projectId);
    setSelectedProjectId(projectId);
    if (nextProj) {
      setExpandedStageId(nextProj.currentStage || 1);
      setAdminDiscountType(nextProj.discountType || 'none');
      setAdminDiscountValue(nextProj.discountValue ? String(nextProj.discountValue) : '');
      setAdminDiscountReason(nextProj.discountReason || '');
    }
    if (switchToProjectsTab) {
      setActiveTab('projects');
    }
  };

  // Descargar Cotización PDF de cualquier proyecto/cotización
  const handleDownloadQuotePdfForProject = async (target: EditorialProject) => {
    const stagePricesMap: Record<number, number> = {};
    target.stages.forEach((st) => {
      stagePricesMap[st.id] = st.customPrice;
    });
    const pdfBytes = await generateContractPdfBytes({
      projectCode: target.code,
      clientName: target.clientName,
      clientEmail: target.clientEmail,
      clientPhone: target.clientPhone,
      bookTitle: target.bookTitle,
      bookSize: target.bookSize,
      entryCondition: target.entryCondition,
      detectedPages: target.detectedPages,
      detectedImages: target.detectedImages,
      wantsImageEditing: target.wantsImageEditing,
      imagesToAdd: target.imagesToAdd,
      detectedTables: target.detectedTables,
      tableSpecifications: target.tableSpecifications,
      includeEbookFluidLayout: Boolean(target.includeEbookFluidLayout),
      discountType: target.discountType || 'none',
      discountValue: target.discountValue || 0,
      discountReason: target.discountReason || '',
      correctionChannel: target.correctionChannel,
      currency: target.currency,
      pricing,
      stagePrices: stagePricesMap,
      signatureDataUrl: target.signatureDataUrl || undefined,
    });
    const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Cotizacion_${target.code}_${target.currency}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setFeedbackMsg(
      `✓ Cotización PDF generada en ${target.currency} (Cotizacion_${target.code}_${target.currency}.pdf).`
    );
  };

  // Descargar Cotización PDF en la moneda del proyecto seleccionado desde /admin
  const handleDownloadQuotePdf = async () => {
    if (!selectedProject) return;
    await handleDownloadQuotePdfForProject(selectedProject);
  };

  // Aprobar ingreso del 50 % desde el Panel de Cotizaciones Pendientes -> Convierte a PROYECTO ACTIVO
  const handleApprovePaymentAndActivateQuote = async (target: EditorialProject) => {
    setErrorMsg('');
    const nowIso = new Date().toISOString();
    const updated: EditorialProject = {
      ...target,
      depositPaid: true,
      paymentValidated: true,
      paymentValidatedAt: nowIso,
      paymentRejectionReason: '',
      paymentRejectedAt: '',
      projectStatus: 'active',
      currentStage: Math.max(target.currentStage, 4),
      stages: target.stages.map((st) => {
        if (st.id <= 3) {
          return {
            ...st,
            status: 'approved' as StageStatus,
            approvedAt: st.approvedAt || nowIso,
            approvedBy:
              st.id === 3
                ? 'Validación de Ingreso 50 % (Panel Cotizaciones)'
                : st.approvedBy || 'Confirmación de Cotización gmDEI',
          };
        }
        if (st.id === 4 && st.status === 'locked') {
          return { ...st, status: 'in_progress' as StageStatus };
        }
        return st;
      }),
    };

    try {
      await saveOrUpdateProject(updated, [
        createAuditLogEntry({
          stageNumber: 3,
          actorRole: 'admin',
          actorName: session?.fullName || 'Admin gmDEI',
          eventType: 'payment_validated',
          notes: `Ingreso del 50 % (${formatMoney(
            target.deposit50,
            target.currency
          )}) confirmado desde el Panel de Cotizaciones Pendientes. Cotización promovida a PROYECTO ACTIVO (Etapa 4 desbloqueada).`,
          evidenceUrl: target.paymentProofUrl || '',
        }),
      ]);
      const refreshed = await recalculateAndPersistQueueSchedule(
        pricing.daily_available_hours || 8,
        pricing.saturday_available_hours || 0
      );
      setProjects(refreshed);
      setSelectedProjectId(updated.id);
      setExpandedStageId(4);
      setActiveTab('projects');
      setFeedbackMsg(
        `✓ ¡50 % confirmado! "${target.bookTitle}" ahora es un PROYECTO ACTIVO en producción (Etapa 4 desbloqueada).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo activar el proyecto desde la cotización.'
      );
    }
  };

  // Eliminar una cotización o proyecto directamente desde cualquier tarjeta
  const handleDeleteProjectDirect = async (target: EditorialProject) => {
    if (
      !window.confirm(
        `¿Seguro que deseas eliminar "${target.bookTitle}" (${target.code})? Esta acción no se puede deshacer.`
      )
    ) {
      return;
    }
    await deleteProjectById(target.id);
    const remaining = await recalculateAndPersistQueueSchedule(
      pricing.daily_available_hours || 8,
      pricing.saturday_available_hours || 0
    );
    setProjects(remaining);
    if (selectedProjectId === target.id) {
      setSelectedProjectId(remaining[0]?.id || '');
    }
    setFeedbackMsg(`✓ "${target.bookTitle}" (${target.code}) eliminado correctamente.`);
  };

  // Descargar Bitácora Final Consolidada en PDF
  const handleDownloadFinalLogbookPdf = async () => {
    if (!selectedProject) return;
    setIsGeneratingLogbook(true);
    try {
      const pdfBytes = await generateProjectLogbookPdfBytes(selectedProject);
      const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Bitacora_Final_${selectedProject.code}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedbackMsg(
        `✓ Bitácora Final PDF descargada (Bitacora_Final_${selectedProject.code}.pdf).`
      );
    } finally {
      setIsGeneratingLogbook(false);
    }
  };

  // Verificando sesión real en Supabase Auth
  if (authLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F4EE] text-[#07517A] p-6">
        <img
          src={withBasePath('/assets/gmdei.png')}
          alt="gmDEI"
          className="h-12 w-auto rounded bg-white p-2 shadow-xs"
        />
        <p className="mt-4 text-sm font-bold">Verificando sesión segura en Supabase Auth...</p>
      </div>
    );
  }

  // Login de Administrador (ruta protegida por Supabase Auth + rol 'admin' en public.profiles)
  if (!session || session.role !== 'admin') {
    return (
      <div className="min-h-screen flex flex-col bg-[#F7F4EE] text-[#193847]">
        <header className="border-b border-[#DCE4E4] bg-[#07517A] text-white">
          <div className="mx-auto flex h-20 max-w-6xl items-center justify-between px-6">
            <Link href="/" className="flex items-center gap-3">
              <img
                src={withBasePath('/assets/gmdei.png')}
                alt="gmDEI"
                className="h-10 w-auto rounded bg-[#F7F4EE] px-2 py-1"
              />
              <span className="text-xs font-bold uppercase tracking-widest text-[#FFC0AE]">
                Panel Administrativo (/admin)
              </span>
            </Link>
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-white hover:text-[#FFC0AE]"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Volver a Inicio
            </Link>
          </div>
        </header>

        <main className="mx-auto flex flex-1 max-w-md flex-col justify-center px-6 py-14">
          <div className="rounded-2xl border border-[#DCE4E4] bg-white p-8 shadow-md">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#E93416]/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-[#E93416]">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              {isSupabaseConfigured
                ? 'Supabase Auth · Rol Administrador'
                : 'Acceso Exclusivo Rol Administrador'}
            </div>
            <h1 className="font-editorial mt-3 text-3xl font-bold text-[#07517A]">
              Dirección Editorial gmDEI
            </h1>
            <p className="mt-2 text-sm text-[#526C7A]">
              Ruta protegida con verificación de sesión y políticas Row Level Security (RLS).
            </p>

            {session && session.role !== 'admin' && (
              <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 space-y-2.5">
                <p className="font-bold">
                  Sesión iniciada como <strong>{session.email}</strong> (rol: cliente).
                </p>
                <p>
                  Esta ruta es exclusiva para administradores. Si esta es tu cuenta de dueño,
                  ejecuta en Supabase SQL Editor:
                </p>
                <code className="block rounded bg-white p-2 font-mono text-[11px] text-[#07517A] break-all">
                  update public.profiles set role = &apos;admin&apos; where email = &apos;{session.email}&apos;;
                </code>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    href="/mi-proyecto"
                    className="rounded-lg bg-[#07517A] px-3 py-2 text-xs font-bold text-white"
                  >
                    Ir a /mi-proyecto →
                  </Link>
                  <button
                    type="button"
                    onClick={handleAdminLogout}
                    className="rounded-lg border border-[#E93416] bg-white px-3 py-2 text-xs font-bold text-[#E93416]"
                  >
                    Cerrar sesión
                  </button>
                </div>
              </div>
            )}

            {isSupabaseConfigured && (
              <div className="mt-5 grid grid-cols-2 gap-2 rounded-xl bg-[#F7F4EE] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAdminAuthMode('login');
                    setAuthError('');
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-bold transition ${
                    adminAuthMode === 'login'
                      ? 'bg-[#07517A] text-white shadow-xs'
                      : 'text-[#526C7A]'
                  }`}
                >
                  Iniciar Sesión
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminAuthMode('signup');
                    setAuthError('');
                  }}
                  className={`min-h-[40px] rounded-lg text-xs font-bold transition ${
                    adminAuthMode === 'signup'
                      ? 'bg-[#07517A] text-white shadow-xs'
                      : 'text-[#526C7A]'
                  }`}
                >
                  Crear Cuenta
                </button>
              </div>
            )}

            <form onSubmit={handleAdminLogin} className="mt-5 space-y-4">
              {adminAuthMode === 'signup' && isSupabaseConfigured && (
                <div>
                  <label
                    htmlFor="adminFullName"
                    className="block text-xs font-bold uppercase tracking-wider text-[#193847]"
                  >
                    Nombre completo
                  </label>
                  <input
                    id="adminFullName"
                    type="text"
                    required
                    value={adminFullName}
                    onChange={(e) => setAdminFullName(e.target.value)}
                    placeholder="Ej. Gregorio Martínez"
                    className="mt-1.5 w-full rounded-lg border border-[#767676] px-3.5 py-2.5 text-sm"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="adminEmail"
                  className="block text-xs font-bold uppercase tracking-wider text-[#193847]"
                >
                  Correo Electrónico
                </label>
                <input
                  id="adminEmail"
                  type="email"
                  autoComplete="username"
                  required
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                  placeholder="tu-correo@gmdei.com"
                  className="mt-1.5 w-full rounded-lg border border-[#767676] px-3.5 py-2.5 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="adminPassword"
                  className="block text-xs font-bold uppercase tracking-wider text-[#193847]"
                >
                  Contraseña
                </label>
                <input
                  id="adminPassword"
                  type="password"
                  autoComplete={adminAuthMode === 'signup' ? 'new-password' : 'current-password'}
                  required
                  minLength={6}
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="mt-1.5 w-full rounded-lg border border-[#767676] px-3.5 py-2.5 text-sm"
                />
              </div>

              {authInfo && (
                <div
                  role="status"
                  className="rounded-lg border border-[#28765A] bg-[#E8F2ED] p-3 text-xs font-bold text-[#1E634B] break-words"
                >
                  {authInfo}
                </div>
              )}

              {authError && (
                <div
                  role="alert"
                  className="rounded-lg border border-[#E93416] bg-[#FFF5F2] p-3 text-xs font-bold text-[#A23A1F] break-words"
                >
                  {authError}
                </div>
              )}

              <button
                type="submit"
                className="min-h-[48px] w-full rounded-xl bg-[#E93416] py-3 text-sm font-bold text-white hover:bg-[#c82a10]"
              >
                {adminAuthMode === 'signup'
                  ? 'Registrar Cuenta en Supabase →'
                  : 'Entrar al Panel Administrativo →'}
              </button>
            </form>

            {!isSupabaseConfigured && (
              <div className="mt-5 rounded-xl bg-[#F7F4EE] p-3.5 font-mono text-xs text-[#07517A]">
                Modo local (sin Supabase):
                <br />
                Usuario: <strong>admin@gmdei.com</strong> · Clave: <strong>admin123</strong>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  const stage11Approved =
    selectedProject?.stages.find((s) => s.id === 11)?.status === 'approved';
  const pendingHumanReviewCount = projects.filter(
    (p) => p.projectStatus === 'pending_human_review'
  ).length;
  const pendingPaymentCount = projects.filter(
    (p) => p.projectStatus === 'pending_payment_validation' && !p.paymentValidated
  ).length;

  // Helpers para editar el Tarifario Global directamente en la moneda elegida (DOP, USD, EUR, etc.)
  const tarifarioRate = getExchangeRateForCurrency(tarifarioCurrency, pricing.exchange_rates);
  const toTarifarioDisplay = (usdAmount: number) =>
    Number((usdAmount * tarifarioRate).toFixed(2));
  const updatePricingFromTarifarioCurrency = (
    field: keyof Pick<
      PricingSettings,
      | 'base_rate_per_page'
      | 'surcharge_word_ready'
      | 'surcharge_pdf_conversion'
      | 'surcharge_jpg_numbered'
      | 'surcharge_loose_files'
      | 'surcharge_jpg_unorganized'
      | 'surcharge_manuscript'
      | 'image_edit_cost'
      | 'image_insert_cost'
      | 'table_layout_cost'
      | 'extra_round_cost'
      | 'extra_printed_sample_cost'
    >,
    valueInSelectedCurrency: number
  ) => {
    const safeVal = Number.isFinite(valueInSelectedCurrency)
      ? Math.max(0, valueInSelectedCurrency)
      : 0;
    const usdEquivalent = Number((safeVal / (tarifarioRate || 1)).toFixed(6));
    setPricing((prev) => ({ ...prev, [field]: usdEquivalent }));
  };

  const tarifarioFields: Array<{
    key: keyof Pick<
      PricingSettings,
      | 'base_rate_per_page'
      | 'surcharge_word_ready'
      | 'surcharge_pdf_conversion'
      | 'surcharge_jpg_numbered'
      | 'surcharge_loose_files'
      | 'surcharge_jpg_unorganized'
      | 'surcharge_manuscript'
      | 'image_edit_cost'
      | 'image_insert_cost'
      | 'table_layout_cost'
      | 'extra_round_cost'
      | 'extra_printed_sample_cost'
    >;
    label: string;
    highlight?: boolean;
  }> = [
    { key: 'base_rate_per_page', label: 'Tarifa base por página' },
    { key: 'surcharge_word_ready', label: '+4 Word listo' },
    { key: 'surcharge_pdf_conversion', label: '+3 PDF a Word' },
    { key: 'surcharge_jpg_numbered', label: '+2 JPG numerados OCR' },
    { key: 'surcharge_loose_files', label: '+1 Archivos sueltos' },
    { key: 'surcharge_jpg_unorganized', label: '0 JPG sin organizar' },
    { key: 'surcharge_manuscript', label: '0 Manuscrito completo' },
    { key: 'image_edit_cost', label: 'Edición de imagen' },
    { key: 'image_insert_cost', label: 'Imagen nueva' },
    { key: 'table_layout_cost', label: 'Maquetación tabla' },
    { key: 'extra_round_cost', label: 'Ronda de corrección extra', highlight: true },
    { key: 'extra_printed_sample_cost', label: 'Muestra física extra', highlight: true },
  ];

  const pendingQuotes = projects.filter(
    (p) => !p.paymentValidated && p.projectStatus !== 'active' && p.projectStatus !== 'completed'
  );
  const activeProjects = projects.filter(
    (p) => p.paymentValidated || p.projectStatus === 'active' || p.projectStatus === 'completed'
  );

  const showMeta = activeTab === 'all' || activeTab === 'meta';
  const showQuotes = activeTab === 'all' || activeTab === 'quotes';
  const showProjects = activeTab === 'all' || activeTab === 'projects';
  const showTariffs = activeTab === 'all' || activeTab === 'tariffs';
  const showCalendar = activeTab === 'all' || activeTab === 'calendar';

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F4EE] text-[#193847]">
      {/* Header Admin (compacto y 100% responsivo estilo App en iPhone/Android) */}
      <header className="sticky top-0 z-40 border-b border-[#DCE4E4] bg-[#07517A] text-white shadow-xs">
        <div className="mx-auto flex min-h-[64px] max-w-7xl items-center justify-between gap-2 px-3 py-2 sm:h-20 sm:px-6 lg:px-10">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-4">
            <Link href="/" className="shrink-0">
              <img
                src={withBasePath('/assets/gmdei.png')}
                alt="gmDEI"
                className="h-9 w-auto rounded bg-[#F7F4EE] px-1.5 py-1 sm:h-10 sm:px-2"
              />
            </Link>
            <div className="min-w-0">
              <span className="block truncate text-[10px] font-bold uppercase tracking-widest text-[#FFC0AE] sm:text-[11px]">
                GMDEI ADMIN · APP EDITORIAL
              </span>
              <span className="font-editorial block truncate text-sm font-bold text-white sm:text-lg">
                Cotizaciones, Producción y Meta
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            {!isStandaloneApp && (
              <button
                type="button"
                onClick={handleTriggerInstallApp}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#E93416] px-2.5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#c82a10] sm:px-3"
                title="Instalar en iPhone o Android"
              >
                <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="hidden xs:inline sm:inline">Instalar App</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleForceUpdateApp}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-white/10 px-2.5 py-2 text-xs font-bold text-white hover:bg-white/20 sm:px-3"
              aria-label="Actualizar a la última versión"
              title="Buscar última versión y recargar App"
            >
              <RefreshCw className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Actualizar</span>
            </button>
            <Link
              href="/audiolibros"
              className="hidden rounded-lg bg-white/15 px-3 py-2 text-xs font-bold text-white hover:bg-white/25 md:inline-flex"
            >
              Audiolibros
            </Link>
            <Link
              href="/mi-proyecto"
              className="hidden rounded-lg bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20 sm:inline-flex"
            >
              Vista Cliente
            </Link>
            <button
              type="button"
              onClick={handleAdminLogout}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-2 text-xs font-bold text-white hover:bg-[#E93416] sm:px-3"
              aria-label="Cerrar sesión"
            >
              <LogOut className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>

        {/* Barra de pestañas de escritorio (en móvil se usa la barra inferior fija estilo App nativa) */}
        <nav
          aria-label="Secciones del panel administrativo"
          className="hidden border-t border-white/15 bg-[#064366] lg:block"
        >
          <div className="mx-auto flex max-w-7xl items-center gap-2 px-10 py-2">
            {(
              [
                { id: 'all', label: 'Vista Completa', icon: LayoutGrid },
                {
                  id: 'quotes',
                  label: 'Cotizaciones Pendientes',
                  icon: ReceiptText,
                  badge: pendingQuotes.length,
                  badgeTone: 'amber',
                },
                {
                  id: 'projects',
                  label: 'Proyectos Activos (1–11)',
                  icon: FolderKanban,
                  badge: activeProjects.length,
                  badgeTone: 'emerald',
                },
                { id: 'meta', label: 'Reloj de Meta', icon: Gauge },
                { id: 'calendar', label: 'Calendario RD', icon: CalendarDays },
                { id: 'tariffs', label: 'Tarifario y Canales', icon: Settings },
              ] as Array<{
                id: AdminTab;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
                badge?: number;
                badgeTone?: 'amber' | 'emerald';
              }>
            ).map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-white text-[#07517A] shadow-xs'
                      : 'text-white/85 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                  {typeof item.badge === 'number' && (
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-extrabold ${
                        item.badgeTone === 'amber'
                          ? 'bg-[#E93416] text-white'
                          : 'bg-[#28765A] text-white'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-3.5 py-5 pb-28 sm:space-y-8 sm:px-6 sm:py-8 lg:px-10 lg:pb-12">
        {/* Indicador de sincronización en la nube (Supabase vs Modo Local) + Respaldo entre dispositivos */}
        <div
          className={`flex flex-col gap-2.5 rounded-2xl border px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
            isSupabaseConfigured
              ? 'border-[#28765A]/40 bg-[#E8F2ED] text-[#1E634B]'
              : 'border-amber-300 bg-amber-50 text-amber-950'
          }`}
        >
          <div>
            <strong className="block text-xs sm:text-sm">
              {isSupabaseConfigured
                ? '☁️ Sincronización en la nube activa (Supabase) · PC, iPhone y Web en tiempo real'
                : '📱 Modo Local en este dispositivo (sin Supabase conectado todavía)'}
            </strong>
            {!isSupabaseConfigured && (
              <span className="block text-[11px]">
                Los proyectos y cotizaciones guardados aquí viven solo en este navegador. Conecta
                Supabase (gratis) para sincronizar PC, iPhone y clientes automáticamente, o usa
                Exportar/Importar respaldo.
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportLocalBackup}
              className="min-h-[38px] rounded-xl border border-[#07517A]/30 bg-white px-3 py-1.5 text-[11px] font-bold text-[#07517A] hover:bg-[#F0F6FA]"
            >
              Exportar respaldo
            </button>
            <label className="inline-flex min-h-[38px] cursor-pointer items-center rounded-xl bg-[#07517A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#07517A]/90">
              Importar respaldo
              <input
                type="file"
                accept="application/json,.json"
                onChange={handleImportLocalBackup}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {/* Alertas rápidas del tablero */}
        {(pendingHumanReviewCount > 0 || pendingPaymentCount > 0) && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {pendingHumanReviewCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('quotes')}
                className="flex w-full items-center gap-3 rounded-2xl border-2 border-purple-300 bg-purple-50 p-4 text-left text-xs text-purple-950 hover:bg-purple-100/70"
              >
                <AlertTriangle className="h-5 w-5 shrink-0 text-purple-700" aria-hidden="true" />
                <div>
                  <strong className="text-sm">
                    {pendingHumanReviewCount} cotización(es) en Análisis Humano (Etapa 1/2)
                  </strong>
                  <p>Toca aquí para revisarlas en Cotizaciones Pendientes y aprobar Etapa 2.</p>
                </div>
              </button>
            )}
            {pendingPaymentCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('quotes')}
                className="flex w-full items-center gap-3 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 text-left text-xs text-amber-950 hover:bg-amber-100/70"
              >
                <Clock className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                <div>
                  <strong className="text-sm">
                    {pendingPaymentCount} comprobante(s) del 50 % esperando validación
                  </strong>
                  <p>Toca aquí para ver la foto de la transferencia y activar el proyecto.</p>
                </div>
              </button>
            )}
          </div>
        )}

        {feedbackMsg && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start justify-between gap-3 rounded-xl border border-[#28765A] bg-[#E8F2ED] p-4 text-sm font-bold text-[#1E634B]"
          >
            <span>{feedbackMsg}</span>
            <button
              type="button"
              onClick={() => setFeedbackMsg('')}
              aria-label="Cerrar aviso"
              className="shrink-0 rounded-lg p-1 text-[#1E634B] hover:bg-[#28765A]/15"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-[#E93416] bg-[#FFF5F2] p-4 text-sm font-bold text-[#C82A10]"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg('')}
              aria-label="Cerrar alerta"
              className="shrink-0 rounded-lg p-1 text-[#C82A10] hover:bg-[#E93416]/15"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {projects.some((p) => p.id.startsWith('proj-demo-')) && (
          <div className="flex flex-col gap-3 rounded-2xl border border-[#E93416]/35 bg-[#FFF5F2] px-4 py-3.5 text-xs sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <span className="font-bold text-[#A23A1F]">
              Tienes proyectos de ejemplo cargados (Camila Mendoza / Roberto Salvatierra). Puedes
              eliminarlos para dejar tu panel y Reloj de Meta 100 % limpios con tus clientes reales.
            </span>
            <button
              type="button"
              onClick={handleDeleteAllDemoProjects}
              className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#E93416] px-4 py-2 text-xs font-bold text-white hover:bg-[#c82a10] sm:w-auto"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Eliminar proyectos de ejemplo
            </button>
          </div>
        )}

        {/* FORMULARIO GLOBAL RÁPIDO PARA REGISTRAR COTIZACIÓN (disponible desde cualquier pestaña) */}
        {showQuickQuoteForm && (
          <form
            onSubmit={handleCreateQuickQuote}
            className="rounded-2xl border-2 border-[#07517A] bg-[#F0F6FA] p-4 sm:p-5 space-y-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-editorial text-lg font-bold text-[#07517A]">
                  Registrar Cotización Pendiente
                </h3>
                <p className="text-xs text-[#526C7A]">
                  Quedará en <strong>Cotizaciones Pendientes</strong> hasta que confirmes el ingreso
                  del 50 % para convertirla en Proyecto Activo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowQuickQuoteForm(false)}
                className="min-h-[36px] rounded-lg px-2.5 text-xs font-bold text-[#E93416] hover:bg-white"
              >
                Cerrar
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <input
                type="text"
                required
                value={quickClientName}
                onChange={(e) => setQuickClientName(e.target.value)}
                placeholder="Nombre del cliente *"
                className="min-h-[44px] rounded-lg border border-[#767676] bg-white px-3 py-2 text-sm font-bold"
              />
              <input
                type="text"
                required
                value={quickBookTitle}
                onChange={(e) => setQuickBookTitle(e.target.value)}
                placeholder="Título del libro *"
                className="min-h-[44px] rounded-lg border border-[#767676] bg-white px-3 py-2 text-sm font-bold"
              />
              <input
                type="email"
                value={quickClientEmail}
                onChange={(e) => setQuickClientEmail(e.target.value)}
                placeholder="Email del cliente (para /mi-proyecto)"
                className="min-h-[44px] rounded-lg border border-[#767676] bg-white px-3 py-2 text-sm"
              />
              <input
                type="tel"
                value={quickClientPhone}
                onChange={(e) => setQuickClientPhone(e.target.value)}
                placeholder="Teléfono / WhatsApp (ej. 1809...)"
                className="min-h-[44px] rounded-lg border border-[#767676] bg-white px-3 py-2 text-sm"
              />
              <div className="flex gap-2">
                <select
                  value={quickCurrency}
                  onChange={(e) => setQuickCurrency(e.target.value as CurrencyCode)}
                  className="min-h-[44px] rounded-lg border border-[#767676] bg-white px-2.5 py-2 text-sm font-bold text-[#07517A]"
                >
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={quickTotalCost}
                  onChange={(e) => setQuickTotalCost(e.target.value)}
                  placeholder={`Total (${quickCurrency})`}
                  className="min-h-[44px] flex-1 rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  value={quickPages}
                  onChange={(e) => setQuickPages(Math.max(1, Number(e.target.value)))}
                  placeholder="Págs"
                  className="min-h-[44px] w-24 rounded-lg border border-[#767676] bg-white px-2.5 py-2 text-sm font-bold"
                />
                <button
                  type="submit"
                  className="min-h-[44px] flex-1 rounded-xl bg-[#07517A] px-4 py-2 text-sm font-bold text-white hover:bg-[#07517A]/90"
                >
                  Guardar
                </button>
              </div>
            </div>
          </form>
        )}

        {/* RELOJ DE META FINANCIERA Y PRECIO/HORA INTERNO (EXCLUSIVO ADMIN · OCULTO EN WEB PÚBLICA) */}
        {showMeta && (
          <AdminGoalClockGauge
            projects={projects}
            pricing={pricing}
            goalSettings={goalSettings}
            onSaveGoalSettings={async (next) => {
              await saveAdminPrivateGoalSettings(next);
              setGoalSettings(next);
            }}
          />
        )}

        {/* PANEL DEDICADO DE COTIZACIONES PENDIENTES (ANTES DEL INGRESO DEL 50 %) */}
        {showQuotes && (
          <AdminPendingQuotesPanel
            pendingQuotes={pendingQuotes}
            pricing={pricing}
            displayCurrency={goalSettings.goalCurrency || pricing.default_currency || 'DOP'}
            onSelectQuoteForDetail={(id) => handleSelectProjectById(id, true)}
            onApprovePaymentAndActivate={handleApprovePaymentAndActivateQuote}
            onDownloadQuotePdf={handleDownloadQuotePdfForProject}
            onDeleteQuote={handleDeleteProjectDirect}
            onOpenNewQuoteForm={() => setShowQuickQuoteForm(true)}
          />
        )}

        {/* GENERADOR EXCLUSIVO ADMIN DE CÓDIGOS ALFANUMÉRICOS DE DESCUENTO */}
        {(showQuotes || showTariffs) && (
          <AdminDiscountCodesPanel
            defaultCurrency={pricing.default_currency || tarifarioCurrency || 'DOP'}
          />
        )}

        {/* ==============================================================
            SECCIÓN PRINCIPAL: PROYECTOS ACTIVOS Y GESTIÓN POR ETAPAS (1 A 11)
           ============================================================== */}
        {showProjects && !selectedProject && (
          <section className="rounded-2xl border border-[#DCE4E4] bg-white p-6 text-center shadow-xs sm:p-8 space-y-4">
            <h2 className="font-editorial text-2xl font-bold text-[#07517A]">
              Sin proyectos activos en producción todavía
            </h2>
            <p className="mx-auto max-w-lg text-sm text-[#526C7A]">
              Cuando confirmes el ingreso del <strong>50 %</strong> en una cotización pendiente, el
              proyecto aparecerá aquí automáticamente listo para trabajar las Etapas 4 a 11.
            </p>
            <div className="flex flex-col justify-center gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => setShowQuickQuoteForm(true)}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#07517A] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#07517A]/90"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                + Registrar Nueva Cotización
              </button>
              <Link
                href="/#cotizador"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#07517A] bg-white px-5 py-2.5 text-sm font-bold text-[#07517A]"
              >
                Ir al Cotizador Público →
              </Link>
            </div>
          </section>
        )}

        {showProjects && selectedProject && (
          <section className="rounded-2xl border border-[#DCE4E4] bg-white p-4 shadow-xs sm:p-6 lg:p-8 space-y-6">
            {/* Selector de proyecto + Resumen y botón Bitácora PDF */}
            <div className="flex flex-col gap-4 border-b border-[#DCE4E4] pb-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest text-[#E93416]">
                  <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {selectedProject.paymentValidated || selectedProject.projectStatus === 'active' || selectedProject.projectStatus === 'completed'
                    ? 'PROYECTO ACTIVO · CONTROL SECUENCIAL (ETAPAS 1 A 11)'
                    : 'DETALLE DE COTIZACIÓN PENDIENTE (SIN 50 % CONFIRMADO)'}
                </span>
                <h1 className="font-editorial mt-1 text-2xl font-bold text-[#07517A] sm:text-3xl">
                  {selectedProject.bookTitle}
                </h1>
                <p className="mt-1 text-xs leading-relaxed text-[#526C7A]">
                  Código: <strong>{selectedProject.code}</strong> · Autor:{' '}
                  <strong>{selectedProject.clientName}</strong> ({selectedProject.clientEmail}) ·
                  Canal único:{' '}
                  <strong className="uppercase text-[#07517A]">
                    {selectedProject.correctionChannel}
                  </strong>{' '}
                  · Total:{' '}
                  <strong>
                    {formatMoney(selectedProject.totalCost, selectedProject.currency)}
                  </strong>{' '}
                  (50 %: {formatMoney(selectedProject.deposit50, selectedProject.currency)})
                  {selectedProject.includeEbookFluidLayout && (
                    <span className="ml-2 inline-flex rounded-full bg-[#F0F6FA] px-2 py-0.5 font-bold text-[#07517A]">
                      + eBook Fluido (EPUB/Kindle)
                    </span>
                  )}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
                <label htmlFor="selectProject" className="sr-only">
                  Seleccionar proyecto o cotización
                </label>
                <select
                  id="selectProject"
                  value={selectedProject.id}
                  onChange={(e) => handleSelectProjectById(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#07517A] bg-[#F7F4EE] px-3.5 py-2.5 text-xs font-bold text-[#07517A] sm:w-auto sm:max-w-[320px]"
                >
                  {activeProjects.length > 0 && (
                    <optgroup label={`Proyectos Activos / Finalizados (${activeProjects.length})`}>
                      {activeProjects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} [{p.currency}] — {p.bookTitle}{' '}
                          {p.projectStatus === 'completed'
                            ? '[✓ FINALIZADO]'
                            : `[⚙ ETAPA ${p.currentStage}]`}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {pendingQuotes.length > 0 && (
                    <optgroup label={`Cotizaciones Pendientes (${pendingQuotes.length})`}>
                      {pendingQuotes.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} [{p.currency}] — {p.bookTitle}{' '}
                          {p.projectStatus === 'pending_human_review'
                            ? '[⚠ DISCREPANCIA]'
                            : p.projectStatus === 'pending_payment_validation'
                            ? '[💳 VALIDAR 50%]'
                            : '[📄 PENDIENTE 50%]'}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>

                <button
                  type="button"
                  onClick={() => setShowQuickQuoteForm((v) => !v)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#28765A] bg-[#E8F2ED] px-3 py-2 text-xs font-bold text-[#1E634B] hover:bg-[#28765A] hover:text-white"
                >
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  + Registrar Cotización
                </button>

                {/* Estado global del proyecto (permite distinguir cotización emitida / en producción / finalizado) */}
                <label htmlFor="projectOverallStatusSelect" className="sr-only">
                  Estado global del proyecto
                </label>
                <select
                  id="projectOverallStatusSelect"
                  value={selectedProject.projectStatus}
                  onChange={(e) =>
                    updateSelectedProject((p) => ({
                      ...p,
                      projectStatus: e.target.value as ProjectOverallStatus,
                    }))
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[#DCE4E4] bg-white px-3 py-2.5 text-xs font-bold text-[#07517A] sm:w-auto"
                >
                  <option value="quoted">Estado: Cotización emitida</option>
                  <option value="pending_human_review">Estado: Análisis humano</option>
                  <option value="pending_payment_validation">Estado: Pendiente validar 50 %</option>
                  <option value="active">Estado: En producción activa</option>
                  <option value="completed">Estado: Finalizado</option>
                </select>

                {/* Selector de moneda del proyecto */}
                <label htmlFor="projectCurrencySelect" className="sr-only">
                  Moneda del proyecto
                </label>
                <select
                  id="projectCurrencySelect"
                  value={selectedProject.currency}
                  onChange={(e) => handleChangeProjectCurrency(e.target.value as CurrencyCode)}
                  className="min-h-[44px] w-full rounded-xl border border-[#E93416] bg-[#FFF5F2] px-3 py-2.5 text-xs font-bold text-[#E93416] sm:w-auto"
                >
                  {SUPPORTED_CURRENCIES.map((cur) => (
                    <option key={cur.code} value={cur.code}>
                      Moneda: {cur.code} ({cur.symbol})
                    </option>
                  ))}
                </select>

                <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadQuotePdf}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#07517A] bg-white px-3.5 py-2 text-xs font-bold text-[#07517A] hover:bg-[#07517A] hover:text-white"
                  >
                    <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                    PDF ({selectedProject.currency})
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadFinalLogbookPdf}
                    disabled={isGeneratingLogbook}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#07517A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#07517A]/90 disabled:opacity-50"
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {isGeneratingLogbook
                      ? 'Generando...'
                      : stage11Approved
                      ? 'Bitácora Final'
                      : 'Bitácora PDF'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleDeleteSelectedProject}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#E93416] bg-white px-3 py-2 text-xs font-bold text-[#C82A10] hover:bg-[#E93416] hover:text-white"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Eliminar
                </button>
              </div>
            </div>

            {/* SEGUIMIENTO DE HORAS DE TRABAJO (CUENTA REGRESIVA + PARADA Y NOTIFICACIÓN CADA 1 HORA) */}
            <AdminWorkHoursTracker
              project={selectedProject}
              onUpdateBudgetedHours={handleUpdateBudgetedHours}
              onRecordWorkSession={handleRecordWorkSession}
            />

            {/* ACUERDOS DE PAGO (> 2 CUOTAS CON +5 % EN CADA CUOTA) Y CANDADO DE SALDO COMPLETO */}
            <AdminPaymentPlanPanel
              project={selectedProject}
              onSavePaymentPlan={handleSavePaymentPlan}
              onToggleInstallmentPaid={handleToggleInstallmentPaid}
              onUpdateInstallmentDueDate={handleUpdateInstallmentDueDate}
              onToggleStandardBalancePaid={handleToggleStandardBalancePaid}
            />

            {/* FECHA ESTIMADA DE ENTREGA (EDITABLE) + DESCUENTO / REBAJA */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DCE4E4] bg-[#FBFCFD] px-4 py-3 text-xs">
              <span className="font-bold text-[#07517A]">
                Fecha estimada de entrega visible en /mi-proyecto (calculada con feriados de Santo
                Domingo):
              </span>
              <input
                type="date"
                aria-label="Fecha estimada de entrega"
                value={selectedProject.estimatedDeliveryDate || ''}
                onChange={(e) =>
                  updateSelectedProject((p) => ({
                    ...p,
                    estimatedDeliveryDate: e.target.value,
                  }))
                }
                className="rounded-lg border border-[#767676] bg-white px-3 py-1.5 font-mono text-xs font-bold text-[#07517A]"
              />
            </div>

            {/* DESCUENTO / REBAJA ESPECIAL DEL PROYECTO (% O DINERO) */}
            <form
              onSubmit={handleApplyProjectDiscount}
              className="flex flex-wrap items-end gap-3 rounded-2xl border border-[#28765A]/30 bg-[#F4FAF7] p-4"
            >
              <div>
                <label
                  htmlFor="adminDiscountType"
                  className="block text-[11px] font-bold uppercase text-[#1E634B]"
                >
                  Descuento / Rebaja en este proyecto:
                </label>
                <select
                  id="adminDiscountType"
                  value={adminDiscountType}
                  onChange={(e) => setAdminDiscountType(e.target.value as DiscountType)}
                  className="mt-1 rounded-lg border border-[#767676] bg-white px-3 py-2 text-xs font-bold text-[#07517A]"
                >
                  <option value="none">Sin descuento</option>
                  <option value="percent">Porcentaje (%)</option>
                  <option value="amount">Monto fijo ({selectedProject.currency})</option>
                </select>
              </div>

              {adminDiscountType !== 'none' && (
                <>
                  <div>
                    <label
                      htmlFor="adminDiscountValue"
                      className="block text-[11px] font-bold text-[#07517A]"
                    >
                      {adminDiscountType === 'percent'
                        ? 'Porcentaje (%)'
                        : `Monto (${selectedProject.currency})`}
                    </label>
                    <input
                      id="adminDiscountValue"
                      type="number"
                      min="0"
                      max={adminDiscountType === 'percent' ? 100 : undefined}
                      step={adminDiscountType === 'percent' ? '1' : '0.01'}
                      value={adminDiscountValue}
                      onChange={(e) => setAdminDiscountValue(e.target.value)}
                      placeholder={adminDiscountType === 'percent' ? '10' : '2500'}
                      className="mt-1 w-28 rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-xs font-bold text-[#1E634B]"
                    />
                  </div>
                  <div className="flex-1 min-w-[180px]">
                    <label
                      htmlFor="adminDiscountReason"
                      className="block text-[11px] font-bold text-[#07517A]"
                    >
                      Motivo de la rebaja (opcional)
                    </label>
                    <input
                      id="adminDiscountReason"
                      type="text"
                      value={adminDiscountReason}
                      onChange={(e) => setAdminDiscountReason(e.target.value)}
                      placeholder="Ej. Descuento autora / pronto pago"
                      className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 text-xs"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                className="min-h-[38px] rounded-xl bg-[#28765A] px-4 py-2 text-xs font-bold text-white hover:bg-[#1e634b]"
              >
                Aplicar Descuento
              </button>

              {selectedProject.discountAmountApplied && selectedProject.discountAmountApplied > 0 ? (
                <span className="rounded-lg bg-white px-3 py-2 text-xs font-bold text-[#1E634B] border border-[#28765A]/30">
                  Rebaja activa: -{' '}
                  {formatMoney(selectedProject.discountAmountApplied, selectedProject.currency)}
                </span>
              ) : null}
            </form>

            {/* ALERTA DESTACADA EN /ADMIN SI HAY DISCREPANCIA EN ETAPA 1/2 (pending_human_review) */}
            {(!selectedProject.specsMatch ||
              selectedProject.projectStatus === 'pending_human_review') &&
              selectedProject.stages.find((s) => s.id === 2)?.status === 'pending_human_review' && (
                <div className="rounded-2xl border-2 border-purple-400 bg-purple-50 p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <UserCheck
                        className="mt-0.5 h-6 w-6 shrink-0 text-purple-700"
                        aria-hidden="true"
                      />
                      <div>
                        <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-purple-700">
                          ALERTA DE DISCREPANCIA · ESTADO: pending_human_review
                        </span>
                        <h2 className="font-editorial text-xl font-bold text-purple-950">
                          El cliente no concordó con la detección automática (Etapa 1 → Etapa 2)
                        </h2>
                        <p className="mt-1 text-xs text-purple-900">
                          Revisa la comparativa, ajusta precios por etapa abajo si aplica y aprueba
                          manualmente el paso a la Etapa 3.
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleApproveStage2HumanReview}
                      className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-purple-700 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-purple-800"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      Aprobar Etapa 2 y Liberar Paso a Etapa 3 →
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
                    <div className="rounded-xl border border-purple-200 bg-white p-4">
                      <p className="font-bold uppercase text-[#07517A]">
                        1. Detectado automáticamente (detected_specs)
                      </p>
                      <ul className="mt-2 space-y-1 text-[#425B69]">
                        <li>• Condición: <strong>{selectedProject.detectedSpecs.entryCondition}</strong></li>
                        <li>• Páginas: <strong>{selectedProject.detectedSpecs.pages}</strong></li>
                        <li>• Imágenes: <strong>{selectedProject.detectedSpecs.images}</strong></li>
                        <li>• Tablas: <strong>{selectedProject.detectedSpecs.tables}</strong></li>
                        <li>• Tamaño: <strong>{selectedProject.detectedSpecs.bookSize}</strong></li>
                      </ul>
                    </div>

                    <div className="rounded-xl border border-purple-300 bg-white p-4">
                      <p className="font-bold uppercase text-purple-800">
                        2. Declarado por el cliente (client_specs)
                      </p>
                      <ul className="mt-2 space-y-1 text-[#193847]">
                        <li>• Condición real: <strong>{selectedProject.clientSpecs.entryCondition}</strong></li>
                        <li>• Páginas reales: <strong>{selectedProject.clientSpecs.pages}</strong></li>
                        <li>
                          • Imágenes: <strong>{selectedProject.clientSpecs.images}</strong> (Editar:{' '}
                          {selectedProject.clientSpecs.wantsImageEditing ? 'Sí' : 'No'} · Agregar
                          nuevas: {selectedProject.clientSpecs.imagesToAdd})
                        </li>
                        <li>• Tablas reales: <strong>{selectedProject.clientSpecs.tables}</strong></li>
                        {selectedProject.clientSpecs.clientNotes && (
                          <li className="pt-1 text-purple-900">
                            • Nota del autor: &ldquo;{selectedProject.clientSpecs.clientNotes}&rdquo;
                          </li>
                        )}
                      </ul>
                    </div>
                  </div>
                </div>
              )}

            {/* BANNER DE BITÁCORA FINAL AUTOMÁTICA AL CONCLUIR ETAPA 11 */}
            {stage11Approved && (
              <div className="rounded-2xl border-2 border-[#28765A] bg-[#E8F2ED] p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <BookCheck className="mt-0.5 h-7 w-7 shrink-0 text-[#1E634B]" aria-hidden="true" />
                  <div>
                    <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#1E634B]">
                      PROYECTO CERRADO EN ETAPA 11 · BITÁCORA FINAL CONSOLIDADA
                    </span>
                    <h2 className="font-editorial text-xl font-bold text-[#07517A]">
                      Expediente Completo (Etapa 1 a Etapa 11) Listo en PDF
                    </h2>
                    <p className="mt-1 text-xs text-[#193847]">
                      Incluye métricas de rondas 3/6/3, canal único ({selectedProject.correctionChannel.toUpperCase()}
                      ), comprobante del 50 %, correcciones geolocalizadas, frase de 20 palabras en
                      MAYÚSCULAS, ISBN ({selectedProject.isbnCode}) y{' '}
                      {selectedProject.auditLogs.length} registros cronológicos en{' '}
                      <code>stage_audit_logs</code>.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadFinalLogbookPdf}
                  disabled={isGeneratingLogbook}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[#28765A] px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#1e634b]"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Descargar Bitácora Final (PDF)
                </button>
              </div>
            )}

            {/* ACORDEÓN DEDICADO POR ETAPA (ETAPAS 1 A 11) CON BLOQUEO SECUENCIAL ESTRICTO */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-editorial text-xl font-bold text-[#07517A]">
                  Navegación Secuencial por Etapa (Etapas 1 a 11)
                </h2>
                <span className="text-xs font-bold text-[#526C7A]">
                  🔒 Regla estricta: ninguna etapa N+1 se abre ni acepta envíos hasta aprobar la Etapa N
                </span>
              </div>

              {EDITORIAL_STAGES_11.map((stageDef) => {
                const stState = selectedProject.stages.find((s) => s.id === stageDef.id)!;
                const meta = STAGE_STATUS_META[stState.status];
                const unlocked = isStageUnlocked(selectedProject, stageDef.id);
                const blocking = getBlockingPreviousStage(selectedProject, stageDef.id);
                const isLocked = !unlocked || stState.status === 'locked';
                const isOpen = expandedStageId === stageDef.id;
                const stageLogs = (selectedProject.auditLogs || []).filter(
                  (l) => l.stageNumber === stageDef.id
                );

                return (
                  <div
                    key={stageDef.id}
                    className={`overflow-hidden rounded-2xl border transition ${
                      isLocked
                        ? 'border-slate-200 bg-slate-50/70'
                        : isOpen
                        ? 'border-[#07517A] bg-white shadow-sm'
                        : 'border-[#DCE4E4] bg-white'
                    }`}
                  >
                    {/* Cabecera clicable del acordeón */}
                    <button
                      type="button"
                      onClick={() => setExpandedStageId(isOpen ? 0 : stageDef.id)}
                      aria-expanded={isOpen}
                      className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                            stState.status === 'approved'
                              ? 'bg-[#28765A] text-white'
                              : isLocked
                              ? 'bg-slate-200 text-slate-500'
                              : 'bg-[#07517A] text-white'
                          }`}
                        >
                          {stState.status === 'approved' ? '✓' : isLocked ? '🔒' : stageDef.id}
                        </span>
                        <div className="min-w-0">
                          <span className="block font-mono text-[10px] font-bold uppercase tracking-wider text-[#E93416]">
                            {stageDef.code} · Rondas {stState.roundsUsed}/{stState.maxRounds} ·{' '}
                            {formatMoney(stState.customPrice, selectedProject.currency)}
                          </span>
                          <span className="block truncate text-sm font-bold text-[#07517A]">
                            {stageDef.title}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <span
                          className={`rounded-full border px-3 py-1 text-[11px] font-bold ${meta.bg} ${meta.text} ${meta.border}`}
                        >
                          {meta.label}
                        </span>
                        <span className="rounded bg-[#F7F4EE] px-2 py-0.5 font-mono text-[10px] font-bold text-[#526C7A]">
                          {stageLogs.length} evento(s)
                        </span>
                        <ChevronDown
                          className={`h-4 w-4 text-[#07517A] transition-transform ${
                            isOpen ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </div>
                    </button>

                    {/* Cuerpo expandido de la Etapa */}
                    {isOpen && (
                      <div className="border-t border-[#EEF2F6] bg-[#FBFCFD] p-5 space-y-5">
                        {/* Tarifa editable de esta etapa */}
                        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#DCE4E4] bg-white p-3.5 text-xs">
                          <span className="font-semibold text-[#425B69]">{stageDef.subtitle}</span>
                          <div className="flex items-center gap-2">
                            <label
                              htmlFor={`price-st-${stageDef.id}`}
                              className="font-bold text-[#07517A]"
                            >
                              Precio Etapa ({selectedProject.currency}):
                            </label>
                            <input
                              id={`price-st-${stageDef.id}`}
                              type="number"
                              min={0}
                              step="5"
                              value={stState.customPrice}
                              onChange={(e) =>
                                handleStagePriceChange(stageDef.id, Number(e.target.value))
                              }
                              className="w-24 rounded-lg border border-[#767676] px-2.5 py-1 text-right font-mono text-xs font-bold text-[#07517A]"
                            />
                          </div>
                        </div>

                        {/* SI ESTÁ BLOQUEADA POR PRE-REQUISITO SECUENCIAL */}
                        {isLocked ? (
                          <div className="rounded-xl border-2 border-slate-300 bg-slate-100/80 p-5 text-center">
                            <Lock className="mx-auto h-6 w-6 text-slate-500" aria-hidden="true" />
                            <p className="mt-2 text-sm font-bold text-[#07517A]">
                              Etapa {String(stageDef.id).padStart(2, '0')} Bloqueada — Prohibido
                              Saltar Etapas
                            </p>
                            <p className="mt-1 text-xs text-[#526C7A]">
                              Esta etapa permanecerá cerrada para envíos y avances hasta que la{' '}
                              <strong>
                                Etapa {String(blocking?.id || stageDef.id - 1).padStart(2, '0')} (
                                {blocking?.title || 'previa'})
                              </strong>{' '}
                              tenga estado <code>approved</code> con aprobación válida.
                            </p>
                          </div>
                        ) : (
                          /* ETAPA ACTIVA / APROBADA: FLUJO BIDIRECCIONAL ENVÍO <-> RECEPCIÓN */
                          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                            {/* IZQUIERDA (7 cols): ACCIONES DEL ADMIN Y ENVÍOS AL CLIENTE */}
                            <div className="space-y-4 lg:col-span-7">
                              {/* Acciones específicas de Etapa 2 */}
                              {stageDef.id === 2 && stState.status === 'pending_human_review' && (
                                <div className="rounded-xl border border-purple-300 bg-purple-50 p-4 space-y-3">
                                  <p className="text-xs font-bold text-purple-900">
                                    Revisión humana pendiente por discrepancia en Etapa 1.
                                  </p>
                                  <button
                                    type="button"
                                    onClick={handleApproveStage2HumanReview}
                                    className="inline-flex items-center gap-2 rounded-xl bg-purple-700 px-4 py-2.5 text-xs font-bold text-white"
                                  >
                                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                    Aprobar Etapa 2 y Liberar Etapa 3 →
                                  </button>
                                </div>
                              )}

                              {/* Acciones específicas de Etapa 3 (Validación 50 % + Comprobante) */}
                              {stageDef.id === 3 && (
                                <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-bold uppercase text-amber-900">
                                      Validación de Transferencia Estricta 50 % (
                                      {formatMoney(
                                        selectedProject.deposit50,
                                        selectedProject.currency
                                      )})
                                    </span>
                                    <span
                                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                        selectedProject.paymentValidated
                                          ? 'bg-[#E8F2ED] text-[#1E634B]'
                                          : 'bg-amber-200 text-amber-950'
                                      }`}
                                    >
                                      {selectedProject.paymentValidated
                                        ? '✓ Transferencia Validada'
                                        : 'Pendiente Validación'}
                                    </span>
                                  </div>

                                  {selectedProject.paymentProofUrl ? (
                                    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-white p-3 text-xs">
                                      {selectedProject.paymentProofUrl.startsWith('data:image') ||
                                      selectedProject.paymentProofUrl.endsWith('.jpg') ||
                                      selectedProject.paymentProofUrl.endsWith('.png') ? (
                                        <img
                                          src={withBasePath(selectedProject.paymentProofUrl)}
                                          alt="Comprobante de transferencia 50 %"
                                          className="h-16 w-16 rounded-lg border object-cover"
                                        />
                                      ) : (
                                        <FileText className="h-6 w-6 text-[#07517A]" aria-hidden="true" />
                                      )}
                                      <div className="flex-1">
                                        <p className="font-bold text-[#07517A]">
                                          {selectedProject.paymentProofName || 'Comprobante bancario'}
                                        </p>
                                        <p className="text-[#526C7A]">
                                          Reportado:{' '}
                                          {formatMoney(
                                            selectedProject.paymentAmountReported ??
                                              selectedProject.deposit50,
                                            selectedProject.currency
                                          )}{' '}
                                          (Exacto 50 %:{' '}
                                          {formatMoney(
                                            selectedProject.deposit50,
                                            selectedProject.currency
                                          )})
                                        </p>
                                      </div>
                                    </div>
                                  ) : (
                                    <p className="text-xs text-amber-900">
                                      El cliente aún no ha subido la foto de transferencia bancaria.
                                    </p>
                                  )}

                                  {!selectedProject.paymentValidated && (
                                    <div className="flex flex-wrap items-center gap-2.5">
                                      <button
                                        type="button"
                                        onClick={handleValidateStage3Payment}
                                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#28765A] px-4 py-2 text-xs font-bold text-white hover:bg-[#1e634b]"
                                      >
                                        <FileCheck2 className="h-4 w-4" aria-hidden="true" />
                                        Aprobar Transferencia 50 % →
                                      </button>

                                      <Link
                                        href={`/admin/validar-pago?codigo=${encodeURIComponent(
                                          selectedProject.code
                                        )}`}
                                        className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#07517A] bg-white px-3.5 py-2 text-xs font-bold text-[#07517A] hover:bg-[#07517A] hover:text-white"
                                      >
                                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                        Abrir Pantalla Móvil (Aprobar / Negar)
                                      </Link>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Controles específicos de Etapas 8, 9 y 10 */}
                              {(stageDef.id === 8 || stageDef.id === 9) && (
                                <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[#DCE4E4] bg-white p-3.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleRegisterPhysicalSampleDelivered(stageDef.id)
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#07517A] px-3.5 py-2 text-xs font-bold text-white"
                                  >
                                    <PackageCheck className="h-4 w-4" aria-hidden="true" />
                                    Registrar +1 Muestra Impresa ({selectedProject.printedSamplesDelivered}/
                                    {selectedProject.printedSamplesMax})
                                  </button>

                                  {stageDef.id === 9 && (
                                    <button
                                      type="button"
                                      onClick={handleToggleCoverApproval}
                                      className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold text-white ${
                                        selectedProject.coverApproved
                                          ? 'bg-[#28765A]'
                                          : 'bg-[#E93416]'
                                      }`}
                                    >
                                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                                      {selectedProject.coverApproved
                                        ? '✓ Portada Aprobada (Revocar)'
                                        : 'Aprobar Portada (Liberar Candado Etapa 9)'}
                                    </button>
                                  )}
                                </div>
                              )}

                              {stageDef.id === 10 && (
                                <div className="rounded-xl border border-[#DCE4E4] bg-white p-4 space-y-2.5">
                                  <label
                                    htmlFor="adminIsbnInput"
                                    className="block text-xs font-bold text-[#07517A]"
                                  >
                                    Código Oficial ISBN del Proyecto:
                                  </label>
                                  <input
                                    id="adminIsbnInput"
                                    type="text"
                                    value={selectedProject.isbnCode}
                                    onChange={(e) =>
                                      updateSelectedProject((p) => ({
                                        ...p,
                                        isbnCode: e.target.value,
                                      }))
                                    }
                                    placeholder="978-9917-0-XXXX-X"
                                    className="w-full rounded-lg border border-[#767676] px-3 py-2 font-mono text-xs font-bold"
                                  />
                                  <div className="rounded-lg bg-[#F0F6FA] p-3 text-xs">
                                    <strong className="text-[#07517A]">
                                      Declaración de 20 palabras en MAYÚSCULAS del cliente:
                                    </strong>
                                    <p className="mt-1 font-mono text-[11px] text-[#193847]">
                                      {selectedProject.stage10UppercaseApproval ||
                                        'Pendiente de ser escrita por el cliente en /mi-proyecto.'}
                                    </p>
                                  </div>
                                </div>
                              )}

                              {/* Panel Bidireccional de Envío de Archivo / Nueva Versión (Admin -> Cliente) */}
                              <div className="rounded-xl border border-[#07517A]/25 bg-white p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-bold uppercase tracking-wider text-[#07517A]">
                                    <Send className="mr-1 inline h-3.5 w-3.5 text-[#E93416]" />
                                    {stState.status === 'changes_requested'
                                      ? 'Reenviar Nueva Versión Corregida al Cliente'
                                      : `Enviar Archivo / Enlace al Cliente (${stageDef.code})`}
                                  </span>
                                </div>

                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  <div>
                                    <label
                                      htmlFor={`stage-file-${stageDef.id}`}
                                      className="block text-[11px] font-bold text-[#425B69]"
                                    >
                                      Subir archivo (PDF / DOCX / Imagen):
                                    </label>
                                    <input
                                      id={`stage-file-${stageDef.id}`}
                                      type="file"
                                      onChange={(e) =>
                                        setStageFileInputs((prev) => ({
                                          ...prev,
                                          [stageDef.id]: e.target.files?.[0] || null,
                                        }))
                                      }
                                      className="mt-1 w-full text-xs text-[#526C7A] file:mr-2 file:rounded-lg file:border-0 file:bg-[#07517A] file:px-3 py-1.5 file:text-[11px] file:font-bold file:text-white"
                                    />
                                  </div>

                                  <div>
                                    <label
                                      htmlFor={`stage-url-${stageDef.id}`}
                                      className="block text-[11px] font-bold text-[#425B69]"
                                    >
                                      O pegar enlace directo (Flipbook / PDF):
                                    </label>
                                    <input
                                      id={`stage-url-${stageDef.id}`}
                                      type="text"
                                      value={stageUrlInputs[stageDef.id] || ''}
                                      onChange={(e) =>
                                        setStageUrlInputs((prev) => ({
                                          ...prev,
                                          [stageDef.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="/assets/muestra-libro.pdf o https://..."
                                      className="mt-1 w-full rounded-lg border border-[#767676] px-2.5 py-1.5 text-xs"
                                    />
                                  </div>
                                </div>

                                <div>
                                  <label
                                    htmlFor={`stage-note-${stageDef.id}`}
                                    className="block text-[11px] font-bold text-[#425B69]"
                                  >
                                    Nota para el autor en esta entrega:
                                  </label>
                                  <input
                                    id={`stage-note-${stageDef.id}`}
                                    type="text"
                                    value={stageNoteInputs[stageDef.id] || ''}
                                    onChange={(e) =>
                                      setStageNoteInputs((prev) => ({
                                        ...prev,
                                        [stageDef.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="Ej. Se aplicaron todas las correcciones de las páginas 12 y 45..."
                                    className="mt-1 w-full rounded-lg border border-[#767676] px-2.5 py-1.5 text-xs"
                                  />
                                </div>

                                {(stageDef.id === 10 || stageDef.id === 11) &&
                                  !getProjectFinancialBalance(selectedProject).isFullyPaid && (
                                    <div className="rounded-xl border-2 border-[#E93416] bg-[#FFF5F2] p-3 text-xs font-bold text-[#A23A1F] space-y-1.5">
                                      <p>
                                        🔒 CANDADO DE SALDO COMPLETO: Falta por pagar{' '}
                                        <strong>
                                          {formatMoney(
                                            getProjectFinancialBalance(selectedProject)
                                              .remainingBalance,
                                            selectedProject.currency
                                          )}
                                        </strong>
                                        . El cliente debe saldar el 100 % de la factura antes de
                                        enviar los archivos finales o cerrar la Etapa 11.
                                      </p>
                                      <a
                                        href="#panel-acuerdo-pagos"
                                        className="inline-block text-[#07517A] underline"
                                      >
                                        Ir a Facturación y Cuotas para confirmar pago ↑
                                      </a>
                                    </div>
                                  )}

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                                  <button
                                    type="button"
                                    disabled={
                                      isSendingStage ||
                                      ((stageDef.id === 10 || stageDef.id === 11) &&
                                        !getProjectFinancialBalance(selectedProject).isFullyPaid)
                                    }
                                    onClick={() => handleSendDeliverableToClient(stageDef.id)}
                                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#07517A] px-4 py-2 text-xs font-bold text-white hover:bg-[#07517A]/90 disabled:opacity-50"
                                  >
                                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                                    {stState.status === 'changes_requested'
                                      ? 'Subir y Reenviar Versión Corregida →'
                                      : 'Enviar al Portal del Cliente →'}
                                  </button>

                                  {stState.status !== 'approved' && stageDef.id >= 4 && (
                                    <button
                                      type="button"
                                      onClick={() => handleAdminMarkStageApproved(stageDef.id)}
                                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#28765A] bg-[#E8F2ED] px-3.5 py-2 text-xs font-bold text-[#1E634B] hover:bg-[#28765A] hover:text-white"
                                    >
                                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      {stageDef.id === 11
                                        ? 'Cerrar Proyecto (Etapa 11) ✓'
                                        : 'Marcar Etapa Aprobada ✓'}
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* RECEPCIÓN DESDE EL CLIENTE (Notas geolocalizadas Etapa 4 / Aprobaciones) */}
                              {stageDef.id === 4 &&
                                selectedProject.stage4Corrections.length > 0 && (
                                  <div className="rounded-xl border border-[#E93416]/35 bg-[#FFF5F2] p-4 space-y-2.5">
                                    <p className="text-xs font-bold uppercase tracking-wider text-[#C82A10]">
                                      Correcciones Geolocalizadas Recibidas del Cliente (Etapa 4)
                                    </p>
                                    {selectedProject.stage4Corrections.map((sub) => (
                                      <div
                                        key={sub.id}
                                        className="rounded-lg border border-[#E93416]/20 bg-white p-3 text-xs space-y-1.5"
                                      >
                                        <div className="flex items-center justify-between font-mono text-[10px] font-bold text-[#07517A]">
                                          <span>{sub.roundCode}</span>
                                          <span>
                                            {new Date(sub.createdAt).toLocaleString('es-BO')}
                                          </span>
                                        </div>
                                        <ul className="space-y-1">
                                          {sub.items.map((it) => (
                                            <li
                                              key={it.id}
                                              className="flex items-start gap-2 text-[#193847]"
                                            >
                                              <span className="rounded bg-[#07517A]/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#07517A]">
                                                {it.position} · Pág. {it.pageNumber}
                                              </span>
                                              <span>{it.note}</span>
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    ))}
                                  </div>
                                )}
                            </div>

                            {/* DERECHA (5 cols): HISTORIAL CRONOLÓGICO DE AUDITORÍA DE ESTA ETAPA */}
                            <div className="rounded-xl border border-[#DCE4E4] bg-white p-4 lg:col-span-5">
                              <div className="flex items-center justify-between border-b border-[#EEF2F6] pb-2.5">
                                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#07517A]">
                                  <History className="h-3.5 w-3.5 text-[#E93416]" aria-hidden="true" />
                                  Historial de {stageDef.code} (stage_audit_logs)
                                </span>
                              </div>

                              {stageLogs.length === 0 ? (
                                <p className="mt-3 text-xs text-[#526C7A]">
                                  Aún no hay eventos registrados en esta etapa.
                                </p>
                              ) : (
                                <ul className="mt-3 max-h-72 space-y-2.5 overflow-y-auto pr-1 text-xs">
                                  {stageLogs.map((log) => (
                                    <li
                                      key={log.id}
                                      className="rounded-lg border border-[#EEF2F6] bg-[#F8FAFC] p-3"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span
                                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                            log.actorRole === 'admin'
                                              ? 'bg-[#07517A] text-white'
                                              : log.actorRole === 'client'
                                              ? 'bg-[#E93416] text-white'
                                              : 'bg-slate-200 text-slate-700'
                                          }`}
                                        >
                                          {log.actorRole} · {log.eventType}
                                        </span>
                                        <span className="text-[10px] text-[#526C7A]">
                                          {new Date(log.createdAt).toLocaleString('es-BO')}
                                        </span>
                                      </div>
                                      <p className="mt-1.5 whitespace-pre-line text-[#193847]">
                                        {log.notes}
                                      </p>
                                      {log.evidenceUrl && (
                                        <a
                                          href={withBasePath(log.evidenceUrl)}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-bold text-[#07517A] underline"
                                        >
                                          Ver evidencia adjunta{' '}
                                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                        </a>
                                      )}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Adendas de Costo Extra */}
            <div className="border-t border-[#DCE4E4] pt-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-editorial text-xl font-bold text-[#07517A]">
                    Adendas de Costo Extra (Rondas Extra y Muestras Extra)
                  </h3>
                  <p className="text-xs text-[#526C7A]">
                    Aprueba rondas o muestras adicionales cuando un cliente llegue a 0 chances.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleCreateAdminAddendum}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#07517A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#07517A]/90"
                >
                  <PlusCircle className="h-4 w-4" aria-hidden="true" /> Otorgar +1 Ronda Extra (
                  {formatMoney(
                    convertUsdToCurrency(
                      pricing.extra_round_cost,
                      selectedProject.currency,
                      pricing.exchange_rates
                    ),
                    selectedProject.currency
                  )})
                </button>
              </div>

              {selectedProject.addendums.length === 0 ? (
                <p className="mt-4 rounded-xl bg-[#F7F4EE] p-4 text-xs text-[#526C7A]">
                  Este proyecto aún no tiene adendas de costo extra.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {selectedProject.addendums.map((add) => (
                    <div
                      key={add.id}
                      className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#DCE4E4] bg-[#F7F4EE] p-4"
                    >
                      <div>
                        <span className="text-xs font-bold text-[#07517A]">
                          {add.description} —{' '}
                          <strong>{formatMoney(add.amount, selectedProject.currency)}</strong>
                        </span>
                        <span className="block text-[11px] text-[#526C7A]">
                          Solicitada: {new Date(add.requestedAt).toLocaleString('es-BO')}
                        </span>
                      </div>

                      {add.status === 'pending' ? (
                        <button
                          type="button"
                          onClick={() => handleApproveAddendum(add.id)}
                          className="rounded-xl bg-[#E93416] px-4 py-2 text-xs font-bold text-white"
                        >
                          Aprobar Adenda (+1 Chance) →
                        </button>
                      ) : (
                        <span className="rounded-lg bg-[#E8F2ED] px-3 py-1.5 text-xs font-bold text-[#1E634B]">
                          ✓ Adenda Aprobada
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* SECCIÓN 2: EDITOR DE TARIFARIO GLOBAL MULTIMONEDA Y CANALES OFICIALES */}
        {showTariffs && (
          <details
            open
            className="editorial-disclosure rounded-2xl border border-[#DCE4E4] bg-white p-4 shadow-xs sm:p-6 lg:p-8"
          >
          <summary className="text-lg font-bold text-[#07517A]">
            <span className="inline-flex items-center gap-2">
              <Settings className="h-4 w-4 text-[#E93416]" aria-hidden="true" />
              Editor de Tarifario Global Multimoneda ({tarifarioCurrency}), Tasas y Canales
              Oficiales
            </span>
          </summary>

          <form onSubmit={handleSaveGlobalPricing} className="mt-6 border-t border-[#DCE4E4] pt-5 space-y-6">
            {/* BARRA SUPERIOR MULTIMONEDA PARA VER Y EDITAR EL TARIFARIO EN DOP / USD / EUR / ETC. */}
            <div className="rounded-2xl border-2 border-[#07517A]/25 bg-[#F0F6FA] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="font-mono text-[11px] font-bold uppercase tracking-widest text-[#E93416]">
                    TARIFARIO MULTIMONEDA INTERACTIVO
                  </span>
                  <h3 className="font-editorial text-lg font-bold text-[#07517A]">
                    Elige en qué moneda deseas ver y editar tus tarifas
                  </h3>
                  <p className="text-xs text-[#526C7A]">
                    Cualquier monto que edites en <strong>{tarifarioCurrency}</strong> se sincroniza
                    automáticamente para todas las monedas del cotizador usando la tasa del día.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="defaultCurrencySelect"
                    className="block text-[11px] font-bold uppercase text-[#07517A]"
                  >
                    Moneda predeterminada del cotizador:
                  </label>
                  <select
                    id="defaultCurrencySelect"
                    value={pricing.default_currency}
                    onChange={(e) => {
                      const nextCur = e.target.value as CurrencyCode;
                      setPricing({ ...pricing, default_currency: nextCur });
                      setTarifarioCurrency(nextCur);
                    }}
                    className="mt-1 rounded-lg border border-[#07517A] bg-white px-3 py-1.5 text-xs font-bold text-[#07517A]"
                  >
                    {SUPPORTED_CURRENCIES.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.code} — {cur.name} ({cur.symbol})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Botones rápidos de moneda del Tarifario */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-[#07517A]">Editar tarifario en:</span>
                {SUPPORTED_CURRENCIES.map((cur) => {
                  const active = tarifarioCurrency === cur.code;
                  return (
                    <button
                      key={cur.code}
                      type="button"
                      onClick={() => setTarifarioCurrency(cur.code)}
                      aria-pressed={active}
                      className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                        active
                          ? 'bg-[#E93416] text-white shadow-xs'
                          : 'border border-[#07517A]/25 bg-white text-[#07517A] hover:bg-[#07517A] hover:text-white'
                      }`}
                    >
                      {cur.code} ({cur.symbol})
                    </button>
                  );
                })}
              </div>

              {/* Tasas de cambio configurables */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 pt-1">
                {SUPPORTED_CURRENCIES.filter((c) => c.code !== 'USD').map((cur) => (
                  <div
                    key={cur.code}
                    className={`rounded-xl border p-3 ${
                      cur.code === tarifarioCurrency || cur.code === 'DOP'
                        ? 'border-[#E93416] bg-[#FFF5F2]'
                        : 'border-[#DCE4E4] bg-white'
                    }`}
                  >
                    <label
                      htmlFor={`rate-${cur.code}`}
                      className="block text-[11px] font-bold text-[#07517A]"
                    >
                      1 USD en {cur.code} ({cur.symbol})
                    </label>
                    <input
                      id={`rate-${cur.code}`}
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={pricing.exchange_rates[cur.code] ?? cur.defaultRatePerUsd}
                      onChange={(e) =>
                        setPricing({
                          ...pricing,
                          exchange_rates: {
                            ...pricing.exchange_rates,
                            [cur.code]: Math.max(0.01, Number(e.target.value)),
                          },
                        })
                      }
                      className="mt-1 w-full rounded-lg border border-[#767676] bg-white px-2.5 py-1.5 font-mono text-sm font-bold text-[#07517A]"
                    />
                    <span className="mt-1 block text-[10px] text-[#526C7A]">{cur.name}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* LOS 12 CAMPOS DEL TARIFARIO EDITABLES DIRECTAMENTE EN LA MONEDA SELECCIONADA */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {tarifarioFields.map((field) => {
                const usdVal = pricing[field.key];
                const displayVal = toTarifarioDisplay(usdVal);
                return (
                  <div
                    key={field.key}
                    className="rounded-xl border border-[#DCE4E4] bg-[#FBFCFD] p-3.5"
                  >
                    <label
                      htmlFor={`tariff-${field.key}`}
                      className={`block text-xs font-bold ${
                        field.highlight ? 'text-[#E93416]' : 'text-[#07517A]'
                      }`}
                    >
                      {field.label} ({tarifarioCurrency})
                    </label>
                    <input
                      id={`tariff-${field.key}`}
                      type="number"
                      step={tarifarioCurrency === 'USD' || tarifarioCurrency === 'EUR' ? '0.1' : '1'}
                      min="0"
                      value={displayVal}
                      onChange={(e) =>
                        updatePricingFromTarifarioCurrency(field.key, Number(e.target.value))
                      }
                      className="mt-1.5 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold text-[#07517A]"
                    />
                    <span className="mt-1 block text-[10px] font-semibold text-[#526C7A]">
                      {tarifarioCurrency === 'USD'
                        ? `Equiv. ${formatMoney(
                            convertUsdToCurrency(usdVal, 'DOP', pricing.exchange_rates),
                            'DOP'
                          )}`
                        : `Equiv. ${formatMoney(usdVal, 'USD')}`}
                    </span>
                  </div>
                );
              })}

              {/* Porcentaje del servicio adicional eBook fluido sobre la diagramación (por defecto 55 %) */}
              <div className="rounded-xl border-2 border-[#07517A]/35 bg-[#F0F6FA] p-3.5 sm:col-span-2">
                <label
                  htmlFor="ebookFluidPercentInput"
                  className="block text-xs font-bold text-[#07517A]"
                >
                  Maquetación · Servicio adicional eBook Fluido (% de la diagramación)
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    id="ebookFluidPercentInput"
                    type="number"
                    min="0"
                    max="200"
                    step="1"
                    value={pricing.ebook_fluid_percent ?? 55}
                    onChange={(e) =>
                      setPricing({
                        ...pricing,
                        ebook_fluid_percent: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-28 rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold text-[#07517A]"
                  />
                  <span className="text-sm font-bold text-[#E93416]">%</span>
                  <span className="text-[11px] font-semibold text-[#526C7A]">
                    Ej. 55 % → en un libro de 100 págs suma{' '}
                    {formatMoney(
                      convertUsdToCurrency(
                        100 * pricing.base_rate_per_page * ((pricing.ebook_fluid_percent ?? 55) / 100),
                        tarifarioCurrency,
                        pricing.exchange_rates
                      ),
                      tarifarioCurrency
                    )}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-[#DCE4E4] bg-[#FBFCFD] p-3.5">
                <label htmlFor="dailyAvailableHours" className="block text-xs font-bold text-[#07517A]">
                  Horas disponibles Lun–Vie (Santo Domingo)
                </label>
                <input
                  id="dailyAvailableHours"
                  type="number"
                  min="1"
                  max="16"
                  step="0.5"
                  value={pricing.daily_available_hours ?? 8}
                  onChange={(e) =>
                    setPricing({
                      ...pricing,
                      daily_available_hours: Math.max(1, Number(e.target.value)),
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold text-[#07517A]"
                />
              </div>

              <div className="rounded-xl border border-[#DCE4E4] bg-[#FBFCFD] p-3.5">
                <label htmlFor="satAvailableHours" className="block text-xs font-bold text-[#07517A]">
                  Horas disponibles Sábado (0 = libre)
                </label>
                <input
                  id="satAvailableHours"
                  type="number"
                  min="0"
                  max="12"
                  step="0.5"
                  value={pricing.saturday_available_hours ?? 0}
                  onChange={(e) =>
                    setPricing({
                      ...pricing,
                      saturday_available_hours: Math.max(0, Number(e.target.value)),
                    })
                  }
                  className="mt-1.5 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold text-[#07517A]"
                />
              </div>

              <div className="rounded-xl border-2 border-[#E93416]/30 bg-[#FFFBF9] p-3.5 sm:col-span-2 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E93416]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    WhatsApp Oficial gmDEI (Protegido con contraseña)
                  </label>
                  <a
                    href={buildWhatsAppSendUrl(
                      pricing.whatsapp_official,
                      'Prueba de conexión WhatsApp Administrador gmDEI Editorial ✓'
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[11px] font-bold text-[#1E634B] underline hover:text-[#07517A]"
                  >
                    Probar WhatsApp →
                  </a>
                </div>

                {!waUnlocked ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DCE4E4] bg-white px-3 py-2.5">
                      <div>
                        <span className="block font-mono text-sm font-extrabold text-[#07517A]">
                          +{normalizeWhatsAppPhone(pricing.whatsapp_official) || pricing.whatsapp_official}
                        </span>
                        <span className="block text-[10px] text-[#526C7A]">
                          Bloqueado contra cambios accidentales · Predeterminado: +18296628912
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setWaUnlockOpen((v) => !v);
                          setWaSecurityError('');
                        }}
                        className="min-h-[38px] rounded-lg border border-[#07517A] bg-[#F0F6FA] px-3 py-1.5 text-xs font-bold text-[#07517A] hover:bg-[#07517A] hover:text-white"
                      >
                        {waUnlockOpen ? 'Cancelar' : '🔒 Cambiar número'}
                      </button>
                    </div>

                    {waUnlockOpen && (
                      <div className="rounded-lg border border-[#07517A]/30 bg-white p-3 space-y-2">
                        <label
                          htmlFor="waUnlockPasswordInput"
                          className="block text-[11px] font-bold text-[#07517A]"
                        >
                          Ingresa la contraseña de seguridad para editar el WhatsApp:
                        </label>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            id="waUnlockPasswordInput"
                            type="password"
                            value={waSecurityPwdInput}
                            onChange={(e) => {
                              setWaSecurityPwdInput(e.target.value);
                              if (waSecurityError) setWaSecurityError('');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleUnlockWhatsAppEdit();
                              }
                            }}
                            placeholder="Contraseña de seguridad"
                            className="min-h-[40px] flex-1 rounded-lg border border-[#767676] px-3 py-1.5 text-xs font-bold"
                          />
                          <button
                            type="button"
                            onClick={handleUnlockWhatsAppEdit}
                            className="min-h-[40px] rounded-lg bg-[#E93416] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#c82a10]"
                          >
                            Desbloquear
                          </button>
                        </div>
                        <p className="text-[10px] text-[#526C7A]">
                          Clave inicial por defecto: <code>gmdei2026</code> (puedes cambiarla al
                          desbloquear).
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg border-2 border-[#28765A] bg-white p-3 space-y-2.5">
                    <span className="block text-[11px] font-bold text-[#1E634B]">
                      ✓ Desbloqueado · Escribe el nuevo número con código de país (ej. 18296628912)
                    </span>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        id="officialWhatsapp"
                        type="text"
                        value={waDraftNumber}
                        onChange={(e) => setWaDraftNumber(e.target.value)}
                        placeholder="Ej. 18296628912"
                        className="min-h-[42px] flex-1 rounded-lg border border-[#767676] bg-white px-3 py-2 font-mono text-sm font-bold text-[#07517A]"
                      />
                      <button
                        type="button"
                        onClick={handleSaveProtectedWhatsApp}
                        className="min-h-[42px] rounded-lg bg-[#1E634B] px-4 py-2 text-xs font-bold text-white hover:bg-[#174f3b]"
                      >
                        Guardar y bloquear
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setWaUnlocked(false);
                          setWaShowChangePwd(false);
                          setWaSecurityError('');
                        }}
                        className="min-h-[42px] rounded-lg border border-[#DCE4E4] px-3 py-2 text-xs font-bold text-[#526C7A]"
                      >
                        Cancelar
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-semibold text-[#526C7A]">
                        Se guardará como:{' '}
                        <strong className="font-mono text-[#07517A]">
                          +{normalizeWhatsAppPhone(waDraftNumber) || '—'}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setWaShowChangePwd((v) => !v)}
                        className="font-bold text-[#07517A] underline"
                      >
                        {waShowChangePwd ? 'Ocultar cambio de clave' : 'Cambiar contraseña de seguridad'}
                      </button>
                    </div>

                    {waShowChangePwd && (
                      <div className="grid grid-cols-1 gap-2 rounded-lg border border-[#DCE4E4] bg-[#F8FAFC] p-2.5 sm:grid-cols-3">
                        <input
                          type="password"
                          value={waCurrentPwdForChange}
                          onChange={(e) => setWaCurrentPwdForChange(e.target.value)}
                          placeholder="Clave actual"
                          className="min-h-[38px] rounded-lg border border-[#767676] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="password"
                          value={waNewPwdForChange}
                          onChange={(e) => setWaNewPwdForChange(e.target.value)}
                          placeholder="Nueva clave (mín. 4)"
                          className="min-h-[38px] rounded-lg border border-[#767676] bg-white px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={handleChangeWhatsAppSecurityPassword}
                          className="min-h-[38px] rounded-lg bg-[#07517A] px-3 py-1.5 text-xs font-bold text-white"
                        >
                          Actualizar clave
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {waSecurityError && (
                  <p role="alert" className="text-[11px] font-bold text-[#C82A10]">
                    {waSecurityError}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-[#DCE4E4] bg-[#FBFCFD] p-3.5">
                <label htmlFor="officialEmail" className="block text-xs font-bold text-[#E93416]">
                  Email Oficial gmDEI
                </label>
                <input
                  id="officialEmail"
                  type="email"
                  value={pricing.email_official}
                  onChange={(e) => setPricing({ ...pricing, email_official: e.target.value })}
                  className="mt-1.5 w-full rounded-lg border border-[#767676] bg-white px-3 py-2 text-sm font-bold"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#07517A] px-6 py-3 text-sm font-bold text-white hover:bg-[#07517A]/90 sm:w-auto"
              >
                <Save className="h-4 w-4" aria-hidden="true" /> Guardar Tarifario Global (
                {tarifarioCurrency}) y Tasas
              </button>
            </div>
          </form>
        </details>
        )}

        {/* CALENDARIO DE DISPONIBILIDAD SANTO DOMINGO (RD) PARA EL ADMINISTRADOR */}
        {showCalendar &&
          (() => {
            const adminSchedule = getCalendarScheduleContext(
              pricing.daily_available_hours ?? 8,
              pricing.saturday_available_hours ?? 0
            );
            return (
              <AvailabilityCalendarDR
                activeProjectsWindows={adminSchedule.windows}
                workedByDate={adminSchedule.workedByDate}
                compensatedByDate={adminSchedule.compensatedByDate}
                nonWorkingWorkedDates={adminSchedule.nonWorkingWorkedDates}
                scheduledHoursByDate={adminSchedule.scheduledHoursByDate}
                dailyCapacityHours={pricing.daily_available_hours ?? 8}
                saturdayHours={pricing.saturday_available_hours ?? 0}
                estimatedDeliveryDateKey={
                  (selectedProject && adminSchedule.byProjectId[selectedProject.id]?.endKey) ||
                  selectedProject?.estimatedDeliveryDate
                }
                estimatedWorkingDays={
                  selectedProject
                    ? adminSchedule.byProjectId[selectedProject.id]?.workingDaysRemaining
                    : undefined
                }
                budgetedHours={selectedProject?.budgetedHours}
                showBudgetedHours={true}
              />
            );
          })()}
      </main>

      {/* BARRA DE NAVEGACIÓN INFERIOR FIJA ESTILO APP NATIVA (iPhone / Android) */}
      <nav
        aria-label="Navegación móvil de la App gmDEI Admin"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-[#DCE4E4] bg-white/95 backdrop-blur-md shadow-[0_-4px_20px_rgba(7,81,122,0.10)] lg:hidden"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid grid-cols-5">
          {(
            [
              {
                id: 'quotes',
                label: 'Cotiz.',
                icon: ReceiptText,
                badge: pendingQuotes.length,
              },
              {
                id: 'projects',
                label: 'Proyectos',
                icon: FolderKanban,
                badge: activeProjects.length,
              },
              { id: 'meta', label: 'Meta', icon: Gauge },
              { id: 'calendar', label: 'Agenda', icon: CalendarDays },
              { id: 'tariffs', label: 'Tarifas', icon: Settings },
            ] as Array<{
              id: AdminTab;
              label: string;
              icon: React.ComponentType<{ className?: string }>;
              badge?: number;
            }>
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[60px] flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-bold transition ${
                  active ? 'text-[#E93416]' : 'text-[#526C7A]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 h-1 w-10 rounded-b-full bg-[#E93416]"
                  />
                )}
                <div className="relative">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                  {typeof item.badge === 'number' && item.badge > 0 && (
                    <span
                      className={`absolute -right-2.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 font-mono text-[9px] font-extrabold text-white ${
                        item.id === 'quotes' ? 'bg-[#E93416]' : 'bg-[#07517A]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* MODAL DE INSTRUCCIONES PARA INSTALAR LA APP EN IPHONE (SAFARI) Y ANDROID (CHROME) */}
      {showInstallHelpModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="installAppModalTitle"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-3 sm:items-center sm:p-6"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#DCE4E4] bg-white p-5 shadow-xl sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFF5F2] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[#E93416]">
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                  App Web Instalable (PWA)
                </span>
                <h2
                  id="installAppModalTitle"
                  className="font-editorial mt-1.5 text-2xl font-bold text-[#07517A]"
                >
                  Instalar gmDEI Admin en tu celular
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowInstallHelpModal(false)}
                aria-label="Cerrar instrucciones"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-[#F7F4EE] p-2 text-[#193847]"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <p className="text-xs leading-relaxed text-[#526C7A]">
              Al instalarla quedará con el ícono de <strong>gmDEI</strong> en tu pantalla de inicio
              y abrirá a pantalla completa igual que una app nativa, sin barras del navegador.
            </p>

            <div className="space-y-3">
              <div
                className={`rounded-xl border p-3.5 text-xs ${
                  isIosDevice
                    ? 'border-[#E93416] bg-[#FFF5F2]'
                    : 'border-[#DCE4E4] bg-[#FBFCFD]'
                }`}
              >
                <strong className="block text-sm text-[#07517A]">
                  En iPhone / iPad (Safari):
                </strong>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[#193847]">
                  <li>
                    Abre este enlace en <strong>Safari</strong>.
                  </li>
                  <li>
                    Toca el botón <strong>Compartir</strong> (cuadrado con flecha hacia arriba ↑ en
                    la barra inferior).
                  </li>
                  <li>
                    Baja y toca <strong>“Agregar a inicio”</strong> (Add to Home Screen) y luego{' '}
                    <strong>Agregar</strong>.
                  </li>
                </ol>
              </div>

              <div
                className={`rounded-xl border p-3.5 text-xs ${
                  !isIosDevice
                    ? 'border-[#07517A] bg-[#F0F6FA]'
                    : 'border-[#DCE4E4] bg-[#FBFCFD]'
                }`}
              >
                <strong className="block text-sm text-[#07517A]">En Android (Chrome):</strong>
                <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[#193847]">
                  <li>
                    Abre este enlace en <strong>Google Chrome</strong>.
                  </li>
                  <li>
                    Toca el menú <strong>⋮</strong> (arriba a la derecha).
                  </li>
                  <li>
                    Selecciona <strong>“Instalar aplicación”</strong> o{' '}
                    <strong>“Agregar a pantalla principal”</strong>.
                  </li>
                </ol>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowInstallHelpModal(false)}
              className="min-h-[48px] w-full rounded-xl bg-[#07517A] py-3 text-sm font-bold text-white hover:bg-[#07517A]/90"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
