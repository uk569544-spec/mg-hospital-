export type Gender = 'Female' | 'Male' | 'Non-Binary' | 'Prefer not to say';
export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-';
export type PatientStatus = 'Active' | 'Inpatient' | 'Discharged' | 'Follow-Up';
export type VisitType = 'In-Person' | 'Telehealth' | 'Follow-Up' | 'Procedure';
export type AppointmentStatus = 'Scheduled' | 'Checked In' | 'Completed' | 'Cancelled';
export type SenderRole = 'doctor' | 'patient' | 'care_team';
export type MessageCategory = 'Clinical Note' | 'Lab Update' | 'Prescription' | 'General';
export type ServiceCategory = 'Consultation' | 'Diagnostics' | 'Procedure' | 'Pharmacy' | 'Inpatient';
export type PaymentMethod =
  | 'None'
  | 'Card'
  | 'UPI'
  | 'Insurance'
  | 'Insurance + Card'
  | 'Insurance + UPI';
export type ClaimStatus = 'Not Submitted' | 'Submitted' | 'Approved' | 'Settled';
export type InvoiceStatus = 'Unpaid' | 'Claim Pending' | 'Partially Paid' | 'Paid';

export type NavSection = 'overview' | 'patients' | 'appointments' | 'messages' | 'billing';

export interface DoctorProfile {
  id: string;
  name: string;
  title: string;
  department: string;
  avatarUrl: string;
  consultationFeeCents: number;
  room: string;
  availableSlots: string[];
}

export interface PatientRecord {
  id: string;
  ownerId: string;
  mrn: string;
  fullName: string;
  dateOfBirth: string;
  gender: Gender;
  bloodGroup: BloodGroup;
  phone: string;
  email: string;
  address: string;
  primaryDoctorId: string;
  department: string;
  allergies: string[];
  conditions: string[];
  medications: string[];
  bloodPressure: string;
  heartRateBpm: number;
  temperatureF: number;
  spo2Percent: number;
  insuranceProvider: string;
  insurancePolicyNumber: string;
  insuranceCoveragePercent: number;
  insuranceDeductibleCents: number;
  clinicalNotes: string;
  status: PatientStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AppointmentRecord {
  id: string;
  ownerId: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  department: string;
  date: string;
  timeSlot: string;
  visitType: VisitType;
  reason: string;
  status: AppointmentStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadRecord {
  id: string;
  ownerId: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  subject: string;
  lastMessagePreview: string;
  unreadCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ThreadMessageRecord {
  id: string;
  ownerId: string;
  threadId: string;
  senderRole: SenderRole;
  senderName: string;
  category: MessageCategory;
  body: string;
  createdAt: string;
}

export interface InvoiceRecord {
  id: string;
  ownerId: string;
  invoiceNumber: string;
  patientId: string;
  patientName: string;
  description: string;
  serviceCategory: ServiceCategory;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  insuranceProvider: string;
  insurancePolicyNumber: string;
  insuranceCoveredCents: number;
  patientDueCents: number;
  paidCents: number;
  paymentMethod: PaymentMethod;
  paymentReference: string;
  upiVpa: string;
  cardLast4: string;
  claimStatus: ClaimStatus;
  claimReference: string;
  status: InvoiceStatus;
  dueDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface InsuranceSplitResult {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  deductibleAppliedCents: number;
  insuranceCoveredCents: number;
  patientDueCents: number;
}
