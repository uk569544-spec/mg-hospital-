import React, { useState } from 'react';
import {
  Calendar,
  Cloud,
  CreditCard,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Users,
  X,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OverviewView } from './components/OverviewView';
import { PatientsView } from './components/PatientsView';
import { AppointmentsView } from './components/AppointmentsView';
import { MessagesView } from './components/MessagesView';
import { BillingView } from './components/BillingView';
import { useHospitalStore } from './hooks/useHospitalStore';
import type { InvoiceRecord, NavSection, PatientRecord } from './types/hospital';

const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'patients', label: 'Patients', icon: Users },
  { id: 'appointments', label: 'Appointments', icon: Calendar },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'billing', label: 'Billing & Claims', icon: CreditCard },
];

const SECTION_BREADCRUMBS: Record<NavSection, string> = {
  overview: 'Clinical Operations / Overview',
  patients: 'Electronic Medical Records / Patients',
  appointments: 'Clinical Scheduling / Appointments',
  messages: 'Care Communication / Messages',
  billing: 'Revenue & Claims / Billing',
};

const SECTION_SHORT_TITLES: Record<NavSection, string> = {
  overview: 'Overview',
  patients: 'Patients',
  appointments: 'Appointments',
  messages: 'Messages',
  billing: 'Billing & Claims',
};

const HEADER_CTA_LABELS: Record<NavSection, string> = {
  overview: 'Register Patient',
  patients: 'Register Patient',
  appointments: 'Book Appointment',
  messages: 'New Thread',
  billing: 'New Invoice',
};

