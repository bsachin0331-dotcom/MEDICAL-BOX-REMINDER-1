import React from 'react';
import {
  AlertTriangle,
  BellRing,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { MedicineBox } from '../types/medicine';
import { formatTime12h } from './DashboardScreen';

interface PatientWhatsAppBannerProps {
  box: MedicineBox;
  remindMeMinutes: number;
  isSoundPlaying: boolean;
  onTaken: (box: MedicineBox) => Promise<void>;
  onRemindMe: (box: MedicineBox) => void;
  onOpenAlarmScreen: () => void;
}

export const PatientWhatsAppBanner: React.FC<PatientWhatsAppBannerProps> = ({
  box,
  remindMeMinutes,
  isSoundPlaying,
  onTaken,
  onRemindMe,
  onOpenAlarmScreen,
}) => {
  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      aria-label={`Medicine reminder for Box ${box.boxNumber}`}
      className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-xl"
    >
      <div className="rounded-2xl bg-slate-900 text-white shadow-2xl border-2 border-emerald-400 overflow-hidden">
        {/* WhatsApp-style top heads-up bar */}
        <div className="bg-emerald-600 px-4 py-2 flex items-center justify-between gap-2 text-xs font-bold tracking-wide">
          <div className="flex items-center gap-2">
            <BellRing className="w-4 h-4 shrink-0" />
            <span>SMART MEDICINE REMINDER · INCOMING ALARM</span>
          </div>
          <span className="font-mono-tabular bg-black/20 px-2 py-0.5 rounded">
            {formatTime12h(box.scheduledTime)}
          </span>
        </div>

        <div className="p-4 space-y-3">
          <button
            type="button"
            onClick={onOpenAlarmScreen}
            className="w-full text-left flex items-start justify-between gap-3 cursor-pointer"
          >
            <div className="space-y-1">
              <div className="text-xs font-semibold text-emerald-300 uppercase tracking-wider">
                Box {box.boxNumber} · {box.periodLabel} · {box.medicineName}
              </div>
              <div className="text-base sm:text-lg font-bold text-white leading-snug">
                Medicine Time! Your {box.periodLabel} medicine is ready.
              </div>
              <div className="text-xs text-slate-300">
                {isSoundPlaying ? 'Alarm ringing · ' : 'Muted · '}Tap TAKEN to confirm or REMIND ME to postpone {remindMeMinutes} min
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0 text-emerald-300">
              <Volume2 className="w-5 h-5" />
            </div>
          </button>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void onTaken(box)}
              className="min-h-[48px] rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              TAKEN
            </button>
            <button
              type="button"
              onClick={() => onRemindMe(box)}
              className="min-h-[48px] rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-bold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Clock className="w-5 h-5 shrink-0" />
              REMIND ME ({remindMeMinutes}m)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface PostTakenShareBannerProps {
  box: MedicineBox;
  onSharePhoto: (boxNumber: 1 | 2 | 3) => void;
  onDismiss: () => void;
}

export const PostTakenShareBanner: React.FC<PostTakenShareBannerProps> = ({
  box,
  onSharePhoto,
  onDismiss,
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-xl"
    >
      <div className="rounded-2xl bg-white text-slate-900 shadow-2xl border-2 border-emerald-500 overflow-hidden">
        <div className="bg-emerald-600 text-white px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>
              Box {box.boxNumber} · {box.periodLabel} Confirmed TAKEN
            </span>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close confirmation prompt"
            className="p-1 rounded-lg hover:bg-emerald-700 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <div className="text-base font-bold text-slate-900">
              {box.medicineName} marked as Taken
            </div>
            <p className="text-sm text-slate-600 mt-0.5">
              Optional: You can take and share a photo with selected approved family members (auto-deletes after 1 hour).
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => onSharePhoto(box.boxNumber)}
              className="flex-1 min-h-[48px] rounded-xl bg-[#1D6FE8] hover:bg-blue-700 text-white font-bold text-base flex items-center justify-center gap-2 transition-colors cursor-pointer px-4"
            >
              <Camera className="w-5 h-5 shrink-0" />
              Share Photo (Optional)
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="min-h-[48px] px-5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold text-base transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface FamilyDelayedWhatsAppBannerProps {
  patientName: string;
  box: MedicineBox;
  isAlarmSounding: boolean;
  onCheckStatus: () => void;
  onSilenceFamilyAlarm: () => void;
}

export const FamilyDelayedWhatsAppBanner: React.FC<FamilyDelayedWhatsAppBannerProps> = ({
  patientName,
  box,
  isAlarmSounding,
  onCheckStatus,
  onSilenceFamilyAlarm,
}) => {
  return (
    <div
      role="alertdialog"
      aria-live="assertive"
      aria-label={`Delayed medicine alert for ${patientName}`}
      className="fixed top-3 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-1.5rem)] max-w-xl"
    >
      <div className="rounded-2xl bg-slate-900 text-white shadow-2xl border-2 border-red-500 overflow-hidden">
        <div className="bg-red-600 px-4 py-2 flex items-center justify-between gap-2 text-xs font-bold tracking-wide">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>FAMILY CAREGIVER ALARM · DELAYED MEDICINE</span>
          </div>
          <span className="font-mono-tabular bg-black/25 px-2 py-0.5 rounded">
            {formatTime12h(box.scheduledTime)}
          </span>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="text-base sm:text-lg font-bold text-white leading-snug">
                MEDICINE DELAYED! The patient has not yet confirmed the scheduled medicine.
              </div>
              <div className="text-xs sm:text-sm text-amber-200 font-medium">
                Patient: <strong className="text-white">{patientName}</strong> · Box {box.boxNumber} · {box.periodLabel} ({box.medicineName}) · Scheduled: <strong className="text-white">{formatTime12h(box.scheduledTime)}</strong>
              </div>
              <div className="text-xs text-slate-300">
                Dedicated Family-Alert Channel · Repeats until confirmed TAKEN via App or ESP32 button.
              </div>
            </div>
            <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-400/40 flex items-center justify-center shrink-0 text-red-300">
              {isAlarmSounding ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCheckStatus}
              className="min-h-[48px] rounded-xl bg-[#1D6FE8] hover:bg-blue-700 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Eye className="w-5 h-5 shrink-0" />
              Check Medicine Status
            </button>
            <button
              type="button"
              onClick={onSilenceFamilyAlarm}
              className="min-h-[48px] rounded-xl bg-slate-700 hover:bg-slate-600 text-white font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <VolumeX className="w-5 h-5 shrink-0" />
              Silence Alarm
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
