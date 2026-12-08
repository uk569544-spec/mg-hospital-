import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, signInWithGoogle, signOutAccount } from '../firebase';
import { createSeedDataset, HOSPITAL_DOCTORS, TODAY_ISO } from '../data/seedData';
import type {
  AppointmentRecord,
  AppointmentStatus,
  ClaimStatus,
  InvoiceRecord,
  MessageCategory,
  PatientRecord,
  PaymentMethod,
  SenderRole,
  ServiceCategory,
  ThreadMessageRecord,
  ThreadRecord,
  VisitType,
} from '../types/hospital';
import {
  BLUEPRINT_LIMITS,
  calculateInsuranceSplit,
  clampString,
  compareAppointmentsChronologically,
  generateId,
  generateInvoiceNumber,
  generateMrn,
  generateReference,
  hasAppointmentConflict,
  sanitizeBoundedList,
} from '../utils/hospitalLogic';

const LOCAL_STORAGE_KEY = 'mg_medical_state_v2';
const LOCAL_OWNER_ID = 'local_preview_operator';

interface LocalSnapshot {
  patients: PatientRecord[];
  appointments: AppointmentRecord[];
  threads: ThreadRecord[];
  messages: Record<string, ThreadMessageRecord[]>;
  invoices: InvoiceRecord[];
}

function loadLocalState(): LocalSnapshot {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalSnapshot;
      if (
        Array.isArray(parsed.patients) &&
        Array.isArray(parsed.appointments) &&
        Array.isArray(parsed.threads) &&
        Array.isArray(parsed.invoices) &&
        parsed.messages &&
        typeof parsed.messages === 'object'
      ) {
        return parsed;
      }
    }
  } catch {
    // Fallback to deterministic seed data
  }
  return createSeedDataset(LOCAL_OWNER_ID);
}

function saveLocalState(state: LocalSnapshot) {
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors in restricted sandboxes
  }
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') {
    return val;
  }
  return new Date().toISOString();
}

export interface NewPatientInput {
  fullName: string;
  dateOfBirth: string;
  gender: PatientRecord['gender'];
  bloodGroup: PatientRecord['bloodGroup'];
  phone: string;
  email: string;
  address: string;
  primaryDoctorId: string;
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
  status: PatientRecord['status'];
}

export interface UpdateVitalsInput {
  bloodPressure: string;
  heartRateBpm: number;
  temperatureF: number;
  spo2Percent: number;
  allergies: string[];
  conditions: string[];
  medications: string[];
  clinicalNotes: string;
  status: PatientRecord['status'];
}

export interface NewAppointmentInput {
  patientId: string;
  doctorId: string;
  date: string;
  timeSlot: string;
  visitType: VisitType;
  reason: string;
}

export interface NewInvoiceInput {
  patientId: string;
  description: string;
  serviceCategory: ServiceCategory;
  subtotalCents: number;
  applyInsurance: boolean;
  dueDate: string;
}

