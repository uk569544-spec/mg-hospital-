import React, { useMemo, useState } from 'react';
import { Activity, Edit3, Search, ShieldCheck, X } from 'lucide-react';
import { HOSPITAL_DOCTORS, INSURANCE_PROVIDERS } from '../data/seedData';
import type { BloodGroup, Gender, PatientRecord, PatientStatus } from '../types/hospital';
import type { NewPatientInput, UpdateVitalsInput } from '../hooks/useHospitalStore';
import { formatCurrency, getPatientAge } from '../utils/hospitalLogic';

interface PatientsViewProps {
  patients: PatientRecord[];
  onRegisterPatient: (input: NewPatientInput) => Promise<PatientRecord>;
  onUpdateVitals: (patientId: string, input: UpdateVitalsInput) => Promise<void>;
  onStartMessageWithPatient: (patient: PatientRecord) => void;
  onBookForPatient: (patient: PatientRecord) => void;
  externalOpenRegister?: boolean;
  onConsumeExternalOpenRegister?: () => void;
}

const STATUS_FILTERS: ('All' | PatientStatus)[] = ['All', 'Active', 'Inpatient', 'Follow-Up', 'Discharged'];
const BLOOD_GROUPS: BloodGroup[] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const GENDERS: Gender[] = ['Female', 'Male', 'Non-Binary', 'Prefer not to say'];

