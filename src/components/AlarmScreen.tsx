import React from 'react';
import {
  BellRing,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { MedicineBox } from '../types/medicine';
import { formatTime12h } from './DashboardScreen';

interface AlarmScreenProps {
  activeAlarmBox: MedicineBox | null;
  justConfirmedBox: MedicineBox | null;
  boxes: MedicineBox[];
  isSoundPlaying: boolean;
  repeatMinutes: number;
  remindMeMinutes: number;
  repeatCountdownSec: number | null;
  activeSoundLabel: string;
  isPatientOwner: boolean;
  onConfirmTaken: (box: MedicineBox) => Promise<void>;
  onRemindMe: (box: MedicineBox) => void;
  onDismissConfirmed: () => void;
  onToggleSound: () => void;
  onTriggerTestAlarm: (box: MedicineBox) => void;
  onOpenSharePhoto: (boxNumber: 1 | 2 | 3) => void;
}

export const AlarmScreen: React.FC<AlarmScreenProps> = ({
  activeAlarmBox,
  justConfirmedBox,
  boxes,
  isSoundPlaying,
  repeatMinutes,
  remindMeMinutes,
  repeatCountdownSec,
  activeSoundLabel,
  isPatientOwner,
  onConfirmTaken,
  onRemindMe,
  onDismissConfirmed,
  onToggleSound,
  onTriggerTestAlarm,
  onOpenSharePhoto,
}) => {
  if (!activeAlarmBox && justConfirmedBox) {
    return (
      <div className="max-w-2xl mx-auto">
        <div className="bg-white rounded-3xl border-2 border-emerald-500 p-6 md:p-10 shadow-lg space-y-6 text-center">
          <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-9 h-9" />
          </div>

          <div>
            <div className="text-sm font-bold text-emerald-700 uppercase tracking-wide mb-1">
              Box {justConfirmedBox.boxNumber} · {justConfirmedBox.periodLabel} Confirmed
            </div>
            <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
              {justConfirmedBox.medicineName} Marked as Taken
            </h1>
            <p className="text-base text-slate-600 mt-2">
              All repeated patient alarms, ESP32 LEDs, buzzer alerts, and family delayed alarms for this dose have been stopped.
            </p>
          </div>

          {isPatientOwner && (
            <div className="rounded-2xl bg-[#EFF6FF] border border-blue-200 p-5 text-left space-y-3">
              <div className="font-bold text-slate-900 text-base">
                Optional: Take &amp; Share Confirmation Photo
              </div>
              <p className="text-sm text-slate-700">
                You may optionally capture a photo for selected approved family members. Photos are private and auto-delete after 1 hour.
              </p>
              <button
                type="button"
                onClick={() => onOpenSharePhoto(justConfirmedBox.boxNumber)}
                className="w-full min-h-[54px] rounded-xl bg-[#1D6FE8] text-white font-bold text-base flex items-center justify-center gap-2 hover:bg-blue-700 transition-colors cursor-pointer"
              >
                <Camera className="w-5 h-5" />
                Share Photo (Optional · 1-Hour Expiry)
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onDismissConfirmed}
            className="w-full min-h-[52px] rounded-xl border border-slate-300 bg-white text-slate-800 font-bold text-base hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Done · Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!activeAlarmBox) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
            Alarm &amp; Notification Center
          </h1>
          <p className="text-base text-slate-600 mt-1">
            Alarms trigger at each scheduled time with your customized sound, WhatsApp-style screen notification, and ESP32 LED + buzzer — repeating every {repeatMinutes} minutes until confirmed.
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 md:p-8">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-slate-900">No Alarm Currently Ringing</h2>
              <p className="text-sm text-slate-600">
                When a scheduled time passes without confirmation, status updates to Delayed, approved family members receive an audible alarm + alert, and alarms repeat every {repeatMinutes} minutes until TAKEN is confirmed.
              </p>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-5 mt-5">
            <h3 className="text-base font-semibold text-slate-900 mb-3">
              Test Real-Time Alarm &amp; WhatsApp-Style Screen Notification
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[...boxes]
                .sort((a, b) => a.boxNumber - b.boxNumber)
                .map((box) => (
                  <button
                    key={box.id}
                    onClick={() => onTriggerTestAlarm(box)}
                    className="min-h-[56px] rounded-xl border border-blue-200 bg-[#EFF6FF] p-3 text-left hover:bg-blue-100 transition-colors cursor-pointer"
                  >
                    <div className="text-xs font-semibold text-[#1D6FE8]">
                      Box {box.boxNumber} · {box.periodLabel}
                    </div>
                    <div className="font-bold text-base text-slate-900 truncate">
                      {box.medicineName}
                    </div>
                    <div className="text-xs font-mono-tabular text-slate-600 mt-0.5">
                      {formatTime12h(box.scheduledTime)} · Trigger Test
                    </div>
                  </button>
                ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto">
      <div className="bg-white rounded-3xl border-2 border-[#1D6FE8] p-6 md:p-10 shadow-lg space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2.5 text-[#1D6FE8] font-bold text-lg">
            <BellRing className="w-6 h-6" />
            <span>Medicine Time! Your {activeAlarmBox.periodLabel} medicine is ready.</span>
          </div>

          <button
            onClick={onToggleSound}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 font-semibold text-sm flex items-center gap-2 hover:bg-slate-100 cursor-pointer"
          >
            {isSoundPlaying ? <Volume2 className="w-4 h-4 text-[#1D6FE8]" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
            {isSoundPlaying ? 'Mute Sound' : 'Unmute Sound'}
          </button>
        </div>

        {/* Visual Compartment Indicator */}
        <div className="rounded-2xl bg-[#EFF6FF] border border-blue-200 p-6 text-center">
          <div className="text-base font-bold text-[#1D6FE8] mb-1">
            Box {activeAlarmBox.boxNumber} · {activeAlarmBox.periodLabel} Compartment
          </div>
          <h1 className="text-3xl md:text-4xl font-bold text-slate-900 mb-2">
            {activeAlarmBox.medicineName}
          </h1>
          <div className="text-2xl font-bold font-mono-tabular text-slate-800 mb-2">
            {formatTime12h(activeAlarmBox.scheduledTime)}
          </div>
          <div className="text-xs font-semibold text-[#1D6FE8] mb-3">
            Alarm Tone: {activeSoundLabel}
          </div>
          {activeAlarmBox.description && (
            <p className="text-base text-slate-700 leading-relaxed max-w-md mx-auto">
              {activeAlarmBox.description}
            </p>
          )}
        </div>

        {/* Hardware LED & 5-Minute Repeat Countdown */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center gap-3">
            <Cpu className="w-6 h-6 text-[#1D6FE8] shrink-0" />
            <div>
              <div className="text-sm font-semibold text-slate-900">
                ESP32 LED {activeAlarmBox.boxNumber} &amp; Buzzer Active
              </div>
              <div className="text-xs text-slate-600">
                Press physical box button or tap TAKEN below
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex items-center gap-3">
            <Clock className="w-6 h-6 text-amber-700 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-amber-900">
                Repeated Alarm Interval
              </div>
              <div className="text-xs font-mono-tabular text-amber-800">
                {repeatCountdownSec !== null
                  ? `Next repeat in ${Math.floor(repeatCountdownSec / 60)}m ${String(repeatCountdownSec % 60).padStart(2, '0')}s`
                  : `Repeats every ${repeatMinutes} min until confirmed`}
              </div>
            </div>
          </div>
        </div>

        {/* Elderly-Friendly Confirmation Actions (TAKEN & REMIND ME) */}
        <div className="space-y-3 pt-2">
          <button
            onClick={() => void onConfirmTaken(activeAlarmBox)}
            className="w-full min-h-[68px] rounded-2xl bg-emerald-600 text-white font-bold text-xl flex items-center justify-center gap-3 hover:bg-emerald-700 active:scale-[0.99] transition-all shadow-sm cursor-pointer"
          >
            <CheckCircle2 className="w-7 h-7" />
            TAKEN (Confirm Medicine)
          </button>

          <button
            onClick={() => onRemindMe(activeAlarmBox)}
            className="w-full min-h-[52px] rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-base hover:bg-slate-50 transition-colors cursor-pointer"
          >
            REMIND ME in {remindMeMinutes} Minutes (Repeats Every {repeatMinutes} Min Until Confirmed)
          </button>
        </div>
      </div>
    </div>
  );
};
