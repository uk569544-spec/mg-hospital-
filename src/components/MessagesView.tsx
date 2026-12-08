import React, { useEffect, useMemo, useState } from 'react';
import { Search, Send, X } from 'lucide-react';
import { CLINICAL_TEMPLATES, HOSPITAL_DOCTORS } from '../data/seedData';
import type {
  MessageCategory,
  PatientRecord,
  SenderRole,
  ThreadMessageRecord,
  ThreadRecord,
} from '../types/hospital';

interface MessagesViewProps {
  threads: ThreadRecord[];
  messagesByThread: Record<string, ThreadMessageRecord[]>;
  patients: PatientRecord[];
  selectedThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  onCreateThread: (params: {
    patientId: string;
    doctorId: string;
    subject: string;
    initialMessage: string;
    category: MessageCategory;
  }) => Promise<ThreadRecord | null>;
  onSendMessage: (params: {
    threadId: string;
    senderRole: SenderRole;
    senderName: string;
    category: MessageCategory;
    body: string;
  }) => Promise<void>;
  onMarkThreadRead: (threadId: string) => Promise<void>;
  preselectedPatientId?: string | null;
  onClearPreselectPatient?: () => void;
  externalOpenNewThread?: boolean;
  onConsumeExternalOpenNewThread?: () => void;
}

const MESSAGE_CATEGORIES: MessageCategory[] = ['Clinical Note', 'Lab Update', 'Prescription', 'General'];

function formatShortTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

