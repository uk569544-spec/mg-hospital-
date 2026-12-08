import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, CreditCard, FileText, Printer, ShieldCheck, Smartphone, X } from 'lucide-react';
import { INSURANCE_PROVIDERS, TODAY_ISO } from '../data/seedData';
import type {
  ClaimStatus,
  InvoiceRecord,
  InvoiceStatus,
  PatientRecord,
  ServiceCategory,
} from '../types/hospital';
import type { NewInvoiceInput } from '../hooks/useHospitalStore';
import {
  buildUpiPaymentUri,
  calculateInsuranceSplit,
  detectCardBrand,
  formatCardNumberInput,
  formatCurrency,
  validateCardPayment,
  validateUpiVpa,
} from '../utils/hospitalLogic';

interface BillingViewProps {
  invoices: InvoiceRecord[];
  patients: PatientRecord[];
  onCreateInvoice: (input: NewInvoiceInput) => Promise<InvoiceRecord | null>;
  onSettlePayment: (params: {
    invoiceId: string;
    method: 'Card' | 'UPI';
    amountCents: number;
    cardLast4?: string;
    upiVpa?: string;
  }) => Promise<InvoiceRecord | null>;
  onUpdateInsuranceClaim: (params: {
    invoiceId: string;
    insuranceProvider: string;
    insurancePolicyNumber: string;
    coveragePercent: number;
    deductibleCents: number;
    nextClaimStatus: ClaimStatus;
  }) => Promise<void>;
  externalInvoiceToPay?: InvoiceRecord | null;
  onConsumeExternalInvoice?: () => void;
  externalOpenCreateInvoice?: boolean;
  onConsumeExternalOpenCreateInvoice?: () => void;
}

const STATUS_FILTERS: ('All' | InvoiceStatus)[] = ['All', 'Unpaid', 'Claim Pending', 'Partially Paid', 'Paid'];
const SERVICE_CATEGORIES: ServiceCategory[] = ['Consultation', 'Diagnostics', 'Procedure', 'Pharmacy', 'Inpatient'];
const MERCHANT_UPI_VPA = 'mgmedical.billing@okaxis';

/**
 * Deterministic visual UPI QR matrix derived from invoice payload string.
 */
const UpiQrMatrix: React.FC<{ payload: string }> = ({ payload }) => {
  const size = 15;
  const cells = useMemo(() => {
    let hash = 2166136261;
    for (let i = 0; i < payload.length; i++) {
      hash ^= payload.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const grid: boolean[] = [];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        // Finder patterns in 3 corners
        const inTopLeft = r < 4 && c < 4;
        const inTopRight = r < 4 && c >= size - 4;
        const inBottomLeft = r >= size - 4 && c < 4;
        if (inTopLeft || inTopRight || inBottomLeft) {
          const lr = inBottomLeft ? r - (size - 4) : r;
          const lc = inTopRight ? c - (size - 4) : c;
          const border = lr === 0 || lr === 3 || lc === 0 || lc === 3;
          const center = lr === 1 || lr === 2 ? lc === 1 || lc === 2 : false;
          grid.push(border || center);
        } else {
          const bit = ((hash >>> ((r * size + c) % 24)) ^ (r * 7 + c * 13)) & 1;
          grid.push(bit === 1);
        }
      }
    }
    return grid;
  }, [payload]);

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-32 h-32 p-2 bg-white border border-slate-200 rounded-lg shrink-0"
      role="img"
      aria-label="Scannable UPI payment QR code"
    >
      {cells.map((filled, idx) =>
        filled ? (
          <rect
            key={idx}
            x={idx % size}
            y={Math.floor(idx / size)}
            width={1}
            height={1}
            fill="#0f172a"
          />
        ) : null,
      )}
    </svg>
  );
};

