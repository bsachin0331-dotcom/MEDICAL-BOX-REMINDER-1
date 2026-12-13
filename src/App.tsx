import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  Cpu,
  History,
  Home,
  Plus,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { AddMedicineScreen } from './components/AddMedicineScreen';
import { AlarmScreen } from './components/AlarmScreen';
import { AuthScreen } from './components/AuthScreen';
import { DashboardScreen, getTodayDateKey } from './components/DashboardScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FamilyScreen } from './components/FamilyScreen';
import { HardwareScreen } from './components/HardwareScreen';
import { HistoryScreen } from './components/HistoryScreen';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { ScheduleScreen } from './components/ScheduleScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { ShareMedicinePhotoModal } from './components/ShareMedicinePhotoModal';
import { SplashScreen } from './components/SplashScreen';
import {
  FamilyDelayedWhatsAppBanner,
  PatientWhatsAppBanner,
  PostTakenShareBanner,
} from './components/WhatsAppNotificationBanner';
import {
  alarmAudio,
  BUILTIN_ALARM_PLAYLIST,
  sendBrowserNotification,
} from './lib/alarmAudio';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from './lib/firebase';
import type {
  AlarmMode,
  AlarmTone,
  AppScreen,
  CaregiverLink,
  ConfirmSource,
  FamilyAlert,
  FamilyAlertTone,
  HardwareState,
  MedicineBox,
  MedicineLog,
  PatientSpace,
  PhotoShare,
  UserProfile,
  UserRole,
} from './types/medicine';

function generateCareCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'MED';
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function deriveBridgeKey(bridgeId: string): string {
  // Deterministic pairing token derived from bridgeId for smooth demo & hardware pairing
  let hash = 0;
  for (let i = 0; i < bridgeId.length; i++) {
    hash = (hash * 31 + bridgeId.charCodeAt(i)) >>> 0;
  }
  return `KEY-${bridgeId.slice(-4)}-${hash.toString(16).toUpperCase().padStart(6, '0')}`;
}

function getTimestampMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return 0;
}

const DEFAULT_HARDWARE = (ownerId: string, viewerUids: string[]): HardwareState => ({
  ownerId,
  viewerUids,
  esp32Connected: false,
  wifiConnected: false,
  wifiSsid: 'Not paired yet',
  wifiRssi: -75,
  rtcSynced: false,
  rtcTimeIso: new Date().toISOString(),
  rtcDriftSeconds: 0,
  buzzerActive: false,
  led1: false,
  led2: false,
  led3: false,
  lastHeartbeatAt: '',
  firmwareVersion: 'ESP32-MEDBOX-1.0.0',
});