export const MessagesView: React.FC<MessagesViewProps> = ({
  threads,
  messagesByThread,
  patients,
  selectedThreadId,
  onSelectThread,
  onCreateThread,
  onSendMessage,
  onMarkThreadRead,
  preselectedPatientId,
  onClearPreselectPatient,
  externalOpenNewThread,
  onConsumeExternalOpenNewThread,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [composerText, setComposerText] = useState('');
  const [composerCategory, setComposerCategory] = useState<MessageCategory>('Clinical Note');
  const [composerRole, setComposerRole] = useState<SenderRole>('doctor');
  const [sending, setSending] = useState(false);

  const [showNewThreadModal, setShowNewThreadModal] = useState(false);
  const [newThreadForm, setNewThreadForm] = useState({
    patientId: patients[0]?.id ?? '',
    doctorId: HOSPITAL_DOCTORS[0].id,
    subject: '',
    category: 'Clinical Note' as MessageCategory,
    initialMessage: '',
  });
  const [newThreadError, setNewThreadError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedThreadId && threads.length > 0) {
      onSelectThread(threads[0].id);
    }
  }, [selectedThreadId, threads, onSelectThread]);

  useEffect(() => {
    if (externalOpenNewThread) {
      setNewThreadForm((prev) => ({
        ...prev,
        patientId: prev.patientId || patients[0]?.id || '',
      }));
      setNewThreadError(null);
      setShowNewThreadModal(true);
      onConsumeExternalOpenNewThread?.();
    }
  }, [externalOpenNewThread, patients, onConsumeExternalOpenNewThread]);

  useEffect(() => {
    if (preselectedPatientId) {
      const existingThread = threads.find((t) => t.patientId === preselectedPatientId);
      if (existingThread) {
        onSelectThread(existingThread.id);
      } else {
        const pat = patients.find((p) => p.id === preselectedPatientId);
        setNewThreadForm({
          patientId: preselectedPatientId,
          doctorId: pat?.primaryDoctorId || HOSPITAL_DOCTORS[0].id,
          subject: '',
          category: 'Clinical Note',
          initialMessage: '',
        });
        setShowNewThreadModal(true);
      }
      onClearPreselectPatient?.();
    }
  }, [preselectedPatientId, threads, patients, onSelectThread, onClearPreselectPatient]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter(
      (t) =>
        t.patientName.toLowerCase().includes(q) ||
        t.doctorName.toLowerCase().includes(q) ||
        t.subject.toLowerCase().includes(q),
    );
  }, [threads, searchQuery]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === selectedThreadId) ?? filteredThreads[0] ?? null,
    [threads, selectedThreadId, filteredThreads],
  );

  const activeMessages = useMemo(
    () => (activeThread ? messagesByThread[activeThread.id] || [] : []),
    [activeThread, messagesByThread],
  );

  const activePatient = useMemo(
    () => (activeThread ? patients.find((p) => p.id === activeThread.patientId) ?? null : null),
    [activeThread, patients],
  );

  const activeDoctor = useMemo(
    () => (activeThread ? HOSPITAL_DOCTORS.find((d) => d.id === activeThread.doctorId) ?? HOSPITAL_DOCTORS[0] : null),
    [activeThread],
  );

  const handleSelectThread = (thread: ThreadRecord) => {
    onSelectThread(thread.id);
    if (thread.unreadCount > 0) {
      void onMarkThreadRead(thread.id);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !composerText.trim()) return;
    setSending(true);
    try {
      const senderName =
        composerRole === 'patient'
          ? activeThread.patientName
          : composerRole === 'care_team'
            ? 'MG Care Desk'
            : activeThread.doctorName;
      await onSendMessage({
        threadId: activeThread.id,
        senderRole: composerRole,
        senderName,
        category: composerCategory,
        body: composerText.trim(),
      });
      setComposerText('');
    } finally {
      setSending(false);
    }
  };

  const handleCreateThreadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newThreadForm.patientId) {
      setNewThreadError('Select a patient.');
      return;
    }
    if (newThreadForm.subject.trim().length < 2) {
      setNewThreadError('Enter a subject line for this care conversation.');
      return;
    }
    if (newThreadForm.initialMessage.trim().length < 2) {
      setNewThreadError('Enter an opening message.');
      return;
    }
    setSending(true);
    setNewThreadError(null);
    try {
      const created = await onCreateThread({
        patientId: newThreadForm.patientId,
        doctorId: newThreadForm.doctorId,
        subject: newThreadForm.subject.trim(),
        category: newThreadForm.category,
        initialMessage: newThreadForm.initialMessage.trim(),
      });
      if (created) {
        onSelectThread(created.id);
        setShowNewThreadModal(false);
        setNewThreadForm((prev) => ({ ...prev, subject: '', initialMessage: '' }));
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[640px]">
      {/* Left Column: Conversation List */}
      <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
        <div className="p-4 border-b border-slate-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Care Conversations</h2>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {filteredThreads.length} {filteredThreads.length === 1 ? 'thread' : 'threads'}
            </span>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              aria-label="Search clinical message threads"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search patient, doctor, topic..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-teal-700"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {filteredThreads.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-xs text-slate-500">No care conversations found.</p>
            </div>
          ) : (
            filteredThreads.map((thread) => {
              const isActive = activeThread?.id === thread.id;
              return (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => handleSelectThread(thread)}
                  className={`w-full text-left px-4 py-3.5 transition-colors block ${
                    isActive ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-slate-900 truncate">
                      {thread.patientName}
                    </span>
                    {thread.unreadCount > 0 && (
                      <span className="text-xs font-mono font-semibold text-teal-700 tabular-nums shrink-0">
                        {thread.unreadCount} unread
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {thread.doctorName} · {thread.subject}
                  </p>
                  <p className="text-xs text-slate-600 mt-1.5 line-clamp-2 leading-relaxed">
                    {thread.lastMessagePreview}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Column: Active Clinical Thread */}
      <section className="lg:col-span-8 flex flex-col">
        {!activeThread ? (
          <div className="flex-1 flex items-center justify-center p-10 text-center">
            <div>
              <p className="text-sm font-medium text-slate-700">No conversation selected</p>
              <p className="text-xs text-slate-500 mt-1">
                Select a patient thread or start a new clinical conversation.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Thread Header + Clinical Context */}
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {activeDoctor && (
                  <img
                    src={activeDoctor.avatarUrl}
                    alt={activeDoctor.name}
                    referrerPolicy="no-referrer"
                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                )}
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-slate-900 truncate">
                    {activeThread.patientName} — {activeThread.subject}
                  </h3>
                  <p className="text-xs text-slate-500 truncate">
                    {activeThread.doctorName}
                    {activePatient
                      ? ` · ${activePatient.mrn} · Blood ${activePatient.bloodGroup} · Allergies: ${activePatient.allergies.join(', ') || 'None'}`
                      : ''}
                  </p>
                </div>
              </div>
              {activeThread.unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void onMarkThreadRead(activeThread.id)}
                  className="text-xs font-medium text-teal-700 hover:text-teal-800 whitespace-nowrap shrink-0"
                >
                  Mark as read
                </button>
              )}
            </div>

            {/* Message Feed */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-slate-50/40">
              {activeMessages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  No messages in this thread yet. Send an update below.
                </p>
              ) : (
                activeMessages.map((msg) => {
                  const isPatient = msg.senderRole === 'patient';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isPatient ? 'items-start' : 'items-end'}`}
                    >
                      <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
                        <span className="font-medium text-slate-700">{msg.senderName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{msg.category}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatShortTime(msg.createdAt)}</span>
                      </div>
                      <div
                        className={`max-w-xl rounded-xl px-4 py-3 text-sm leading-relaxed border ${
                          isPatient
                            ? 'bg-white border-slate-200 text-slate-800'
                            : 'bg-teal-700 border-teal-700 text-white'
                        }`}
                      >
                        {msg.body}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Composer & Quick Clinical Templates */}
            <div className="p-4 border-t border-slate-200 bg-white space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-500">Templates:</span>
                  {CLINICAL_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.label}
                      type="button"
                      onClick={() => {
                        setComposerText(tpl.text);
                        setComposerCategory(tpl.category);
                        setComposerRole('doctor');
                      }}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    aria-label="Message sender role"
                    value={composerRole}
                    onChange={(e) => setComposerRole(e.target.value as SenderRole)}
                    className="px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700"
                  >
                    <option value="doctor">Send as {activeThread.doctorName}</option>
                    <option value="care_team">Send as Care Team</option>
                    <option value="patient">Reply as {activeThread.patientName}</option>
                  </select>
                  <select
                    aria-label="Message clinical category"
                    value={composerCategory}
                    onChange={(e) => setComposerCategory(e.target.value as MessageCategory)}
                    className="px-2.5 py-1 text-xs bg-slate-50 border border-slate-200 rounded-md text-slate-700"
                  >
                    {MESSAGE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <form onSubmit={handleSend} className="flex items-end gap-3">
                <div className="flex-1">
                  <label htmlFor="care-message-input" className="sr-only">
                    Write a clinical message
                  </label>
                  <textarea
                    id="care-message-input"
                    rows={2}
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    placeholder="Write a care update, lab interpretation, or prescription instruction..."
                    className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-teal-700 resize-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={sending || !composerText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  Send
                </button>
              </form>
            </div>
          </>
        )}
      </section>

      {/* New Thread Modal */}
      {showNewThreadModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-thread-title"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 id="new-thread-title" className="text-base font-semibold text-slate-900">
                Start Doctor-Patient Conversation
              </h2>
              <button
                type="button"
                aria-label="Close new thread modal"
                onClick={() => setShowNewThreadModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateThreadSubmit} className="p-6 space-y-4">
              {newThreadError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                  {newThreadError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="nt-patient" className="block text-xs font-medium text-slate-700 mb-1">
                    Patient *
                  </label>
                  <select
                    id="nt-patient"
                    value={newThreadForm.patientId}
                    onChange={(e) => setNewThreadForm({ ...newThreadForm, patientId: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.fullName} ({p.mrn})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="nt-doctor" className="block text-xs font-medium text-slate-700 mb-1">
                    Physician *
                  </label>
                  <select
                    id="nt-doctor"
                    value={newThreadForm.doctorId}
                    onChange={(e) => setNewThreadForm({ ...newThreadForm, doctorId: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {HOSPITAL_DOCTORS.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="nt-subject" className="block text-xs font-medium text-slate-700 mb-1">
                    Subject *
                  </label>
                  <input
                    id="nt-subject"
                    type="text"
                    value={newThreadForm.subject}
                    onChange={(e) => setNewThreadForm({ ...newThreadForm, subject: e.target.value })}
                    placeholder="e.g. Post-Visit Medication Adjustments"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label htmlFor="nt-category" className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    id="nt-category"
                    value={newThreadForm.category}
                    onChange={(e) =>
                      setNewThreadForm({ ...newThreadForm, category: e.target.value as MessageCategory })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {MESSAGE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="nt-body" className="block text-xs font-medium text-slate-700 mb-1">
                  Message *
                </label>
                <textarea
                  id="nt-body"
                  rows={3}
                  value={newThreadForm.initialMessage}
                  onChange={(e) => setNewThreadForm({ ...newThreadForm, initialMessage: e.target.value })}
                  placeholder="Write your clinical note or care follow-up..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowNewThreadModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="px-4 py-2 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                >
                  Create Thread
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
