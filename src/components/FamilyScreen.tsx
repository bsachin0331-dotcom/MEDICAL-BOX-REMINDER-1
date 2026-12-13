import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  HeartHandshake,
  Link2,
  ShieldCheck,
  UserPlus,
  Volume2,
} from 'lucide-react';
import { alarmAudio, requestBrowserNotifications } from '../lib/alarmAudio';
import type {
  CaregiverLink,
  FamilyAlert,
  PatientSpace,
  PhotoShare,
  UserProfile,
} from '../types/medicine';
import { PhotoShareViewer } from './PhotoShareViewer';

interface FamilyScreenProps {
  now: Date;
  profile: UserProfile;
  patientSpace: PatientSpace;
  caregivers: CaregiverLink[];
  alerts: FamilyAlert[];
  photoShares: PhotoShare[];
  onJoinPatientByCode: (code: string, relationship: string) => Promise<void>;
  onAcknowledgeAlert: (alertId: string) => Promise<void>;
  onSendTestFamilyAlert: () => Promise<void>;
  onDeletePhotoShare: (share: PhotoShare) => Promise<void>;
}

export const FamilyScreen: React.FC<FamilyScreenProps> = ({
  now,
  profile,
  patientSpace,
  caregivers,
  alerts,
  photoShares,
  onJoinPatientByCode,
  onAcknowledgeAlert,
  onSendTestFamilyAlert,
  onDeletePhotoShare,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [relationship, setRelationship] = useState('Family Caregiver');
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linkSuccess, setLinkSuccess] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [selectedNotificationNotice, setSelectedNotificationNotice] = useState<string | null>(null);
  const [notifPerm, setNotifPerm] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const handleGrantFamilyPermissions = async () => {
    const res = await requestBrowserNotifications();
    setNotifPerm(res);
    alarmAudio.playFamilyUrgentOnce(50, 'urgent_siren');
    alarmAudio.triggerFamilyVibration(true);
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(patientSpace.careCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLinkError(null);
    setLinkSuccess(null);
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length < 6) {
      setLinkError('Enter a valid 6-character Caregiver Pairing Code.');
      return;
    }
    setLinking(true);
    try {
      await onJoinPatientByCode(cleaned, relationship.trim() || 'Family Caregiver');
      setLinkSuccess(`Connected to care space (${cleaned}).`);
      setJoinCode('');
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : 'Unable to link using that code.');
    } finally {
      setLinking(false);
    }
  };

  const handleOpenPhotoAlert = (alert: FamilyAlert) => {
    const expired =
      (alert.photoExpiresAtMs !== undefined && now.getTime() >= alert.photoExpiresAtMs) ||
      (alert.photoId ? !photoShares.some((p) => p.photoId === alert.photoId && now.getTime() < p.expiresAtMs) : true);

    if (expired) {
      setSelectedNotificationNotice('Photo Expired — This temporary medicine photo reached its 1-hour limit and has been removed.');
    } else {
      setSelectedNotificationNotice('Temporary medicine photo is available in the 1-Hour Photo Sharing section below.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
            Family Member Monitoring
          </h1>
          <p className="text-base text-slate-600 mt-1">
            Receive delayed medicine reminders, confirmation notifications, and optional 1-hour confirmation photographs.
          </p>
        </div>

        <button
          onClick={() => void onSendTestFamilyAlert()}
          className="min-h-[48px] px-5 rounded-xl bg-[#1D6FE8] text-white font-semibold text-sm flex items-center gap-2 hover:bg-blue-700 transition-colors cursor-pointer"
        >
          <Bell className="w-4 h-4" />
          Send Test Family Alert
        </button>
      </div>

      {profile.role === 'caregiver' && (
        <div
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            notifPerm === 'granted'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          <div className="flex items-start gap-3">
            <ShieldCheck className={`w-5 h-5 shrink-0 mt-0.5 ${notifPerm === 'granted' ? 'text-emerald-700' : 'text-amber-700'}`} />
            <div className="text-sm">
              <div className="font-bold">
                Family-Alert Channel &amp; Sound Permissions ({notifPerm === 'granted' ? 'Granted' : 'Action Needed'})
              </div>
              <p className="mt-0.5 text-xs sm:text-sm opacity-90">
                Delayed medicine alarms repeat every {patientSpace.familyAlertMinutes || 5} min with audible alarm sound and vibration, and stop immediately once confirmed TAKEN via App or ESP32.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleGrantFamilyPermissions()}
            className="min-h-[44px] px-4 rounded-xl bg-white border border-slate-300 text-slate-900 font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 cursor-pointer shrink-0"
          >
            <Volume2 className="w-4 h-4 text-[#1D6FE8]" />
            {notifPerm === 'granted' ? 'Test Sound & Vibration' : 'Grant Notification & Sound'}
          </button>
        </div>
      )}

      {selectedNotificationNotice && (
        <div
          className={`rounded-xl border p-4 text-sm font-semibold flex items-center justify-between gap-3 ${
            selectedNotificationNotice.startsWith('Photo Expired')
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-blue-50 border-blue-200 text-[#1D6FE8]'
          }`}
        >
          <span>{selectedNotificationNotice}</span>
          <button
            type="button"
            onClick={() => setSelectedNotificationNotice(null)}
            className="text-xs underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Pairing Code & Caregiver Connection (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex items-center gap-2.5 mb-2">
              <HeartHandshake className="w-5 h-5 text-[#1D6FE8]" />
              <h2 className="text-lg font-bold text-slate-900">
                Caregiver Pairing Code
              </h2>
            </div>
            <p className="text-sm text-slate-600 mb-4">
              Share this private code with approved family members so they can monitor <strong>{patientSpace.patientName}</strong>&apos;s medicine schedule and receive real-time alerts.
            </p>

            <div className="rounded-xl bg-[#EFF6FF] border border-blue-200 p-4 flex items-center justify-between gap-3 mb-4">
              <div>
                <div className="text-xs font-medium text-slate-600">Active Care Code</div>
                <div className="text-2xl font-bold font-mono-tabular text-[#1D6FE8] tracking-wider">
                  {patientSpace.careCode}
                </div>
              </div>
              <button
                onClick={() => void handleCopyCode()}
                className="min-h-[44px] px-4 rounded-xl bg-white border border-blue-200 text-[#1D6FE8] font-semibold text-sm flex items-center gap-1.5 hover:bg-blue-50 cursor-pointer"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h3 className="text-sm font-semibold text-slate-800 mb-2">
                Connected Family Members ({caregivers.length})
              </h3>
              {caregivers.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No family caregivers linked yet. Share the code above to connect.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {caregivers.map((cg) => (
                    <li key={cg.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                      <div>
                        <div className="font-semibold text-slate-900">{cg.caregiverName}</div>
                        <div className="text-xs text-slate-500">
                          {cg.relationship} · {cg.notifyOnMissed ? 'Delayed Alarm Active' : 'Delayed Alarm Muted'}
                        </div>
                      </div>
                      <span className="text-xs font-semibold text-emerald-700">Approved</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Connect to another elderly family member */}
          <section className="bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex items-center gap-2.5 mb-2">
              <UserPlus className="w-5 h-5 text-emerald-600" />
              <h2 className="text-lg font-bold text-slate-900">
                Connect to an Elderly Relative
              </h2>
            </div>
            <p className="text-sm text-slate-600 mb-4">
              Currently viewing: <strong>{patientSpace.patientName}</strong> ({profile.role === 'caregiver' ? 'Caregiver View' : 'Patient View'}). Enter a relative&apos;s pairing code to monitor their boxes.
            </p>

            <form onSubmit={(e) => void handleJoin(e)} className="space-y-3">
              {linkError && (
                <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm font-medium text-red-800">
                  {linkError}
                </div>
              )}
              {linkSuccess && (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm font-semibold text-emerald-800">
                  {linkSuccess}
                </div>
              )}
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                maxLength={12}
                placeholder="Enter 6-character code"
                className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 font-mono-tabular uppercase text-base text-slate-900"
              />
              <input
                type="text"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                maxLength={50}
                placeholder="Your relationship (e.g., Son, Daughter)"
                className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 text-base text-slate-900"
              />
              <button
                type="submit"
                disabled={linking}
                className="w-full min-h-[48px] rounded-xl bg-emerald-600 text-white font-semibold text-base flex items-center justify-center gap-2 hover:bg-emerald-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Link2 className="w-4 h-4" />
                {linking ? 'Connecting...' : 'Link Care Space'}
              </button>
            </form>
          </section>
        </div>

        {/* Right: Family Notification Feed (7 cols) */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-slate-900">
              Family Notification Feed
            </h2>
            <span className="text-sm text-slate-500 font-mono-tabular">
              {alerts.length} notifications
            </span>
          </div>

          {alerts.length === 0 ? (
            <div className="py-12 text-center text-slate-500">
              <Bell className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              <p className="text-base font-medium text-slate-700">No family alerts yet</p>
              <p className="text-sm mt-1">
                Delayed reminders, dose confirmations, and optional medicine photo alerts appear here automatically.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {alerts.map((alert) => {
                const isConfirmed = alert.type === 'confirmed';
                const isPhoto = alert.type === 'photo_shared';
                const isMissedOrDelayed =
                  alert.type === 'unconfirmed' ||
                  alert.type === 'delayed';
                const photoExpired =
                  isPhoto &&
                  ((alert.photoExpiresAtMs !== undefined && now.getTime() >= alert.photoExpiresAtMs) ||
                    (alert.photoId ? !photoShares.some((p) => p.photoId === alert.photoId) : false));

                return (
                  <div key={alert.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          isConfirmed
                            ? 'bg-emerald-50 text-emerald-700'
                            : isPhoto
                              ? 'bg-blue-50 text-[#1D6FE8]'
                              : isMissedOrDelayed
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-blue-50 text-[#1D6FE8]'
                        }`}
                      >
                        {isConfirmed ? (
                          <CheckCircle2 className="w-5 h-5" />
                        ) : isPhoto ? (
                          <Camera className="w-5 h-5" />
                        ) : alert.type === 'schedule_updated' ? (
                          <Edit3 className="w-5 h-5" />
                        ) : isMissedOrDelayed ? (
                          <AlertTriangle className="w-5 h-5" />
                        ) : (
                          <Bell className="w-5 h-5" />
                        )}
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          Box {alert.boxNumber} · {alert.medicineName}
                        </div>
                        <p className="text-sm text-slate-600 mt-0.5">{alert.message}</p>
                        {isPhoto && (
                          <button
                            type="button"
                            onClick={() => handleOpenPhotoAlert(alert)}
                            className={`mt-1.5 text-xs font-bold px-2.5 py-1 rounded-lg border cursor-pointer ${
                              photoExpired
                                ? 'bg-red-50 text-red-700 border-red-200'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            }`}
                          >
                            {photoExpired ? 'Photo Expired' : 'Open 1-Hour Medicine Photo'}
                          </button>
                        )}
                      </div>
                    </div>

                    {!alert.acknowledged ? (
                      <button
                        onClick={() => void onAcknowledgeAlert(alert.id)}
                        className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Acknowledge
                      </button>
                    ) : (
                      <span className="text-xs font-semibold text-emerald-700 whitespace-nowrap">
                        Acknowledged
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* 1-Hour Temporary Medicine Confirmation Photos */}
      <PhotoShareViewer
        now={now}
        photoShares={photoShares}
        currentUid={profile.uid}
        isPatientOwner={profile.role === 'patient'}
        onDeletePhotoShare={onDeletePhotoShare}
      />
    </div>
  );
};
