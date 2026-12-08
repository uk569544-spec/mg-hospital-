import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUpiPaymentUri,
  calculateInsuranceSplit,
  compareAppointmentsChronologically,
  detectCardBrand,
  hasAppointmentConflict,
  isValidCardLuhn,
  parseTimeSlotMinutes,
  sanitizeBoundedList,
  validateCardPayment,
  validateUpiVpa,
} from './hospitalLogic';

test('calculateInsuranceSplit computes deductible, insurer share, and patient co-pay accurately', () => {
  const split = calculateInsuranceSplit({
    subtotalCents: 100000, // $1,000.00
    taxRate: 0.05, // $50.00 -> total $1,050.00
    coveragePercent: 80,
    deductibleCents: 15000, // $150.00 deductible
    applyInsurance: true,
  });

  assert.equal(split.totalCents, 105000);
  assert.equal(split.deductibleAppliedCents, 15000);
  // Eligible = 105000 - 15000 = 90000; 80% = 72000
  assert.equal(split.insuranceCoveredCents, 72000);
  // Patient pays deductible (15000) + 20% coinsurance (18000) = 33000
  assert.equal(split.patientDueCents, 33000);
});

test('calculateInsuranceSplit handles self-pay without insurance', () => {
  const split = calculateInsuranceSplit({
    subtotalCents: 20000,
    taxRate: 0.05,
    coveragePercent: 80,
    deductibleCents: 5000,
    applyInsurance: false,
  });

  assert.equal(split.totalCents, 21000);
  assert.equal(split.insuranceCoveredCents, 0);
  assert.equal(split.patientDueCents, 21000);
});

test('hasAppointmentConflict blocks double-booked doctor slots but ignores cancelled appointments', () => {
  const schedule = [
    { id: 'a1', doctorId: 'doc_mahendra_kumar', date: '2026-12-08', timeSlot: '09:30 AM', status: 'Scheduled' as const },
    { id: 'a2', doctorId: 'doc_kumar_shanu', date: '2026-12-08', timeSlot: '10:00 AM', status: 'Cancelled' as const },
  ];

  assert.equal(
    hasAppointmentConflict(schedule, {
      doctorId: 'doc_mahendra_kumar',
      date: '2026-12-08',
      timeSlot: '09:30 AM',
    }),
    true,
  );

  assert.equal(
    hasAppointmentConflict(schedule, {
      doctorId: 'doc_kumar_shanu',
      date: '2026-12-08',
      timeSlot: '10:00 AM',
    }),
    false,
  );

  assert.equal(
    hasAppointmentConflict(schedule, {
      doctorId: 'doc_mahendra_kumar',
      date: '2026-12-08',
      timeSlot: '09:30 AM',
      ignoreAppointmentId: 'a1',
    }),
    false,
  );
});

test('card validation enforces Luhn checksum, expiry date, CVV length, and brand detection', () => {
  assert.equal(isValidCardLuhn('4242 4242 4242 4242'), true);
  assert.equal(isValidCardLuhn('4242 4242 4242 4243'), false);
  assert.equal(detectCardBrand('4242424242424242'), 'Visa');
  assert.equal(detectCardBrand('5555555555554444'), 'Mastercard');

  const valid = validateCardPayment({
    cardholderName: 'Aarav Patel',
    cardNumber: '4242 4242 4242 4242',
    expiry: '08/28',
    cvv: '412',
    referenceYear: 2026,
    referenceMonth: 12,
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.last4, '4242');

  const expired = validateCardPayment({
    cardholderName: 'Aarav Patel',
    cardNumber: '4242 4242 4242 4242',
    expiry: '11/26',
    cvv: '412',
    referenceYear: 2026,
    referenceMonth: 12,
  });
  assert.equal(expired.valid, false);
  assert.ok(expired.errors.expiry);
});

test('UPI VPA validator and payment URI builder work accurately', () => {
  assert.equal(validateUpiVpa('rohan.mehta@okhdfcbank').valid, true);
  assert.equal(validateUpiVpa('invalid-vpa').valid, false);
  assert.equal(validateUpiVpa('').valid, false);

  const uri = buildUpiPaymentUri({
    merchantVpa: 'mgmedical.billing@okaxis',
    merchantName: 'MG Medical Center',
    amountCents: 24550,
    invoiceNumber: 'INV-8201',
  });
  assert.ok(uri.startsWith('upi://pay?'));
  assert.ok(uri.includes('am=245.50'));
  assert.ok(uri.includes('INV-8201'));
});

test('sanitizeBoundedList trims entries and enforces Firestore array size caps', () => {
  const input = Array.from({ length: 15 }, (_, idx) => `  Allergy ${idx + 1}  `);
  const result = sanitizeBoundedList(input, 10);
  assert.equal(result.length, 10);
  assert.equal(result[0], 'Allergy 1');
});

test('parseTimeSlotMinutes and compareAppointmentsChronologically sort AM slots before PM slots', () => {
  assert.equal(parseTimeSlotMinutes('09:30 AM'), 570);
  assert.equal(parseTimeSlotMinutes('12:00 PM'), 720);
  assert.equal(parseTimeSlotMinutes('02:00 PM'), 840);
  assert.equal(parseTimeSlotMinutes('12:15 AM'), 15);

  const unsorted = [
    { date: '2026-12-07', timeSlot: '02:00 PM' },
    { date: '2026-12-07', timeSlot: '09:30 AM' },
    { date: '2026-12-07', timeSlot: '03:30 PM' },
    { date: '2026-12-07', timeSlot: '11:00 AM' },
    { date: '2026-12-07', timeSlot: '10:30 AM' },
    { date: '2026-12-08', timeSlot: '09:00 AM' },
  ];

  const sorted = [...unsorted].sort(compareAppointmentsChronologically);
  assert.deepEqual(
    sorted.map((a) => `${a.date} ${a.timeSlot}`),
    [
      '2026-12-07 09:30 AM',
      '2026-12-07 10:30 AM',
      '2026-12-07 11:00 AM',
      '2026-12-07 02:00 PM',
      '2026-12-07 03:30 PM',
      '2026-12-08 09:00 AM',
    ],
  );
});