export const PatientsView: React.FC<PatientsViewProps> = ({
  patients,
  onRegisterPatient,
  onUpdateVitals,
  onStartMessageWithPatient,
  onBookForPatient,
  externalOpenRegister,
  onConsumeExternalOpenRegister,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | PatientStatus>('All');
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(patients[0]?.id ?? null);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showVitalsModal, setShowVitalsModal] = useState(false);

  // Sync external CTA trigger
  React.useEffect(() => {
    if (externalOpenRegister) {
      setShowRegisterModal(true);
      onConsumeExternalOpenRegister?.();
    }
  }, [externalOpenRegister, onConsumeExternalOpenRegister]);

  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return patients.filter((p) => {
      if (statusFilter !== 'All' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.fullName.toLowerCase().includes(q) ||
        p.mrn.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.insuranceProvider.toLowerCase().includes(q)
      );
    });
  }, [patients, searchQuery, statusFilter]);

  const selectedPatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) ?? filteredPatients[0] ?? null,
    [patients, selectedPatientId, filteredPatients],
  );

  const selectedDoctor = useMemo(
    () => HOSPITAL_DOCTORS.find((d) => d.id === selectedPatient?.primaryDoctorId) ?? HOSPITAL_DOCTORS[0],
    [selectedPatient],
  );

  // Register form state
  const [regForm, setRegForm] = useState({
    fullName: '',
    dateOfBirth: '',
    gender: 'Female' as Gender,
    bloodGroup: 'O+' as BloodGroup,
    phone: '',
    email: '',
    address: '',
    primaryDoctorId: HOSPITAL_DOCTORS[0].id,
    allergiesText: '',
    conditionsText: '',
    medicationsText: '',
    bloodPressure: '120/80 mmHg',
    heartRateBpm: '72',
    temperatureF: '98.6',
    spo2Percent: '99',
    insuranceProvider: INSURANCE_PROVIDERS[0].name,
    insurancePolicyNumber: '',
    insuranceCoveragePercent: String(INSURANCE_PROVIDERS[0].defaultCoverage),
    insuranceDeductibleDollars: String(INSURANCE_PROVIDERS[0].defaultDeductibleCents / 100),
    clinicalNotes: '',
    status: 'Active' as PatientStatus,
  });
  const [regErrors, setRegErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Vitals edit state
  const [vitalsForm, setVitalsForm] = useState({
    bloodPressure: '',
    heartRateBpm: '72',
    temperatureF: '98.6',
    spo2Percent: '99',
    allergiesText: '',
    conditionsText: '',
    medicationsText: '',
    clinicalNotes: '',
    status: 'Active' as PatientStatus,
  });
  const [vitalsError, setVitalsError] = useState<string | null>(null);

  const openVitalsEditor = (patient: PatientRecord) => {
    setVitalsForm({
      bloodPressure: patient.bloodPressure,
      heartRateBpm: String(patient.heartRateBpm),
      temperatureF: String(patient.temperatureF),
      spo2Percent: String(patient.spo2Percent),
      allergiesText: patient.allergies.join(', '),
      conditionsText: patient.conditions.join(', '),
      medicationsText: patient.medications.join(', '),
      clinicalNotes: patient.clinicalNotes,
      status: patient.status,
    });
    setVitalsError(null);
    setShowVitalsModal(true);
  };

  const handleInsurancePresetChange = (providerName: string) => {
    const preset = INSURANCE_PROVIDERS.find((p) => p.name === providerName);
    setRegForm((prev) => ({
      ...prev,
      insuranceProvider: providerName,
      insuranceCoveragePercent: preset ? String(preset.defaultCoverage) : prev.insuranceCoveragePercent,
      insuranceDeductibleDollars: preset
        ? String(preset.defaultDeductibleCents / 100)
        : prev.insuranceDeductibleDollars,
    }));
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (regForm.fullName.trim().length < 2) errs.fullName = 'Patient full name is required (min 2 characters).';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(regForm.dateOfBirth)) errs.dateOfBirth = 'Valid date of birth is required.';
    if (regForm.phone.trim().length < 7) errs.phone = 'Enter a valid phone number.';
    if (!regForm.email.includes('@') || regForm.email.trim().length < 5) errs.email = 'Enter a valid email address.';
    if (regForm.address.trim().length < 3) errs.address = 'Residential address is required.';

    const hr = Number(regForm.heartRateBpm);
    if (!Number.isFinite(hr) || hr < 20 || hr > 260) errs.heartRateBpm = 'Heart rate must be 20–260 bpm.';
    const temp = Number(regForm.temperatureF);
    if (!Number.isFinite(temp) || temp < 90 || temp > 112) errs.temperatureF = 'Temp must be 90–112 °F.';
    const spo2 = Number(regForm.spo2Percent);
    if (!Number.isFinite(spo2) || spo2 < 50 || spo2 > 100) errs.spo2Percent = 'SpO2 must be 50–100%.';

    if (
      regForm.insuranceProvider !== 'Self-Pay (No Insurance)' &&
      regForm.insurancePolicyNumber.trim().length < 3
    ) {
      errs.insurancePolicyNumber = 'Enter the insurance policy number or select Self-Pay.';
    }

    setRegErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const splitComma = (txt: string) =>
        txt
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

      const created = await onRegisterPatient({
        fullName: regForm.fullName.trim(),
        dateOfBirth: regForm.dateOfBirth,
        gender: regForm.gender,
        bloodGroup: regForm.bloodGroup,
        phone: regForm.phone.trim(),
        email: regForm.email.trim(),
        address: regForm.address.trim(),
        primaryDoctorId: regForm.primaryDoctorId,
        allergies: splitComma(regForm.allergiesText),
        conditions: splitComma(regForm.conditionsText),
        medications: splitComma(regForm.medicationsText),
        bloodPressure: regForm.bloodPressure.trim() || '120/80 mmHg',
        heartRateBpm: hr,
        temperatureF: temp,
        spo2Percent: spo2,
        insuranceProvider: regForm.insuranceProvider,
        insurancePolicyNumber: regForm.insurancePolicyNumber.trim(),
        insuranceCoveragePercent: Number(regForm.insuranceCoveragePercent) || 0,
        insuranceDeductibleCents: Math.round((Number(regForm.insuranceDeductibleDollars) || 0) * 100),
        clinicalNotes: regForm.clinicalNotes.trim(),
        status: regForm.status,
      });

      setSelectedPatientId(created.id);
      setShowRegisterModal(false);
      setRegForm((prev) => ({
        ...prev,
        fullName: '',
        dateOfBirth: '',
        phone: '',
        email: '',
        address: '',
        allergiesText: '',
        conditionsText: '',
        medicationsText: '',
        insurancePolicyNumber: '',
        clinicalNotes: '',
      }));
      setRegErrors({});
    } finally {
      setSubmitting(false);
    }
  };

  const handleVitalsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatient) return;

    const hr = Number(vitalsForm.heartRateBpm);
    const temp = Number(vitalsForm.temperatureF);
    const spo2 = Number(vitalsForm.spo2Percent);
    if (vitalsForm.bloodPressure.trim().length < 3 || !Number.isFinite(hr) || hr < 20 || hr > 260) {
      setVitalsError('Enter valid vitals (Blood pressure and heart rate 20–260 bpm).');
      return;
    }

    const splitComma = (txt: string) =>
      txt
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

    setSubmitting(true);
    try {
      await onUpdateVitals(selectedPatient.id, {
        bloodPressure: vitalsForm.bloodPressure.trim(),
        heartRateBpm: hr,
        temperatureF: Number.isFinite(temp) ? temp : 98.6,
        spo2Percent: Number.isFinite(spo2) ? spo2 : 99,
        allergies: splitComma(vitalsForm.allergiesText),
        conditions: splitComma(vitalsForm.conditionsText),
        medications: splitComma(vitalsForm.medicationsText),
        clinicalNotes: vitalsForm.clinicalNotes.trim(),
        status: vitalsForm.status,
      });
      setShowVitalsModal(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar: Search + Segmented Status Filter + Primary Action */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search patients by name, MRN, or department"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, MRN, department..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-700"
            />
          </div>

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
        </div>
      </div>

      {/* Master-Detail EMR Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Patient Roster Table */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Patient Roster ({filteredPatients.length})
            </h2>
            <span className="text-xs text-slate-500">Select a chart to inspect clinical details</span>
          </div>

          {filteredPatients.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-600 mb-3">
                No patient records match your current search or status filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('All');
                }}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 px-6">MRN</th>
                    <th className="py-2.5 px-4">Patient</th>
                    <th className="py-2.5 px-4">Department</th>
                    <th className="py-2.5 px-4">Insurance</th>
                    <th className="py-2.5 px-6 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredPatients.map((patient) => {
                    const isSelected = selectedPatient?.id === patient.id;
                    return (
                      <tr
                        key={patient.id}
                        className={`transition-colors ${
                          isSelected ? 'bg-teal-50/60' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 px-6 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {patient.mrn}
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setSelectedPatientId(patient.id)}
                            className="text-left group focus:outline-none focus-visible:underline"
                          >
                            <p className="font-medium text-slate-900 group-hover:text-teal-800">
                              {patient.fullName}
                            </p>
                            <p className="text-xs text-slate-500 tabular-nums">
                              {getPatientAge(patient.dateOfBirth)}y · {patient.gender} · {patient.bloodGroup}
                            </p>
                          </button>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {patient.department}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 max-w-[160px] truncate">
                          {patient.insuranceProvider}
                        </td>
                        <td className="py-3 px-6 text-right text-xs font-medium whitespace-nowrap">
                          <span
                            className={
                              patient.status === 'Active'
                                ? 'text-emerald-700'
                                : patient.status === 'Inpatient'
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                            }
                          >
                            {patient.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Patient Clinical Chart Detail */}
        <section className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
          {!selectedPatient ? (
            <div className="py-12 text-center">
              <p className="text-sm text-slate-500">Select a patient from the roster to open their medical chart.</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Chart Header */}
              <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-200">
                <div>
                  <p className="text-xs font-mono text-slate-500 tabular-nums">
                    {selectedPatient.mrn} · DOB {selectedPatient.dateOfBirth}
                  </p>
                  <h3 className="text-xl font-semibold text-slate-900 mt-1">
                    {selectedPatient.fullName}
                  </h3>
                  <p className="text-xs text-slate-600 mt-1">
                    {selectedPatient.gender} · Blood {selectedPatient.bloodGroup} · {selectedDoctor.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openVitalsEditor(selectedPatient)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                  Update Vitals
                </button>
              </div>

              {/* Tabular Vitals Strip */}
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 mb-3">
                  <Activity className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  Latest Clinical Vitals
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                    <p className="text-xs text-slate-500 whitespace-nowrap">BP (mmHg)</p>
                    <p className="text-sm font-semibold font-mono text-slate-900 tabular-nums mt-1">
                      {selectedPatient.bloodPressure.replace(' mmHg', '')}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                    <p className="text-xs text-slate-500">Heart Rate</p>
                    <p className="text-sm font-semibold font-mono text-slate-900 tabular-nums mt-1">
                      {selectedPatient.heartRateBpm} bpm
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                    <p className="text-xs text-slate-500">Temp</p>
                    <p className="text-sm font-semibold font-mono text-slate-900 tabular-nums mt-1">
                      {selectedPatient.temperatureF} °F
                    </p>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                    <p className="text-xs text-slate-500">SpO2</p>
                    <p className="text-sm font-semibold font-mono text-slate-900 tabular-nums mt-1">
                      {selectedPatient.spo2Percent}%
                    </p>
                  </div>
                </div>
              </div>

              {/* Clinical History Lists (Zero-Pill Clean Text) */}
              <div className="space-y-3 text-sm pt-1">
                <div className="flex justify-between gap-4 py-2 border-b border-slate-100">
                  <span className="text-xs font-medium text-slate-500 shrink-0">Allergies</span>
                  <span className="text-xs text-right text-red-700 font-medium">
                    {selectedPatient.allergies.length > 0 ? selectedPatient.allergies.join(' · ') : 'None recorded'}
                  </span>
                </div>
                <div className="flex justify-between gap-4 py-2 border-b border-slate-100">
                  <span className="text-xs font-medium text-slate-500 shrink-0">Conditions</span>
                  <span className="text-xs text-right text-slate-800">
                    {selectedPatient.conditions.length > 0 ? selectedPatient.conditions.join(' · ') : 'None recorded'}
                  </span>
                </div>
                <div className="flex justify-between gap-4 py-2 border-b border-slate-100">
                  <span className="text-xs font-medium text-slate-500 shrink-0">Medications</span>
                  <span className="text-xs text-right text-slate-800">
                    {selectedPatient.medications.length > 0 ? selectedPatient.medications.join(' · ') : 'None active'}
                  </span>
                </div>
                <div className="flex justify-between gap-4 py-2 border-b border-slate-100">
                  <span className="text-xs font-medium text-slate-500 shrink-0">Contact</span>
                  <span className="text-xs text-right text-slate-700">
                    {selectedPatient.phone} · {selectedPatient.email}
                  </span>
                </div>
              </div>

              {/* Insurance Coverage Summary */}
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200/80">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 mb-2">
                  <ShieldCheck className="w-4 h-4 text-teal-700" aria-hidden="true" />
                  Insurance Billing Profile
                </div>
                <p className="text-sm font-medium text-slate-900">{selectedPatient.insuranceProvider}</p>
                <p className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                  {selectedPatient.insurancePolicyNumber
                    ? `Policy ${selectedPatient.insurancePolicyNumber} · ${selectedPatient.insuranceCoveragePercent}% coverage · Deductible ${formatCurrency(selectedPatient.insuranceDeductibleCents)}`
                    : 'Self-pay patient · No active third-party policy'}
                </p>
              </div>

              {/* Physician Notes */}
              <div>
                <p className="text-xs font-semibold text-slate-900 mb-1.5">Clinical Notes</p>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {selectedPatient.clinicalNotes || 'No clinical progress notes recorded yet.'}
                </p>
              </div>

              {/* Quick Chart Actions */}
              <div className="flex items-center gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => onBookForPatient(selectedPatient)}
                  className="flex-1 px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
                >
                  Schedule Visit
                </button>
                <button
                  type="button"
                  onClick={() => onStartMessageWithPatient(selectedPatient)}
                  className="flex-1 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  Message Patient
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Register Patient Modal */}
      {showRegisterModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-patient-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 sticky top-0 bg-white">
              <h2 id="register-patient-title" className="text-base font-semibold text-slate-900">
                Register New Patient Record
              </h2>
              <button
                type="button"
                aria-label="Close patient registration form"
                onClick={() => setShowRegisterModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleRegisterSubmit} noValidate className="p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-fullname" className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name *
                  </label>
                  <input
                    id="reg-fullname"
                    type="text"
                    value={regForm.fullName}
                    onChange={(e) => setRegForm({ ...regForm, fullName: e.target.value })}
                    placeholder="e.g. Rohan Mehta"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                  {regErrors.fullName && <p className="text-xs text-red-700 mt-1">{regErrors.fullName}</p>}
                </div>

                <div>
                  <label htmlFor="reg-dob" className="block text-xs font-medium text-slate-700 mb-1">
                    Date of Birth *
                  </label>
                  <input
                    id="reg-dob"
                    type="date"
                    value={regForm.dateOfBirth}
                    onChange={(e) => setRegForm({ ...regForm, dateOfBirth: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                  {regErrors.dateOfBirth && <p className="text-xs text-red-700 mt-1">{regErrors.dateOfBirth}</p>}
                </div>

                <div>
                  <label htmlFor="reg-gender" className="block text-xs font-medium text-slate-700 mb-1">
                    Gender
                  </label>
                  <select
                    id="reg-gender"
                    value={regForm.gender}
                    onChange={(e) => setRegForm({ ...regForm, gender: e.target.value as Gender })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                  >
                    {GENDERS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="reg-blood" className="block text-xs font-medium text-slate-700 mb-1">
                    Blood Group
                  </label>
                  <select
                    id="reg-blood"
                    value={regForm.bloodGroup}
                    onChange={(e) => setRegForm({ ...regForm, bloodGroup: e.target.value as BloodGroup })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                  >
                    {BLOOD_GROUPS.map((bg) => (
                      <option key={bg} value={bg}>
                        {bg}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700 mb-1">
                    Phone Number *
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    value={regForm.phone}
                    onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                    placeholder="+1 (415) 555-0199"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                  {regErrors.phone && <p className="text-xs text-red-700 mt-1">{regErrors.phone}</p>}
                </div>

                <div>
                  <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 mb-1">
                    Email Address *
                  </label>
                  <input
                    id="reg-email"
                    type="email"
                    value={regForm.email}
                    onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                    placeholder="rohan.mehta@example.com"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                  {regErrors.email && <p className="text-xs text-red-700 mt-1">{regErrors.email}</p>}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-address" className="block text-xs font-medium text-slate-700 mb-1">
                    Residential Address *
                  </label>
                  <input
                    id="reg-address"
                    type="text"
                    value={regForm.address}
                    onChange={(e) => setRegForm({ ...regForm, address: e.target.value })}
                    placeholder="742 Market Street, San Francisco, CA"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                  {regErrors.address && <p className="text-xs text-red-700 mt-1">{regErrors.address}</p>}
                </div>

                <div>
                  <label htmlFor="reg-doctor" className="block text-xs font-medium text-slate-700 mb-1">
                    Primary Attending Physician
                  </label>
                  <select
                    id="reg-doctor"
                    value={regForm.primaryDoctorId}
                    onChange={(e) => setRegForm({ ...regForm, primaryDoctorId: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                  >
                    {HOSPITAL_DOCTORS.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.name} ({doc.department})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4">
                <p className="text-xs font-semibold text-slate-900 mb-3">Insurance & Billing Policy</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="reg-insurer" className="block text-xs font-medium text-slate-700 mb-1">
                      Insurance Provider
                    </label>
                    <select
                      id="reg-insurer"
                      value={regForm.insuranceProvider}
                      onChange={(e) => handleInsurancePresetChange(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                    >
                      {INSURANCE_PROVIDERS.map((prov) => (
                        <option key={prov.name} value={prov.name}>
                          {prov.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label htmlFor="reg-policy" className="block text-xs font-medium text-slate-700 mb-1">
                      Policy Number
                    </label>
                    <input
                      id="reg-policy"
                      type="text"
                      value={regForm.insurancePolicyNumber}
                      onChange={(e) => setRegForm({ ...regForm, insurancePolicyNumber: e.target.value })}
                      placeholder="e.g. BCM-551920-04"
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                    />
                    {regErrors.insurancePolicyNumber && (
                      <p className="text-xs text-red-700 mt-1">{regErrors.insurancePolicyNumber}</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="border-t border-slate-200 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="reg-allergies" className="block text-xs font-medium text-slate-700 mb-1">
                    Allergies (comma separated)
                  </label>
                  <input
                    id="reg-allergies"
                    type="text"
                    value={regForm.allergiesText}
                    onChange={(e) => setRegForm({ ...regForm, allergiesText: e.target.value })}
                    placeholder="Penicillin, Peanuts"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div>
                  <label htmlFor="reg-conditions" className="block text-xs font-medium text-slate-700 mb-1">
                    Active Conditions
                  </label>
                  <input
                    id="reg-conditions"
                    type="text"
                    value={regForm.conditionsText}
                    onChange={(e) => setRegForm({ ...regForm, conditionsText: e.target.value })}
                    placeholder="Hypertension"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>
                <div>
                  <label htmlFor="reg-meds" className="block text-xs font-medium text-slate-700 mb-1">
                    Medications
                  </label>
                  <input
                    id="reg-meds"
                    type="text"
                    value={regForm.medicationsText}
                    onChange={(e) => setRegForm({ ...regForm, medicationsText: e.target.value })}
                    placeholder="Lisinopril 10mg"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  Initial Clinical Notes
                </label>
                <textarea
                  id="reg-notes"
                  rows={2}
                  value={regForm.clinicalNotes}
                  onChange={(e) => setRegForm({ ...regForm, clinicalNotes: e.target.value })}
                  placeholder="Intake observations, chief complaint, or referral summary..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowRegisterModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
                >
                  {submitting ? 'Saving...' : 'Save Patient Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Update Vitals & Notes Modal */}
      {showVitalsModal && selectedPatient && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-vitals-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 id="update-vitals-title" className="text-base font-semibold text-slate-900">
                Update Vitals · {selectedPatient.fullName}
              </h2>
              <button
                type="button"
                aria-label="Close vitals modal"
                onClick={() => setShowVitalsModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleVitalsSubmit} className="p-6 space-y-4">
              {vitalsError && <p className="text-xs text-red-700">{vitalsError}</p>}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="vit-bp" className="block text-xs font-medium text-slate-700 mb-1">
                    Blood Pressure
                  </label>
                  <input
                    id="vit-bp"
                    type="text"
                    value={vitalsForm.bloodPressure}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, bloodPressure: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="vit-hr" className="block text-xs font-medium text-slate-700 mb-1">
                    Heart Rate (bpm)
                  </label>
                  <input
                    id="vit-hr"
                    type="number"
                    value={vitalsForm.heartRateBpm}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, heartRateBpm: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="vit-temp" className="block text-xs font-medium text-slate-700 mb-1">
                    Temperature (°F)
                  </label>
                  <input
                    id="vit-temp"
                    type="number"
                    step="0.1"
                    value={vitalsForm.temperatureF}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, temperatureF: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="vit-spo2" className="block text-xs font-medium text-slate-700 mb-1">
                    SpO2 (%)
                  </label>
                  <input
                    id="vit-spo2"
                    type="number"
                    value={vitalsForm.spo2Percent}
                    onChange={(e) => setVitalsForm({ ...vitalsForm, spo2Percent: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="vit-status" className="block text-xs font-medium text-slate-700 mb-1">
                  Care Status
                </label>
                <select
                  id="vit-status"
                  value={vitalsForm.status}
                  onChange={(e) => setVitalsForm({ ...vitalsForm, status: e.target.value as PatientStatus })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {(['Active', 'Inpatient', 'Follow-Up', 'Discharged'] as PatientStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="vit-meds" className="block text-xs font-medium text-slate-700 mb-1">
                  Active Medications (comma separated)
                </label>
                <input
                  id="vit-meds"
                  type="text"
                  value={vitalsForm.medicationsText}
                  onChange={(e) => setVitalsForm({ ...vitalsForm, medicationsText: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="vit-notes" className="block text-xs font-medium text-slate-700 mb-1">
                  Clinical Notes
                </label>
                <textarea
                  id="vit-notes"
                  rows={3}
                  value={vitalsForm.clinicalNotes}
                  onChange={(e) => setVitalsForm({ ...vitalsForm, clinicalNotes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowVitalsModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  Save Clinical Update
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