function SmartMedicineApp() {
  const [showSplash, setShowSplash] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [needsRegistration, setNeedsRegistration] = useState(false);
  const [patientSpace, setPatientSpace] = useState<PatientSpace | null>(null);
  const [boxes, setBoxes] = useState<MedicineBox[]>([]);
  const [logs, setLogs] = useState<MedicineLog[]>([]);
  const [alerts, setAlerts] = useState<FamilyAlert[]>([]);
  const [photoShares, setPhotoShares] = useState<PhotoShare[]>([]);
  const [caregivers, setCaregivers] = useState<CaregiverLink[]>([]);
  const [hardware, setHardware] = useState<HardwareState>(DEFAULT_HARDWARE('', ['']));

  const [screen, setScreen] = useState<AppScreen>('dashboard');
  const [editingBoxNum, setEditingBoxNum] = useState<1 | 2 | 3>(1);
  const [sharePhotoOpen, setSharePhotoOpen] = useState(false);
  const [sharePhotoDefaultBox, setSharePhotoDefaultBox] = useState<0 | 1 | 2 | 3>(1);

  // Real-world live clock
  const [now, setNow] = useState<Date>(() => new Date());
  const [activeAlarmBox, setActiveAlarmBox] = useState<MedicineBox | null>(null);
  const [justConfirmedBox, setJustConfirmedBox] = useState<MedicineBox | null>(null);
  const [isSoundPlaying, setIsSoundPlaying] = useState(false);
  const [followUpCountdownSec, setFollowUpCountdownSec] = useState<number | null>(null);
  const [familyAlarmBox, setFamilyAlarmBox] = useState<MedicineBox | null>(null);
  const [isFamilySoundPlaying, setIsFamilySoundPlaying] = useState(false);
  const [missingRingtoneNotice, setMissingRingtoneNotice] = useState<string | null>(null);
  const lastTriggeredMinuteRef = useRef<string>('');
  const silencedUntilRef = useRef<Record<string, number>>({});
  const familySilencedUntilRef = useRef<Record<string, number>>({});
  const delayedNotifiedSlotsRef = useRef<Set<string>>(new Set());
  const repeatAlarmLastRef = useRef<Record<string, number>>({});
  const processedConfirmIdsRef = useRef<Set<string>>(new Set());
  const dailyResetDoneRef = useRef<Set<string>>(new Set());
  const familyLastAlarmSlotRef = useRef<Record<string, number>>({});

  // Quick splash screen auto-dismiss on initial load
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setShowSplash(false);
    }, 650);
    return () => window.clearTimeout(timer);
  }, []);

  // 1-second real-world clock ticker
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Listen for Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);

      if (!user) {
        setProfile(null);
        setPatientSpace(null);
        setBoxes([]);
        setLogs([]);
        setAlerts([]);
        setPhotoShares([]);
        setCaregivers([]);
        setNeedsRegistration(false);
        setAuthReady(true);
        return;
      }

      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (userSnap.exists()) {
          setProfile(userSnap.data() as UserProfile);
          setNeedsRegistration(false);
        } else {
          setProfile(null);
          setNeedsRegistration(true);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to active PatientSpace, Boxes, Hardware, Logs, Alerts, Caregivers
  useEffect(() => {
    if (!firebaseUser || !profile?.activePatientId) return;
    const patientId = profile.activePatientId;
    const uid = firebaseUser.uid;

    const unsubPatient = onSnapshot(
      doc(db, 'patients', patientId),
      (snap) => {
        if (snap.exists()) {
          setPatientSpace(snap.data() as PatientSpace);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `patients/${patientId}`)
    );

    const boxIds: Array<'box_1' | 'box_2' | 'box_3'> = ['box_1', 'box_2', 'box_3'];
    const boxMap: Record<string, MedicineBox> = {};
    const unsubBoxes = boxIds.map((bId) =>
      onSnapshot(
        doc(db, 'patients', patientId, 'boxes', bId),
        (snap) => {
          if (snap.exists()) {
            boxMap[bId] = { id: bId, ...(snap.data() as Omit<MedicineBox, 'id'>) };
            setBoxes(Object.values(boxMap).sort((a, b) => a.boxNumber - b.boxNumber));
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `patients/${patientId}/boxes/${bId}`)
      )
    );

    const unsubHardware = onSnapshot(
      doc(db, 'patients', patientId, 'hardware', 'esp32_main'),
      (snap) => {
        if (snap.exists()) {
          setHardware(snap.data() as HardwareState);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `patients/${patientId}/hardware/esp32_main`)
    );

    const logsQuery = query(
      collection(db, 'patients', patientId, 'logs'),
      where('viewerUids', 'array-contains', uid)
    );
    const unsubLogs = onSnapshot(
      logsQuery,
      (snap) => {
        const list: MedicineLog[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MedicineLog, 'id'>),
        }));
        list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setLogs(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `patients/${patientId}/logs`)
    );

    const alertsQuery = query(
      collection(db, 'patients', patientId, 'alerts'),
      where('viewerUids', 'array-contains', uid)
    );
    const unsubAlerts = onSnapshot(
      alertsQuery,
      (snap) => {
        const list: FamilyAlert[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<FamilyAlert, 'id'>),
        }));
        list.sort((a, b) => getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt));
        setAlerts(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `patients/${patientId}/alerts`)
    );

    const photoSharesQuery = query(
      collection(db, 'patients', patientId, 'photoShares'),
      where('recipientUids', 'array-contains', uid)
    );
    const unsubPhotoShares = onSnapshot(
      photoSharesQuery,
      (snap) => {
        const list: PhotoShare[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PhotoShare, 'id'>),
        }));
        list.sort((a, b) => b.uploadedAtMs - a.uploadedAtMs);
        setPhotoShares(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `patients/${patientId}/photoShares`)
    );

    const caregiversQuery = query(
      collection(db, 'patients', patientId, 'caregivers'),
      where(profile.role === 'patient' ? 'patientId' : 'caregiverId', '==', uid)
    );
    const unsubCaregivers = onSnapshot(
      caregiversQuery,
      (snap) => {
        const list: CaregiverLink[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CaregiverLink, 'id'>),
        }));
        setCaregivers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `patients/${patientId}/caregivers`)
    );

    return () => {
      unsubPatient();
      unsubBoxes.forEach((u) => u());
      unsubHardware();
      unsubLogs();
      unsubAlerts();
      unsubPhotoShares();
      unsubCaregivers();
    };
  }, [firebaseUser, profile]);

  const bridgeKey = useMemo(
    () => (patientSpace ? deriveBridgeKey(patientSpace.hardwareBridgeId) : ''),
    [patientSpace]
  );

  // Confirm Medicine Taken (from App, Caregiver, WhatsApp Banner, or ESP32 Push Button)
  const handleConfirmTaken = useCallback(
    async (
      box: MedicineBox,
      source: ConfirmSource = profile?.role === 'caregiver' ? 'caregiver' : 'app',
      customNote?: string
    ) => {
      if (!firebaseUser || !patientSpace) return;
      const patientId = patientSpace.ownerId;
      const todayKey = getTodayDateKey(new Date());
      const nowIso = new Date().toISOString();
      const activeDoseId =
        box.lastStatusDate === todayKey && box.currentDoseId
          ? box.currentDoseId
          : `dose_${todayKey}_box${box.boxNumber}_v${box.scheduleVersion || 1}`;

      // Stop all repeated patient & family alarms immediately after confirmation
      alarmAudio.stop();
      setIsSoundPlaying(false);
      setIsFamilySoundPlaying(false);
      delete silencedUntilRef.current[box.id];
      delete familySilencedUntilRef.current[box.id];
      delete repeatAlarmLastRef.current[`${todayKey}_${box.id}`];
      if (activeAlarmBox?.id === box.id) {
        setActiveAlarmBox(null);
        setFollowUpCountdownSec(null);
      }
      if (familyAlarmBox?.id === box.id || isFamilySoundPlaying) {
        alarmAudio.stop();
        setIsFamilySoundPlaying(false);
        setFamilyAlarmBox(null);
      }
      if (profile?.role === 'patient') {
        setJustConfirmedBox({ ...box, lastStatus: 'taken', lastTakenDate: todayKey });
      }

      if (bridgeKey) {
        void fetch('/api/esp32/bridge/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bridgeId: patientSpace.hardwareBridgeId,
            bridgeKey,
            timezoneOffsetMinutes: new Date().getTimezoneOffset(),
            repeatMinutes: patientSpace.followUpMinutes || 5,
            activeAlarmBox: activeAlarmBox?.id === box.id ? null : activeAlarmBox?.boxNumber ?? null,
            boxes: boxes.map((b) =>
              b.id === box.id
                ? {
                    boxNumber: b.boxNumber,
                    periodLabel: b.periodLabel,
                    medicineName: b.medicineName,
                    scheduledTime: b.scheduledTime,
                    enabled: b.enabled,
                    lastStatus: 'taken',
                    lastTakenDate: todayKey,
                    lastStatusDate: todayKey,
                    modifiedAtMs: b.modifiedAtMs,
                    currentDoseId: activeDoseId,
                    scheduleVersion: b.scheduleVersion ?? 1,
                  }
                : {
                    boxNumber: b.boxNumber,
                    periodLabel: b.periodLabel,
                    medicineName: b.medicineName,
                    scheduledTime: b.scheduledTime,
                    enabled: b.enabled,
                    lastStatus: b.lastStatus,
                    lastTakenDate: b.lastTakenDate,
                    lastStatusDate: b.lastStatusDate,
                    modifiedAtMs: b.modifiedAtMs,
                    currentDoseId: b.currentDoseId,
                    scheduleVersion: b.scheduleVersion ?? 1,
                  }
            ),
          }),
        }).catch(() => {
          // Periodic sync will retry if temporarily unreachable
        });
      }

      // Queue confirmation locally in case browser is temporarily offline
      const offlineQueueKey = `offline_confirms_${patientId}`;
      const pendingPayload = {
        boxId: box.id,
        boxNumber: box.boxNumber,
        periodLabel: box.periodLabel,
        medicineName: box.medicineName,
        scheduledTime: box.scheduledTime,
        todayKey,
        nowIso,
        source: source || 'app',
        activeDoseId,
      };
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        try {
          const existingQ = JSON.parse(localStorage.getItem(offlineQueueKey) || '[]') as Array<typeof pendingPayload>;
          existingQ.push(pendingPayload);
          localStorage.setItem(offlineQueueKey, JSON.stringify(existingQ));
        } catch {
          // Ignore storage quota issues
        }
      }

      const safeMedicineName = (box.medicineName || `Box ${box.boxNumber} Medicine`).slice(0, 100);
      const safeViewerUids = (
        patientSpace.viewerUids?.length ? patientSpace.viewerUids : [patientId]
      ).slice(0, 6);

      try {
        await updateDoc(doc(db, 'patients', patientId, 'boxes', box.id), {
          lastTakenDate: todayKey,
          lastStatusDate: todayKey,
          lastStatus: 'taken',
          lastConfirmedAt: nowIso,
          lastConfirmedBy: source || 'app',
          currentDoseId: activeDoseId,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          handleFirestoreError(err, OperationType.UPDATE, `patients/${patientId}/boxes/${box.id}`);
        }
        return;
      }

      const logId = `log_${activeDoseId}_taken`;
      const logRef = doc(db, 'patients', patientId, 'logs', logId);
      const logNotes = (
        customNote ||
        (source === 'esp32'
          ? 'Confirmed via ESP32 physical confirmation push button.'
          : source === 'caregiver'
            ? 'Marked taken by linked family caregiver.'
            : 'Confirmed via Smart Medicine Reminder app.')
      ).slice(0, 200);

      try {
        const alreadyLogged = logs.some((l) => l.id === logId) || (await getDoc(logRef)).exists();
        if (!alreadyLogged) {
          await setDoc(logRef, {
            ownerId: patientId,
            viewerUids: safeViewerUids,
            boxNumber: box.boxNumber,
            periodLabel: box.periodLabel,
            medicineName: safeMedicineName,
            scheduledTime: box.scheduledTime,
            status: 'taken',
            confirmedBy: source || 'app',
            dateKey: todayKey,
            doseId: activeDoseId,
            notes: logNotes,
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          handleFirestoreError(err, OperationType.CREATE, `patients/${patientId}/logs/${logId}`);
        }
      }

      const alertId = `confirmed_${activeDoseId}`;
      const alertRef = doc(db, 'patients', patientId, 'alerts', alertId);
      const confirmMessage = `${patientSpace.patientName} confirmed Box ${box.boxNumber} (${safeMedicineName}) as Taken via ${
        source === 'esp32' ? 'ESP32 hardware button' : source === 'caregiver' ? 'caregiver' : 'mobile app'
      }. All patient & family alarms stopped.`.slice(0, 280);

      try {
        const alreadyAlerted =
          alerts.some((a) => a.id === alertId) || (await getDoc(alertRef)).exists();
        if (!alreadyAlerted) {
          await setDoc(alertRef, {
            ownerId: patientId,
            viewerUids: safeViewerUids,
            type: 'confirmed',
            boxNumber: box.boxNumber,
            medicineName: safeMedicineName,
            scheduledTime: box.scheduledTime,
            dedupKey: alertId.slice(0, 160),
            alarmRequired: false,
            message: confirmMessage,
            acknowledged: false,
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          handleFirestoreError(err, OperationType.CREATE, `patients/${patientId}/alerts/${alertId}`);
        }
      }
    },
    [firebaseUser, patientSpace, profile?.role, activeAlarmBox, familyAlarmBox, isFamilySoundPlaying, bridgeKey, boxes, logs, alerts]
  );

  // Trigger Real-Time Patient Alarm (custom MP3/WAV or per-box playlist + WhatsApp-style screen notification)
  const triggerAlarmForBox = useCallback(
    (box: MedicineBox) => {
      const todayKey = getTodayDateKey(new Date());
      repeatAlarmLastRef.current[`${todayKey}_${box.id}`] = Date.now();
      setJustConfirmedBox(null);
      setActiveAlarmBox(box);
      setIsSoundPlaying(true);
      void alarmAudio.startPatientAlarm(patientSpace, box.boxNumber).then((result) => {
        if (result.usedFallbackForMissingFile) {
          setMissingRingtoneNotice(result.missingFileName || 'saved music file');
        }
      });
      setFollowUpCountdownSec((patientSpace?.followUpMinutes || 5) * 60);
      sendBrowserNotification(
        `Medicine Time! Box ${box.boxNumber} (${box.periodLabel})`,
        `Medicine Time! Your ${box.periodLabel} medicine (${box.medicineName}) is ready. Tap to mark TAKEN or REMIND ME.`,
        `patient_alarm_${box.id}_${todayKey}`,
        () => setScreen('alarm')
      );
    },
    [patientSpace]
  );

  const currentTodayKey = getTodayDateKey(now);

  // Auto-sync patient local timezone metadata for timezone-aware Firebase Cloud Functions
  useEffect(() => {
    if (!patientSpace || profile?.role !== 'patient') return;
    const tzName =
      typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : 'UTC';
    const tzOffset = new Date().getTimezoneOffset();
    if (
      patientSpace.timezoneName !== tzName ||
      patientSpace.timezoneOffsetMinutes !== tzOffset
    ) {
      void updateDoc(doc(db, 'patients', patientSpace.ownerId), {
        timezoneName: tzName.slice(0, 80),
        timezoneOffsetMinutes: tzOffset,
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Retry automatically on next session if offline
      });
    }
  }, [patientSpace, profile?.role]);

  // Flush offline confirmation queue when browser regains connectivity
  useEffect(() => {
    if (!patientSpace) return;
    const patientId = patientSpace.ownerId;
    const flushOffline = async () => {
      const offlineQueueKey = `offline_confirms_${patientId}`;
      let queued: Array<{
        boxId: 'box_1' | 'box_2' | 'box_3';
        boxNumber: 1 | 2 | 3;
        periodLabel: 'Morning' | 'Afternoon' | 'Evening';
        medicineName: string;
        scheduledTime: string;
        todayKey: string;
        nowIso: string;
        source: 'app' | 'esp32' | 'caregiver';
        activeDoseId: string;
      }> = [];
      try {
        queued = JSON.parse(localStorage.getItem(offlineQueueKey) || '[]');
      } catch {
        queued = [];
      }
      if (queued.length === 0) return;

      for (const item of queued) {
        try {
          await updateDoc(doc(db, 'patients', patientId, 'boxes', item.boxId), {
            lastTakenDate: item.todayKey,
            lastStatusDate: item.todayKey,
            lastStatus: 'taken',
            lastConfirmedAt: item.nowIso,
            lastConfirmedBy: item.source,
            currentDoseId: item.activeDoseId,
            updatedAt: serverTimestamp(),
          });
        } catch {
          return;
        }
      }
      localStorage.removeItem(offlineQueueKey);
    };

    const onOnline = () => void flushOffline();
    window.addEventListener('online', onOnline);
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void flushOffline();
    }
    return () => window.removeEventListener('online', onOnline);
  }, [patientSpace]);

  // Daily Status Reset at the start of a new medicine day (never resets a dose already confirmed today)
  useEffect(() => {
    if (!patientSpace || boxes.length === 0) return;

    for (const box of boxes) {
      if (!box.enabled || !box.repeatDaily) continue;
      const alreadyConfirmedToday = box.lastStatus === 'taken' && box.lastTakenDate === currentTodayKey;
      if (alreadyConfirmedToday) continue;
      if (box.lastStatusDate === currentTodayKey) continue;

      const resetKey = `${currentTodayKey}_${box.id}`;
      if (dailyResetDoneRef.current.has(resetKey)) continue;
      dailyResetDoneRef.current.add(resetKey);

      const newDoseId = `dose_${currentTodayKey}_box${box.boxNumber}_v${box.scheduleVersion || 1}`;
      delete repeatAlarmLastRef.current[resetKey];

      void updateDoc(doc(db, 'patients', patientSpace.ownerId, 'boxes', box.id), {
        lastStatus: 'pending',
        lastStatusDate: currentTodayKey,
        lastTakenDate: '',
        lastConfirmedAt: '',
        lastConfirmedBy: '',
        currentDoseId: newDoseId,
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        dailyResetDoneRef.current.delete(resetKey);
        handleFirestoreError(err, OperationType.UPDATE, `patients/${patientSpace.ownerId}/boxes/${box.id}`);
      });
    }
  }, [currentTodayKey, boxes, patientSpace]);

  // Real-time scheduler (Patient side): triggers alarm at scheduled time, marks DELAYED after schedule passes,
  // sends deduplicated family delayed alerts at configurable intervals, and repeats patient alarm every 5 min until TAKEN.
  useEffect(() => {
    if (!patientSpace || boxes.length === 0 || profile?.role !== 'patient') return;

    const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const todayKey = getTodayDateKey(now);
    const minuteMarker = `${todayKey}_${currentHHMM}`;
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const repeatMinutes = Math.max(1, patientSpace.followUpMinutes || 5);
    const repeatMs = repeatMinutes * 60 * 1000;
    const familyIntervalMinutes = Math.max(1, patientSpace.familyAlertMinutes || 5);

    if (lastTriggeredMinuteRef.current !== minuteMarker) {
      lastTriggeredMinuteRef.current = minuteMarker;

      for (const box of boxes) {
        if (!box.enabled) continue;
        if (box.repeatDaily && box.lastStatusDate && box.lastStatusDate !== todayKey) continue;
        const alreadyTakenToday = box.lastStatus === 'taken' && box.lastTakenDate === todayKey;
        if (alreadyTakenToday) continue;

        const silencedUntil = silencedUntilRef.current[box.id] || 0;
        const boxKey = `${todayKey}_${box.id}`;

        if (box.scheduledTime === currentHHMM && Date.now() >= silencedUntil) {
          triggerAlarmForBox(box);
          break;
        }

        const [schedH, schedM] = box.scheduledTime.split(':').map(Number);
        const scheduledMinutes = (schedH || 0) * 60 + (schedM || 0);
        const elapsedMinutes = currentMinutes - scheduledMinutes;
        const scheduledMsToday = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate(),
          schedH || 0,
          schedM || 0,
          0,
          0
        ).getTime();

        const editedAfterScheduledMinute =
          typeof box.modifiedAtMs === 'number' &&
          box.modifiedAtMs > scheduledMsToday + 60 * 1000;

        if (elapsedMinutes < 1 || editedAfterScheduledMinute) continue;

        const patientId = patientSpace.ownerId;
        const activeDoseId =
          box.lastStatusDate === todayKey && box.currentDoseId
            ? box.currentDoseId
            : `dose_${todayKey}_box${box.boxNumber}_v${box.scheduleVersion || 1}`;
        const safeMedicineName = (box.medicineName || `Box ${box.boxNumber} Medicine`).slice(0, 100);
        const safeViewerUids = (
          patientSpace.viewerUids?.length ? patientSpace.viewerUids : [patientId]
        ).slice(0, 6);

        // Deduplicated interval slot for family delayed alerts (0 = initial delayed alert, 1..N = repeats)
        const intervalSlot = Math.floor((elapsedMinutes - 1) / familyIntervalMinutes);
        const dedupKey = `${activeDoseId}_delayed_${intervalSlot}`.slice(0, 160);

        if (!delayedNotifiedSlotsRef.current.has(dedupKey)) {
          delayedNotifiedSlotsRef.current.add(dedupKey);

          void (async () => {
            if (box.lastStatus !== 'delayed' || box.lastStatusDate !== todayKey) {
              try {
                await updateDoc(doc(db, 'patients', patientId, 'boxes', box.id), {
                  lastStatus: 'delayed',
                  lastStatusDate: todayKey,
                  currentDoseId: activeDoseId,
                  updatedAt: serverTimestamp(),
                });
              } catch (err) {
                delayedNotifiedSlotsRef.current.delete(dedupKey);
                if (typeof navigator !== 'undefined' && navigator.onLine) {
                  handleFirestoreError(
                    err,
                    OperationType.UPDATE,
                    `patients/${patientId}/boxes/${box.id}`
                  );
                }
                return;
              }

              const delayedLogId = `delayed_${activeDoseId}`;
              const delayedLogRef = doc(db, 'patients', patientId, 'logs', delayedLogId);
              try {
                const logExists =
                  logs.some((l) => l.id === delayedLogId) || (await getDoc(delayedLogRef)).exists();
                if (!logExists) {
                  await setDoc(delayedLogRef, {
                    ownerId: patientId,
                    viewerUids: safeViewerUids,
                    boxNumber: box.boxNumber,
                    periodLabel: box.periodLabel,
                    medicineName: safeMedicineName,
                    scheduledTime: box.scheduledTime,
                    status: 'delayed',
                    confirmedBy: 'app',
                    dateKey: todayKey,
                    doseId: activeDoseId,
                    notes: 'Scheduled time passed without confirmation; marked delayed.',
                    createdAt: serverTimestamp(),
                  });
                }
              } catch (err) {
                if (typeof navigator !== 'undefined' && navigator.onLine) {
                  handleFirestoreError(
                    err,
                    OperationType.CREATE,
                    `patients/${patientId}/logs/${delayedLogId}`
                  );
                }
              }
            }

            // Deterministic doc ID guarantees zero duplicate delayed alerts across clients/cloud functions
            const alertRef = doc(db, 'patients', patientId, 'alerts', dedupKey);
            const delayedMessage = `MEDICINE DELAYED! The patient has not yet confirmed the scheduled medicine. Patient: ${patientSpace.patientName} · Box ${box.boxNumber} (${box.periodLabel}: ${safeMedicineName}) · Scheduled: ${box.scheduledTime}.`.slice(
              0,
              280
            );
            try {
              const alertExists =
                alerts.some((a) => a.id === dedupKey) || (await getDoc(alertRef)).exists();
              if (!alertExists) {
                await setDoc(alertRef, {
                  ownerId: patientId,
                  viewerUids: safeViewerUids,
                  type: 'delayed',
                  boxNumber: box.boxNumber,
                  medicineName: safeMedicineName,
                  scheduledTime: box.scheduledTime,
                  dedupKey,
                  alarmRequired: true,
                  message: delayedMessage,
                  acknowledged: false,
                  createdAt: serverTimestamp(),
                });
              }
            } catch (err) {
              delayedNotifiedSlotsRef.current.delete(dedupKey);
              if (typeof navigator !== 'undefined' && navigator.onLine) {
                handleFirestoreError(
                  err,
                  OperationType.CREATE,
                  `patients/${patientId}/alerts/${dedupKey}`
                );
              }
            }
          })();
        }

        // Repeat patient alarm every 5 minutes until TAKEN is confirmed
        const lastRepeatAt = repeatAlarmLastRef.current[boxKey] || 0;
        if (Date.now() >= silencedUntil && Date.now() - lastRepeatAt >= repeatMs) {
          triggerAlarmForBox(box);
        }
      }
    }
  }, [now, boxes, patientSpace, profile?.role, triggerAlarmForBox, logs, alerts]);

  // Family Caregiver Alarm Monitor: rings urgent alarm + vibrates + shows WhatsApp-style banner when any dose is DELAYED,
  // repeats at familyAlertMinutes until confirmed, and STOPS IMMEDIATELY once confirmed TAKEN.
  const currentCaregiver = useMemo(
    () => caregivers.find((c) => c.caregiverId === profile?.uid) || null,
    [caregivers, profile?.uid]
  );

  useEffect(() => {
    if (!patientSpace || profile?.role !== 'caregiver' || boxes.length === 0) return;
    if (currentCaregiver && currentCaregiver.notifyOnMissed === false) {
      if (familyAlarmBox || isFamilySoundPlaying) {
        alarmAudio.stop();
        setIsFamilySoundPlaying(false);
        setFamilyAlarmBox(null);
      }
      return;
    }

    const todayKey = getTodayDateKey(now);
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const familyIntervalMinutes = Math.max(1, patientSpace.familyAlertMinutes || 5);

    const delayedBoxes = boxes.filter(
      (b) =>
        b.enabled &&
        b.lastStatus === 'delayed' &&
        b.lastTakenDate !== todayKey &&
        (!b.lastStatusDate || b.lastStatusDate === todayKey)
    );

    if (delayedBoxes.length === 0) {
      if (familyAlarmBox || isFamilySoundPlaying) {
        alarmAudio.stop();
        setIsFamilySoundPlaying(false);
        setFamilyAlarmBox(null);
      }
      return;
    }

    const targetBox = delayedBoxes[0];
    const [schedH, schedM] = targetBox.scheduledTime.split(':').map(Number);
    const elapsedMinutes = Math.max(1, currentMinutes - ((schedH || 0) * 60 + (schedM || 0)));
    const slot = Math.floor((elapsedMinutes - 1) / familyIntervalMinutes);
    const slotKey = `${todayKey}_${targetBox.id}_${targetBox.currentDoseId || 'v1'}`;
    const silencedUntil = familySilencedUntilRef.current[targetBox.id] || 0;

    if (familyAlarmBox?.id !== targetBox.id) {
      setFamilyAlarmBox(targetBox);
    }

    if (
      familyLastAlarmSlotRef.current[slotKey] !== slot &&
      Date.now() >= silencedUntil
    ) {
      familyLastAlarmSlotRef.current[slotKey] = slot;
      const tone: FamilyAlertTone =
        currentCaregiver?.familyAlertTone ||
        (localStorage.getItem('family_alert_tone') as FamilyAlertTone | null) ||
        'urgent_siren';
      const vol =
        currentCaregiver?.familyAlertVolume ??
        Number(localStorage.getItem('family_alert_volume') || 95);
      const vib =
        currentCaregiver?.familyVibrationEnabled ??
        localStorage.getItem('family_alert_vibration') !== 'false';

      setIsFamilySoundPlaying(true);
      alarmAudio.startFamilyDelayedAlarm(vol, tone, vib);
      sendBrowserNotification(
        `MEDICINE DELAYED! ${patientSpace.patientName}`,
        `MEDICINE DELAYED! The patient has not yet confirmed the scheduled medicine. Box ${targetBox.boxNumber} · ${targetBox.periodLabel} (${targetBox.medicineName}) · Scheduled: ${targetBox.scheduledTime}`,
        `family_delayed_${targetBox.id}_${targetBox.currentDoseId || 'v1'}_${slot}`,
        () => setScreen('dashboard')
      );
    }
  }, [now, boxes, patientSpace, profile?.role, currentCaregiver, familyAlarmBox, isFamilySoundPlaying]);

  // 5-minute repeat countdown when patient alarm screen is open & unconfirmed
  useEffect(() => {
    if (!activeAlarmBox || followUpCountdownSec === null || !patientSpace) return;

    const repeatMinutes = Math.max(1, patientSpace.followUpMinutes || 5);

    if (followUpCountdownSec <= 0) {
      const box = activeAlarmBox;
      const todayKey = getTodayDateKey(new Date());
      repeatAlarmLastRef.current[`${todayKey}_${box.id}`] = Date.now();
      setIsSoundPlaying(true);
      void alarmAudio.startPatientAlarm(patientSpace, box.boxNumber).then((result) => {
        if (result.usedFallbackForMissingFile) {
          setMissingRingtoneNotice(result.missingFileName || 'saved music file');
        }
      });
      sendBrowserNotification(
        `Repeated Medicine Alarm (Every ${repeatMinutes} Min): Box ${box.boxNumber}`,
        `Medicine Time! Your ${box.periodLabel} medicine (${box.medicineName}) is ready. Tap TAKEN to stop repeated alarms.`,
        `patient_repeat_${box.id}_${todayKey}`,
        () => setScreen('alarm')
      );
      setFollowUpCountdownSec(repeatMinutes * 60);
      return;
    }

    const timer = window.setTimeout(() => {
      setFollowUpCountdownSec((prev) => (prev !== null ? prev - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [activeAlarmBox, followUpCountdownSec, patientSpace]);

  // Synchronize schedules & receive hardware push-button confirmations from Express ESP32 bridge
  useEffect(() => {
    if (!patientSpace || !bridgeKey || boxes.length === 0) return;

    const syncBridge = async () => {
      const todayKey = getTodayDateKey(new Date());
      try {
        const res = await fetch('/api/esp32/bridge/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bridgeId: patientSpace.hardwareBridgeId,
            bridgeKey,
            timezoneOffsetMinutes: new Date().getTimezoneOffset(),
            repeatMinutes: patientSpace.followUpMinutes || 5,
            activeAlarmBox: activeAlarmBox?.boxNumber ?? null,
            boxes: boxes.map((b) => {
              const staleTaken = b.lastStatus === 'taken' && b.lastTakenDate !== todayKey;
              const staleDay = Boolean(b.lastStatusDate && b.lastStatusDate !== todayKey);
              return {
                boxNumber: b.boxNumber,
                periodLabel: b.periodLabel,
                medicineName: b.medicineName,
                scheduledTime: b.scheduledTime,
                enabled: b.enabled,
                lastStatus: staleTaken || staleDay ? 'pending' : b.lastStatus,
                lastTakenDate: staleTaken ? '' : b.lastTakenDate,
                lastStatusDate: staleDay ? todayKey : b.lastStatusDate,
                modifiedAtMs: b.modifiedAtMs,
                currentDoseId: b.currentDoseId,
                scheduleVersion: b.scheduleVersion ?? 1,
              };
            }),
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          telemetry?: Omit<HardwareState, 'ownerId' | 'viewerUids'>;
          activeAlarmBox?: 1 | 2 | 3 | null;
          confirmations?: Array<{ id: string; boxNumber: 1 | 2 | 3 }>;
        };

        if (data.telemetry) {
          setHardware((prev) => ({
            ...prev,
            ...data.telemetry!,
          }));
        }

        if (data.confirmations && data.confirmations.length > 0) {
          for (const conf of data.confirmations) {
            if (processedConfirmIdsRef.current.has(conf.id)) continue;
            processedConfirmIdsRef.current.add(conf.id);
            const targetBox = boxes.find((b) => b.boxNumber === conf.boxNumber);
            if (targetBox) {
              await handleConfirmTaken(targetBox, 'esp32');
            }
          }
        } else if (data.activeAlarmBox && !activeAlarmBox) {
          const targetBox = boxes.find((b) => b.boxNumber === data.activeAlarmBox);
          const alreadyTakenToday =
            targetBox && targetBox.lastStatus === 'taken' && targetBox.lastTakenDate === todayKey;
          const silencedUntil = targetBox ? silencedUntilRef.current[targetBox.id] || 0 : 0;
          if (targetBox && targetBox.enabled && !alreadyTakenToday && Date.now() >= silencedUntil) {
            triggerAlarmForBox(targetBox);
          }
        }
      } catch {
        // Bridge unreachable temporarily
      }
    };

    void syncBridge();
    const interval = window.setInterval(() => void syncBridge(), 4000);
    return () => window.clearInterval(interval);
  }, [patientSpace, bridgeKey, boxes, activeAlarmBox, handleConfirmTaken, triggerAlarmForBox]);

  // Automatic 1-hour cleanup for expired temporary medicine photo shares
  useEffect(() => {
    if (!patientSpace || photoShares.length === 0) return;
    const nowMs = now.getTime();
    for (const share of photoShares) {
      // Wait 3s past expiresAtMs to align with Firestore request.time clock
      if (nowMs >= share.expiresAtMs + 3000) {
        void deleteDoc(doc(db, 'patients', patientSpace.ownerId, 'photoShares', share.id)).catch(() => {
          // Ignore if already removed by another client or cloud cleanup
        });
      }
    }
  }, [now, patientSpace, photoShares]);

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleCompleteRegistration = async (params: {
    displayName: string;
    role: UserRole;
    careCodeToJoin?: string;
    relationship?: string;
    emergencyPhone?: string;
  }) => {
    if (!firebaseUser) return;
    const uid = firebaseUser.uid;
    let activePatientId = uid;

    if (params.role === 'patient') {
      const careCode = generateCareCode();
      const hardwareBridgeId = `ESP32-${uid.slice(0, 6).toUpperCase()}`;

      await setDoc(doc(db, 'careCodes', careCode), {
        code: careCode,
        patientId: uid,
        patientName: params.displayName,
        createdAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'patients', uid), {
        ownerId: uid,
        patientName: params.displayName,
        careCode,
        viewerUids: [uid],
        followUpMinutes: 5,
        alarmTone: 'chime',
        alarmMode: 'playlist',
        alarmVolume: 85,
        remindMeMinutes: 5,
        familyAlertMinutes: 5,
        usePerBoxSounds: false,
        box1Tone: 'chime',
        box2Tone: 'bell',
        box3Tone: 'melody',
        timezoneName:
          typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : 'UTC',
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        largeText: true,
        notificationsEnabled: true,
        hardwareBridgeId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const defaultBoxes: Array<{
        id: 'box_1' | 'box_2' | 'box_3';
        boxNumber: 1 | 2 | 3;
        periodLabel: 'Morning' | 'Afternoon' | 'Evening';
        medicineName: string;
        description: string;
        scheduledTime: string;
      }> = [
        {
          id: 'box_1',
          boxNumber: 1,
          periodLabel: 'Morning',
          medicineName: 'Morning Blood Pressure Tablet',
          description: 'Take after breakfast with water',
          scheduledTime: '08:00',
        },
        {
          id: 'box_2',
          boxNumber: 2,
          periodLabel: 'Afternoon',
          medicineName: 'Afternoon Vitamin D3',
          description: 'Take with lunch',
          scheduledTime: '13:00',
        },
        {
          id: 'box_3',
          boxNumber: 3,
          periodLabel: 'Evening',
          medicineName: 'Evening Cholesterol Tablet',
          description: 'Take after dinner',
          scheduledTime: '20:00',
        },
      ];

      const todayKey = getTodayDateKey(new Date());
      const nowMs = Date.now();
      await Promise.all([
        ...defaultBoxes.map((b) =>
          setDoc(doc(db, 'patients', uid, 'boxes', b.id), {
            ownerId: uid,
            viewerUids: [uid],
            boxNumber: b.boxNumber,
            periodLabel: b.periodLabel,
            medicineName: b.medicineName,
            description: b.description,
            scheduledTime: b.scheduledTime,
            enabled: true,
            repeatDaily: true,
            lastTakenDate: '',
            lastStatusDate: todayKey,
            lastStatus: 'pending',
            lastConfirmedAt: '',
            lastConfirmedBy: '',
            currentDoseId: `dose_${todayKey}_box${b.boxNumber}_v1`,
            scheduleVersion: 1,
            modifiedAtMs: nowMs,
            updatedAt: serverTimestamp(),
          })
        ),
        setDoc(doc(db, 'patients', uid, 'hardware', 'esp32_main'), {
          ...DEFAULT_HARDWARE(uid, [uid]),
          updatedAt: serverTimestamp(),
        }),
      ]);
    } else {
      const code = (params.careCodeToJoin || '').toUpperCase();
      const codeSnap = await getDoc(doc(db, 'careCodes', code));
      if (!codeSnap.exists()) {
        throw new Error('Caregiver code not found. Please verify the 6-character code with your family member.');
      }
      const codeData = codeSnap.data() as { patientId: string };
      activePatientId = codeData.patientId;

      await setDoc(doc(db, 'patients', activePatientId, 'caregivers', uid), {
        patientId: activePatientId,
        caregiverId: uid,
        caregiverName: params.displayName,
        relationship: params.relationship || 'Family Caregiver',
        careCodeUsed: code,
        notifyOnConfirm: true,
        notifyOnMissed: true,
        createdAt: serverTimestamp(),
      });

      const pSnap = await getDoc(doc(db, 'patients', activePatientId));
      if (pSnap.exists()) {
        const existingUids = (pSnap.data() as PatientSpace).viewerUids || [activePatientId];
        const nextUids = Array.from(new Set([...existingUids, uid])).slice(0, 6);
        await updateDoc(doc(db, 'patients', activePatientId), {
          viewerUids: nextUids,
          updatedAt: serverTimestamp(),
        });
        await Promise.all(
          (['box_1', 'box_2', 'box_3'] as const).map((bId) =>
            updateDoc(doc(db, 'patients', activePatientId, 'boxes', bId), {
              viewerUids: nextUids,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }
    }

    const newProfile: UserProfile = {
      uid,
      displayName: params.displayName,
      role: params.role,
      activePatientId,
    };

    await setDoc(doc(db, 'users', uid), {
      ...newProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'users', uid, 'private', 'info'), {
      uid,
      email: firebaseUser.email || 'user@example.com',
      phone: params.emergencyPhone || '',
      updatedAt: serverTimestamp(),
    });

    setProfile(newProfile);
    setNeedsRegistration(false);
    setScreen('dashboard');
  };

  const handleSaveBox = async (params: {
    boxNumber: 1 | 2 | 3;
    medicineName: string;
    scheduledTime: string;
    description: string;
    enabled: boolean;
    repeatDaily: boolean;
  }) => {
    if (!patientSpace) return;
    const boxId = `box_${params.boxNumber}` as 'box_1' | 'box_2' | 'box_3';
    const existingBox = boxes.find((b) => b.boxNumber === params.boxNumber);
    const todayKey = getTodayDateKey(new Date());
    const nowMs = Date.now();
    const nextVersion = (existingBox?.scheduleVersion ?? 1) + 1;
    const newDoseId = `dose_${todayKey}_box${params.boxNumber}_v${nextVersion}_${nowMs.toString(36)}`;
    const prevStatus = existingBox?.lastStatus || 'pending';
    const periodLabel =
      existingBox?.periodLabel ||
      (params.boxNumber === 1 ? 'Morning' : params.boxNumber === 2 ? 'Afternoon' : 'Evening');
    const actor = profile?.role === 'caregiver' ? 'caregiver' : 'app';

    // Reset local alarm / silence / delay state for the edited box only
    delete silencedUntilRef.current[boxId];
    delete familySilencedUntilRef.current[boxId];
    delete repeatAlarmLastRef.current[`${todayKey}_${boxId}`];
    if (activeAlarmBox?.id === boxId) {
      alarmAudio.stop();
      setIsSoundPlaying(false);
      setActiveAlarmBox(null);
      setFollowUpCountdownSec(null);
    }

    try {
      const safeMedicineName = params.medicineName.trim().slice(0, 100);
      const safeDescription = params.description.trim().slice(0, 240);
      const safeViewerUids = (
        patientSpace.viewerUids?.length ? patientSpace.viewerUids : [patientSpace.ownerId]
      ).slice(0, 6);

      await updateDoc(doc(db, 'patients', patientSpace.ownerId, 'boxes', boxId), {
        medicineName: safeMedicineName,
        scheduledTime: params.scheduledTime,
        description: safeDescription,
        enabled: params.enabled,
        repeatDaily: params.repeatDaily,
        lastStatus: 'pending',
        lastStatusDate: todayKey,
        lastTakenDate: '',
        lastConfirmedAt: '',
        lastConfirmedBy: '',
        currentDoseId: newDoseId,
        scheduleVersion: nextVersion,
        modifiedAtMs: nowMs,
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'patients', patientSpace.ownerId, 'logs', `edit_${nowMs}_${params.boxNumber}`), {
        ownerId: patientSpace.ownerId,
        viewerUids: safeViewerUids,
        boxNumber: params.boxNumber,
        periodLabel,
        medicineName: safeMedicineName,
        scheduledTime: params.scheduledTime,
        status: 'edited',
        confirmedBy: actor,
        dateKey: todayKey,
        doseId: newDoseId,
        notes: `Schedule edited (${prevStatus.toUpperCase()} -> reset to PENDING). Timing: ${params.scheduledTime}.`.slice(
          0,
          200
        ),
        createdAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'patients', patientSpace.ownerId, 'alerts', `sched_${nowMs}_${params.boxNumber}`), {
        ownerId: patientSpace.ownerId,
        viewerUids: safeViewerUids,
        type: 'schedule_updated',
        boxNumber: params.boxNumber,
        medicineName: safeMedicineName,
        message: `Schedule updated: ${patientSpace.patientName} edited Box ${params.boxNumber} (${safeMedicineName}) to ${params.scheduledTime}. Status reset to PENDING.`.slice(
          0,
          280
        ),
        acknowledged: false,
        createdAt: serverTimestamp(),
      });

      if (bridgeKey) {
        const updatedBoxesPayload = boxes.map((b) =>
          b.boxNumber === params.boxNumber
            ? {
                boxNumber: b.boxNumber,
                periodLabel: b.periodLabel,
                medicineName: params.medicineName,
                scheduledTime: params.scheduledTime,
                enabled: params.enabled,
                lastStatus: 'pending' as const,
                lastTakenDate: '',
                lastStatusDate: todayKey,
                modifiedAtMs: nowMs,
                currentDoseId: newDoseId,
                scheduleVersion: nextVersion,
              }
            : {
                boxNumber: b.boxNumber,
                periodLabel: b.periodLabel,
                medicineName: b.medicineName,
                scheduledTime: b.scheduledTime,
                enabled: b.enabled,
                lastStatus: b.lastStatus,
                lastTakenDate: b.lastTakenDate,
                lastStatusDate: b.lastStatusDate,
                modifiedAtMs: b.modifiedAtMs,
                currentDoseId: b.currentDoseId,
                scheduleVersion: b.scheduleVersion ?? 1,
              }
        );
        void fetch('/api/esp32/bridge/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bridgeId: patientSpace.hardwareBridgeId,
            bridgeKey,
            timezoneOffsetMinutes: new Date().getTimezoneOffset(),
            repeatMinutes: patientSpace.followUpMinutes || 5,
            activeAlarmBox: activeAlarmBox?.id === boxId ? null : activeAlarmBox?.boxNumber ?? null,
            boxes: updatedBoxesPayload,
          }),
        }).catch(() => {
          // Periodic sync will retry if bridge is temporarily unreachable
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `patients/${patientSpace.ownerId}/boxes/${boxId}`);
    }
  };

  const handleToggleBoxEnabled = async (box: MedicineBox) => {
    if (!patientSpace) return;
    const todayKey = getTodayDateKey(new Date());
    const nowMs = Date.now();
    const nextEnabled = !box.enabled;
    const nextVersion = (box.scheduleVersion ?? 1) + 1;
    const newDoseId = `dose_${todayKey}_box${box.boxNumber}_v${nextVersion}_${nowMs.toString(36)}`;
    const actor = profile?.role === 'caregiver' ? 'caregiver' : 'app';

    delete silencedUntilRef.current[box.id];
    delete familySilencedUntilRef.current[box.id];
    delete repeatAlarmLastRef.current[`${todayKey}_${box.id}`];
    if (activeAlarmBox?.id === box.id) {
      alarmAudio.stop();
      setIsSoundPlaying(false);
      setActiveAlarmBox(null);
      setFollowUpCountdownSec(null);
    }

    try {
      const safeMedicineName = (box.medicineName || `Box ${box.boxNumber} Medicine`).slice(0, 100);
      const safeViewerUids = (
        patientSpace.viewerUids?.length ? patientSpace.viewerUids : [patientSpace.ownerId]
      ).slice(0, 6);

      await updateDoc(doc(db, 'patients', patientSpace.ownerId, 'boxes', box.id), {
        enabled: nextEnabled,
        lastStatus: 'pending',
        lastStatusDate: todayKey,
        lastTakenDate: '',
        lastConfirmedAt: '',
        lastConfirmedBy: '',
        currentDoseId: newDoseId,
        scheduleVersion: nextVersion,
        modifiedAtMs: nowMs,
        updatedAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'patients', patientSpace.ownerId, 'logs', `edit_${nowMs}_${box.boxNumber}`), {
        ownerId: patientSpace.ownerId,
        viewerUids: safeViewerUids,
        boxNumber: box.boxNumber,
        periodLabel: box.periodLabel,
        medicineName: safeMedicineName,
        scheduledTime: box.scheduledTime,
        status: 'edited',
        confirmedBy: actor,
        dateKey: todayKey,
        doseId: newDoseId,
        notes: `Reminder ${nextEnabled ? 'enabled' : 'paused'}; status reset to PENDING.`.slice(0, 200),
        createdAt: serverTimestamp(),
      });

      await setDoc(doc(db, 'patients', patientSpace.ownerId, 'alerts', `sched_${nowMs}_${box.boxNumber}`), {
        ownerId: patientSpace.ownerId,
        viewerUids: safeViewerUids,
        type: 'schedule_updated',
        boxNumber: box.boxNumber,
        medicineName: safeMedicineName,
        message: `${patientSpace.patientName} ${nextEnabled ? 'enabled' : 'paused'} Box ${box.boxNumber} (${safeMedicineName}) reminder. Status reset to PENDING.`.slice(
          0,
          280
        ),
        acknowledged: false,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `patients/${patientSpace.ownerId}/boxes/${box.id}`);
    }
  };

  // REMIND ME action: postpones active ring for configurable short period without cancelling ongoing 5-min reliability
  const handleRemindMe = (box: MedicineBox) => {
    if (!patientSpace) return;
    const mins = Math.max(1, patientSpace.remindMeMinutes || 5);
    const todayKey = getTodayDateKey(new Date());
    silencedUntilRef.current[box.id] = Date.now() + mins * 60 * 1000;
    repeatAlarmLastRef.current[`${todayKey}_${box.id}`] = Date.now();
    alarmAudio.stop();
    setIsSoundPlaying(false);
    setActiveAlarmBox(null);
    setFollowUpCountdownSec(null);
    setScreen('dashboard');
  };

  const handleJoinPatientByCode = async (code: string, relationship: string) => {
    if (!firebaseUser || !profile) return;
    const codeSnap = await getDoc(doc(db, 'careCodes', code));
    if (!codeSnap.exists()) {
      throw new Error('Caregiver pairing code was not found.');
    }
    const { patientId } = codeSnap.data() as { patientId: string };
    const uid = firebaseUser.uid;

    await setDoc(doc(db, 'patients', patientId, 'caregivers', uid), {
      patientId,
      caregiverId: uid,
      caregiverName: profile.displayName,
      relationship,
      careCodeUsed: code,
      notifyOnConfirm: true,
      notifyOnMissed: true,
      createdAt: serverTimestamp(),
    });

    const pSnap = await getDoc(doc(db, 'patients', patientId));
    if (pSnap.exists()) {
      const existingUids = (pSnap.data() as PatientSpace).viewerUids || [patientId];
      const nextUids = Array.from(new Set([...existingUids, uid])).slice(0, 6);
      await updateDoc(doc(db, 'patients', patientId), {
        viewerUids: nextUids,
        updatedAt: serverTimestamp(),
      });
      await Promise.all(
        (['box_1', 'box_2', 'box_3'] as const).map((bId) =>
          updateDoc(doc(db, 'patients', patientId, 'boxes', bId), {
            viewerUids: nextUids,
            updatedAt: serverTimestamp(),
          })
        )
      );
    }

    await updateDoc(doc(db, 'users', uid), {
      activePatientId: patientId,
      updatedAt: serverTimestamp(),
    });
    setProfile({ ...profile, activePatientId: patientId });
  };

  const handleAcknowledgeAlert = async (alertId: string) => {
    if (!patientSpace) return;
    try {
      await updateDoc(doc(db, 'patients', patientSpace.ownerId, 'alerts', alertId), {
        acknowledged: true,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `patients/${patientSpace.ownerId}/alerts/${alertId}`);
    }
  };

  const handleSendTestFamilyAlert = async () => {
    if (!patientSpace) return;
    const alertId = `test_${Date.now()}`;
    try {
      await setDoc(doc(db, 'patients', patientSpace.ownerId, 'alerts', alertId), {
        ownerId: patientSpace.ownerId,
        viewerUids: patientSpace.viewerUids,
        type: 'test',
        boxNumber: 1,
        medicineName: boxes[0]?.medicineName || 'Morning Medicine',
        message: `Test family monitoring alert sent for ${patientSpace.patientName}.`,
        acknowledged: false,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `patients/${patientSpace.ownerId}/alerts/${alertId}`);
    }
  };


  const handleShareMedicinePhoto = async (params: {
    dataUrl: string;
    boxNumber: 0 | 1 | 2 | 3;
    medicineName: string;
    selectedCaregiverUids: string[];
  }) => {
    if (!firebaseUser || !patientSpace || profile?.role !== 'patient') {
      throw new Error('Only the patient owner can share a confirmation photo.');
    }
    const uploadRes = await fetch('/api/temp-photos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: params.dataUrl }),
    });
    const uploadData = (await uploadRes.json()) as {
      photoId?: string;
      photoToken?: string;
      uploadedAtMs?: number;
      expiresAtMs?: number;
      error?: string;
    };
    if (
      !uploadRes.ok ||
      !uploadData.photoId ||
      !uploadData.photoToken ||
      !uploadData.uploadedAtMs ||
      !uploadData.expiresAtMs
    ) {
      throw new Error(uploadData.error || 'Unable to upload temporary confirmation photo.');
    }

    const patientId = patientSpace.ownerId;
    const recipientUids = Array.from(
      new Set([patientId, ...params.selectedCaregiverUids])
    ).slice(0, 6);

    await setDoc(doc(db, 'patients', patientId, 'photoShares', uploadData.photoId), {
      photoId: uploadData.photoId,
      ownerId: patientId,
      patientName: patientSpace.patientName,
      recipientUids,
      boxNumber: params.boxNumber,
      medicineName: params.medicineName.slice(0, 100),
      photoToken: uploadData.photoToken,
      uploadedAtMs: uploadData.uploadedAtMs,
      expiresAtMs: uploadData.uploadedAtMs + 3600000,
      createdAt: serverTimestamp(),
    });

    const alertId = `photo_${Date.now()}_${params.boxNumber}`;
    await setDoc(doc(db, 'patients', patientId, 'alerts', alertId), {
      ownerId: patientId,
      viewerUids: recipientUids,
      type: 'photo_shared',
      boxNumber: params.boxNumber === 0 ? 1 : params.boxNumber,
      medicineName: params.medicineName.slice(0, 100),
      message: `${patientSpace.patientName} shared an optional medicine confirmation photo (available for 1 hour).`,
      acknowledged: false,
      photoId: uploadData.photoId,
      photoExpiresAtMs: uploadData.uploadedAtMs + 3600000,
      createdAt: serverTimestamp(),
    });
  };

  const handleDeletePhotoShare = async (share: PhotoShare) => {
    if (!patientSpace) return;
    if (share.photoId && share.photoToken) {
      try {
        await fetch(
          `/api/temp-photos/${encodeURIComponent(share.photoId)}?token=${encodeURIComponent(
            share.photoToken
          )}`,
          { method: 'DELETE' }
        );
      } catch {
        // Ignore if already expired on server
      }
    }
    try {
      await deleteDoc(doc(db, 'patients', patientSpace.ownerId, 'photoShares', share.id));
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `patients/${patientSpace.ownerId}/photoShares/${share.id}`
      );
    }
  };

  const handleSaveSettings = async (params: {
    followUpMinutes: number;
    alarmTone: AlarmTone;
    alarmMode: AlarmMode;
    alarmVolume: number;
    remindMeMinutes: number;
    familyAlertMinutes: number;
    usePerBoxSounds: boolean;
    box1Tone: AlarmTone;
    box2Tone: AlarmTone;
    box3Tone: AlarmTone;
    customSoundName: string;
    box1CustomSoundName: string;
    box2CustomSoundName: string;
    box3CustomSoundName: string;
    timezoneName: string;
    timezoneOffsetMinutes: number;
    largeText: boolean;
    notificationsEnabled: boolean;
  }) => {
    if (!patientSpace) return;
    try {
      await updateDoc(doc(db, 'patients', patientSpace.ownerId), {
        ...params,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `patients/${patientSpace.ownerId}`);
    }
  };

  const handleSaveCaregiverAlertSettings = async (params: {
    notifyOnMissed: boolean;
    familyAlertTone: FamilyAlertTone;
    familyAlertVolume: number;
    familyVibrationEnabled: boolean;
  }) => {
    if (!patientSpace || !firebaseUser) return;
    try {
      localStorage.setItem('family_alert_tone', params.familyAlertTone);
      localStorage.setItem('family_alert_volume', String(params.familyAlertVolume));
      localStorage.setItem('family_alert_vibration', String(params.familyVibrationEnabled));
    } catch {
      // Ignore storage restrictions
    }
    try {
      await updateDoc(doc(db, 'patients', patientSpace.ownerId, 'caregivers', firebaseUser.uid), {
        notifyOnMissed: params.notifyOnMissed,
        familyAlertTone: params.familyAlertTone,
        familyAlertVolume: params.familyAlertVolume,
        familyVibrationEnabled: params.familyVibrationEnabled,
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `patients/${patientSpace.ownerId}/caregivers/${firebaseUser.uid}`
      );
    }
  };

  const handleTestHardwareConnection = async (): Promise<{ ok: boolean; message: string }> => {
    if (!patientSpace) return { ok: false, message: 'No active care space.' };
    try {
      const res = await fetch('/api/esp32/test-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bridgeId: patientSpace.hardwareBridgeId,
          bridgeKey,
          action: 'ping',
        }),
      });
      if (!res.ok) return { ok: false, message: 'Bridge returned an error.' };
      const data = (await res.json()) as { serverTimeIso: string; telemetry: HardwareState };
      return {
        ok: true,
        message: data.telemetry.esp32Connected
          ? `ESP32 & Bridge reachable (${new Date(data.serverTimeIso).toLocaleTimeString()}).`
          : `Cloud Bridge reachable (${new Date(data.serverTimeIso).toLocaleTimeString()}). Waiting for physical ESP32 heartbeat.`,
      };
    } catch {
      return { ok: false, message: 'Unable to reach hardware bridge server.' };
    }
  };

  const handleRunHardwareSelfTest = async () => {
    if (!patientSpace) return;
    const res = await fetch('/api/esp32/test-command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bridgeId: patientSpace.hardwareBridgeId,
        bridgeKey,
        action: 'self_test',
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { telemetry: HardwareState };
      setHardware((prev) => ({ ...prev, ...data.telemetry }));
      alarmAudio.playOnce(patientSpace.alarmTone || 'chime');
    }
  };

  const handleClearHardwareSelfTest = async () => {
    if (!patientSpace) return;
    const res = await fetch('/api/esp32/test-command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bridgeId: patientSpace.hardwareBridgeId,
        bridgeKey,
        action: 'clear_test',
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { telemetry: HardwareState };
      setHardware((prev) => ({ ...prev, ...data.telemetry }));
    }
  };

  const handleSimulatePushButton = async (boxNumber: 1 | 2 | 3) => {
    if (!patientSpace) return;
    await fetch('/api/esp32/test-command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bridgeId: patientSpace.hardwareBridgeId,
        bridgeKey,
        action: 'simulate_button',
        boxNumber,
      }),
    });
    const targetBox = boxes.find((b) => b.boxNumber === boxNumber);
    if (targetBox) {
      await handleConfirmTaken(targetBox, 'esp32');
    }
  };

  if (showSplash) {
    return <SplashScreen onContinue={() => setShowSplash(false)} />;
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F7FAFC] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-[#1D6FE8] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-base font-semibold text-slate-700">Connecting to Smart Medicine Reminder...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || needsRegistration || !profile || !patientSpace) {
    return (
      <AuthScreen
        isSigningIn={isSigningIn}
        needsRegistration={Boolean(firebaseUser && needsRegistration)}
        defaultName={firebaseUser?.displayName || ''}
        authError={authError}
        onGoogleSignIn={handleGoogleSignIn}
        onCompleteRegistration={handleCompleteRegistration}
      />
    );
  }

  const navItems: Array<{ id: AppScreen; label: string; icon: React.ReactNode }> = [
    { id: 'dashboard', label: 'Dashboard', icon: <Home className="w-5 h-5" /> },
    { id: 'schedule', label: 'Schedules', icon: <CalendarClock className="w-5 h-5" /> },
    { id: 'hardware', label: 'Hardware', icon: <Cpu className="w-5 h-5" /> },
    { id: 'family', label: 'Family', icon: <Users className="w-5 h-5" /> },
  ];

  const resolveBoxSoundLabel = (box: MedicineBox | null): string => {
    if (!box) return 'Default Alarm';
    const usePerBox = Boolean(patientSpace.usePerBoxSounds);
    const customName = usePerBox
      ? box.boxNumber === 1
        ? patientSpace.box1CustomSoundName
        : box.boxNumber === 2
          ? patientSpace.box2CustomSoundName
          : patientSpace.box3CustomSoundName
      : patientSpace.customSoundName;
    if ((patientSpace.alarmMode === 'custom' || usePerBox) && customName) {
      return `Custom: ${customName}`;
    }
    const toneId = usePerBox
      ? box.boxNumber === 1
        ? patientSpace.box1Tone || patientSpace.alarmTone
        : box.boxNumber === 2
          ? patientSpace.box2Tone || patientSpace.alarmTone
          : patientSpace.box3Tone || patientSpace.alarmTone
      : patientSpace.alarmTone;
    return BUILTIN_ALARM_PLAYLIST.find((t) => t.id === toneId)?.label || 'Gentle Morning Chime';
  };

  return (
    <div className="min-h-screen bg-[#F7FAFC] text-slate-900 pb-24 md:pb-12">
      {/* WhatsApp-Style Screen Notification Overlays (Patient & Family Caregiver Alarms) */}
      {activeAlarmBox && profile.role === 'patient' && (
        <PatientWhatsAppBanner
          box={activeAlarmBox}
          remindMeMinutes={patientSpace.remindMeMinutes || 5}
          isSoundPlaying={isSoundPlaying}
          onTaken={(box) => handleConfirmTaken(box)}
          onRemindMe={handleRemindMe}
          onOpenAlarmScreen={() => setScreen('alarm')}
        />
      )}

      {justConfirmedBox &&
        profile.role === 'patient' &&
        screen !== 'alarm' &&
        !activeAlarmBox &&
        !sharePhotoOpen && (
          <PostTakenShareBanner
            box={justConfirmedBox}
            onSharePhoto={(boxNum) => {
              setSharePhotoDefaultBox(boxNum);
              setJustConfirmedBox(null);
              setSharePhotoOpen(true);
            }}
            onDismiss={() => setJustConfirmedBox(null)}
          />
        )}

      {familyAlarmBox && profile.role === 'caregiver' && (
        <FamilyDelayedWhatsAppBanner
          patientName={patientSpace.patientName}
          box={familyAlarmBox}
          isAlarmSounding={isFamilySoundPlaying}
          onCheckStatus={() => setScreen('dashboard')}
          onSilenceFamilyAlarm={() => {
            const intervalMins = Math.max(1, patientSpace.familyAlertMinutes || 5);
            familySilencedUntilRef.current[familyAlarmBox.id] = Date.now() + intervalMins * 60 * 1000;
            alarmAudio.stop();
            setIsFamilySoundPlaying(false);
            setFamilyAlarmBox(null);
          }}
        />
      )}

      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-8">
          <button
            onClick={() => setScreen('dashboard')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Smart Medicine Reminder
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setScreen(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  screen === item.id
                    ? 'text-[#1D6FE8] font-semibold border-b-2 border-[#1D6FE8]'
                    : 'hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => setScreen('add_medicine')}
              className="min-h-[44px] px-4 py-2 text-sm font-semibold text-white bg-[#1D6FE8] rounded-xl hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Add Medicine
            </button>
          </div>
        </div>
      </header>

      {/* Secondary Utility Toolbar (Alarm Center, History, Settings, PWA Install) */}
      <div className="max-w-7xl mx-auto px-4 md:px-6 pt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setScreen('alarm')}
            className={`min-h-[40px] px-3.5 rounded-xl border text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              activeAlarmBox
                ? 'border-red-300 bg-red-600 text-white'
                : screen === 'alarm'
                  ? 'border-[#1D6FE8] bg-blue-50 text-[#1D6FE8]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <BellRing className="w-4 h-4" />
            {activeAlarmBox ? `Alarm Active: Box ${activeAlarmBox.boxNumber}` : 'Alarm Center'}
          </button>

          <button
            onClick={() => setScreen('history')}
            className={`min-h-[40px] px-3.5 rounded-xl border text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              screen === 'history'
                ? 'border-[#1D6FE8] bg-blue-50 text-[#1D6FE8]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <History className="w-4 h-4" />
            History
          </button>

          <button
            onClick={() => setScreen('settings')}
            className={`min-h-[40px] px-3.5 rounded-xl border text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
              screen === 'settings'
                ? 'border-[#1D6FE8] bg-blue-50 text-[#1D6FE8]'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Settings className="w-4 h-4" />
            Settings
          </button>
        </div>

        <PWAInstallButton />
      </div>

      {/* Main Content Container */}
      <main className="max-w-7xl mx-auto px-4 md:px-6 py-6">
        {missingRingtoneNotice && profile.role === 'patient' && (
          <div className="mb-5 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-sm text-amber-950">
                <p className="font-bold">Saved Music File Not Found</p>
                <p className="mt-0.5">
                  Your saved music file <span className="font-semibold">"{missingRingtoneNotice}"</span> is missing or was removed, so a built-in alarm ringtone played instead. Please select another ringtone.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setMissingRingtoneNotice(null);
                  setScreen('settings');
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer"
              >
                Select Another Ringtone
              </button>
              <button
                type="button"
                onClick={() => setMissingRingtoneNotice(null)}
                aria-label="Dismiss notice"
                className="min-h-[40px] px-2.5 rounded-xl border border-amber-300 text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {screen === 'dashboard' && (
          <DashboardScreen
            now={now}
            profile={profile}
            patientSpace={patientSpace}
            boxes={boxes}
            logs={logs}
            alerts={alerts}
            caregivers={caregivers}
            photoShares={photoShares}
            hardware={hardware}
            largeText={patientSpace.largeText}
            onConfirmTaken={(box) => handleConfirmTaken(box)}
            onTriggerTestAlarm={triggerAlarmForBox}
            onEditBox={(num) => {
              setEditingBoxNum(num);
              setScreen('add_medicine');
            }}
            onNavigate={setScreen}
            onDeletePhotoShare={handleDeletePhotoShare}
            onAcknowledgeAlert={handleAcknowledgeAlert}
          />
        )}

        {screen === 'add_medicine' && (
          <AddMedicineScreen
            boxes={boxes}
            initialBoxNumber={editingBoxNum}
            onSaveBox={handleSaveBox}
            onCancel={() => setScreen('dashboard')}
          />
        )}

        {screen === 'schedule' && (
          <ScheduleScreen
            now={now}
            boxes={boxes}
            onToggleEnabled={handleToggleBoxEnabled}
            onConfirmTaken={(box) => handleConfirmTaken(box)}
            onEditBox={(num) => {
              setEditingBoxNum(num);
              setScreen('add_medicine');
            }}
          />
        )}

        {screen === 'alarm' && (
          <AlarmScreen
            activeAlarmBox={activeAlarmBox}
            justConfirmedBox={justConfirmedBox}
            boxes={boxes}
            isSoundPlaying={isSoundPlaying}
            repeatMinutes={patientSpace.followUpMinutes || 5}
            remindMeMinutes={patientSpace.remindMeMinutes || 5}
            repeatCountdownSec={followUpCountdownSec}
            activeSoundLabel={resolveBoxSoundLabel(activeAlarmBox)}
            isPatientOwner={profile.role === 'patient'}
            onConfirmTaken={(box) => handleConfirmTaken(box)}
            onRemindMe={handleRemindMe}
            onDismissConfirmed={() => {
              setJustConfirmedBox(null);
              setScreen('dashboard');
            }}
            onToggleSound={() => {
              if (isSoundPlaying) {
                alarmAudio.stop();
                setIsSoundPlaying(false);
              } else if (activeAlarmBox) {
                void alarmAudio.startPatientAlarm(patientSpace, activeAlarmBox.boxNumber).then((result) => {
                  if (result.usedFallbackForMissingFile) {
                    setMissingRingtoneNotice(result.missingFileName || 'saved music file');
                  }
                });
                setIsSoundPlaying(true);
              }
            }}
            onTriggerTestAlarm={triggerAlarmForBox}
            onOpenSharePhoto={(boxNum) => {
              setSharePhotoDefaultBox(boxNum);
              setSharePhotoOpen(true);
            }}
          />
        )}

        {screen === 'hardware' && (
          <HardwareScreen
            patientSpace={patientSpace}
            hardware={hardware}
            bridgeKey={bridgeKey}
            activeAlarmBoxNumber={activeAlarmBox?.boxNumber ?? null}
            onTestConnection={handleTestHardwareConnection}
            onRunSelfTest={handleRunHardwareSelfTest}
            onClearSelfTest={handleClearHardwareSelfTest}
            onSimulatePushButton={handleSimulatePushButton}
          />
        )}

        {screen === 'family' && (
          <FamilyScreen
            now={now}
            profile={profile}
            patientSpace={patientSpace}
            caregivers={caregivers}
            alerts={alerts}
            photoShares={photoShares}
            onJoinPatientByCode={handleJoinPatientByCode}
            onAcknowledgeAlert={handleAcknowledgeAlert}
            onSendTestFamilyAlert={handleSendTestFamilyAlert}
            onDeletePhotoShare={handleDeletePhotoShare}
          />
        )}

        {screen === 'history' && <HistoryScreen logs={logs} />}

        {screen === 'settings' && (
          <SettingsScreen
            profile={profile}
            patientSpace={patientSpace}
            currentCaregiver={currentCaregiver}
            onSaveSettings={handleSaveSettings}
            onSaveCaregiverAlertSettings={handleSaveCaregiverAlertSettings}
            onReplaySplash={() => setShowSplash(true)}
            onSignOut={async () => {
              alarmAudio.stop();
              await signOut(auth);
            }}
          />
        )}
      </main>

      <ShareMedicinePhotoModal
        isOpen={sharePhotoOpen}
        patientSpace={patientSpace}
        boxes={boxes}
        caregivers={caregivers}
        defaultBoxNumber={sharePhotoDefaultBox}
        onClose={() => setSharePhotoOpen(false)}
        onSharePhoto={handleShareMedicinePhoto}
      />

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics, <= 15% sticky height cap) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-4 h-16 items-center">
          {navItems.map((item) => {
            const active = screen === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setScreen(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  active ? 'text-[#1D6FE8]' : 'text-slate-500'
                }`}
              >
                {item.icon}
                <span className="text-[11px] font-semibold tracking-tight">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SmartMedicineApp />
    </ErrorBoundary>
  );
}
