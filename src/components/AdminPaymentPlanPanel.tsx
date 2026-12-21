'use client';

import React, { useEffect, useState } from 'react';
import {
  EditorialProject,
  PaymentPlan,
  buildPaymentPlanWithSurcharge,
  formatMoney,
  getProjectFinancialBalance,
} from '@/lib/editorial-data';
import {
  CheckCircle2,
  CreditCard,
  Lock,
  Percent,
  RotateCcw,
  ShieldCheck,
  Unlock,
} from 'lucide-react';

interface AdminPaymentPlanPanelProps {
  project: EditorialProject;
  onSavePaymentPlan: (nextPlan: PaymentPlan | null, newTotalCost: number, newDeposit50: number) => Promise<void>;
  onToggleInstallmentPaid: (installmentNumber: number) => Promise<void>;
  onUpdateInstallmentDueDate: (installmentNumber: number, dueDate: string) => Promise<void>;
  onToggleStandardBalancePaid: () => Promise<void>;
}

const QUICK_QUOTA_COUNTS = [3, 4, 5, 6, 8, 10, 12];

export default function AdminPaymentPlanPanel({
  project,
  onSavePaymentPlan,
  onToggleInstallmentPaid,
  onUpdateInstallmentDueDate,
  onToggleStandardBalancePaid,
}: AdminPaymentPlanPanelProps) {
  const existingPlan = project.paymentPlan?.enabled ? project.paymentPlan : null;
  const [installmentCount, setInstallmentCount] = useState<number>(
    existingPlan?.installmentCount || 3
  );
  const [showAgreementBuilder, setShowAgreementBuilder] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    setInstallmentCount(project.paymentPlan?.enabled ? project.paymentPlan.installmentCount : 3);
    setShowAgreementBuilder(false);
  }, [project.id, project.paymentPlan?.enabled, project.paymentPlan?.installmentCount]);

  const balance = getProjectFinancialBalance(project);
  const paidPct =
    balance.invoiceTotal > 0
      ? Math.min(100, Math.round((balance.paidAmount / balance.invoiceTotal) * 100))
      : 0;

  // Base original antes del recargo del 5 % (si ya tiene un plan activo, usar originalBaseTotal para no duplicar el +5 %)
  const baseTotalBeforeInstallmentSurcharge = existingPlan
    ? existingPlan.originalBaseTotal
    : project.totalCost;

  const previewPlan = buildPaymentPlanWithSurcharge({
    originalBaseTotal: baseTotalBeforeInstallmentSurcharge,
    installmentCount,
    surchargePercentPerQuota: 5,
    existingInstallments: existingPlan?.installments,
  });

  const handleApplyAgreement = async () => {
    setIsSaving(true);
    try {
      const nextPlan = buildPaymentPlanWithSurcharge({
        originalBaseTotal: baseTotalBeforeInstallmentSurcharge,
        installmentCount,
        surchargePercentPerQuota: 5,
        existingInstallments: existingPlan?.installments,
      });
      const firstQuotaAmount = nextPlan.installments[0]?.totalAmount || Number((nextPlan.totalWithSurcharge * 0.5).toFixed(2));
      await onSavePaymentPlan(nextPlan, nextPlan.totalWithSurcharge, firstQuotaAmount);
      setShowAgreementBuilder(false);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRevertToStandard = async () => {
    if (!existingPlan) return;
    const confirmed = window.confirm(
      `¿Volver al plan estándar de 2 pagos (50 % / 50 %) restaurando el total original sin recargo (${formatMoney(
        existingPlan.originalBaseTotal,
        project.currency
      )})?`
    );
    if (!confirmed) return;
    setIsSaving(true);
    try {
      const origTotal = existingPlan.originalBaseTotal;
      const origDeposit50 = Number((origTotal * 0.5).toFixed(2));
      await onSavePaymentPlan(null, origTotal, origDeposit50);
      setShowAgreementBuilder(false);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      id="panel-acuerdo-pagos"
      className="rounded-2xl border-2 border-[#07517A]/25 bg-[#F8FAFC] p-4 sm:p-5 space-y-4"
    >
      {/* Cabecera y estado de saldo completo */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-extrabold uppercase tracking-widest text-[#07517A]">
            <CreditCard className="h-3.5 w-3.5 text-[#E93416]" aria-hidden="true" />
            FACTURACIÓN, ACUERDOS DE PAGO (+5 % POR CUOTA) Y CANDADO DE FINALES
          </span>
          <h3 className="font-editorial mt-0.5 text-lg font-bold text-[#07517A] sm:text-xl">
            {existingPlan
              ? `Acuerdo Especial en ${existingPlan.installmentCount} Cuotas (+${existingPlan.surchargePercentPerQuota} % por cuota)`
              : 'Plan Estándar (2 Pagos: 50 % Inicial + 50 % Saldo Final)'}
          </h3>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1.5 text-xs font-extrabold sm:self-center ${
            balance.isFullyPaid
              ? 'bg-[#E8F2ED] text-[#1E634B] border border-[#28765A]/40'
              : 'bg-[#FFF5F2] text-[#C82A10] border border-[#E93416]/40'
          }`}
        >
          {balance.isFullyPaid ? (
            <>
              <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
              Factura 100 % Saldada · Finales habilitados
            </>
          ) : (
            <>
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Saldo pendiente · Bloquea envío de finales
            </>
          )}
        </span>
      </div>

      {/* Resumen numérico + barra de progreso de cobro */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="rounded-xl border border-[#DCE4E4] bg-white p-3">
          <span className="block text-[10px] font-bold uppercase text-[#526C7A]">
            Total Factura ({project.currency})
          </span>
          <span className="font-mono text-base font-extrabold text-[#07517A]">
            {formatMoney(balance.invoiceTotal, project.currency)}
          </span>
          {existingPlan && (
            <span className="block text-[10px] font-semibold text-[#526C7A]">
              Base {formatMoney(existingPlan.originalBaseTotal, project.currency)} + 5 % cuotas
            </span>
          )}
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
          <span className="block text-[10px] font-bold uppercase text-emerald-900">
            Pagado en banco ({balance.paidCount}/{balance.totalInstallments})
          </span>
          <span className="font-mono text-base font-extrabold text-emerald-800">
            {formatMoney(balance.paidAmount, project.currency)}
          </span>
        </div>

        <div
          className={`rounded-xl border p-3 ${
            balance.remainingBalance > 0
              ? 'border-[#E93416]/40 bg-[#FFF5F2]'
              : 'border-emerald-200 bg-emerald-50/70'
          }`}
        >
          <span className="block text-[10px] font-bold uppercase text-[#C82A10]">
            Faltante para liberar finales
          </span>
          <span className="font-mono text-base font-extrabold text-[#E93416]">
            {formatMoney(balance.remainingBalance, project.currency)}
          </span>
        </div>
      </div>

      <div className="space-y-1">
        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#16A34A] to-[#07517A] transition-all duration-500"
            style={{ width: `${paidPct}%` }}
          />
        </div>
        <div className="flex justify-between text-[11px] font-semibold text-[#526C7A]">
          <span>Progreso de pago: {paidPct} %</span>
          <span>
            {balance.isFullyPaid
              ? '✓ Saldo completo: ya puedes enviar archivos finales en Etapas 10 y 11.'
              : 'No se pueden enviar los archivos finales hasta completar el 100 % de la factura.'}
          </span>
        </div>
      </div>

      {/* Botonera para configurar acuerdo de >2 cuotas (+5 %) o confirmar saldo estándar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setShowAgreementBuilder((v) => !v)}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#07517A] px-4 py-2 text-xs font-bold text-white hover:bg-[#07517A]/90"
        >
          <Percent className="h-3.5 w-3.5" aria-hidden="true" />
          {existingPlan
            ? showAgreementBuilder
              ? 'Cerrar editor de cuotas'
              : 'Modificar número de cuotas (+5 %)'
            : showAgreementBuilder
            ? 'Cancelar acuerdo'
            : 'Crear Acuerdo Especial (> 2 cuotas · +5 % c/u)'}
        </button>

        {!existingPlan && (
          <button
            type="button"
            onClick={onToggleStandardBalancePaid}
            className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition ${
              project.balancePaid
                ? 'border border-[#28765A] bg-[#E8F2ED] text-[#1E634B]'
                : 'bg-[#1E634B] text-white hover:bg-[#174f3b]'
            }`}
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {project.balancePaid
              ? '✓ Saldo Final 100 % Confirmado (Desmarcar)'
              : '✓ Confirmar Saldo Final 50 % (Factura 100 % Pagada)'}
          </button>
        )}

        {existingPlan && (
          <button
            type="button"
            disabled={isSaving}
            onClick={handleRevertToStandard}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#DCE4E4] bg-white px-3.5 py-2 text-xs font-bold text-[#526C7A] hover:border-[#E93416] hover:text-[#C82A10]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Volver a 2 pagos estándar
          </button>
        )}
      </div>

      {/* CONSTRUCTOR DE ACUERDO DE CUOTAS (+5 % AUTOMÁTICO EN CADA CUOTA) */}
      {showAgreementBuilder && (
        <div className="rounded-xl border-2 border-[#07517A] bg-white p-4 space-y-3.5">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-wider text-[#07517A]">
              Configurar Acuerdo de Pagos en Cuotas (Siempre +5 % sobre cada cuota)
            </p>
            <p className="mt-0.5 text-[11px] text-[#526C7A]">
              Elige cuántas cuotas acordaron con el autor (de 3 a 12). Se aplicará automáticamente
              un <strong>+5 %</strong> sobre el monto de cada cuota establecida.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {QUICK_QUOTA_COUNTS.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setInstallmentCount(n)}
                className={`min-h-[40px] min-w-[68px] rounded-xl px-3 py-1.5 text-xs font-extrabold transition ${
                  installmentCount === n
                    ? 'bg-[#E93416] text-white shadow-xs'
                    : 'border border-[#DCE4E4] bg-[#F8FAFC] text-[#07517A] hover:border-[#07517A]'
                }`}
              >
                {n} cuotas
              </button>
            ))}
            <div className="flex items-center gap-1.5">
              <label htmlFor="customQuotaCount" className="text-[11px] font-bold text-[#526C7A]">
                Otro:
              </label>
              <input
                id="customQuotaCount"
                type="number"
                min={3}
                max={12}
                value={installmentCount}
                onChange={(e) =>
                  setInstallmentCount(Math.min(12, Math.max(3, Number(e.target.value) || 3)))
                }
                className="min-h-[40px] w-16 rounded-lg border border-[#767676] px-2 py-1 font-mono text-xs font-bold text-[#07517A]"
              />
            </div>
          </div>

          {/* Vista previa clara del cálculo con +5 % en cada cuota */}
          <div className="rounded-xl border border-[#28765A]/30 bg-[#F4FAF7] p-3.5 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-[#526C7A]">Total base original:</span>
              <strong className="font-mono text-[#07517A]">
                {formatMoney(previewPlan.originalBaseTotal, project.currency)}
              </strong>
            </div>
            <div className="flex justify-between">
              <span className="text-[#526C7A]">
                Cuota base ({previewPlan.installmentCount} cuotas):
              </span>
              <span className="font-mono font-bold text-[#193847]">
                {formatMoney(previewPlan.installments[0]?.baseAmount || 0, project.currency)} c/u
              </span>
            </div>
            <div className="flex justify-between text-[#C82A10]">
              <span className="font-bold">Recargo por acuerdo (+5 % a cada cuota):</span>
              <strong className="font-mono">
                + {formatMoney(previewPlan.installments[0]?.surchargeAmount || 0, project.currency)}{' '}
                c/u
              </strong>
            </div>
            <div className="flex justify-between border-t border-[#28765A]/25 pt-1.5 text-sm font-extrabold text-[#1E634B]">
              <span>Cada cuota a pagar ({previewPlan.installmentCount}×):</span>
              <span className="font-mono">
                {formatMoney(previewPlan.installments[0]?.totalAmount || 0, project.currency)}
              </span>
            </div>
            <div className="flex justify-between text-xs font-bold text-[#07517A]">
              <span>Nuevo Total Factura con +5 %:</span>
              <span className="font-mono">
                {formatMoney(previewPlan.totalWithSurcharge, project.currency)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={isSaving}
            onClick={handleApplyAgreement}
            className="min-h-[46px] w-full rounded-xl bg-[#1E634B] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#174f3b] disabled:opacity-50 sm:text-sm"
          >
            {isSaving
              ? 'Guardando acuerdo...'
              : `Confirmar Acuerdo de ${installmentCount} Cuotas (+5 % en cada cuota) →`}
          </button>
        </div>
      )}

      {/* LISTADO INTERACTIVO DE CUOTAS DEL ACUERDO ACTIVO */}
      {existingPlan && (
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#526C7A]">
            Control de cuotas acordadas (marca cada cuota conforme ingresa al banco):
          </p>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {existingPlan.installments.map((q) => (
              <div
                key={q.number}
                className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3.5 transition ${
                  q.paid
                    ? 'border-[#28765A]/50 bg-[#E8F2ED]/60'
                    : 'border-[#DCE4E4] bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-extrabold text-[#07517A]">
                      {q.label}
                    </span>
                    <span className="block font-mono text-base font-extrabold text-[#193847]">
                      {formatMoney(q.totalAmount, project.currency)}
                    </span>
                    <span className="block text-[10px] text-[#526C7A]">
                      Base {formatMoney(q.baseAmount, project.currency)} + 5 % (
                      {formatMoney(q.surchargeAmount, project.currency)})
                    </span>
                  </div>

                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                      q.paid
                        ? 'bg-[#1E634B] text-white'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {q.paid ? '✓ Pagada' : 'Pendiente'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EEF2F6] pt-2">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor={`quota-due-${q.number}`}
                      className="text-[10px] font-bold text-[#526C7A]"
                    >
                      Fecha:
                    </label>
                    <input
                      id={`quota-due-${q.number}`}
                      type="date"
                      value={q.dueDate || ''}
                      onChange={(e) => onUpdateInstallmentDueDate(q.number, e.target.value)}
                      className="min-h-[34px] rounded-lg border border-[#DCE4E4] bg-white px-2 py-1 font-mono text-[11px] font-bold text-[#07517A]"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggleInstallmentPaid(q.number)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      q.paid
                        ? 'border border-[#28765A] bg-white text-[#1E634B] hover:bg-[#FFF5F2] hover:text-[#C82A10]'
                        : 'bg-[#1E634B] text-white hover:bg-[#174f3b]'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    {q.paid ? 'Desmarcar' : 'Marcar pagada ✓'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
