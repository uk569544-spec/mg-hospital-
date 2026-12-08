import type {
  AppointmentRecord,
  InsuranceSplitResult,
  InvoiceRecord,
  PatientRecord,
} from '../types/hospital';

export const BLUEPRINT_LIMITS = {
  idRegex: /^[a-zA-Z0-9_-]{1,128}$/,
  mrnRegex: /^MRN-[0-9]{4,8}$/,
  invoiceNumberRegex: /^INV-[0-9]{4,8}$/,
  dateRegex: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  upiVpaRegex: /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,32}$/,
  maxAllergies: 10,
  maxConditions: 10,
  maxMedications: 15,
  maxClinicalNotesLength: 2000,
  maxMessageBodyLength: 1500,
  maxNameLength: 100,
  maxReasonLength: 300,
  maxDescriptionLength: 240,
} as const;

export function formatCurrency(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe / 100);
}

export function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function sanitizeBoundedList(items: string[], maxItems: number): string[] {
  return items
    .map((item) => clampString(item, 120))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  const stamp = Date.now().toString(36).slice(-5);
  return `${prefix}_${stamp}${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function generateMrn(existingCount: number): string {
  const num = 4100 + existingCount + Math.floor(Math.random() * 500);
  return `MRN-${num}`;
}

export function generateInvoiceNumber(existingCount: number): string {
  const num = 8200 + existingCount + Math.floor(Math.random() * 400);
  return `INV-${num}`;
}

export function generateReference(prefix: 'CRD' | 'UPI' | 'CLM'): string {
  const digits = Math.floor(10000000 + Math.random() * 89999999);
  return `${prefix}-${digits}`;
}

/**
 * Computes itemized tax, deductible, insurer coverage, and remaining patient co-pay.
 * Healthcare tax is modeled at 5% service/facility levy unless explicitly overridden.
 */
export function calculateInsuranceSplit(params: {
  subtotalCents: number;
  taxRate?: number;
  coveragePercent: number;
  deductibleCents: number;
  applyInsurance: boolean;
}): InsuranceSplitResult {
  const subtotalCents = Math.max(0, Math.round(params.subtotalCents));
  const taxRate = params.taxRate ?? 0.05;
  const taxCents = Math.round(subtotalCents * taxRate);
  const totalCents = subtotalCents + taxCents;

  if (!params.applyInsurance || params.coveragePercent <= 0) {
    return {
      subtotalCents,
      taxCents,
      totalCents,
      deductibleAppliedCents: 0,
      insuranceCoveredCents: 0,
      patientDueCents: totalCents,
    };
  }

  const clampedCoverage = Math.min(100, Math.max(0, params.coveragePercent));
  const deductibleAppliedCents = Math.min(totalCents, Math.max(0, Math.round(params.deductibleCents)));
  const eligibleAfterDeductible = Math.max(0, totalCents - deductibleAppliedCents);
  const insuranceCoveredCents = Math.round((eligibleAfterDeductible * clampedCoverage) / 100);
  const patientDueCents = Math.max(0, totalCents - insuranceCoveredCents);

  return {
    subtotalCents,
    taxCents,
    totalCents,
    deductibleAppliedCents,
    insuranceCoveredCents,
    patientDueCents,
  };
}

/**
 * Checks whether a doctor already has an active (non-cancelled) appointment at the exact date and time slot.
 */
export function hasAppointmentConflict(
  appointments: Pick<AppointmentRecord, 'id' | 'doctorId' | 'date' | 'timeSlot' | 'status'>[],
  candidate: { doctorId: string; date: string; timeSlot: string; ignoreAppointmentId?: string },
): boolean {
  return appointments.some(
    (appt) =>
      appt.id !== candidate.ignoreAppointmentId &&
      appt.status !== 'Cancelled' &&
      appt.doctorId === candidate.doctorId &&
      appt.date === candidate.date &&
      appt.timeSlot === candidate.timeSlot,
  );
}

/**
 * Converts a 12-hour slot like "09:30 AM" or "02:00 PM" into minutes since midnight for accurate sorting.
 */
export function parseTimeSlotMinutes(slot: string): number {
  const match = slot.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return 0;
  let hours = Number(match[1]) % 12;
  const minutes = Number(match[2]);
  const meridiem = match[3].toUpperCase();
  if (meridiem === 'PM') hours += 12;
  return hours * 60 + minutes;
}

export function compareAppointmentsChronologically(
  a: Pick<AppointmentRecord, 'date' | 'timeSlot'>,
  b: Pick<AppointmentRecord, 'date' | 'timeSlot'>,
): number {
  const dateDiff = a.date.localeCompare(b.date);
  if (dateDiff !== 0) return dateDiff;
  return parseTimeSlotMinutes(a.timeSlot) - parseTimeSlotMinutes(b.timeSlot);
}

/**
 * Standard Luhn algorithm check for credit/debit card numbers.
 */
export function isValidCardLuhn(rawNumber: string): boolean {
  const digits = rawNumber.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;

  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function detectCardBrand(rawNumber: string): 'Visa' | 'Mastercard' | 'Amex' | 'RuPay' | 'Card' {
  const digits = rawNumber.replace(/\D/g, '');
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^3[47]/.test(digits)) return 'Amex';
  if (/^(60|65|81|82|508)/.test(digits)) return 'RuPay';
  return 'Card';
}

export function formatCardNumberInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(.{4})/g, '$1 ').trim();
}

export function validateCardPayment(input: {
  cardholderName: string;
  cardNumber: string;
  expiry: string;
  cvv: string;
  referenceYear?: number;
  referenceMonth?: number;
}): { valid: boolean; errors: Record<string, string>; last4: string; brand: string } {
  const errors: Record<string, string> = {};
  const digits = input.cardNumber.replace(/\D/g, '');
  const brand = detectCardBrand(digits);

  if (input.cardholderName.trim().length < 2) {
    errors.cardholderName = 'Enter the cardholder name as shown on the card.';
  }

  if (!isValidCardLuhn(digits)) {
    errors.cardNumber = 'Enter a valid 16-digit card number.';
  }

  const expiryMatch = input.expiry.trim().match(/^(\d{2})\/(\d{2})$/);
  if (!expiryMatch) {
    errors.expiry = 'Use MM/YY format.';
  } else {
    const month = Number(expiryMatch[1]);
    const year = 2000 + Number(expiryMatch[2]);
    const now = new Date();
    const refYear = input.referenceYear ?? now.getFullYear();
    const refMonth = input.referenceMonth ?? now.getMonth() + 1;
    if (month < 1 || month > 12) {
      errors.expiry = 'Month must be between 01 and 12.';
    } else if (year < refYear || (year === refYear && month < refMonth)) {
      errors.expiry = 'This card has expired.';
    }
  }

  const cvvDigits = input.cvv.replace(/\D/g, '');
  const expectedCvvLen = brand === 'Amex' ? 4 : 3;
  if (cvvDigits.length !== expectedCvvLen) {
    errors.cvv = `Enter a valid ${expectedCvvLen}-digit security code.`;
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    last4: digits.slice(-4),
    brand,
  };
}

export function validateUpiVpa(vpa: string): { valid: boolean; error?: string; normalized: string } {
  const normalized = vpa.trim().toLowerCase();
  if (!normalized) {
    return { valid: false, error: 'Enter a UPI ID (e.g. patient.name@okhdfcbank).', normalized };
  }
  if (!BLUEPRINT_LIMITS.upiVpaRegex.test(normalized)) {
    return {
      valid: false,
      error: 'Enter a valid UPI VPA format like name@okicici or mobile@ybl.',
      normalized,
    };
  }
  return { valid: true, normalized };
}

export function buildUpiPaymentUri(params: {
  merchantVpa: string;
  merchantName: string;
  amountCents: number;
  invoiceNumber: string;
}): string {
  const amount = (Math.max(0, params.amountCents) / 100).toFixed(2);
  const query = new URLSearchParams({
    pa: params.merchantVpa,
    pn: params.merchantName,
    am: amount,
    cu: 'USD',
    tn: `Hospital Invoice ${params.invoiceNumber}`,
  });
  return `upi://pay?${query.toString()}`;
}

