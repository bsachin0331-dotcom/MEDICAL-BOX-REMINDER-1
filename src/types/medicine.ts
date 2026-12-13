export type AppScreen =
  | 'splash'
  | 'login'
  | 'dashboard'
  | 'add_medicine'
  | 'schedule'
  | 'alarm'
  | 'hardware'
  | 'family'
  | 'history'
  | 'settings';

export type UserRole = 'patient' | 'caregiver';
export type PeriodLabel = 'Morning' | 'Afternoon' | 'Evening';
export type DoseStatus = 'pending' | 'taken' | 'missed' | 'snoozed' | 'delayed';
export type ConfirmSource = 'app' | 'esp32' | 'caregiver' | '';
export type AlarmTone = 'chime' | 'bell' | 'pulse' | 'melody' | 'soft_harp';
export type FamilyAlertTone = 'urgent_siren' | 'clinical_alert' | 'emergency_bell';
export type AlarmMode = 'playlist' | 'custom';
export type AlarmSoundSlot = 'default' | 'box_1' | 'box_2' | 'box_3';

export interface UserProfile {
  uid: string;
  displayName: string;
  role: UserRole;
  activePatientId: string;
  fcmToken?: string;
  timezoneName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PatientSpace {
  ownerId: string;
  patientName: string;
  careCode: string;
  viewerUids: string[];
  followUpMinutes: number;
  alarmTone: AlarmTone;
  alarmMode?: AlarmMode;
  alarmVolume?: number;
  remindMeMinutes?: number;
  familyAlertMinutes?: number;
  usePerBoxSounds?: boolean;
  box1Tone?: AlarmTone;
  box2Tone?: AlarmTone;
  box3Tone?: AlarmTone;
  customSoundName?: string;
  box1CustomSoundName?: string;
  box2CustomSoundName?: string;
  box3CustomSoundName?: string;
  timezoneName?: string;
  timezoneOffsetMinutes?: number;
  largeText: boolean;
  notificationsEnabled: boolean;
  hardwareBridgeId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MedicineBox {
  id: 'box_1' | 'box_2' | 'box_3';
  ownerId: string;
  viewerUids: string[];
  boxNumber: 1 | 2 | 3;
  periodLabel: PeriodLabel;
  medicineName: string;
  description: string;
  scheduledTime: string; // HH:MM
  enabled: boolean;
  repeatDaily: boolean;
  lastTakenDate: string; // YYYY-MM-DD
  lastStatusDate?: string; // YYYY-MM-DD
  lastStatus: DoseStatus;
  lastConfirmedAt: string;
  lastConfirmedBy: ConfirmSource;
  currentDoseId?: string;
  scheduleVersion?: number;
  modifiedAtMs?: number;
  updatedAt?: unknown;
}

export interface MedicineLog {
  id: string;
  ownerId: string;
  viewerUids: string[];
  boxNumber: 1 | 2 | 3;
  periodLabel: PeriodLabel;
  medicineName: string;
  scheduledTime: string;
  status: 'taken' | 'missed' | 'snoozed' | 'delayed' | 'edited';
  confirmedBy: 'app' | 'esp32' | 'caregiver';
  dateKey: string;
  doseId?: string;
  notes: string;
  createdAt?: unknown;
}

export interface FamilyAlert {
  id: string;
  ownerId: string;
  viewerUids: string[];
  type:
    | 'confirmed'
    | 'unconfirmed'
    | 'delayed'
    | 'schedule_updated'
    | 'photo_shared'
    | 'hardware_offline'
    | 'test';
  boxNumber: 1 | 2 | 3;
  medicineName: string;
  message: string;
  acknowledged: boolean;
  scheduledTime?: string;
  dedupKey?: string;
  alarmRequired?: boolean;
  photoId?: string;
  photoExpiresAtMs?: number;
  createdAt?: unknown;
}

export interface PhotoShare {
  id: string;
  photoId: string;
  ownerId: string;
  patientName: string;
  recipientUids: string[];
  boxNumber: 0 | 1 | 2 | 3;
  medicineName: string;
  photoToken: string;
  uploadedAtMs: number;
  expiresAtMs: number;
  createdAt?: unknown;
}

export interface CaregiverLink {
  id: string;
  patientId: string;
  caregiverId: string;
  caregiverName: string;
  relationship: string;
  careCodeUsed: string;
  notifyOnConfirm: boolean;
  notifyOnMissed: boolean;
  familyAlertTone?: FamilyAlertTone;
  familyAlertVolume?: number;
  familyVibrationEnabled?: boolean;
  createdAt?: unknown;
}

export interface HardwareState {
  ownerId: string;
  viewerUids: string[];
  esp32Connected: boolean;
  wifiConnected: boolean;
  wifiSsid: string;
  wifiRssi: number;
  rtcSynced: boolean;
  rtcTimeIso: string;
  rtcDriftSeconds: number;
  buzzerActive: boolean;
  led1: boolean;
  led2: boolean;
  led3: boolean;
  lastHeartbeatAt: string;
  firmwareVersion: string;
  updatedAt?: unknown;
}
