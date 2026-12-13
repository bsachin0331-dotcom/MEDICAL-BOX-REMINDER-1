import React from 'react';
import {
  CheckCircle2,
  Clock,
  Edit3,
  Power,
  Repeat,
  Sun,
  Sunrise,
  Sunset,
} from 'lucide-react';
import type { MedicineBox } from '../types/medicine';
import { formatTime12h, getTodayDateKey } from './DashboardScreen';

interface ScheduleScreenProps {
  now: Date;
  boxes: MedicineBox[];
  onToggleEnabled: (box: MedicineBox) => Promise<void>;
  onConfirmTaken: (box: MedicineBox) => Promise<void>;
  onEditBox: (boxNumber: 1 | 2 | 3) => void;
}

export const ScheduleScreen: React.FC<ScheduleScreenProps> = ({
  now,
  boxes,
  onToggleEnabled,
  onConfirmTaken,
  onEditBox,
}) => {
  const todayKey = getTodayDateKey(now);
  const sorted = [...boxes].sort((a, b) => a.boxNumber - b.boxNumber);

  const renderIcon = (num: 1 | 2 | 3) => {
    if (num === 1) return <Sunrise className="w-6 h-6 text-[#1D6FE8]" />;
    if (num === 2) return <Sun className="w-6 h-6 text-amber-600" />;
    return <Sunset className="w-6 h-6 text-emerald-600" />;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
            Medicine Schedule
          </h1>
          <p className="text-base text-slate-600 mt-1">
            Manage daily timings, enable or pause reminders, and verify upcoming doses across all 3 boxes.
          </p>
        </div>
      </div>

      <div className="space-y-4">
        {sorted.map((box) => {
          const takenToday = box.lastStatus === 'taken' && box.lastTakenDate === todayKey;
          const delayedToday =
            !takenToday &&
            box.lastStatus === 'delayed' &&
            (!box.lastStatusDate || box.lastStatusDate === todayKey);

          return (
            <div
              key={box.id}
              className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#EFF6FF] border border-blue-100 flex items-center justify-center shrink-0">
                  {renderIcon(box.boxNumber)}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 mb-1">
                    <span className="font-semibold text-[#1D6FE8]">Box {box.boxNumber} · {box.periodLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Repeat className="w-3.5 h-3.5" />
                      {box.repeatDaily ? 'Repeats Daily' : 'One-Time'}
                    </span>
                    <span aria-hidden="true">·</span>
                    {takenToday ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        Taken Today
                      </span>
                    ) : delayedToday ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                        <Clock className="w-4 h-4" />
                        Delayed (Past Schedule)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                        <Clock className="w-4 h-4" />
                        Upcoming / Pending
                      </span>
                    )}
                  </div>
                  <h2 className="text-xl font-bold text-slate-900">{box.medicineName}</h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    {box.description || 'No notes entered'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center lg:justify-end gap-3 shrink-0">
                <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-center min-w-[116px]">
                  <div className="text-xs text-slate-500 font-medium">Alarm Time</div>
                  <div className="text-lg font-bold font-mono-tabular text-slate-900">
                    {formatTime12h(box.scheduledTime)}
                  </div>
                </div>

                <button
                  onClick={() => void onToggleEnabled(box)}
                  className={`min-h-[48px] px-4 rounded-xl border font-semibold text-sm flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                    box.enabled
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <Power className="w-4 h-4" />
                  {box.enabled ? 'Enabled' : 'Paused'}
                </button>

                <button
                  onClick={() => onEditBox(box.boxNumber)}
                  className="min-h-[48px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-4 h-4" />
                  Edit
                </button>

                {box.enabled && !takenToday && (
                  <button
                    onClick={() => void onConfirmTaken(box)}
                    className="min-h-[48px] px-4 rounded-xl bg-emerald-600 text-white font-semibold text-sm flex items-center gap-2 hover:bg-emerald-700 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Medicine Taken
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