function HospitalAppShell() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);

  // Cross-view contextual handoffs
  const [openRegisterPatientFlag, setOpenRegisterPatientFlag] = useState(false);
  const [openBookAppointmentFlag, setOpenBookAppointmentFlag] = useState(false);
  const [openNewThreadFlag, setOpenNewThreadFlag] = useState(false);
  const [openNewInvoiceFlag, setOpenNewInvoiceFlag] = useState(false);
  const [preselectDoctorId, setPreselectDoctorId] = useState<string | null>(null);
  const [preselectPatientForAppt, setPreselectPatientForAppt] = useState<string | null>(null);
  const [preselectPatientForMessage, setPreselectPatientForMessage] = useState<string | null>(null);
  const [externalInvoiceToPay, setExternalInvoiceToPay] = useState<InvoiceRecord | null>(null);

  const store = useHospitalStore(selectedThreadId);

  const handleNavigate = (section: NavSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
  };

  const handleQuickScheduleDoctor = (doctorId: string) => {
    setPreselectDoctorId(doctorId);
    setActiveSection('appointments');
  };

  const handleBookForPatient = (patient: PatientRecord) => {
    setPreselectPatientForAppt(patient.id);
    setPreselectDoctorId(patient.primaryDoctorId);
    setActiveSection('appointments');
  };

  const handleStartMessageWithPatient = (patient: PatientRecord) => {
    setPreselectPatientForMessage(patient.id);
    setActiveSection('messages');
  };

  const handleOpenInvoicePayment = (invoice: InvoiceRecord) => {
    setExternalInvoiceToPay(invoice);
    setActiveSection('billing');
  };

  const handlePrimaryHeaderAction = () => {
    if (activeSection === 'appointments') {
      setOpenBookAppointmentFlag(true);
      return;
    }
    if (activeSection === 'messages') {
      setOpenNewThreadFlag(true);
      return;
    }
    if (activeSection === 'billing') {
      setOpenNewInvoiceFlag(true);
      return;
    }
    setActiveSection('patients');
    setOpenRegisterPatientFlag(true);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-white">
      {/* Brand Wordmark */}
      <div className="px-6 h-16 flex items-center justify-between border-b border-slate-200 shrink-0">
        <a
          href="#overview"
          onClick={(e) => {
            e.preventDefault();
            handleNavigate('overview');
          }}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap"
        >
          MG Medical
        </a>
        <button
          type="button"
          aria-label="Close navigation drawer"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>
      </div>

      {/* Primary Sidebar Navigation */}
      <nav aria-label="Hospital workspace sections" className="flex-1 px-3 py-5 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => handleNavigate(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-teal-50 text-teal-800'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-teal-700' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </span>
              {item.id === 'messages' && store.unreadThreadsCount > 0 && (
                <span className="text-xs font-mono font-semibold text-teal-700 tabular-nums">
                  {store.unreadThreadsCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Account & Firestore Cloud Persistence Footer */}
      <div className="p-4 border-t border-slate-200 space-y-3 bg-slate-50/60">
        {store.isCloudMode && store.user ? (
          <>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {store.user.displayName || 'Hospital Operator'}
              </p>
              <p className="text-xs text-slate-500 truncate">{store.user.email}</p>
              <p className="text-xs text-teal-700 font-medium mt-1 flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Cloud sync active
              </p>
            </div>
            {store.patients.length === 0 && !store.cloudLoading && (
              <button
                type="button"
                disabled={store.seedingCloud}
                onClick={() => void store.seedDemoCloudData()}
                className="w-full px-3 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors"
              >
                {store.seedingCloud ? 'Loading sample data...' : 'Load Sample Hospital Data'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void store.handleSignOut()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </>
        ) : (
          <>
            <div>
              <p className="text-xs font-semibold text-slate-900">Cloud Database Sync</p>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Previewing locally. Sign in with Google to sync records across devices.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void store.handleGoogleSignIn()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-900 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              Sign In with Google
            </button>
            {store.authError && <p className="text-xs text-red-700">{store.authError}</p>}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-[252px] shrink-0 border-r border-slate-200 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] h-full border-r border-slate-200 z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (Strict SaaS Contract: Breadcrumb Left, 1 Primary Action Right) */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </button>
            <h1 className="text-sm font-medium text-slate-700 truncate">
              <span className="sm:hidden">{SECTION_SHORT_TITLES[activeSection]}</span>
              <span className="hidden sm:inline">{SECTION_BREADCRUMBS[activeSection]}</span>
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handlePrimaryHeaderAction}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {HEADER_CTA_LABELS[activeSection]}
            </button>
          </div>
        </header>

        {/* Action Feedback Banner */}
        {store.actionFeedback && (
          <div
            role="status"
            aria-live="polite"
            className="bg-teal-50 border-b border-teal-200 px-4 sm:px-8 py-2.5 text-xs font-medium text-teal-900"
          >
            {store.actionFeedback}
          </div>
        )}

        {/* Active Clinical Module Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-[1440px] w-full mx-auto">
          {store.isCloudMode && store.cloudLoading ? (
            <div className="space-y-4" aria-label="Loading hospital workspace">
              <div className="h-32 bg-white border border-slate-200 rounded-xl animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
                <div className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
              </div>
            </div>
          ) : (
            <>
              {activeSection === 'overview' && (
                <OverviewView
                  patients={store.patients}
                  appointments={store.appointments}
                  invoices={store.invoices}
                  unreadThreadsCount={store.unreadThreadsCount}
                  todayIso={store.todayIso}
                  onNavigate={handleNavigate}
                  onQuickScheduleDoctor={handleQuickScheduleDoctor}
                  onAdvanceAppointment={store.updateAppointmentStatus}
                  onOpenInvoicePayment={handleOpenInvoicePayment}
                />
              )}

              {activeSection === 'patients' && (
                <PatientsView
                  patients={store.patients}
                  onRegisterPatient={store.registerPatient}
                  onUpdateVitals={store.updatePatientVitals}
                  onStartMessageWithPatient={handleStartMessageWithPatient}
                  onBookForPatient={handleBookForPatient}
                  externalOpenRegister={openRegisterPatientFlag}
                  onConsumeExternalOpenRegister={() => setOpenRegisterPatientFlag(false)}
                />
              )}

              {activeSection === 'appointments' && (
                <AppointmentsView
                  appointments={store.appointments}
                  patients={store.patients}
                  onBookAppointment={store.bookAppointment}
                  onUpdateStatus={store.updateAppointmentStatus}
                  preselectedDoctorId={preselectDoctorId}
                  preselectedPatientId={preselectPatientForAppt}
                  onClearPreselects={() => {
                    setPreselectDoctorId(null);
                    setPreselectPatientForAppt(null);
                  }}
                  externalOpenBook={openBookAppointmentFlag}
                  onConsumeExternalOpenBook={() => setOpenBookAppointmentFlag(false)}
                />
              )}

              {activeSection === 'messages' && (
                <MessagesView
                  threads={store.threads}
                  messagesByThread={store.messagesByThread}
                  patients={store.patients}
                  selectedThreadId={selectedThreadId}
                  onSelectThread={setSelectedThreadId}
                  onCreateThread={store.createThread}
                  onSendMessage={store.sendMessage}
                  onMarkThreadRead={store.markThreadRead}
                  preselectedPatientId={preselectPatientForMessage}
                  onClearPreselectPatient={() => setPreselectPatientForMessage(null)}
                  externalOpenNewThread={openNewThreadFlag}
                  onConsumeExternalOpenNewThread={() => setOpenNewThreadFlag(false)}
                />
              )}

              {activeSection === 'billing' && (
                <BillingView
                  invoices={store.invoices}
                  patients={store.patients}
                  onCreateInvoice={store.createInvoice}
                  onSettlePayment={store.settleInvoicePayment}
                  onUpdateInsuranceClaim={store.submitOrAdvanceInsuranceClaim}
                  externalInvoiceToPay={externalInvoiceToPay}
                  onConsumeExternalInvoice={() => setExternalInvoiceToPay(null)}
                  externalOpenCreateInvoice={openNewInvoiceFlag}
                  onConsumeExternalOpenCreateInvoice={() => setOpenNewInvoiceFlag(false)}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HospitalAppShell />
    </ErrorBoundary>
  );
}