export function useHospitalStore(selectedThreadId: string | null) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [seedingCloud, setSeedingCloud] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  const [localState, setLocalState] = useState<LocalSnapshot>(() => loadLocalState());

  const [cloudPatients, setCloudPatients] = useState<PatientRecord[]>([]);
  const [cloudAppointments, setCloudAppointments] = useState<AppointmentRecord[]>([]);
  const [cloudThreads, setCloudThreads] = useState<ThreadRecord[]>([]);
  const [cloudMessages, setCloudMessages] = useState<Record<string, ThreadMessageRecord[]>>({});
  const [cloudInvoices, setCloudInvoices] = useState<InvoiceRecord[]>([]);

  const isCloudMode = Boolean(authReady && user);
  const uid = user?.uid ?? LOCAL_OWNER_ID;

  const notify = useCallback((msg: string) => {
    setActionFeedback(msg);
  }, []);

  useEffect(() => {
    if (!actionFeedback) return;
    const timer = window.setTimeout(() => setActionFeedback(null), 4000);
    return () => window.clearTimeout(timer);
  }, [actionFeedback]);

  // Persist local preview state whenever it changes
  useEffect(() => {
    if (!isCloudMode) {
      saveLocalState(localState);
    }
  }, [isCloudMode, localState]);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && nextUser.emailVerified) {
        try {
          const userRef = doc(db, 'users', nextUser.uid);
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: nextUser.uid,
              displayName: clampString(nextUser.displayName || 'Hospital Operator', 100),
              email: clampString(nextUser.email || 'operator@mgmedical.health', 160),
              role: 'staff',
              seededDemo: false,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${nextUser.uid}`);
        }
      }
    });
    return unsubscribe;
  }, []);

  // Live Firestore subscriptions when signed in
  useEffect(() => {
    if (!isCloudMode || !user?.uid) return;
    setCloudLoading(true);
    const activeUid = user.uid;

    const patientsQ = query(collection(db, 'patients'), where('ownerId', '==', activeUid), limit(100));
    const appointmentsQ = query(collection(db, 'appointments'), where('ownerId', '==', activeUid), limit(100));
    const threadsQ = query(collection(db, 'threads'), where('ownerId', '==', activeUid), limit(100));
    const invoicesQ = query(collection(db, 'invoices'), where('ownerId', '==', activeUid), limit(100));

    let loadedCount = 0;
    const markLoaded = () => {
      loadedCount += 1;
      if (loadedCount >= 4) setCloudLoading(false);
    };

    const unsubPatients = onSnapshot(
      patientsQ,
      (snap) => {
        const list: PatientRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as Omit<PatientRecord, 'id' | 'createdAt' | 'updatedAt'>),
            id: d.id,
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        });
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setCloudPatients(list);
        markLoaded();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'patients'),
    );

    const unsubAppointments = onSnapshot(
      appointmentsQ,
      (snap) => {
        const list: AppointmentRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as Omit<AppointmentRecord, 'id' | 'createdAt' | 'updatedAt'>),
            id: d.id,
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        });
        list.sort(compareAppointmentsChronologically);
        setCloudAppointments(list);
        markLoaded();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'appointments'),
    );

    const unsubThreads = onSnapshot(
      threadsQ,
      (snap) => {
        const list: ThreadRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as Omit<ThreadRecord, 'id' | 'createdAt' | 'updatedAt'>),
            id: d.id,
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        setCloudThreads(list);
        markLoaded();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'threads'),
    );

    const unsubInvoices = onSnapshot(
      invoicesQ,
      (snap) => {
        const list: InvoiceRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as Omit<InvoiceRecord, 'id' | 'createdAt' | 'updatedAt'>),
            id: d.id,
            createdAt: toIsoString(data.createdAt),
            updatedAt: toIsoString(data.updatedAt),
          };
        });
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        setCloudInvoices(list);
        markLoaded();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, 'invoices'),
    );

    return () => {
      unsubPatients();
      unsubAppointments();
      unsubThreads();
      unsubInvoices();
    };
  }, [isCloudMode, user?.uid]);

  // Subscribe to messages of the currently selected thread in Cloud mode
  useEffect(() => {
    if (!isCloudMode || !user?.uid || !selectedThreadId) return;
    const threadExistsInCloud = cloudThreads.some((t) => t.id === selectedThreadId);
    if (!threadExistsInCloud) return;

    const path = `threads/${selectedThreadId}/messages`;
    const messagesQ = query(
      collection(db, path),
      where('ownerId', '==', user.uid),
      limit(100),
    );
    const unsubscribe = onSnapshot(
      messagesQ,
      (snap) => {
        const list: ThreadMessageRecord[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            ...(data as Omit<ThreadMessageRecord, 'id' | 'createdAt'>),
            id: d.id,
            createdAt: toIsoString(data.createdAt),
          };
        });
        list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        setCloudMessages((prev) => ({ ...prev, [selectedThreadId]: list }));
      },
      (error) => handleFirestoreError(error, OperationType.LIST, path),
    );
    return unsubscribe;
  }, [isCloudMode, user?.uid, selectedThreadId, cloudThreads]);

  const patients = isCloudMode ? cloudPatients : localState.patients;
  const appointments = isCloudMode ? cloudAppointments : localState.appointments;
  const threads = isCloudMode ? cloudThreads : localState.threads;
  const messagesByThread = isCloudMode ? cloudMessages : localState.messages;
  const invoices = isCloudMode ? cloudInvoices : localState.invoices;

  const handleGoogleSignIn = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
      notify('Signed in to MG Medical Cloud workspace.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete Google sign-in.';
      setAuthError(msg);
    }
  }, [notify]);

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    try {
      await signOutAccount();
      setCloudPatients([]);
      setCloudAppointments([]);
      setCloudThreads([]);
      setCloudMessages({});
      setCloudInvoices([]);
      notify('Signed out. Switched to local hospital preview workspace.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign out.';
      setAuthError(msg);
    }
  }, [notify]);

  const seedDemoCloudData = useCallback(async () => {
    if (!isCloudMode || !user?.uid) return;
    setSeedingCloud(true);
    try {
      const seed = createSeedDataset(user.uid);
      // 1. Write patients first so relational exists() checks on appointments/threads/invoices succeed
      await Promise.all(
        seed.patients.map((pat) => {
          const { id, ...rest } = pat;
          return setDoc(doc(db, 'patients', `${id}_${user.uid.slice(0, 6)}`), {
            ...rest,
            ownerId: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }),
      );

      const suffix = user.uid.slice(0, 6);
      const mapPatientId = (id: string) => `${id}_${suffix}`;

      await Promise.all([
        ...seed.appointments.map((apt) => {
          const { id, ...rest } = apt;
          return setDoc(doc(db, 'appointments', `${id}_${suffix}`), {
            ...rest,
            ownerId: user.uid,
            patientId: mapPatientId(rest.patientId),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }),
        ...seed.threads.map((thr) => {
          const { id, ...rest } = thr;
          return setDoc(doc(db, 'threads', `${id}_${suffix}`), {
            ...rest,
            ownerId: user.uid,
            patientId: mapPatientId(rest.patientId),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }),
        ...seed.invoices.map((inv) => {
          const { id, ...rest } = inv;
          return setDoc(doc(db, 'invoices', `${id}_${suffix}`), {
            ...rest,
            ownerId: user.uid,
            patientId: mapPatientId(rest.patientId),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }),
      ]);

      // Write seed messages under created threads
      const msgWrites: Promise<void>[] = [];
      for (const [threadId, msgs] of Object.entries(seed.messages)) {
        const cloudThreadId = `${threadId}_${suffix}`;
        for (const msg of msgs) {
          const { id, ...rest } = msg;
          msgWrites.push(
            setDoc(doc(db, `threads/${cloudThreadId}/messages`, `${id}_${suffix}`), {
              ...rest,
              ownerId: user.uid,
              threadId: cloudThreadId,
              createdAt: serverTimestamp(),
            }),
          );
        }
      }
      await Promise.all(msgWrites);

      await updateDoc(doc(db, 'users', user.uid), {
        seededDemo: true,
        updatedAt: serverTimestamp(),
      });

      notify('Sample hospital records loaded into your cloud database.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'patients');
    } finally {
      setSeedingCloud(false);
    }
  }, [isCloudMode, user?.uid, notify]);

  const registerPatient = useCallback(
    async (input: NewPatientInput): Promise<PatientRecord> => {
      const doctor = HOSPITAL_DOCTORS.find((d) => d.id === input.primaryDoctorId) ?? HOSPITAL_DOCTORS[0];
      const id = generateId('pat');
      const mrn = generateMrn(patients.length + 1);
      const nowIso = new Date().toISOString();

      const sanitized: PatientRecord = {
        id,
        ownerId: uid,
        mrn,
        fullName: clampString(input.fullName, BLUEPRINT_LIMITS.maxNameLength),
        dateOfBirth: clampString(input.dateOfBirth, 16),
        gender: input.gender,
        bloodGroup: input.bloodGroup,
        phone: clampString(input.phone, 24),
        email: clampString(input.email, 160),
        address: clampString(input.address, 240),
        primaryDoctorId: doctor.id,
        department: doctor.department,
        allergies: sanitizeBoundedList(input.allergies, BLUEPRINT_LIMITS.maxAllergies),
        conditions: sanitizeBoundedList(input.conditions, BLUEPRINT_LIMITS.maxConditions),
        medications: sanitizeBoundedList(input.medications, BLUEPRINT_LIMITS.maxMedications),
        bloodPressure: clampString(input.bloodPressure, 20),
        heartRateBpm: Math.min(260, Math.max(20, Math.round(input.heartRateBpm))),
        temperatureF: Math.min(112, Math.max(90, Number(input.temperatureF.toFixed(1)))),
        spo2Percent: Math.min(100, Math.max(50, Math.round(input.spo2Percent))),
        insuranceProvider: clampString(input.insuranceProvider, 80),
        insurancePolicyNumber: clampString(input.insurancePolicyNumber, 48),
        insuranceCoveragePercent: Math.min(100, Math.max(0, Math.round(input.insuranceCoveragePercent))),
        insuranceDeductibleCents: Math.max(0, Math.round(input.insuranceDeductibleCents)),
        clinicalNotes: clampString(input.clinicalNotes, BLUEPRINT_LIMITS.maxClinicalNotesLength),
        status: input.status,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (isCloudMode && user?.uid) {
        const { id: docId, ...payload } = sanitized;
        try {
          await setDoc(doc(db, 'patients', docId), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `patients/${docId}`);
        }
      } else {
        setLocalState((prev) => ({
          ...prev,
          patients: [sanitized, ...prev.patients],
        }));
      }

      notify(`Registered ${sanitized.fullName} (${sanitized.mrn}).`);
      return sanitized;
    },
    [isCloudMode, patients.length, uid, user?.uid, notify],
  );

  const updatePatientVitals = useCallback(
    async (patientId: string, input: UpdateVitalsInput) => {
      const updates = {
        bloodPressure: clampString(input.bloodPressure, 20),
        heartRateBpm: Math.min(260, Math.max(20, Math.round(input.heartRateBpm))),
        temperatureF: Math.min(112, Math.max(90, Number(input.temperatureF.toFixed(1)))),
        spo2Percent: Math.min(100, Math.max(50, Math.round(input.spo2Percent))),
        allergies: sanitizeBoundedList(input.allergies, BLUEPRINT_LIMITS.maxAllergies),
        conditions: sanitizeBoundedList(input.conditions, BLUEPRINT_LIMITS.maxConditions),
        medications: sanitizeBoundedList(input.medications, BLUEPRINT_LIMITS.maxMedications),
        clinicalNotes: clampString(input.clinicalNotes, BLUEPRINT_LIMITS.maxClinicalNotesLength),
        status: input.status,
      };

      if (isCloudMode && user?.uid) {
        try {
          await updateDoc(doc(db, 'patients', patientId), {
            ...updates,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `patients/${patientId}`);
        }
      } else {
        const nowIso = new Date().toISOString();
        setLocalState((prev) => ({
          ...prev,
          patients: prev.patients.map((p) =>
            p.id === patientId ? { ...p, ...updates, updatedAt: nowIso } : p,
          ),
        }));
      }

      notify('Patient vitals and clinical notes updated.');
    },
    [isCloudMode, user?.uid, notify],
  );

  const bookAppointment = useCallback(
    async (input: NewAppointmentInput): Promise<{ ok: boolean; error?: string; record?: AppointmentRecord }> => {
      const patient = patients.find((p) => p.id === input.patientId);
      const doctor = HOSPITAL_DOCTORS.find((d) => d.id === input.doctorId);

      if (!patient) return { ok: false, error: 'Select a valid registered patient.' };
      if (!doctor) return { ok: false, error: 'Select a valid attending physician.' };

      if (
        hasAppointmentConflict(appointments, {
          doctorId: doctor.id,
          date: input.date,
          timeSlot: input.timeSlot,
        })
      ) {
        return {
          ok: false,
          error: `${doctor.name} already has a confirmed visit at ${input.timeSlot} on ${input.date}. Choose another slot.`,
        };
      }

      const id = generateId('apt');
      const nowIso = new Date().toISOString();
      const record: AppointmentRecord = {
        id,
        ownerId: uid,
        patientId: patient.id,
        patientName: patient.fullName,
        doctorId: doctor.id,
        doctorName: doctor.name,
        department: doctor.department,
        date: input.date,
        timeSlot: input.timeSlot,
        visitType: input.visitType,
        reason: clampString(input.reason, BLUEPRINT_LIMITS.maxReasonLength),
        status: 'Scheduled',
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (isCloudMode && user?.uid) {
        const { id: docId, ...payload } = record;
        try {
          await setDoc(doc(db, 'appointments', docId), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `appointments/${docId}`);
        }
      } else {
        setLocalState((prev) => ({
          ...prev,
          appointments: [...prev.appointments, record].sort(compareAppointmentsChronologically),
        }));
      }

      notify(`Scheduled ${patient.fullName} with ${doctor.name} at ${input.timeSlot}.`);
      return { ok: true, record };
    },
    [appointments, isCloudMode, patients, uid, user?.uid, notify],
  );

  const updateAppointmentStatus = useCallback(
    async (appointmentId: string, nextStatus: AppointmentStatus) => {
      const existing = appointments.find((a) => a.id === appointmentId);
      if (!existing || existing.status === 'Completed' || existing.status === 'Cancelled') return;

      if (isCloudMode && user?.uid) {
        try {
          await updateDoc(doc(db, 'appointments', appointmentId), {
            status: nextStatus,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `appointments/${appointmentId}`);
        }
      } else {
        const nowIso = new Date().toISOString();
        setLocalState((prev) => ({
          ...prev,
          appointments: prev.appointments.map((a) =>
            a.id === appointmentId ? { ...a, status: nextStatus, updatedAt: nowIso } : a,
          ),
        }));
      }

      notify(`Appointment marked as ${nextStatus}.`);
    },
    [appointments, isCloudMode, user?.uid, notify],
  );

  const createThread = useCallback(
    async (params: {
      patientId: string;
      doctorId: string;
      subject: string;
      initialMessage: string;
      category: MessageCategory;
    }): Promise<ThreadRecord | null> => {
      const patient = patients.find((p) => p.id === params.patientId);
      const doctor = HOSPITAL_DOCTORS.find((d) => d.id === params.doctorId);
      if (!patient || !doctor) return null;

      const threadId = generateId('thr');
      const msgId = generateId('msg');
      const nowIso = new Date().toISOString();
      const body = clampString(params.initialMessage, BLUEPRINT_LIMITS.maxMessageBodyLength);
      const preview = clampString(body, 240);

      const thread: ThreadRecord = {
        id: threadId,
        ownerId: uid,
        patientId: patient.id,
        patientName: patient.fullName,
        doctorId: doctor.id,
        doctorName: doctor.name,
        subject: clampString(params.subject, 160),
        lastMessagePreview: preview,
        unreadCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const message: ThreadMessageRecord = {
        id: msgId,
        ownerId: uid,
        threadId,
        senderRole: 'doctor',
        senderName: doctor.name,
        category: params.category,
        body,
        createdAt: nowIso,
      };

      if (isCloudMode && user?.uid) {
        const { id: tId, ...tPayload } = thread;
        const { id: mId, ...mPayload } = message;
        try {
          await setDoc(doc(db, 'threads', tId), {
            ...tPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          await setDoc(doc(db, `threads/${tId}/messages`, mId), {
            ...mPayload,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `threads/${tId}`);
        }
      } else {
        setLocalState((prev) => ({
          ...prev,
          threads: [thread, ...prev.threads],
          messages: {
            ...prev.messages,
            [threadId]: [message],
          },
        }));
      }

      notify(`Started clinical thread with ${patient.fullName}.`);
      return thread;
    },
    [isCloudMode, patients, uid, user?.uid, notify],
  );

  const sendMessage = useCallback(
    async (params: {
      threadId: string;
      senderRole: SenderRole;
      senderName: string;
      category: MessageCategory;
      body: string;
    }) => {
      const cleanBody = clampString(params.body, BLUEPRINT_LIMITS.maxMessageBodyLength);
      if (!cleanBody) return;

      const msgId = generateId('msg');
      const nowIso = new Date().toISOString();
      const preview = clampString(cleanBody, 240);
      const unreadDelta = params.senderRole === 'patient' ? 1 : 0;
      const targetThread = threads.find((t) => t.id === params.threadId);
      const nextUnread = targetThread ? (params.senderRole === 'patient' ? targetThread.unreadCount + unreadDelta : 0) : 0;

      const message: ThreadMessageRecord = {
        id: msgId,
        ownerId: uid,
        threadId: params.threadId,
        senderRole: params.senderRole,
        senderName: clampString(params.senderName, 100),
        category: params.category,
        body: cleanBody,
        createdAt: nowIso,
      };

      if (isCloudMode && user?.uid) {
        const { id: mId, ...mPayload } = message;
        try {
          await setDoc(doc(db, `threads/${params.threadId}/messages`, mId), {
            ...mPayload,
            createdAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'threads', params.threadId), {
            lastMessagePreview: preview,
            unreadCount: nextUnread,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `threads/${params.threadId}/messages/${mId}`);
        }
      } else {
        setLocalState((prev) => ({
          ...prev,
          threads: prev.threads
            .map((t) =>
              t.id === params.threadId
                ? { ...t, lastMessagePreview: preview, unreadCount: nextUnread, updatedAt: nowIso }
                : t,
            )
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
          messages: {
            ...prev.messages,
            [params.threadId]: [...(prev.messages[params.threadId] || []), message],
          },
        }));
      }
    },
    [isCloudMode, threads, uid, user?.uid],
  );

  const markThreadRead = useCallback(
    async (threadId: string) => {
      const existing = threads.find((t) => t.id === threadId);
      if (!existing || existing.unreadCount === 0) return;

      if (isCloudMode && user?.uid) {
        try {
          await updateDoc(doc(db, 'threads', threadId), {
            unreadCount: 0,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `threads/${threadId}`);
        }
      } else {
        setLocalState((prev) => ({
          ...prev,
          threads: prev.threads.map((t) => (t.id === threadId ? { ...t, unreadCount: 0 } : t)),
        }));
      }
    },
    [isCloudMode, threads, user?.uid],
  );

  const createInvoice = useCallback(
    async (input: NewInvoiceInput): Promise<InvoiceRecord | null> => {
      const patient = patients.find((p) => p.id === input.patientId);
      if (!patient) return null;

      const split = calculateInsuranceSplit({
        subtotalCents: input.subtotalCents,
        coveragePercent: patient.insuranceCoveragePercent,
        deductibleCents: patient.insuranceDeductibleCents,
        applyInsurance: input.applyInsurance && patient.insuranceCoveragePercent > 0,
      });

      const id = generateId('inv');
      const invoiceNumber = generateInvoiceNumber(invoices.length + 1);
      const nowIso = new Date().toISOString();
      const usingInsurance = input.applyInsurance && split.insuranceCoveredCents > 0;

      const record: InvoiceRecord = {
        id,
        ownerId: uid,
        invoiceNumber,
        patientId: patient.id,
        patientName: patient.fullName,
        description: clampString(input.description, BLUEPRINT_LIMITS.maxDescriptionLength),
        serviceCategory: input.serviceCategory,
        subtotalCents: split.subtotalCents,
        taxCents: split.taxCents,
        totalCents: split.totalCents,
        insuranceProvider: usingInsurance ? patient.insuranceProvider : 'Self-Pay (No Insurance)',
        insurancePolicyNumber: usingInsurance ? patient.insurancePolicyNumber : '',
        insuranceCoveredCents: split.insuranceCoveredCents,
        patientDueCents: split.patientDueCents,
        paidCents: 0,
        paymentMethod: usingInsurance ? 'Insurance' : 'None',
        paymentReference: '',
        upiVpa: '',
        cardLast4: '',
        claimStatus: usingInsurance ? 'Submitted' : 'Not Submitted',
        claimReference: usingInsurance ? generateReference('CLM') : '',
        status: usingInsurance ? 'Claim Pending' : 'Unpaid',
        dueDate: input.dueDate,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      if (isCloudMode && user?.uid) {
        const { id: docId, ...payload } = record;
        try {
          await setDoc(doc(db, 'invoices', docId), {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `invoices/${docId}`);
        }
      } else {
        setLocalState((prev) => ({
          ...prev,
          invoices: [record, ...prev.invoices],
        }));
      }

      notify(`Invoice ${invoiceNumber} issued for ${patient.fullName}.`);
      return record;
    },
    [invoices.length, isCloudMode, patients, uid, user?.uid, notify],
  );

  const settleInvoicePayment = useCallback(
    async (params: {
      invoiceId: string;
      method: 'Card' | 'UPI';
      amountCents: number;
      cardLast4?: string;
      upiVpa?: string;
    }): Promise<InvoiceRecord | null> => {
      const existing = invoices.find((inv) => inv.id === params.invoiceId);
      if (!existing || existing.status === 'Paid') return null;

      const hasInsurance = existing.insuranceCoveredCents > 0;
      const paymentMethod: PaymentMethod = hasInsurance
        ? params.method === 'Card'
          ? 'Insurance + Card'
          : 'Insurance + UPI'
        : params.method;

      const nextPaid = Math.min(existing.totalCents, existing.paidCents + Math.max(0, Math.round(params.amountCents)));
      const remainingPatient = Math.max(0, existing.patientDueCents - nextPaid);
      const nextStatus: InvoiceRecord['status'] = remainingPatient === 0 ? 'Paid' : 'Partially Paid';
      const reference = generateReference(params.method === 'Card' ? 'CRD' : 'UPI');

      const updates = {
        paidCents: nextPaid,
        patientDueCents: existing.patientDueCents,
        paymentMethod,
        paymentReference: reference,
        upiVpa: params.method === 'UPI' ? clampString(params.upiVpa || '', 80) : existing.upiVpa,
        cardLast4: params.method === 'Card' ? clampString(params.cardLast4 || '', 4) : existing.cardLast4,
        status: nextStatus,
      };

      let updatedRecord: InvoiceRecord | null = null;
      if (isCloudMode && user?.uid) {
        try {
          await updateDoc(doc(db, 'invoices', params.invoiceId), {
            ...updates,
            updatedAt: serverTimestamp(),
          });
          updatedRecord = { ...existing, ...updates, updatedAt: new Date().toISOString() };
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `invoices/${params.invoiceId}`);
        }
      } else {
        const nowIso = new Date().toISOString();
        updatedRecord = { ...existing, ...updates, updatedAt: nowIso };
        setLocalState((prev) => ({
          ...prev,
          invoices: prev.invoices.map((inv) => (inv.id === params.invoiceId ? updatedRecord! : inv)),
        }));
      }

      notify(`Payment confirmed (${reference}) via ${params.method}.`);
      return updatedRecord;
    },
    [invoices, isCloudMode, user?.uid, notify],
  );

  const submitOrAdvanceInsuranceClaim = useCallback(
    async (params: {
      invoiceId: string;
      insuranceProvider: string;
      insurancePolicyNumber: string;
      coveragePercent: number;
      deductibleCents: number;
      nextClaimStatus: ClaimStatus;
    }) => {
      const existing = invoices.find((inv) => inv.id === params.invoiceId);
      if (!existing || existing.status === 'Paid') return;

      const split = calculateInsuranceSplit({
        subtotalCents: existing.subtotalCents,
        taxRate: existing.subtotalCents > 0 ? existing.taxCents / existing.subtotalCents : 0.05,
        coveragePercent: params.coveragePercent,
        deductibleCents: params.deductibleCents,
        applyInsurance: params.coveragePercent > 0,
      });

      const claimReference = existing.claimReference || generateReference('CLM');
      const remainingPatient = Math.max(0, split.patientDueCents - existing.paidCents);
      const nextStatus: InvoiceRecord['status'] =
        params.nextClaimStatus === 'Settled' && remainingPatient === 0
          ? 'Paid'
          : existing.paidCents > 0
            ? 'Partially Paid'
            : 'Claim Pending';

      const updates = {
        insuranceProvider: clampString(params.insuranceProvider, 80),
        insurancePolicyNumber: clampString(params.insurancePolicyNumber, 48),
        insuranceCoveredCents: split.insuranceCoveredCents,
        patientDueCents: split.patientDueCents,
        paidCents: existing.paidCents,
        paymentMethod: (existing.paymentMethod === 'None' ? 'Insurance' : existing.paymentMethod) as PaymentMethod,
        claimStatus: params.nextClaimStatus,
        claimReference,
        status: nextStatus,
      };

      if (isCloudMode && user?.uid) {
        try {
          await updateDoc(doc(db, 'invoices', params.invoiceId), {
            ...updates,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `invoices/${params.invoiceId}`);
        }
      } else {
        const nowIso = new Date().toISOString();
        setLocalState((prev) => ({
          ...prev,
          invoices: prev.invoices.map((inv) =>
            inv.id === params.invoiceId ? { ...inv, ...updates, updatedAt: nowIso } : inv,
          ),
        }));
      }

      notify(`Insurance claim ${claimReference} updated to ${params.nextClaimStatus}.`);
    },
    [invoices, isCloudMode, user?.uid, notify],
  );

  const unreadThreadsCount = useMemo(
    () => threads.reduce((acc, t) => acc + (t.unreadCount > 0 ? 1 : 0), 0),
    [threads],
  );

  return {
    authReady,
    user,
    isCloudMode,
    cloudLoading,
    seedingCloud,
    authError,
    actionFeedback,
    todayIso: TODAY_ISO,
    patients,
    appointments,
    threads,
    messagesByThread,
    invoices,
    unreadThreadsCount,
    handleGoogleSignIn,
    handleSignOut,
    seedDemoCloudData,
    registerPatient,
    updatePatientVitals,
    bookAppointment,
    updateAppointmentStatus,
    createThread,
    sendMessage,
    markThreadRead,
    createInvoice,
    settleInvoicePayment,
    submitOrAdvanceInsuranceClaim,
  };
}
