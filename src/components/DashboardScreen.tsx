import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  Cpu,
  Edit3,
  History,
  Plus,
  Radio,
  Sun,
  Sunrise,
  Sunset,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  AppScreen,
  CaregiverLink,
  FamilyAlert,
  HardwareState,
  MedicineBox,
  MedicineLog,
  PatientSpace,
  PhotoShare,
  UserProfile,
} from '../types/medicine';
import { PhotoShareViewer } from './PhotoShareViewer';

interface DashboardScreenProps {
  now: Date;
  profile: UserProfile;
  patientSpace: PatientSpace;
  boxes: MedicineBox[];
  logs: MedicineLog[];
  alerts: FamilyAlert[];
  caregivers: CaregiverLink[];
  photoShares: PhotoShare[];
  hardware: HardwareState;
  largeText: boolean;
  onConfirmTaken: (box: MedicineBox) => Promise<void>;
  onTriggerTestAlarm: (box: MedicineBox) => void;
  onEditBox: (boxNumber: 1 | 2 | 3) => void;
  onNavigate: (screen: AppScreen) => void;
  onDeletePhotoShare: (share: PhotoShare) => Promise<void>;
  onAcknowledgeAlert: (alertId: string) => Promise<void>;
}

export function formatTime12h(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function getTodayDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMinutesFromMidnight(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  now,
  profile,
  patientSpace,
  boxes,
  logs,
  alerts,
  caregivers,
  photoShares,
  hardware,
  largeText,
  onConfirmTaken,
  onTriggerTestAlarm,
  onEditBox,
  onNavigate,
  onDeletePhotoShare,
  onAcknowledgeAlert,
}) => {
  const todayKey = getTodayDateKey(now);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const isCaregiver = profile.role === 'caregiver';

  const sortedBoxes = [...boxes].sort((a, b) => a.boxNumber - b.boxNumber);

  const isTakenToday = (box: MedicineBox) =>
    box.lastStatus === 'taken' && box.lastTakenDate === todayKey;

  const isDelayedToday = (box: MedicineBox) =>
    !isTakenToday(box) &&
    box.lastStatus === 'delayed' &&
    (!box.lastStatusDate || box.lastStatusDate === todayKey);

  const takenCount = sortedBoxes.filter((b) => b.enabled && isTakenToday(b)).length;
  const delayedCount = sortedBoxes.filter((b) => b.enabled && isDelayedToday(b)).length;
  const enabledCount = sortedBoxes.filter((b) => b.enabled).length;
  const pendingCount = Math.max(0, enabledCount - takenCount);
  const repeatMins = patientSpace.followUpMinutes || 5;
  const visiblePhotoShares = photoShares.filter(
    (s) => !isCaregiver || s.recipientUids.includes(profile.uid)
  );

  const pendingEnabled = sortedBoxes
    .filter((b) => b.enabled && !isTakenToday(b))
    .sort((a, b) => getMinutesFromMidnight(a.scheduledTime) - getMinutesFromMidnight(b.scheduledTime));

  const nextUpcoming =
    pendingEnabled.find((b) => getMinutesFromMidnight(b.scheduledTime) >= currentMinutes) ||
    pendingEnabled[0] ||
    null;

  const formattedDate = now.toLocaleDateString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  const formattedClock = now.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  const getPeriodIcon = (boxNumber: 1 | 2 | 3) => {
    if (boxNumber === 1) return <Sunrise className="w-5 h-5 text-[#1D6FE8]" />;
    if (boxNumber === 2) return <Sun className="w-5 h-5 text-amber-600" />;
    return <Sunset className="w-5 h-5 text-emerald-600" />;
  };

  return (
    <div className="space-y-6">
      {/* Live Real-World Date & Time Header Strip */}
      <section className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[#1D6FE8] mb-1">
            {isCaregiver
              ? `Family Caregiver Dashboard · Monitoring ${patientSpace.patientName}`
              : `Patient Dashboard · ${patientSpace.patientName}`}
          </p>
          <h1
            className={`${
              largeText ? 'text-3xl md:text-4xl' : 'text-2xl md:text-3xl'
            } font-bold text-slate-900 tracking-tight`}
          >
            {formattedDate}
          </h1>
        </div>
        <div className="flex items-center gap-4">
          <div className="bg-[#EFF6FF] border border-blue-100 rounded-xl px-5 py-3 text-right">
            <div className="text-xs font-medium text-slate-600">Current Local Time</div>
            <div
              className={`${
                largeText ? 'text-3xl' : 'text-2xl'
              } font-bold font-mono-tabular text-[#1D6FE8]`}
            >
              {formattedClock}
            </div>
          </div>
        </div>
      </section>

      {/* Primary Focal Card + Summary Stack */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Focal Anchor: Next Medicine Alarm (7 cols) */}
        <section className="lg:col-span-7 bg-gradient-to-br from-[#1D6FE8] to-[#1557B8] text-white rounded-3xl p-6 md:p-8 flex flex-col justify-between shadow-sm">
          {nextUpcoming ? (
            <>
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <span className="text-sm font-semibold text-blue-100">
                    Next Medicine Alarm · Box {nextUpcoming.boxNumber} ({nextUpcoming.periodLabel})
                  </span>
                  <span className="font-mono-tabular text-base font-semibold text-white bg-white/15 px-3 py-1 rounded-lg">
                    {formatTime12h(nextUpcoming.scheduledTime)}
                  </span>
                </div>

                <h2
                  className={`${
                    largeText ? 'text-3xl md:text-4xl' : 'text-2xl md:text-3xl'
                  } font-bold tracking-tight mb-2 text-balance`}
                >
                  {nextUpcoming.medicineName}
                </h2>
                <p className={`${largeText ? 'text-lg' : 'text-base'} text-blue-100 leading-relaxed mb-6`}>
                  {isDelayedToday(nextUpcoming)
                    ? `Delayed (past ${formatTime12h(nextUpcoming.scheduledTime)}). Repeating every ${repeatMins} minutes until confirmed. A delayed status does not prove medicine was missed.`
                    : nextUpcoming.description ||
                      `Scheduled for Box ${nextUpcoming.boxNumber} (${nextUpcoming.periodLabel}).`}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row flex-wrap gap-3">
                <button
                  onClick={() => void onConfirmTaken(nextUpcoming)}
                  className="flex-1 min-h-[56px] rounded-xl bg-emerald-500 text-white font-bold text-lg flex items-center justify-center gap-2.5 hover:bg-emerald-600 active:scale-[0.99] transition-all cursor-pointer px-5"
                >
                  <CheckCircle2 className="w-6 h-6 shrink-0" />
                  Medicine Taken
                </button>
                <button
                  onClick={() => onTriggerTestAlarm(nextUpcoming)}
                  className="min-h-[56px] rounded-xl bg-white/15 border border-white/25 text-white font-semibold text-base flex items-center justify-center gap-2 hover:bg-white/25 transition-colors cursor-pointer px-4 whitespace-nowrap"
                >
                  <BellRing className="w-5 h-5 shrink-0" />
                  Test Alarm
                </button>
              </div>
            </>
          ) : (
            <div className="py-4 flex flex-col justify-between h-full">
              <div>
                <p className="text-sm font-semibold text-emerald-200 mb-2">
                  All Scheduled Doses Completed Today
                </p>
                <h2 className="text-2xl md:text-3xl font-bold mb-2">
                  Great job staying on schedule
                </h2>
                <p className="text-base text-blue-100 leading-relaxed mb-6">
                  Every enabled medicine compartment for today has been confirmed. Your daily schedule repeats automatically tomorrow.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <button
                  onClick={() => onNavigate('schedule')}
                  className="min-h-[48px] rounded-xl bg-white text-[#1D6FE8] font-semibold text-base px-5 hover:bg-blue-50 transition-colors cursor-pointer"
                >
                  Review Full Schedule
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right Summary Stack (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          {/* Today's Adherence Summary */}
          <section className="bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">Today&apos;s Status</h2>
              <span className="text-sm font-semibold text-emerald-700 font-mono-tabular">
                {takenCount} of {enabledCount} Taken
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-[#ECFDF5] border border-emerald-200 p-3.5">
                <div className="flex items-center gap-1.5 text-emerald-800 text-xs font-semibold mb-1">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Taken</span>
                </div>
                <div className="text-2xl font-bold font-mono-tabular text-emerald-900">
                  {takenCount}
                </div>
              </div>
              <div className="rounded-xl bg-[#EFF6FF] border border-blue-200 p-3.5">
                <div className="flex items-center gap-1.5 text-[#1D6FE8] text-xs font-semibold mb-1">
                  <Clock className="w-4 h-4 shrink-0" />
                  <span>Pending</span>
                </div>
                <div className="text-2xl font-bold font-mono-tabular text-slate-900">
                  {pendingCount}
                </div>
              </div>
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5">
                <div className="flex items-center gap-1.5 text-amber-800 text-xs font-semibold mb-1">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Delayed</span>
                </div>
                <div className="text-2xl font-bold font-mono-tabular text-amber-900">
                  {delayedCount}
                </div>
              </div>
            </div>
          </section>

          {/* ESP32 Hardware Status Snapshot */}
          <section className="bg-white rounded-2xl border border-slate-200 p-6 flex-1 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <Cpu className="w-5 h-5 text-[#1D6FE8]" />
                  <h2 className="text-lg font-bold text-slate-900">ESP32 Medicine Box</h2>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg ${
                    hardware.esp32Connected
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {hardware.esp32Connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                  {hardware.esp32Connected ? 'Connected' : 'Standby / Offline'}
                </span>
              </div>

              <div className="space-y-1.5 text-sm text-slate-600 mb-4">
                <div className="flex items-center justify-between">
                  <span>DS3231 RTC Backup</span>
                  <span className="font-medium text-slate-900">
                    {hardware.rtcSynced ? 'Synchronized' : 'Local RTC Ready'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Box LEDs (1 / 2 / 3)</span>
                  <span className="font-mono-tabular font-medium text-slate-900">
                    {hardware.led1 ? 'ON' : 'OFF'} · {hardware.led2 ? 'ON' : 'OFF'} · {hardware.led3 ? 'ON' : 'OFF'}
                  </span>
                </div>
              </div>
            </div>

            <button
              onClick={() => onNavigate('hardware')}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 text-slate-800 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Radio className="w-4 h-4 text-[#1D6FE8]" />
              Open Hardware Dashboard
            </button>
          </section>
        </div>
      </div>

      {/* Patient Quick Actions Strip: Alarm Center, Connected Family, History */}
      {!isCaregiver && (
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('alarm')}
            className="bg-white rounded-2xl border border-slate-200 p-5 text-left hover:border-[#1D6FE8] transition-colors cursor-pointer space-y-2"
          >
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1D6FE8] flex items-center justify-center">
              <BellRing className="w-5 h-5" />
            </div>
            <div className="text-base font-bold text-slate-900">Repeated Alarm Settings</div>
            <p className="text-xs text-slate-600">
              Alarms repeat every {repeatMins} minutes with ESP32 LED &amp; buzzer until confirmed.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('family')}
            className="bg-white rounded-2xl border border-slate-200 p-5 text-left hover:border-[#1D6FE8] transition-colors cursor-pointer space-y-2"
          >
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-[#1D6FE8] flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div className="text-base font-bold text-slate-900">
              Connected Family ({caregivers.length})
            </div>
            <p className="text-xs text-slate-600">
              Care Code: <span className="font-mono-tabular font-bold">{patientSpace.careCode}</span>
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="bg-white rounded-2xl border border-slate-200 p-5 text-left hover:border-[#1D6FE8] transition-colors cursor-pointer space-y-2"
          >
            <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <History className="w-5 h-5" />
            </div>
            <div className="text-base font-bold text-slate-900">
              Medicine History ({logs.length})
            </div>
            <p className="text-xs text-slate-600">
              View Taken, Delayed, and ESP32 push-button logs.
            </p>
          </button>
        </section>
      )}

      {/* Today's 3-Box Medicine Schedule */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              {isCaregiver
                ? `${patientSpace.patientName}'s Today Schedule`
                : "Today's 3-Box Medicine Schedule"}
            </h2>
            <p className="text-sm text-slate-600">
              Morning, Afternoon, and Evening compartments synchronized with the ESP32 medicine box.
            </p>
          </div>
          <button
            onClick={() => onNavigate('add_medicine')}
            className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#1D6FE8] text-white font-semibold text-sm px-4 hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add / Edit Medicines
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {sortedBoxes.map((box) => {
            const taken = isTakenToday(box);
            const delayed = isDelayedToday(box);
            const missed = !taken && box.lastStatus === 'missed' && (!box.lastStatusDate || box.lastStatusDate === todayKey);

            return (
              <article
                key={box.id}
                className={`rounded-2xl border p-6 flex flex-col justify-between transition-colors ${
                  taken
                    ? 'bg-[#ECFDF5] border-emerald-200'
                    : delayed
                      ? 'bg-amber-50/70 border-amber-300'
                      : 'bg-white border-slate-200'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                      {getPeriodIcon(box.boxNumber)}
                      <span>
                        Box {box.boxNumber} · {box.periodLabel}
                      </span>
                    </div>
                    <button
                      onClick={() => onEditBox(box.boxNumber)}
                      aria-label={`Edit Box ${box.boxNumber}`}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                  </div>

                  <h3 className={`${largeText ? 'text-2xl' : 'text-xl'} font-bold text-slate-900 mb-1`}>
                    {box.medicineName}
                  </h3>
                  <div className="text-lg font-bold font-mono-tabular text-[#1D6FE8] mb-2">
                    {formatTime12h(box.scheduledTime)}
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed mb-5 min-h-[40px]">
                    {box.description || 'No additional instructions entered.'}
                  </p>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-600">Status</span>
                    {!box.enabled ? (
                      <span className="font-semibold text-slate-500">Reminder Paused</span>
                    ) : taken ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
                        <CheckCircle2 className="w-4 h-4" />
                        Taken (
                        {box.lastConfirmedBy === 'esp32'
                          ? 'ESP32 Button'
                          : box.lastConfirmedBy === 'caregiver'
                            ? 'Caregiver'
                            : 'App'}
                        )
                      </span>
                    ) : delayed ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
                        <AlertCircle className="w-4 h-4" />
                        Delayed (Past Schedule)
                      </span>
                    ) : missed ? (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-red-700">
                        <AlertCircle className="w-4 h-4" />
                        Unconfirmed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-semibold text-[#1D6FE8]">
                        <Clock className="w-4 h-4" />
                        Pending Today
                      </span>
                    )}
                  </div>

                  {box.enabled && !taken ? (
                    <button
                      onClick={() => void onConfirmTaken(box)}
                      className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white font-semibold text-base flex items-center justify-center gap-2 hover:bg-emerald-700 transition-colors cursor-pointer"
                    >
                      <CheckCircle2 className="w-5 h-5" />
                      Medicine Taken
                    </button>
                  ) : (
                    <button
                      onClick={() => onEditBox(box.boxNumber)}
                      className="w-full min-h-[48px] rounded-xl border border-slate-200 bg-white text-slate-800 font-semibold text-base hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      Edit Box {box.boxNumber} Timing
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Active 1-Hour Shared Medicine Photos (shown only when photos exist; never a bar on the boxes) */}
      {visiblePhotoShares.length > 0 && (
        <PhotoShareViewer
          now={now}
          photoShares={visiblePhotoShares}
          currentUid={profile.uid}
          isPatientOwner={!isCaregiver}
          onDeletePhotoShare={onDeletePhotoShare}
        />
      )}

      {/* Caregiver Dashboard Specific: Notifications & Confirmation History */}
      {isCaregiver && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                Delayed &amp; Confirmation Notifications
              </h2>
              <button
                onClick={() => onNavigate('family')}
                className="text-sm font-semibold text-[#1D6FE8] hover:underline cursor-pointer"
              >
                View All ({alerts.length})
              </button>
            </div>
            {alerts.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No notifications received yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {alerts.slice(0, 5).map((alert) => {
                  const isPhotoAlert = alert.type === 'photo_shared';
                  const photoExpired =
                    isPhotoAlert &&
                    alert.photoExpiresAtMs !== undefined &&
                    now.getTime() >= alert.photoExpiresAtMs;
                  return (
                    <div key={alert.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            alert.type === 'confirmed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : alert.type === 'delayed'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-blue-50 text-[#1D6FE8]'
                          }`}
                        >
                          {alert.type === 'confirmed' ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : alert.type === 'delayed' ? (
                            <AlertTriangle className="w-4 h-4" />
                          ) : alert.type === 'schedule_updated' ? (
                            <Edit3 className="w-4 h-4" />
                          ) : (
                            <Bell className="w-4 h-4" />
                          )}
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            Box {alert.boxNumber} · {alert.medicineName}
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5">{alert.message}</p>
                          {isPhotoAlert && (
                            <span
                              className={`inline-block mt-1 text-[11px] font-bold px-2 py-0.5 rounded ${
                                photoExpired
                                  ? 'bg-red-50 text-red-700'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {photoExpired ? 'Photo Expired' : 'Photo Available (1-Hour View)'}
                            </span>
                          )}
                        </div>
                      </div>
                      {!alert.acknowledged && (
                        <button
                          onClick={() => void onAcknowledgeAlert(alert.id)}
                          className="min-h-[34px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
                        >
                          Acknowledge
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                Recent Medicine Confirmation History
              </h2>
              <button
                onClick={() => onNavigate('history')}
                className="text-sm font-semibold text-[#1D6FE8] hover:underline cursor-pointer"
              >
                Full History ({logs.length})
              </button>
            </div>
            {logs.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                No confirmation history logged yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {logs.slice(0, 5).map((log) => (
                  <div key={log.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-semibold text-slate-900">
                        Box {log.boxNumber} · {log.medicineName}
                      </div>
                      <div className="text-xs text-slate-500 font-mono-tabular">
                        {log.dateKey} · {formatTime12h(log.scheduledTime)} ·{' '}
                        {log.confirmedBy === 'esp32' ? 'ESP32 Button' : log.confirmedBy}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-bold px-2.5 py-1 rounded-lg capitalize ${
                        log.status === 'taken'
                          ? 'bg-emerald-50 text-emerald-800'
                          : log.status === 'delayed'
                            ? 'bg-amber-50 text-amber-800'
                            : log.status === 'edited'
                              ? 'bg-blue-50 text-[#1D6FE8]'
                              : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {log.status === 'edited' ? 'Edited · Pending' : log.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