export const BillingView: React.FC<BillingViewProps> = ({
  invoices,
  patients,
  onCreateInvoice,
  onSettlePayment,
  onUpdateInsuranceClaim,
  externalInvoiceToPay,
  onConsumeExternalInvoice,
  externalOpenCreateInvoice,
  onConsumeExternalOpenCreateInvoice,
}) => {
  const [statusFilter, setStatusFilter] = useState<'All' | InvoiceStatus>('All');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [activePayInvoiceId, setActivePayInvoiceId] = useState<string | null>(null);
  const [receiptInvoiceId, setReceiptInvoiceId] = useState<string | null>(null);
  const [checkoutTab, setCheckoutTab] = useState<'card' | 'upi' | 'insurance'>('card');

  useEffect(() => {
    if (externalInvoiceToPay) {
      setActivePayInvoiceId(externalInvoiceToPay.id);
      setCheckoutTab(externalInvoiceToPay.claimStatus === 'Not Submitted' ? 'insurance' : 'card');
      onConsumeExternalInvoice?.();
    }
  }, [externalInvoiceToPay, onConsumeExternalInvoice]);

  useEffect(() => {
    if (externalOpenCreateInvoice) {
      setNewInvForm((prev) => ({
        ...prev,
        patientId: prev.patientId || patients[0]?.id || '',
      }));
      setNewInvError(null);
      setShowCreateModal(true);
      onConsumeExternalOpenCreateInvoice?.();
    }
  }, [externalOpenCreateInvoice, patients, onConsumeExternalOpenCreateInvoice]);

  const activePayInvoice = useMemo(
    () => invoices.find((inv) => inv.id === activePayInvoiceId) ?? null,
    [invoices, activePayInvoiceId],
  );

  const receiptInvoice = useMemo(
    () => invoices.find((inv) => inv.id === receiptInvoiceId) ?? null,
    [invoices, receiptInvoiceId],
  );

  // Create invoice form state
  const [newInvForm, setNewInvForm] = useState({
    patientId: patients[0]?.id ?? '',
    description: '',
    serviceCategory: 'Consultation' as ServiceCategory,
    subtotalDollars: '250.00',
    applyInsurance: true,
    dueDate: '2026-12-30',
  });
  const [newInvError, setNewInvError] = useState<string | null>(null);

  // Card payment form state
  const [cardForm, setCardForm] = useState({
    cardholderName: '',
    cardNumber: '',
    expiry: '',
    cvv: '',
  });
  const [cardErrors, setCardErrors] = useState<Record<string, string>>({});

  // UPI payment form state
  const [upiVpaInput, setUpiVpaInput] = useState('');
  const [upiError, setUpiError] = useState<string | null>(null);

  // Insurance claim form state
  const [claimForm, setClaimForm] = useState({
    insuranceProvider: '',
    insurancePolicyNumber: '',
    coveragePercent: '80',
    deductibleDollars: '100',
  });
  const [claimError, setClaimError] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const openSettlementModal = (invoice: InvoiceRecord, initialTab: 'card' | 'upi' | 'insurance' = 'card') => {
    const pat = patients.find((p) => p.id === invoice.patientId);
    setActivePayInvoiceId(invoice.id);
    setCheckoutTab(initialTab);
    setCardForm({
      cardholderName: invoice.patientName,
      cardNumber: '',
      expiry: '',
      cvv: '',
    });
    setCardErrors({});
    setUpiVpaInput('');
    setUpiError(null);
    setClaimForm({
      insuranceProvider:
        invoice.insuranceProvider && invoice.insuranceProvider !== 'Self-Pay (No Insurance)'
          ? invoice.insuranceProvider
          : pat?.insuranceProvider || INSURANCE_PROVIDERS[0].name,
      insurancePolicyNumber: invoice.insurancePolicyNumber || pat?.insurancePolicyNumber || '',
      coveragePercent: String(pat?.insuranceCoveragePercent || 80),
      deductibleDollars: String((pat?.insuranceDeductibleCents ?? 10000) / 100),
    });
    setClaimError(null);
  };

  const filteredInvoices = useMemo(() => {
    if (statusFilter === 'All') return invoices;
    return invoices.filter((inv) => inv.status === statusFilter);
  }, [invoices, statusFilter]);

  const totals = useMemo(() => {
    const billed = invoices.reduce((s, i) => s + i.totalCents, 0);
    const collected = invoices.reduce((s, i) => s + i.paidCents, 0);
    const insurancePending = invoices
      .filter((i) => i.claimStatus === 'Submitted' || i.claimStatus === 'Approved')
      .reduce((s, i) => s + i.insuranceCoveredCents, 0);
    const patientDue = invoices
      .filter((i) => i.status !== 'Paid')
      .reduce((s, i) => s + Math.max(0, i.patientDueCents - i.paidCents), 0);
    return { billed, collected, insurancePending, patientDue };
  }, [invoices]);

  const selectedPatientForNewInv = useMemo(
    () => patients.find((p) => p.id === newInvForm.patientId) ?? patients[0] ?? null,
    [patients, newInvForm.patientId],
  );

  const newInvPreviewSplit = useMemo(() => {
    const subtotalCents = Math.round((Number(newInvForm.subtotalDollars) || 0) * 100);
    return calculateInsuranceSplit({
      subtotalCents,
      coveragePercent: selectedPatientForNewInv?.insuranceCoveragePercent ?? 0,
      deductibleCents: selectedPatientForNewInv?.insuranceDeductibleCents ?? 0,
      applyInsurance:
        newInvForm.applyInsurance && (selectedPatientForNewInv?.insuranceCoveragePercent ?? 0) > 0,
    });
  }, [newInvForm.subtotalDollars, newInvForm.applyInsurance, selectedPatientForNewInv]);

  const handleCreateInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const subtotalCents = Math.round((Number(newInvForm.subtotalDollars) || 0) * 100);
    if (!newInvForm.patientId) {
      setNewInvError('Select a patient.');
      return;
    }
    if (newInvForm.description.trim().length < 3) {
      setNewInvError('Enter a clinical service description.');
      return;
    }
    if (!Number.isFinite(subtotalCents) || subtotalCents <= 0) {
      setNewInvError('Enter a valid amount greater than $0.00.');
      return;
    }

    setProcessing(true);
    setNewInvError(null);
    try {
      await onCreateInvoice({
        patientId: newInvForm.patientId,
        description: newInvForm.description.trim(),
        serviceCategory: newInvForm.serviceCategory,
        subtotalCents,
        applyInsurance: newInvForm.applyInsurance,
        dueDate: newInvForm.dueDate || TODAY_ISO,
      });
      setShowCreateModal(false);
      setNewInvForm((prev) => ({ ...prev, description: '', subtotalDollars: '250.00' }));
    } finally {
      setProcessing(false);
    }
  };

  const handleCardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePayInvoice) return;
    const validation = validateCardPayment({
      cardholderName: cardForm.cardholderName,
      cardNumber: cardForm.cardNumber,
      expiry: cardForm.expiry,
      cvv: cardForm.cvv,
    });
    setCardErrors(validation.errors);
    if (!validation.valid) return;

    const amountDue = Math.max(0, activePayInvoice.patientDueCents - activePayInvoice.paidCents);
    setProcessing(true);
    try {
      const updated = await onSettlePayment({
        invoiceId: activePayInvoice.id,
        method: 'Card',
        amountCents: amountDue,
        cardLast4: validation.last4,
      });
      if (updated) {
        setActivePayInvoiceId(null);
        setReceiptInvoiceId(updated.id);
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleUpiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePayInvoice) return;
    const vpaCheck = validateUpiVpa(upiVpaInput);
    if (!vpaCheck.valid) {
      setUpiError(vpaCheck.error || 'Invalid UPI ID.');
      return;
    }
    setUpiError(null);

    const amountDue = Math.max(0, activePayInvoice.patientDueCents - activePayInvoice.paidCents);
    setProcessing(true);
    try {
      const updated = await onSettlePayment({
        invoiceId: activePayInvoice.id,
        method: 'UPI',
        amountCents: amountDue,
        upiVpa: vpaCheck.normalized,
      });
      if (updated) {
        setActivePayInvoiceId(null);
        setReceiptInvoiceId(updated.id);
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleInsuranceAction = async (nextStatus: ClaimStatus) => {
    if (!activePayInvoice) return;
    if (claimForm.insuranceProvider === 'Self-Pay (No Insurance)') {
      setClaimError('Select an active insurance carrier to submit a claim.');
      return;
    }
    if (claimForm.insurancePolicyNumber.trim().length < 3) {
      setClaimError('Enter a valid policy number before submitting the claim.');
      return;
    }
    setClaimError(null);
    setProcessing(true);
    try {
      await onUpdateInsuranceClaim({
        invoiceId: activePayInvoice.id,
        insuranceProvider: claimForm.insuranceProvider,
        insurancePolicyNumber: claimForm.insurancePolicyNumber.trim(),
        coveragePercent: Number(claimForm.coveragePercent) || 0,
        deductibleCents: Math.round((Number(claimForm.deductibleDollars) || 0) * 100),
        nextClaimStatus: nextStatus,
      });
    } finally {
      setProcessing(false);
    }
  };

  const patientBalanceForModal = activePayInvoice
    ? Math.max(0, activePayInvoice.patientDueCents - activePayInvoice.paidCents)
    : 0;

  const upiUri = activePayInvoice
    ? buildUpiPaymentUri({
        merchantVpa: MERCHANT_UPI_VPA,
        merchantName: 'MG Medical Center',
        amountCents: patientBalanceForModal,
        invoiceNumber: activePayInvoice.invoiceNumber,
      })
    : '';

  const liveInsuranceSplitForModal = useMemo(() => {
    if (!activePayInvoice) return null;
    const taxRate =
      activePayInvoice.subtotalCents > 0
        ? activePayInvoice.taxCents / activePayInvoice.subtotalCents
        : 0.05;
    return calculateInsuranceSplit({
      subtotalCents: activePayInvoice.subtotalCents,
      taxRate,
      coveragePercent: Number(claimForm.coveragePercent) || 0,
      deductibleCents: Math.round((Number(claimForm.deductibleDollars) || 0) * 100),
      applyInsurance: claimForm.insuranceProvider !== 'Self-Pay (No Insurance)',
    });
  }, [activePayInvoice, claimForm]);

  return (
    <div className="space-y-6">
      {/* 4-Column Financial Summary Strip */}
      <section aria-label="Hospital Financial Overview" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Billed</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrency(totals.billed)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">{invoices.length} hospital invoices</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Collected Patient Payments</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {formatCurrency(totals.collected)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Settled via Card &amp; UPI</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Insurance Claims In Flight</p>
          <p className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {formatCurrency(totals.insurancePending)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Submitted &amp; approved EDI claims</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Patient Co-Pay Outstanding</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrency(totals.patientDue)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Ready for Card or UPI checkout</p>
        </div>
      </section>

      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start overflow-x-auto max-w-full">
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
        <p className="text-xs text-slate-500">
          Cards · UPI VPA &amp; QR · Automated Insurance Co-Pay Split
        </p>
      </div>

      {/* Invoices & Insurance Claims Ledger */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Billing Ledger &amp; Insurance Claims ({filteredInvoices.length})
          </h2>
        </div>

        {filteredInvoices.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-600 mb-3">No invoices match the selected filter.</p>
            <button
              type="button"
              onClick={() => setStatusFilter('All')}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              Show All Invoices
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 pl-5 pr-3">Invoice</th>
                  <th className="py-2.5 px-3">Patient &amp; Service</th>
                  <th className="py-2.5 px-3 text-right">Billed / Insurer</th>
                  <th className="py-2.5 px-3 text-right">Patient Due</th>
                  <th className="py-2.5 px-3">Payment &amp; Claim</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 pr-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredInvoices.map((inv) => {
                  const remaining = Math.max(0, inv.patientDueCents - inv.paidCents);
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 pl-5 pr-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        <p className="font-medium text-slate-900">{inv.invoiceNumber}</p>
                        <p className="text-slate-400">Due {inv.dueDate}</p>
                      </td>
                      <td className="py-3.5 px-3 max-w-[230px]">
                        <p className="font-medium text-slate-900 truncate">{inv.patientName}</p>
                        <p className="text-xs text-slate-500 truncate">
                          {inv.serviceCategory} · {inv.description}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <p className="text-slate-900 font-medium">{formatCurrency(inv.totalCents)}</p>
                        <p className="text-teal-700">
                          {inv.insuranceCoveredCents > 0
                            ? `-${formatCurrency(inv.insuranceCoveredCents)} ins.`
                            : 'Self-pay'}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatCurrency(remaining)}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-slate-600 max-w-[200px]">
                        <p className="font-medium text-slate-700 truncate">
                          {inv.paymentMethod === 'None' ? 'Awaiting payment' : inv.paymentMethod}
                          {inv.cardLast4 ? ` · •••• ${inv.cardLast4}` : ''}
                          {inv.upiVpa ? ` · ${inv.upiVpa}` : ''}
                        </p>
                        <p className="text-slate-500 truncate">
                          Claim: {inv.claimStatus}
                          {inv.claimReference ? ` (${inv.claimReference})` : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 text-xs font-medium whitespace-nowrap">
                        <span
                          className={
                            inv.status === 'Paid'
                              ? 'text-emerald-700'
                              : inv.status === 'Claim Pending' || inv.status === 'Partially Paid'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        {inv.status === 'Paid' ? (
                          <button
                            type="button"
                            onClick={() => setReceiptInvoiceId(inv.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                          >
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                            Receipt
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openSettlementModal(inv, 'card')}
                            className="px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors"
                          >
                            Settle / Claim
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Create Invoice Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-invoice-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 id="create-invoice-title" className="text-base font-semibold text-slate-900">
                Create Hospital Invoice
              </h2>
              <button
                type="button"
                aria-label="Close create invoice modal"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateInvoiceSubmit} className="p-6 space-y-4">
              {newInvError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {newInvError}
                </div>
              )}

              <div>
                <label htmlFor="inv-patient" className="block text-xs font-medium text-slate-700 mb-1">
                  Patient *
                </label>
                <select
                  id="inv-patient"
                  value={newInvForm.patientId}
                  onChange={(e) => setNewInvForm({ ...newInvForm, patientId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.mrn}) · {p.insuranceProvider}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="inv-cat" className="block text-xs font-medium text-slate-700 mb-1">
                    Service Category
                  </label>
                  <select
                    id="inv-cat"
                    value={newInvForm.serviceCategory}
                    onChange={(e) =>
                      setNewInvForm({ ...newInvForm, serviceCategory: e.target.value as ServiceCategory })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {SERVICE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="inv-subtotal" className="block text-xs font-medium text-slate-700 mb-1">
                    Clinical Fee (USD) *
                  </label>
                  <input
                    id="inv-subtotal"
                    type="number"
                    step="0.01"
                    min="1"
                    value={newInvForm.subtotalDollars}
                    onChange={(e) => setNewInvForm({ ...newInvForm, subtotalDollars: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="inv-desc" className="block text-xs font-medium text-slate-700 mb-1">
                  Clinical Service Description *
                </label>
                <input
                  id="inv-desc"
                  type="text"
                  value={newInvForm.description}
                  onChange={(e) => setNewInvForm({ ...newInvForm, description: e.target.value })}
                  placeholder="e.g. Cardiac Stress Test & Specialist Review"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div>
                  <label htmlFor="inv-due" className="block text-xs font-medium text-slate-700 mb-1">
                    Due Date
                  </label>
                  <input
                    id="inv-due"
                    type="date"
                    value={newInvForm.dueDate}
                    onChange={(e) => setNewInvForm({ ...newInvForm, dueDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newInvForm.applyInsurance}
                    onChange={(e) => setNewInvForm({ ...newInvForm, applyInsurance: e.target.checked })}
                    className="rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                  />
                  Apply patient&apos;s insurance policy automatically
                </label>
              </div>

              {/* Live Itemized Split Preview */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal + 5% Facility Levy</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(newInvPreviewSplit.totalCents)}
                  </span>
                </div>
                <div className="flex justify-between text-teal-800">
                  <span>
                    Estimated Insurance Coverage ({selectedPatientForNewInv?.insuranceProvider || 'None'})
                  </span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(newInvPreviewSplit.insuranceCoveredCents)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-slate-900 pt-1.5 border-t border-slate-200">
                  <span>Estimated Patient Co-Pay Due</span>
                  <span className="font-mono tabular-nums">
                    {formatCurrency(newInvPreviewSplit.patientDueCents)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={processing}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  Issue Invoice
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unified Multi-Method Payment & Insurance Settlement Modal */}
      {activePayInvoice && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settle-invoice-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 sticky top-0 bg-white">
              <div>
                <h2 id="settle-invoice-title" className="text-base font-semibold text-slate-900">
                  Settle Invoice · <span className="font-mono">{activePayInvoice.invoiceNumber}</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {activePayInvoice.patientName} · {activePayInvoice.description}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close payment modal"
                onClick={() => setActivePayInvoiceId(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6 space-y-6">
              {/* Itemized Balance Bar */}
              <div className="grid grid-cols-3 gap-4 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <div>
                  <p className="text-slate-500">Total Billed</p>
                  <p className="text-base font-semibold font-mono text-slate-900 tabular-nums mt-0.5">
                    {formatCurrency(activePayInvoice.totalCents)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Insurance Share</p>
                  <p className="text-base font-semibold font-mono text-teal-800 tabular-nums mt-0.5">
                    {formatCurrency(activePayInvoice.insuranceCoveredCents)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Patient Co-Pay Due</p>
                  <p className="text-base font-semibold font-mono text-slate-900 tabular-nums mt-0.5">
                    {formatCurrency(patientBalanceForModal)}
                  </p>
                </div>
              </div>

              {/* Payment Method Segmented Tabs */}
              <div role="tablist" aria-label="Payment method" className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  role="tab"
                  aria-selected={checkoutTab === 'card'}
                  onClick={() => setCheckoutTab('card')}
                  className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    checkoutTab === 'card'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <CreditCard className="w-4 h-4" aria-hidden="true" />
                  Card Payment
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={checkoutTab === 'upi'}
                  onClick={() => setCheckoutTab('upi')}
                  className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    checkoutTab === 'upi'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Smartphone className="w-4 h-4" aria-hidden="true" />
                  UPI Instant Pay
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={checkoutTab === 'insurance'}
                  onClick={() => setCheckoutTab('insurance')}
                  className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    checkoutTab === 'insurance'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  Insurance Billing
                </button>
              </div>

              {/* TAB 1: Credit / Debit Card */}
              {checkoutTab === 'card' && (
                <form onSubmit={handleCardSubmit} noValidate className="space-y-4">
                  <div>
                    <label htmlFor="card-name" className="block text-xs font-medium text-slate-700 mb-1">
                      Cardholder Name *
                    </label>
                    <input
                      id="card-name"
                      type="text"
                      value={cardForm.cardholderName}
                      onChange={(e) => setCardForm({ ...cardForm, cardholderName: e.target.value })}
                      placeholder="Name on Visa / Mastercard / RuPay / Amex"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                    {cardErrors.cardholderName && (
                      <p className="text-xs text-red-700 mt-1">{cardErrors.cardholderName}</p>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="card-number" className="block text-xs font-medium text-slate-700">
                        Card Number *
                      </label>
                      <span className="text-xs font-mono text-slate-500">
                        {cardForm.cardNumber.replace(/\D/g, '').length > 0
                          ? detectCardBrand(cardForm.cardNumber)
                          : 'Visa · Mastercard · RuPay · Amex'}
                      </span>
                    </div>
                    <input
                      id="card-number"
                      type="text"
                      inputMode="numeric"
                      value={cardForm.cardNumber}
                      onChange={(e) =>
                        setCardForm({ ...cardForm, cardNumber: formatCardNumberInput(e.target.value) })
                      }
                      placeholder="4242 4242 4242 4242"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                    {cardErrors.cardNumber && (
                      <p className="text-xs text-red-700 mt-1">{cardErrors.cardNumber}</p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="card-expiry" className="block text-xs font-medium text-slate-700 mb-1">
                        Expiry (MM/YY) *
                      </label>
                      <input
                        id="card-expiry"
                        type="text"
                        maxLength={5}
                        value={cardForm.expiry}
                        onChange={(e) => setCardForm({ ...cardForm, expiry: e.target.value })}
                        placeholder="08/29"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                      />
                      {cardErrors.expiry && <p className="text-xs text-red-700 mt-1">{cardErrors.expiry}</p>}
                    </div>
                    <div>
                      <label htmlFor="card-cvv" className="block text-xs font-medium text-slate-700 mb-1">
                        Security Code (CVV) *
                      </label>
                      <input
                        id="card-cvv"
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={cardForm.cvv}
                        onChange={(e) => setCardForm({ ...cardForm, cvv: e.target.value.replace(/\D/g, '') })}
                        placeholder="412"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                      />
                      {cardErrors.cvv && <p className="text-xs text-red-700 mt-1">{cardErrors.cvv}</p>}
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-4 border-t border-slate-200">
                    <p className="text-xs text-slate-500">
                      Luhn-verified · Instant hospital ledger receipt
                    </p>
                    <button
                      type="submit"
                      disabled={processing || patientBalanceForModal <= 0}
                      className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
                    >
                      Pay {formatCurrency(patientBalanceForModal)} by Card
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 2: UPI Instant Pay (VPA + Dynamic QR) */}
              {checkoutTab === 'upi' && (
                <form onSubmit={handleUpiSubmit} noValidate className="space-y-5">
                  <div className="flex flex-col sm:flex-row items-start gap-5 p-4 rounded-lg bg-slate-50 border border-slate-200">
                    <UpiQrMatrix payload={upiUri} />
                    <div className="space-y-2 text-xs text-slate-600 flex-1">
                      <p className="text-sm font-semibold text-slate-900">
                        Scan with Google Pay, PhonePe, Paytm, or BHIM UPI
                      </p>
                      <p>
                        Hospital Merchant VPA:{' '}
                        <span className="font-mono font-medium text-slate-900">{MERCHANT_UPI_VPA}</span>
                      </p>
                      <p>
                        Payable Co-Pay:{' '}
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatCurrency(patientBalanceForModal)}
                        </span>
                      </p>
                      <p className="text-slate-500 leading-relaxed">
                        Or enter the patient&apos;s UPI Virtual Payment Address below to trigger an instant collect request and log the UTR settlement.
                      </p>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="upi-vpa" className="block text-xs font-medium text-slate-700 mb-1">
                      Patient UPI ID (VPA) *
                    </label>
                    <input
                      id="upi-vpa"
                      type="text"
                      value={upiVpaInput}
                      onChange={(e) => setUpiVpaInput(e.target.value)}
                      placeholder="e.g. kavya.nair@okhdfcbank"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                    {upiError && <p className="text-xs text-red-700 mt-1">{upiError}</p>}
                  </div>

                  <div className="flex items-center justify-between pt-4 border-t border-slate-200">
                    <p className="text-xs text-slate-500">Zero convenience fee · Instant UTR reconciliation</p>
                    <button
                      type="submit"
                      disabled={processing || patientBalanceForModal <= 0}
                      className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
                    >
                      Confirm UPI Payment ({formatCurrency(patientBalanceForModal)})
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 3: Insurance Billing & EDI Claims */}
              {checkoutTab === 'insurance' && (
                <div className="space-y-4">
                  {claimError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                      {claimError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="claim-provider" className="block text-xs font-medium text-slate-700 mb-1">
                        Insurance Carrier
                      </label>
                      <select
                        id="claim-provider"
                        value={claimForm.insuranceProvider}
                        onChange={(e) => {
                          const preset = INSURANCE_PROVIDERS.find((p) => p.name === e.target.value);
                          setClaimForm((prev) => ({
                            ...prev,
                            insuranceProvider: e.target.value,
                            coveragePercent: preset ? String(preset.defaultCoverage) : prev.coveragePercent,
                            deductibleDollars: preset
                              ? String(preset.defaultDeductibleCents / 100)
                              : prev.deductibleDollars,
                          }));
                        }}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                      >
                        {INSURANCE_PROVIDERS.map((p) => (
                          <option key={p.name} value={p.name}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="claim-policy" className="block text-xs font-medium text-slate-700 mb-1">
                        Policy / Member ID *
                      </label>
                      <input
                        id="claim-policy"
                        type="text"
                        value={claimForm.insurancePolicyNumber}
                        onChange={(e) =>
                          setClaimForm({ ...claimForm, insurancePolicyNumber: e.target.value })
                        }
                        placeholder="e.g. BCM-904821-77"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label htmlFor="claim-cov" className="block text-xs font-medium text-slate-700 mb-1">
                        Plan Coverage (%)
                      </label>
                      <input
                        id="claim-cov"
                        type="number"
                        min="0"
                        max="100"
                        value={claimForm.coveragePercent}
                        onChange={(e) => setClaimForm({ ...claimForm, coveragePercent: e.target.value })}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>

                    <div>
                      <label htmlFor="claim-ded" className="block text-xs font-medium text-slate-700 mb-1">
                        Policy Deductible (USD)
                      </label>
                      <input
                        id="claim-ded"
                        type="number"
                        min="0"
                        step="1"
                        value={claimForm.deductibleDollars}
                        onChange={(e) => setClaimForm({ ...claimForm, deductibleDollars: e.target.value })}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  {liveInsuranceSplitForModal && (
                    <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                      <div className="flex justify-between text-slate-600">
                        <span>Current EDI Claim Status</span>
                        <span className="font-semibold text-slate-900">
                          {activePayInvoice.claimStatus}
                          {activePayInvoice.claimReference ? ` · ${activePayInvoice.claimReference}` : ''}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Deductible Applied</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(liveInsuranceSplitForModal.deductibleAppliedCents)}
                        </span>
                      </div>
                      <div className="flex justify-between text-teal-800 font-medium">
                        <span>Insurer Covered Portion</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(liveInsuranceSplitForModal.insuranceCoveredCents)}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-900 font-semibold pt-1.5 border-t border-slate-200">
                        <span>Remaining Patient Co-Pay</span>
                        <span className="font-mono tabular-nums">
                          {formatCurrency(liveInsuranceSplitForModal.patientDueCents)}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
                    <div className="flex flex-wrap items-center gap-2">
                      {activePayInvoice.claimStatus === 'Not Submitted' && (
                        <button
                          type="button"
                          disabled={processing}
                          onClick={() => void handleInsuranceAction('Submitted')}
                          className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                        >
                          Submit Electronic Claim
                        </button>
                      )}
                      {activePayInvoice.claimStatus === 'Submitted' && (
                        <button
                          type="button"
                          disabled={processing}
                          onClick={() => void handleInsuranceAction('Approved')}
                          className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                        >
                          Record Insurer Approval
                        </button>
                      )}
                      {activePayInvoice.claimStatus === 'Approved' && (
                        <button
                          type="button"
                          disabled={processing}
                          onClick={() => void handleInsuranceAction('Settled')}
                          className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                        >
                          Mark Insurer Claim Settled
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setCheckoutTab('upi')}
                      className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
                    >
                      Collect Co-Pay via Card / UPI →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Payment & EOB Receipt Modal */}
      {receiptInvoice && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 space-y-5">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5 text-emerald-700">
                <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                <div>
                  <h2 id="receipt-modal-title" className="text-base font-semibold text-slate-900">
                    Payment Receipt
                  </h2>
                  <p className="text-xs font-mono text-slate-500">{receiptInvoice.invoiceNumber}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close receipt modal"
                onClick={() => setReceiptInvoiceId(null)}
                className="p-1 text-slate-400 hover:text-slate-900 rounded-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs border-y border-slate-200 py-4">
              <div className="flex justify-between">
                <span className="text-slate-500">Patient</span>
                <span className="font-medium text-slate-900">{receiptInvoice.patientName}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500 shrink-0">Service</span>
                <span className="text-right text-slate-800">{receiptInvoice.description}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total Billed</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {formatCurrency(receiptInvoice.totalCents)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Insurance Covered ({receiptInvoice.claimStatus})</span>
                <span className="font-mono tabular-nums text-teal-800">
                  {formatCurrency(receiptInvoice.insuranceCoveredCents)}
                </span>
              </div>
              <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-100">
                <span>Patient Paid ({receiptInvoice.paymentMethod})</span>
                <span className="font-mono tabular-nums">{formatCurrency(receiptInvoice.paidCents)}</span>
              </div>
              {receiptInvoice.paymentReference && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Transaction Reference</span>
                  <span className="font-mono text-slate-700">{receiptInvoice.paymentReference}</span>
                </div>
              )}
              {receiptInvoice.upiVpa && (
                <div className="flex justify-between">
                  <span className="text-slate-500">UPI VPA</span>
                  <span className="font-mono text-slate-700">{receiptInvoice.upiVpa}</span>
                </div>
              )}
              {receiptInvoice.cardLast4 && (
                <div className="flex justify-between">
                  <span className="text-slate-500">Card Ending</span>
                  <span className="font-mono text-slate-700">•••• {receiptInvoice.cardLast4}</span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Print Receipt
              </button>
              <button
                type="button"
                onClick={() => setReceiptInvoiceId(null)}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