export function computeHospitalMetrics(params: {
  patients: PatientRecord[];
  appointments: AppointmentRecord[];
  invoices: InvoiceRecord[];
  unreadThreadsCount: number;
  todayIso: string;
}) {
  const activePatients = params.patients.filter((p) => p.status !== 'Discharged').length;
  const todaysAppointments = params.appointments.filter(
    (a) => a.date === params.todayIso && a.status !== 'Cancelled',
  ).length;
  const checkedInCount = params.appointments.filter((a) => a.status === 'Checked In').length;
  const totalCollectedCents = params.invoices.reduce((sum, inv) => sum + inv.paidCents, 0);
  const totalInsurancePendingCents = params.invoices
    .filter((inv) => inv.claimStatus === 'Submitted' || inv.claimStatus === 'Approved')
    .reduce((sum, inv) => sum + inv.insuranceCoveredCents, 0);
  const totalPatientOutstandingCents = params.invoices
    .filter((inv) => inv.status !== 'Paid')
    .reduce((sum, inv) => sum + Math.max(0, inv.patientDueCents - inv.paidCents), 0);

  return {
    activePatients,
    totalPatients: params.patients.length,
    todaysAppointments,
    checkedInCount,
    unreadThreadsCount: params.unreadThreadsCount,
    totalCollectedCents,
    totalInsurancePendingCents,
    totalPatientOutstandingCents,
  };
}

export function getPatientAge(dobIso: string, referenceYear = 2026): number {
  const year = Number(dobIso.slice(0, 4));
  if (!Number.isFinite(year) || year < 1900 || year > referenceYear) return 0;
  return referenceYear - year;
}
