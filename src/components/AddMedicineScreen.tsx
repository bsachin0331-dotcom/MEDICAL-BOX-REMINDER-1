import React, { useEffect, useState } from 'react';
import { CheckCircle2, Save, ShieldAlert, Sun, Sunrise, Sunset } from 'lucide-react';
import type { MedicineBox, PeriodLabel } from '../types/medicine';

interface AddMedicineScreenProps {
  boxes: MedicineBox[];
  initialBoxNumber?: 1 | 2 | 3;
  onSaveBox: (params: {
    boxNumber: 1 | 2 | 3;
    medicineName: string;
    scheduledTime: string;
    description: string;
    enabled: boolean;
    repeatDaily: boolean;
  }) => Promise<void>;
  onCancel: () => void;
}

const BOX_META: Record<1 | 2 | 3, { period: PeriodLabel; defaultTime: string; icon: React.ReactNode }> = {
  1: { period: 'Morning', defaultTime: '08:00', icon: <Sunrise className="w-5 h-5" /> },
  2: { period: 'Afternoon', defaultTime: '13:00', icon: <Sun className="w-5 h-5" /> },
  3: { period: 'Evening', defaultTime: '20:00', icon: <Sunset className="w-5 h-5" /> },
};

export const AddMedicineScreen: React.FC<AddMedicineScreenProps> = ({
  boxes,
  initialBoxNumber = 1,
  onSaveBox,
  onCancel,
}) => {
  const [selectedBox, setSelectedBox] = useState<1 | 2 | 3>(initialBoxNumber);
  const currentBox = boxes.find((b) => b.boxNumber === selectedBox);

  const [medicineName, setMedicineName] = useState(currentBox?.medicineName || '');
  const [scheduledTime, setScheduledTime] = useState(currentBox?.scheduledTime || BOX_META[selectedBox].defaultTime);
  const [description, setDescription] = useState(currentBox?.description || '');
  const [enabled, setEnabled] = useState(currentBox?.enabled ?? true);
  const [repeatDaily, setRepeatDaily] = useState(currentBox?.repeatDaily ?? true);
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const loadedBoxRef = React.useRef<string>('');

  useEffect(() => {
    setSelectedBox(initialBoxNumber);
  }, [initialBoxNumber]);

  useEffect(() => {
    const box = boxes.find((b) => b.boxNumber === selectedBox);
    const loadKey = `${selectedBox}_${box ? 'present' : 'empty'}`;
    if (loadedBoxRef.current === loadKey) return;
    loadedBoxRef.current = loadKey;

    if (box) {
      setMedicineName(box.medicineName);
      setScheduledTime(box.scheduledTime);
      setDescription(box.description);
      setEnabled(box.enabled);
      setRepeatDaily(box.repeatDaily);
    } else {
      setMedicineName('');
      setScheduledTime(BOX_META[selectedBox].defaultTime);
      setDescription('');
      setEnabled(true);
      setRepeatDaily(true);
    }
    setSavedBanner(false);
    setErrorMsg(null);
  }, [selectedBox, boxes]);

  const handleSelectBox = (num: 1 | 2 | 3) => {
    loadedBoxRef.current = '';
    setSelectedBox(num);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedName = medicineName.trim();
    if (trimmedName.length < 1 || trimmedName.length > 100) {
      setErrorMsg('Please enter a medicine name (1 to 100 characters).');
      return;
    }
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(scheduledTime)) {
      setErrorMsg('Please choose a valid time (HH:MM).');
      return;
    }

    setSaving(true);
    try {
      await onSaveBox({
        boxNumber: selectedBox,
        medicineName: trimmedName,
        scheduledTime,
        description: description.trim().slice(0, 240),
        enabled,
        repeatDaily,
      });
      setSavedBanner(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save medicine schedule.');
    } finally {
      setSaving(false);
    }
  };

  const currentStatusLabel = currentBox
    ? !currentBox.enabled
      ? 'PAUSED'
      : currentBox.lastStatus.toUpperCase()
    : 'PENDING';

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
          Add or Edit Medicine Box
        </h1>
        <p className="text-base text-slate-600 mt-1">
          Edit medicine details, timing, or reminder settings for any of the 3 boxes. Saving changes resets that box&apos;s status to PENDING.
        </p>
      </div>

      {/* Box Selector Tabs */}
      <div className="grid grid-cols-3 gap-3 bg-white p-2 rounded-2xl border border-slate-200">
        {([1, 2, 3] as const).map((num) => {
          const active = selectedBox === num;
          return (
            <button
              key={num}
              type="button"
              onClick={() => handleSelectBox(num)}
              className={`min-h-[56px] rounded-xl px-3 py-2 flex flex-col sm:flex-row items-center justify-center gap-2 font-semibold text-sm sm:text-base transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1D6FE8] text-white'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              {BOX_META[num].icon}
              <span>Box {num} · {BOX_META[num].period}</span>
            </button>
          );
        })}
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="bg-white rounded-2xl border border-slate-200 p-6 md:p-8 space-y-6">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-500">
              Current Box {selectedBox} ({BOX_META[selectedBox].period}) Dose Status
            </div>
            <div className="text-base font-bold text-slate-900 mt-0.5">
              Status: <span className={currentStatusLabel === 'TAKEN' ? 'text-emerald-700' : currentStatusLabel === 'DELAYED' ? 'text-amber-700' : 'text-[#1D6FE8]'}>{currentStatusLabel}</span>
            </div>
          </div>
          <p className="text-xs text-slate-600 max-w-md">
            Saving edits to this box automatically resets its dose status to <strong>PENDING</strong>, preserves past logs, notifies family, and syncs ESP32.
          </p>
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800">
            {errorMsg}
          </div>
        )}

        {savedBanner && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm font-semibold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>
              Box {selectedBox} ({BOX_META[selectedBox].period}) saved! Status reset to PENDING, history preserved, family caregivers notified, and ESP32 synced.
            </span>
          </div>
        )}

        <div>
          <label htmlFor="med-name" className="block text-base font-semibold text-slate-900 mb-2">
            Medicine Name (Box {selectedBox} – {BOX_META[selectedBox].period})
          </label>
          <input
            id="med-name"
            type="text"
            required
            maxLength={100}
            value={medicineName}
            onChange={(e) => setMedicineName(e.target.value)}
            placeholder="e.g., Metformin 500mg or Morning Vitamins"
            className="w-full min-h-[52px] rounded-xl border border-slate-300 px-4 text-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D6FE8]"
          />
        </div>

        <div>
          <label htmlFor="med-time" className="block text-base font-semibold text-slate-900 mb-2">
            Scheduled Reminder Time (Uses Device Real-Time Clock)
          </label>
          <input
            id="med-time"
            type="time"
            required
            value={scheduledTime}
            onChange={(e) => setScheduledTime(e.target.value)}
            className="w-full sm:w-64 min-h-[52px] rounded-xl border border-slate-300 px-4 font-mono-tabular text-xl font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D6FE8]"
          />
        </div>

        <div>
          <label htmlFor="med-desc" className="block text-base font-semibold text-slate-900 mb-2">
            Notes / Instructions (Optional)
          </label>
          <textarea
            id="med-desc"
            rows={3}
            maxLength={240}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g., Take after breakfast with a full glass of water"
            className="w-full rounded-xl border border-slate-300 p-4 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D6FE8]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
          <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-semibold text-base text-slate-900">Enable Reminder</div>
              <div className="text-sm text-slate-600">Sound alarm &amp; light Box {selectedBox} LED</div>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-6 h-6 accent-[#1D6FE8] cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-semibold text-base text-slate-900">Repeat Every Day</div>
              <div className="text-sm text-slate-600">Reset automatically each midnight</div>
            </div>
            <input
              type="checkbox"
              checked={repeatDaily}
              onChange={(e) => setRepeatDaily(e.target.checked)}
              className="w-6 h-6 accent-emerald-600 cursor-pointer"
            />
          </label>
        </div>

        <div className="rounded-xl bg-blue-50 border border-blue-100 p-4 flex items-start gap-3 text-sm text-slate-700">
          <ShieldAlert className="w-5 h-5 text-[#1D6FE8] shrink-0 mt-0.5" />
          <p>
            Safety Notice: This application only reminds users about schedules entered and verified by them or their caregiver. It never recommends or changes medicine dosages.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 min-h-[54px] rounded-xl bg-[#1D6FE8] text-white font-bold text-lg flex items-center justify-center gap-2 hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Save className="w-5 h-5" />
            {saving ? 'Saving...' : `Save Box ${selectedBox} Schedule`}
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[54px] px-6 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-base hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Back
          </button>
        </div>
      </form>
    </div>
  );
};
