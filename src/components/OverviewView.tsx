import React from 'react';
import { ArrowRight, Calendar, CreditCard, MessageSquare, UserPlus } from 'lucide-react';
import { HOSPITAL_ASSETS, HOSPITAL_DOCTORS } from '../data/seedData';
import type {
  AppointmentRecord,
  AppointmentStatus,
  InvoiceRecord,
  NavSection,
  PatientRecord,
} from '../types/hospital';
import { computeHospitalMetrics, formatCurrency } from '../utils/hospitalLogic';

interface OverviewViewProps {
  patients: PatientRecord[];
  appointments: AppointmentRecord[];
  invoices: InvoiceRecord[];
  unreadThreadsCount: number;
  todayIso: string;
  onNavigate: (section: NavSection) => void;
  onQuickScheduleDoctor: (doctorId: string) => void;
  onAdvanceAppointment: (appointmentId: string, nextStatus: AppointmentStatus) => void;
  onOpenInvoicePayment: (invoice: InvoiceRecord) => void;
}

function getStatusColorClass(status: string): string {
  switch (status) {
    case 'Completed':
    case 'Paid':
    case 'Settled':
    case 'Active':
      return 'text-emerald-700';
    case 'Checked In':
    case 'Claim Pending':
    case 'Partially Paid':
      return 'text-amber-700';
    case 'Cancelled':
    case 'Unpaid':
      return 'text-red-700';
    default:
      return 'text-slate-600';
  }
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  patients,
  appointments,
  invoices,
  unreadThreadsCount,
  todayIso,
  onNavigate,
  onQuickScheduleDoctor,
  onAdvanceAppointment,
  onOpenInvoicePayment,
}) => {
  const metrics = computeHospitalMetrics({
    patients,
    appointments,
    invoices,
    unreadThreadsCount,
    todayIso,
  });

  const todaysQueue = appointments.filter((a) => a.date === todayIso);
  const openInvoices = invoices.filter((inv) => inv.status !== 'Paid').slice(0, 4);

  return (
    <div className="space-y-8">
      {/* Compact Architectural Welcome Strip */}
      <section className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between bg-white">
            <div>
              <p className="text-xs font-medium text-teal-700 mb-2">
                MG Medical Center · Clinical Operations
              </p>
              <h2 className="text-2xl font-semibold tracking-tight text-slate-900 mb-2">
                Unified Patient Care, Scheduling & Financial Settlement
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
                Coordinate electronic medical charts, live physician availability, direct doctor-patient messaging, and seamless Card, UPI, and insurance billing from one clinical workbench.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-6">
              <button
                type="button"
                onClick={() => onNavigate('patients')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" aria-hidden="true" />
                Patient Records
              </button>
              <button
                type="button"
                onClick={() => onNavigate('appointments')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Calendar className="w-4 h-4" aria-hidden="true" />
                Manage Schedule
              </button>
              <button
                type="button"
                onClick={() => onNavigate('billing')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <CreditCard className="w-4 h-4" aria-hidden="true" />
                Billing & Claims
              </button>
            </div>
          </div>
          <div className="lg:col-span-5 relative min-h-[190px] bg-gradient-to-br from-slate-800 to-teal-950">
            <img
              src={HOSPITAL_ASSETS.atrium}
              alt="MG Medical Center sunlit atrium and patient admissions desk"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent flex items-end p-5">
              <div className="text-white">
                <p className="text-xs text-slate-200">Main Campus · San Francisco</p>
                <p className="text-sm font-medium mt-0.5">
                  3 Specialty Wings · Digital Check-In & Instant Claims
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4-Column Tabular KPI Strip */}
      <section aria-label="Hospital Operational Summary" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Active Patients</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {metrics.activePatients}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.totalPatients} total charts in EMR
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Today&apos;s Appointments</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {metrics.todaysAppointments}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {metrics.checkedInCount} checked in · {todayIso}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Unread Care Threads</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {metrics.unreadThreadsCount}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('messages')}
            className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800"
          >
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            Open care inbox
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Collected Patient Revenue</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatCurrency(metrics.totalCollectedCents)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {formatCurrency(metrics.totalInsurancePendingCents)} pending insurance claims
          </p>
        </div>
      </section>

      {/* Two-Column Operations Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Today's Clinical Queue */}
        <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Today&apos;s Clinical Queue</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {todaysQueue.length} scheduled visits for {todayIso}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Full schedule
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {todaysQueue.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600 mb-3">No appointments scheduled for today.</p>
              <button
                type="button"
                onClick={() => onNavigate('appointments')}
                className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Schedule First Visit
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-2.5 pl-5 pr-3">Time</th>
                    <th className="py-2.5 px-3">Patient</th>
                    <th className="py-2.5 px-3">Physician</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 pl-3 pr-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {todaysQueue.map((apt) => (
                    <tr key={apt.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 pl-5 pr-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {apt.timeSlot}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <p className="font-medium text-slate-900">{apt.patientName}</p>
                        <p className="text-xs text-slate-500">
                          {apt.visitType} · {apt.department}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-slate-700 whitespace-nowrap">{apt.doctorName}</td>
                      <td className={`py-3 px-3 text-xs font-medium whitespace-nowrap ${getStatusColorClass(apt.status)}`}>
                        {apt.status}
                      </td>
                      <td className="py-3 pl-3 pr-5 text-right whitespace-nowrap">
                        {apt.status === 'Scheduled' && (
                          <button
                            type="button"
                            onClick={() => onAdvanceAppointment(apt.id, 'Checked In')}
                            className="px-2.5 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md transition-colors"
                          >
                            Check In
                          </button>
                        )}
                        {apt.status === 'Checked In' && (
                          <button
                            type="button"
                            onClick={() => onAdvanceAppointment(apt.id, 'Completed')}
                            className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md transition-colors"
                          >
                            Complete Visit
                          </button>
                        )}
                        {(apt.status === 'Completed' || apt.status === 'Cancelled') && (
                          <span className="text-xs text-slate-400">Finalized</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Open Invoices & Insurance Claims */}
        <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Pending Billing & Claims</h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {formatCurrency(metrics.totalPatientOutstandingCents)} patient balance due
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('billing')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
            >
              Billing center
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {openInvoices.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm text-slate-600">All hospital invoices are settled.</p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {openInvoices.map((inv) => {
                const patientBalance = Math.max(0, inv.patientDueCents - inv.paidCents);
                return (
                  <li key={inv.id} className="px-6 py-4 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{inv.patientName}</p>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        <span className="font-mono">{inv.invoiceNumber}</span> · {inv.insuranceProvider}
                      </p>
                      <p className={`text-xs font-medium mt-1 ${getStatusColorClass(inv.status)}`}>
                        {inv.status} · Claim: {inv.claimStatus}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                        {formatCurrency(patientBalance)}
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenInvoicePayment(inv)}
                        className="mt-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap"
                      >
                        Settle / Claim
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Attending Physicians Directory */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900">Attending Physicians On Duty</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Direct scheduling across General Medicine, Dermatology, and Outpatient Medicine
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {HOSPITAL_DOCTORS.map((docProfile) => {
            const bookedToday = appointments.filter(
              (a) => a.doctorId === docProfile.id && a.date === todayIso && a.status !== 'Cancelled',
            ).length;
            return (
              <div
                key={docProfile.id}
                className="flex items-start gap-4 p-4 rounded-lg border border-slate-200 bg-slate-50/40"
              >
                <div className="w-14 h-14 rounded-lg overflow-hidden shrink-0 bg-slate-200 border border-slate-200">
                  <img
                    src={docProfile.avatarUrl}
                    alt={`${docProfile.name}, ${docProfile.title}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-900 truncate">{docProfile.name}</p>
                  <p className="text-xs text-slate-600 truncate">{docProfile.title}</p>
                  <p className="text-xs text-slate-500 mt-1 tabular-nums">
                    {docProfile.room} · {bookedToday}/{docProfile.availableSlots.length} slots booked
                  </p>
                  <button
                    type="button"
                    onClick={() => onQuickScheduleDoctor(docProfile.id)}
                    className="mt-3 text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap"
                  >
                    Book with {docProfile.name} →
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
