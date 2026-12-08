import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, X } from 'lucide-react';
import { HOSPITAL_DOCTORS, TODAY_ISO } from '../data/seedData';
import type {
  AppointmentRecord,
  AppointmentStatus,
  PatientRecord,
  VisitType,
} from '../types/hospital';
import type { NewAppointmentInput } from '../hooks/useHospitalStore';
import { hasAppointmentConflict } from '../utils/hospitalLogic';

interface AppointmentsViewProps {
  appointments: AppointmentRecord[];
  patients: PatientRecord[];
  onBookAppointment: (input: NewAppointmentInput) => Promise<{ ok: boolean; error?: string }>;
  onUpdateStatus: (appointmentId: string, nextStatus: AppointmentStatus) => Promise<void>;
  preselectedDoctorId?: string | null;
  preselectedPatientId?: string | null;
  onClearPreselects?: () => void;
  externalOpenBook?: boolean;
  onConsumeExternalOpenBook?: () => void;
}

const STATUS_FILTERS: ('All' | AppointmentStatus)[] = ['All', 'Scheduled', 'Checked In', 'Completed', 'Cancelled'];
const VISIT_TYPES: VisitType[] = ['In-Person', 'Telehealth', 'Follow-Up', 'Procedure'];

export const AppointmentsView: React.FC<AppointmentsViewProps> = ({
  appointments,
  patients,
  onBookAppointment,
  onUpdateStatus,
  preselectedDoctorId,
  preselectedPatientId,
  onClearPreselects,
  externalOpenBook,
  onConsumeExternalOpenBook,
}) => {
  const [selectedDate, setSelectedDate] = useState(TODAY_ISO);
  const [statusFilter, setStatusFilter] = useState<'All' | AppointmentStatus>('All');
  const [doctorFilter, setDoctorFilter] = useState<string>('all');
  const [showBookModal, setShowBookModal] = useState(false);

  const [form, setForm] = useState({
    patientId: patients[0]?.id ?? '',
    doctorId: HOSPITAL_DOCTORS[0].id,
    date: TODAY_ISO,
    timeSlot: HOSPITAL_DOCTORS[0].availableSlots[0],
    visitType: 'In-Person' as VisitType,
    reason: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (preselectedDoctorId || preselectedPatientId) {
      const targetDoc =
        HOSPITAL_DOCTORS.find((d) => d.id === preselectedDoctorId) ?? HOSPITAL_DOCTORS[0];
      const openSlot =
        targetDoc.availableSlots.find(
          (slot) =>
            !hasAppointmentConflict(appointments, {
              doctorId: targetDoc.id,
              date: selectedDate,
              timeSlot: slot,
            }),
        ) ?? targetDoc.availableSlots[0];

      setForm((prev) => ({
        ...prev,
        patientId: preselectedPatientId || prev.patientId || patients[0]?.id || '',
        doctorId: targetDoc.id,
        date: selectedDate,
        timeSlot: openSlot,
      }));
      setFormError(null);
      setShowBookModal(true);
      onClearPreselects?.();
    }
  }, [preselectedDoctorId, preselectedPatientId, appointments, patients, selectedDate, onClearPreselects]);

  useEffect(() => {
    if (externalOpenBook) {
      setForm((prev) => ({
        ...prev,
        patientId: prev.patientId || patients[0]?.id || '',
        date: selectedDate,
      }));
      setFormError(null);
      setShowBookModal(true);
      onConsumeExternalOpenBook?.();
    }
  }, [externalOpenBook, patients, selectedDate, onConsumeExternalOpenBook]);

  const filteredAppointments = useMemo(() => {
    return appointments.filter((apt) => {
      if (selectedDate && apt.date !== selectedDate) return false;
      if (statusFilter !== 'All' && apt.status !== statusFilter) return false;
      if (doctorFilter !== 'all' && apt.doctorId !== doctorFilter) return false;
      return true;
    });
  }, [appointments, selectedDate, statusFilter, doctorFilter]);

  const activeDoctorForModal = useMemo(
    () => HOSPITAL_DOCTORS.find((d) => d.id === form.doctorId) ?? HOSPITAL_DOCTORS[0],
    [form.doctorId],
  );

  const openModalForSlot = (doctorId: string, slot: string) => {
    setForm({
      patientId: patients[0]?.id ?? '',
      doctorId,
      date: selectedDate,
      timeSlot: slot,
      visitType: 'In-Person',
      reason: '',
    });
    setFormError(null);
    setShowBookModal(true);
  };

  const handleBookSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.patientId) {
      setFormError('Select a patient to book this appointment.');
      return;
    }
    if (form.reason.trim().length < 3) {
      setFormError('Enter a brief clinical reason for the visit.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const result = await onBookAppointment({
        patientId: form.patientId,
        doctorId: form.doctorId,
        date: form.date,
        timeSlot: form.timeSlot,
        visitType: form.visitType,
        reason: form.reason.trim(),
      });
      if (!result.ok) {
        setFormError(result.error || 'Could not schedule this appointment.');
        return;
      }
      setSelectedDate(form.date);
      setShowBookModal(false);
      setForm((prev) => ({ ...prev, reason: '' }));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Scheduling Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-1.5">
            <Calendar className="w-4 h-4 text-slate-400" aria-hidden="true" />
            <input
              type="date"
              aria-label="Filter appointments by date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="text-sm text-slate-800 font-mono focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter appointments by physician"
            value={doctorFilter}
            onChange={(e) => setDoctorFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-700 focus:outline-none focus:border-teal-700"
          >
            <option value="all">All Physicians</option>
            {HOSPITAL_DOCTORS.map((doc) => (
              <option key={doc.id} value={doc.id}>
                {doc.name}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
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

      {/* Live Physician Slot Availability Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Physician Slot Availability · <span className="font-mono">{selectedDate}</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any open slot to schedule immediately; booked slots are conflict-locked
            </p>
          </div>
        </div>

        <div className="space-y-4">
          {HOSPITAL_DOCTORS.map((doc) => (
            <div
              key={doc.id}
              className="flex flex-col md:flex-row md:items-center gap-4 py-3 border-t border-slate-100 first:border-t-0 first:pt-0"
            >
              <div className="flex items-center gap-3 md:w-64 shrink-0">
                <img
                  src={doc.avatarUrl}
                  alt={doc.name}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{doc.name}</p>
                  <p className="text-xs text-slate-500 truncate">{doc.department}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {doc.availableSlots.map((slot) => {
                  const conflict = hasAppointmentConflict(appointments, {
                    doctorId: doc.id,
                    date: selectedDate,
                    timeSlot: slot,
                  });
                  return (
                    <button
                      key={slot}
                      type="button"
                      disabled={conflict}
                      onClick={() => openModalForSlot(doc.id, slot)}
                      aria-label={`${slot} with ${doc.name} — ${conflict ? 'Booked' : 'Available'}`}
                      className={`px-3 py-1.5 text-xs font-mono rounded-md border transition-colors whitespace-nowrap ${
                        conflict
                          ? 'bg-slate-100 border-slate-200 text-slate-400 line-through cursor-not-allowed'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-teal-700 hover:text-teal-800 hover:bg-teal-50/40'
                      }`}
                    >
                      {slot}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Appointments Schedule Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Scheduled Visits ({filteredAppointments.length})
          </h2>
        </div>

        {filteredAppointments.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm text-slate-600 mb-3">
              No appointments match the selected date and filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('All');
                setDoctorFilter('all');
              }}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              Show All For {selectedDate}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 px-6">Time</th>
                  <th className="py-2.5 px-4">Patient</th>
                  <th className="py-2.5 px-4">Physician</th>
                  <th className="py-2.5 px-4">Visit Details</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-6 text-right">Workflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredAppointments.map((apt) => (
                  <tr key={apt.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-6 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {apt.timeSlot}
                    </td>
                    <td className="py-3.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {apt.patientName}
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="text-slate-800 whitespace-nowrap">{apt.doctorName}</p>
                      <p className="text-xs text-slate-500">{apt.department}</p>
                    </td>
                    <td className="py-3.5 px-4 max-w-xs">
                      <p className="text-xs font-medium text-slate-700">{apt.visitType}</p>
                      <p className="text-xs text-slate-500 truncate">{apt.reason}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs font-medium whitespace-nowrap">
                      <span
                        className={
                          apt.status === 'Completed'
                            ? 'text-emerald-700'
                            : apt.status === 'Checked In'
                              ? 'text-amber-700'
                              : apt.status === 'Cancelled'
                                ? 'text-red-700'
                                : 'text-slate-700'
                        }
                      >
                        {apt.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {apt.status === 'Scheduled' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(apt.id, 'Checked In')}
                              className="px-3 py-1.5 text-xs font-medium text-teal-800 bg-teal-50 hover:bg-teal-100 rounded-md"
                            >
                              Check In
                            </button>
                            <button
                              type="button"
                              onClick={() => onUpdateStatus(apt.id, 'Cancelled')}
                              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 rounded-md"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        {apt.status === 'Checked In' && (
                          <button
                            type="button"
                            onClick={() => onUpdateStatus(apt.id, 'Completed')}
                            className="px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-md"
                          >
                            Complete Visit
                          </button>
                        )}
                        {(apt.status === 'Completed' || apt.status === 'Cancelled') && (
                          <span className="text-xs text-slate-400">Closed</span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Book Appointment Modal */}
      {showBookModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="book-appointment-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 id="book-appointment-title" className="text-base font-semibold text-slate-900">
                Schedule Clinical Appointment
              </h2>
              <button
                type="button"
                aria-label="Close appointment modal"
                onClick={() => setShowBookModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleBookSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {formError}
                </div>
              )}

              <div>
                <label htmlFor="apt-patient" className="block text-xs font-medium text-slate-700 mb-1">
                  Patient *
                </label>
                <select
                  id="apt-patient"
                  value={form.patientId}
                  onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                >
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.mrn})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="apt-doctor" className="block text-xs font-medium text-slate-700 mb-1">
                    Attending Physician *
                  </label>
                  <select
                    id="apt-doctor"
                    value={form.doctorId}
                    onChange={(e) => {
                      const nextDoc =
                        HOSPITAL_DOCTORS.find((d) => d.id === e.target.value) ?? HOSPITAL_DOCTORS[0];
                      setForm({
                        ...form,
                        doctorId: nextDoc.id,
                        timeSlot: nextDoc.availableSlots[0],
                      });
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                  >
                    {HOSPITAL_DOCTORS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} · {d.department}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="apt-type" className="block text-xs font-medium text-slate-700 mb-1">
                    Visit Format
                  </label>
                  <select
                    id="apt-type"
                    value={form.visitType}
                    onChange={(e) => setForm({ ...form, visitType: e.target.value as VisitType })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                  >
                    {VISIT_TYPES.map((vt) => (
                      <option key={vt} value={vt}>
                        {vt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="apt-date" className="block text-xs font-medium text-slate-700 mb-1">
                    Appointment Date *
                  </label>
                  <input
                    id="apt-date"
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                  />
                </div>

                <div>
                  <label htmlFor="apt-slot" className="block text-xs font-medium text-slate-700 mb-1">
                    Time Slot *
                  </label>
                  <select
                    id="apt-slot"
                    value={form.timeSlot}
                    onChange={(e) => setForm({ ...form, timeSlot: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white focus:outline-none focus:border-teal-700"
                  >
                    {activeDoctorForModal.availableSlots.map((slot) => {
                      const booked = hasAppointmentConflict(appointments, {
                        doctorId: activeDoctorForModal.id,
                        date: form.date,
                        timeSlot: slot,
                      });
                      return (
                        <option key={slot} value={slot}>
                          {slot} {booked ? '(Booked)' : '(Open)'}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="apt-reason" className="block text-xs font-medium text-slate-700 mb-1">
                  Clinical Reason for Visit *
                </label>
                <textarea
                  id="apt-reason"
                  rows={2}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="e.g. Post-diagnostic review, annual cardiac checkup..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowBookModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg"
                >
                  {submitting ? 'Booking...' : 'Confirm Appointment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
