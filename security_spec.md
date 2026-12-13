# Firestore Security Specification

## 1. Data Invariants

1. **Identity & Email Verification**: All writes require an authenticated user (`request.auth != null`) with a verified email (`request.auth.token.email_verified == true`).
2. **PII Isolation**: User email and phone are stored exclusively under `users/{userId}/private/{docId}` and are readable/writable only by `userId == request.auth.uid`.
3. **Care Code Confidentiality**: `careCodes/{code}` supports single-document `get` only (never `list` enumeration). Only the patient owning `patientId == request.auth.uid` can create or update their care code.
4. **Master Gate & Caregiver Verification**: Linking as a caregiver under `patients/{patientId}/caregivers/{caregiverId}` requires `caregiverId == request.auth.uid`, an existing `patients/{patientId}` parent document, and proof of knowledge of the matching `careCodes/{careCodeUsed}` document whose `patientId` equals `{patientId}`.
5. **No Chat, Messaging, or AI Assistant**: No `messages`, direct chat, or AI assistant collection exists anywhere in Firestore.
6. **Optional 1-Hour Temporary Photo Shares (`photoShares`)**: Only the patient owner (`request.auth.uid == patientId`) may create a `photoShares/{photoId}` record (only offered after a dose is confirmed as `taken`). `recipientUids` is bounded (`size() >= 1 && size() <= 6`) and anchored at index 0 to `patientId`. `expiresAtMs` is strictly constrained to `uploadedAtMs + 3600000` (exactly 1 hour). Only the patient owner or selected approved caregivers (`request.auth.uid in recipientUids`) can read the share metadata, and expired images are blocked server-side and deleted from storage & Firestore.
7. **Delayed Dose Monitoring & Family Alarm Deduplication**: `MedicineBox.lastStatus` and `MedicineLog.status` permit `'delayed'` once scheduled time passes without confirmation, while `FamilyAlert.type` supports `'delayed'`, `'schedule_updated'`, and `'photo_shared'`, with optional `scheduledTime`, `alarmRequired`, and `dedupKey` (`<= 160` chars) to prevent duplicate notifications.
8. **Schedule Edit Automatic Reset & Dose ID Preservation**: Whenever a `MedicineBox` schedule field (`medicineName`, `description`, `scheduledTime`, `enabled`, `repeatDaily`) is edited, `firestore.rules` requires `lastStatus == 'pending'`, `lastTakenDate == ''`, `lastConfirmedAt == ''`, `lastConfirmedBy == ''`, and supports unique `currentDoseId` + `doseId` on immutable `MedicineLog` entries so prior history is never overwritten.
9. **Alarm Preferences & Timezone Integrity**: `PatientSpace` stores bounded alarm sound preferences (`alarmTone`, `alarmMode`, `alarmVolume` 10–100, `remindMeMinutes` 1–30, `familyAlertMinutes` 1–60, per-box sound choices, custom filename metadata `<= 120` chars) and patient timezone metadata (`timezoneName`, `timezoneOffsetMinutes`). Only `isPatientOwner(patientId)` may modify these settings.

## 2. Adversarial Payloads Covered

1. Shadow field injection on `photoShares/{photoId}`, `alerts/{alertId}`, `patients/{patientId}`, or `users/{userId}` -> DENIED (`hasOnly`).
2. Cross-user read of `users/A/private/info` -> DENIED.
3. `list` enumeration on `/careCodes` -> DENIED.
4. Forged caregiver link without valid `careCodeUsed` -> DENIED.
5. Caregiver creating a `photoShares` record on behalf of patient -> DENIED (`isPatientOwner(patientId)`).
6. Non-selected outsider reading or listing `patients/A/photoShares` -> DENIED (`request.auth.uid in recipientUids`).
7. Manipulating `expiresAtMs` beyond 1 hour (`expiresAtMs != uploadedAtMs + 3600000`) -> DENIED.
8. Raw base64 image injection into Firestore -> DENIED (`photoId`/`photoToken` <= 128 chars).
9. Modifying an immutable `photoShares` document -> DENIED (`allow update: if false`).
10. Unbounded `recipientUids` or `viewerUids` (> 6 items) -> DENIED.
11. Backdated `createdAt != request.time` -> DENIED.
12. Unverified email token writes -> DENIED.
13. Editing `scheduledTime` or `medicineName` while keeping `lastStatus == 'taken'` -> DENIED (rule enforces `incoming().lastStatus == 'pending'`).
14. Caregiver modifying patient's alarm volume, tones, or custom audio preferences -> DENIED (`isPatientOwner(patientId)` required).
