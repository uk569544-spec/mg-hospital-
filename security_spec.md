# Security Specification — Meridian Medical Firestore Rules

## 1. Data Invariants
1. **Default Deny**: Every unmatched path under `/databases/{database}/documents` is explicitly denied (`allow read, write: if false`).
2. **Verified Operator Identity**: All write operations require an authenticated user with `request.auth.token.email_verified == true`.
3. **PII Isolation**: `/users/{userId}` and `/patients/{patientId}` contain PII (email, phone, address, DOB, medical history) and are strictly readable only by the document owner (`ownerId == request.auth.uid`) or verified admin. No blanket `isSignedIn()` reads or list queries exist anywhere.
4. **Master Gate & Global Consistency**:
   - `/appointments/{appointmentId}`, `/threads/{threadId}`, and `/invoices/{invoiceId}` cannot be created unless the referenced `/patients/{patientId}` exists and belongs to `request.auth.uid`.
   - `/threads/{threadId}/messages/{messageId}` strictly validates parent thread existence and ownership via `get(/databases/$(database)/documents/threads/$(threadId))`.
5. **Terminal State Locking**:
   - Appointments in `'Completed'` or `'Cancelled'` status cannot be modified by non-admins.
   - Invoices in `'Paid'` status cannot be modified by non-admins.
6. **Immortal Fields & Temporal Integrity**:
   - `ownerId`, `createdAt`, `mrn`, `patientId`, and `invoiceNumber` are immutable after creation.
   - `createdAt == request.time` on create and `updatedAt == request.time` on create/update.
7. **Privilege Escalation Guard**: Users can only create `/users/{userId}` with `role == 'staff'` and cannot mutate `role`. `/admins/{userId}` denies all client writes.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Patient Create**: Creating `/patients/p1` with `ownerId: "victim_uid"` while signed in as `attacker_uid` -> MUST return `PERMISSION_DENIED`.
2. **Ghost / Shadow Field Injection**: Updating `/patients/p1` with an extra unlisted key `isVipOverride: true` -> MUST return `PERMISSION_DENIED`.
3. **Privilege Escalation on User Profile**: Creating `/users/attacker_uid` with `role: "admin"` -> MUST return `PERMISSION_DENIED`.
4. **Unverified Email Bypass**: Attempting any write when `request.auth.token.email_verified == false` -> MUST return `PERMISSION_DENIED`.
5. **Path ID Poisoning**: Creating `/patients/../../evil$id` or a 200-character document ID -> MUST return `PERMISSION_DENIED`.
6. **Orphaned Appointment Write**: Creating `/appointments/a1` referencing a non-existent `patientId: "nonexistent"` -> MUST return `PERMISSION_DENIED`.
7. **Cross-Tenant Subcollection Message Injection**: Writing `/threads/victim_thread/messages/m1` while signed in as `attacker_uid` -> MUST return `PERMISSION_DENIED`.
8. **Terminal Invoice Tampering**: Modifying `paidCents` or `status` on an invoice whose existing `status == 'Paid'` -> MUST return `PERMISSION_DENIED`.
9. **Terminal Appointment Reopening**: Updating `status` from `'Completed'` back to `'Scheduled'` -> MUST return `PERMISSION_DENIED`.
10. **Unbounded Array Resource Exhaustion**: Writing `/patients/p1` with `allergies` array containing 25 items (exceeding max 10) -> MUST return `PERMISSION_DENIED`.
11. **Value Poisoning on Allowed Update Field**: Updating `invoices/inv1` with `status: 12345` or a 500-char string in `paymentReference` -> MUST return `PERMISSION_DENIED`.
12. **Client Timestamp Forgery**: Creating `/appointments/a2` with a client-supplied past timestamp instead of `request.time` -> MUST return `PERMISSION_DENIED`.
