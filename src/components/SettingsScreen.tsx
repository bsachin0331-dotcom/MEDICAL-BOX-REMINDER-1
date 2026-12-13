import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Eye,
  Globe,
  LogOut,
  Music,
  Save,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  alarmAudio,
  BUILTIN_ALARM_PLAYLIST,
  FAMILY_ALERT_RINGTONES,
  requestBrowserNotifications,
} from '../lib/alarmAudio';
import {
  deleteCustomAudioFile,
  getCustomAudioFile,
  saveCustomAudioFile,
} from '../lib/customSoundStore';
import type {
  AlarmMode,
  AlarmSoundSlot,
  AlarmTone,
  CaregiverLink,
  FamilyAlertTone,
  PatientSpace,
  UserProfile,
} from '../types/medicine';

interface SettingsScreenProps {
  profile: UserProfile;
  patientSpace: PatientSpace;
  currentCaregiver?: CaregiverLink | null;
  onSaveSettings: (params: {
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
  }) => Promise<void>;
  onSaveCaregiverAlertSettings?: (params: {
    notifyOnMissed: boolean;
    familyAlertTone: FamilyAlertTone;
    familyAlertVolume: number;
    familyVibrationEnabled: boolean;
  }) => Promise<void>;
  onReplaySplash: () => void;
  onSignOut: () => Promise<void>;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  profile,
  patientSpace,
  currentCaregiver,
  onSaveSettings,
  onSaveCaregiverAlertSettings,
  onReplaySplash,
  onSignOut,
}) => {
  const [followUpMinutes, setFollowUpMinutes] = useState(patientSpace.followUpMinutes || 5);
  const [remindMeMinutes, setRemindMeMinutes] = useState(patientSpace.remindMeMinutes || 5);
  const [familyAlertMinutes, setFamilyAlertMinutes] = useState(patientSpace.familyAlertMinutes || 5);
  const [alarmVolume, setAlarmVolume] = useState(patientSpace.alarmVolume ?? 85);
  const [alarmMode, setAlarmMode] = useState<AlarmMode>(patientSpace.alarmMode || 'playlist');
  const [alarmTone, setAlarmTone] = useState<AlarmTone>(patientSpace.alarmTone || 'chime');
  const [usePerBoxSounds, setUsePerBoxSounds] = useState(Boolean(patientSpace.usePerBoxSounds));
  const [box1Tone, setBox1Tone] = useState<AlarmTone>(patientSpace.box1Tone || patientSpace.alarmTone || 'chime');
  const [box2Tone, setBox2Tone] = useState<AlarmTone>(patientSpace.box2Tone || patientSpace.alarmTone || 'bell');
  const [box3Tone, setBox3Tone] = useState<AlarmTone>(patientSpace.box3Tone || patientSpace.alarmTone || 'melody');
  const [customSoundName, setCustomSoundName] = useState(patientSpace.customSoundName || '');
  const [box1CustomSoundName, setBox1CustomSoundName] = useState(patientSpace.box1CustomSoundName || '');
  const [box2CustomSoundName, setBox2CustomSoundName] = useState(patientSpace.box2CustomSoundName || '');
  const [box3CustomSoundName, setBox3CustomSoundName] = useState(patientSpace.box3CustomSoundName || '');
  const [largeText, setLargeText] = useState(patientSpace.largeText);
  const [notificationsEnabled, setNotificationsEnabled] = useState(patientSpace.notificationsEnabled);

  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [missingSlots, setMissingSlots] = useState<AlarmSoundSlot[]>([]);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  // Dedicated Family-Alert Notification Channel (caregiver-only settings; separate from patient custom ringtones)
  const [familyNotifyOnMissed, setFamilyNotifyOnMissed] = useState<boolean>(
    currentCaregiver?.notifyOnMissed ?? true
  );
  const [familyAlertTone, setFamilyAlertTone] = useState<FamilyAlertTone>(
    currentCaregiver?.familyAlertTone || 'urgent_siren'
  );
  const [familyAlertVolume, setFamilyAlertVolume] = useState<number>(
    currentCaregiver?.familyAlertVolume ?? 95
  );
  const [familyVibrationEnabled, setFamilyVibrationEnabled] = useState<boolean>(
    currentCaregiver?.familyVibrationEnabled ?? true
  );
  const [savingFamilyChannel, setSavingFamilyChannel] = useState(false);
  const [savedFamilyNotice, setSavedFamilyNotice] = useState(false);

  const detectedTimezone =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' : 'UTC';
  const isPatientOwner = profile.role === 'patient';

  // Detect missing or deleted local custom music files on mount so user is asked to select another ringtone
  useEffect(() => {
    let cancelled = false;
    const verifyLocalFiles = async () => {
      const checks: Array<{ slot: AlarmSoundSlot; name: string }> = [];
      if (!usePerBoxSounds && alarmMode === 'custom' && customSoundName) {
        checks.push({ slot: 'default', name: customSoundName });
      }
      if (usePerBoxSounds) {
        if (box1CustomSoundName) checks.push({ slot: 'box_1', name: box1CustomSoundName });
        if (box2CustomSoundName) checks.push({ slot: 'box_2', name: box2CustomSoundName });
        if (box3CustomSoundName) checks.push({ slot: 'box_3', name: box3CustomSoundName });
      }
      const missing: AlarmSoundSlot[] = [];
      for (const item of checks) {
        const stored = await getCustomAudioFile(item.slot);
        if (!stored) missing.push(item.slot);
      }
      if (!cancelled) {
        setMissingSlots(missing);
      }
    };
    void verifyLocalFiles();
    return () => {
      cancelled = true;
    };
  }, [alarmMode, usePerBoxSounds, customSoundName, box1CustomSoundName, box2CustomSoundName, box3CustomSoundName]);

  const handleEnableBrowserNotifs = async () => {
    const result = await requestBrowserNotifications();
    setNotifStatus(result);
    if (result === 'granted') {
      setNotificationsEnabled(true);
    }
  };

  const handleUploadCustomSound = async (slot: AlarmSoundSlot, file: File | null) => {
    if (!file) return;
    setAudioNotice(null);
    const validExt = /\.(mp3|wav|ogg|m4a|aac|webm)$/i.test(file.name) || file.type.startsWith('audio/');
    if (!validExt) {
      setAudioNotice('Please select a valid audio file (MP3, WAV, M4A, or OGG).');
      return;
    }
    try {
      const saved = await saveCustomAudioFile(slot, file);
      setMissingSlots((prev) => prev.filter((s) => s !== slot));
      if (slot === 'default') {
        setCustomSoundName(saved.fileName);
        setAlarmMode('custom');
      } else if (slot === 'box_1') {
        setBox1CustomSoundName(saved.fileName);
      } else if (slot === 'box_2') {
        setBox2CustomSoundName(saved.fileName);
      } else {
        setBox3CustomSoundName(saved.fileName);
      }
      setAudioNotice(`Selected "${saved.fileName}" (${slot === 'default' ? 'All Boxes' : slot.replace('_', ' ').toUpperCase()}). Kept on this device only; tap Save below to update your alarm settings.`);
    } catch (err) {
      setAudioNotice(err instanceof Error ? err.message : 'Unable to save selected audio file.');
    }
  };

  const handleClearCustomSound = async (slot: AlarmSoundSlot) => {
    alarmAudio.stop();
    setPreviewingId(null);
    setMissingSlots((prev) => prev.filter((s) => s !== slot));
    await deleteCustomAudioFile(slot);
    if (slot === 'default') {
      setCustomSoundName('');
      setAlarmMode('playlist');
    } else if (slot === 'box_1') {
      setBox1CustomSoundName('');
    } else if (slot === 'box_2') {
      setBox2CustomSoundName('');
    } else {
      setBox3CustomSoundName('');
    }
  };

  const handlePreviewPlaylist = (tone: AlarmTone, key: string) => {
    if (previewingId === key) {
      alarmAudio.stop();
      setPreviewingId(null);
      return;
    }
    alarmAudio.stop();
    setPreviewingId(key);
    alarmAudio.playToneOnce(tone, alarmVolume);
    window.setTimeout(() => {
      setPreviewingId((curr) => (curr === key ? null : curr));
    }, 1500);
  };

  const handlePreviewCustom = async (slot: AlarmSoundSlot, key: string) => {
    if (previewingId === key) {
      alarmAudio.stop();
      setPreviewingId(null);
      return;
    }
    setPreviewingId(key);
    const ok = await alarmAudio.playCustomFile(slot, alarmVolume, false);
    if (!ok) {
      setPreviewingId(null);
      setMissingSlots((prev) => (prev.includes(slot) ? prev : [...prev, slot]));
      setAudioNotice('This saved music file is missing or was removed from this device. Please select another music file or choose a built-in ringtone.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSaveSettings({
        followUpMinutes: Math.max(1, Math.min(60, Number(followUpMinutes) || 5)),
        remindMeMinutes: Math.max(1, Math.min(30, Number(remindMeMinutes) || 5)),
        familyAlertMinutes: Math.max(1, Math.min(60, Number(familyAlertMinutes) || 5)),
        alarmVolume: Math.max(10, Math.min(100, Number(alarmVolume) || 85)),
        alarmMode,
        alarmTone,
        usePerBoxSounds,
        box1Tone,
        box2Tone,
        box3Tone,
        customSoundName: customSoundName.slice(0, 120),
        box1CustomSoundName: box1CustomSoundName.slice(0, 120),
        box2CustomSoundName: box2CustomSoundName.slice(0, 120),
        box3CustomSoundName: box3CustomSoundName.slice(0, 120),
        timezoneName: detectedTimezone.slice(0, 80),
        timezoneOffsetMinutes: new Date().getTimezoneOffset(),
        largeText,
        notificationsEnabled,
      });
      setSavedNotice(true);
    } finally {
      setSaving(false);
    }
  };

  const handlePreviewFamilyTone = (tone: FamilyAlertTone) => {
    const key = `family_${tone}`;
    if (previewingId === key) {
      alarmAudio.stop();
      setPreviewingId(null);
      return;
    }
    alarmAudio.stop();
    setPreviewingId(key);
    alarmAudio.playFamilyUrgentOnce(familyAlertVolume, tone);
    alarmAudio.triggerFamilyVibration(familyVibrationEnabled);
    window.setTimeout(() => {
      setPreviewingId((curr) => (curr === key ? null : curr));
    }, 1500);
  };

  const handleSaveFamilyChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveCaregiverAlertSettings) return;
    setSavingFamilyChannel(true);
    setSavedFamilyNotice(false);
    try {
      await onSaveCaregiverAlertSettings({
        notifyOnMissed: familyNotifyOnMissed,
        familyAlertTone,
        familyAlertVolume: Math.max(10, Math.min(100, Number(familyAlertVolume) || 95)),
        familyVibrationEnabled,
      });
      setSavedFamilyNotice(true);
    } finally {
      setSavingFamilyChannel(false);
    }
  };

  const boxSlots: Array<{
    slot: AlarmSoundSlot;
    boxLabel: string;
    tone: AlarmTone;
    setTone: (t: AlarmTone) => void;
    customName: string;
  }> = [
    { slot: 'box_1', boxLabel: 'Box 1 · Morning', tone: box1Tone, setTone: setBox1Tone, customName: box1CustomSoundName },
    { slot: 'box_2', boxLabel: 'Box 2 · Afternoon', tone: box2Tone, setTone: setBox2Tone, customName: box2CustomSoundName },
    { slot: 'box_3', boxLabel: 'Box 3 · Evening', tone: box3Tone, setTone: setBox3Tone, customName: box3CustomSoundName },
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
          Alarm Ringtone, Volume &amp; Reminder Settings
        </h1>
        <p className="text-base text-slate-600 mt-1">
          Choose a built-in ringtone (Soft, Normal, Loud, or Traditional) or saved music from your device, configure Morning/Afternoon/Evening alarm sounds, and adjust volume. Family delayed alarms stay separate.
        </p>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="bg-white rounded-2xl border border-slate-200 p-6 md:p-8 space-y-7">
        {savedNotice && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm font-semibold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5" />
            Ringtone selection, volume, repetition settings, and timezone saved to Cloud Firestore.
          </div>
        )}

        {missingSlots.length > 0 && (
          <div className="rounded-xl bg-amber-50 border border-amber-300 p-4 text-sm text-amber-950 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Saved Music File Missing or Deleted</div>
              <p className="mt-0.5">
                A previously selected music file is no longer available on this device. Alarms will temporarily play a built-in ringtone until you select another music file or choose from Option A: Built-in Playlist.
              </p>
            </div>
          </div>
        )}

        {audioNotice && (
          <div className="rounded-xl bg-blue-50 border border-blue-200 p-4 text-sm font-medium text-[#1D6FE8]">
            {audioNotice}
          </div>
        )}

        {/* Alarm Mode Switcher: Option A (Built-in Playlist) vs Option B (Saved Music) */}
        <div className="space-y-4">
          <div>
            <div className="text-base font-bold text-slate-900">Select Alarm Ringtone Source</div>
            <p className="text-sm text-slate-600">
              Your selected ringtone plays for patient medicine reminders only. Personal music files remain private on your device and are never uploaded to Firebase.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setAlarmMode('playlist')}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                alarmMode === 'playlist'
                  ? 'border-[#1D6FE8] bg-[#EFF6FF]'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <Music className="w-4 h-4 text-[#1D6FE8]" />
                Option A: Built-in Playlist
              </div>
              <div className="text-xs text-slate-600 mt-1">
                Preview &amp; pick from Soft, Normal, Loud, and Traditional alarm tones
              </div>
            </button>

            <button
              type="button"
              onClick={() => setAlarmMode('custom')}
              className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                alarmMode === 'custom'
                  ? 'border-[#1D6FE8] bg-[#EFF6FF]'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-slate-900">
                <Upload className="w-4 h-4 text-[#1D6FE8]" />
                Option B: Saved Music
              </div>
              <div className="text-xs text-slate-600 mt-1">
                Pick saved MP3, WAV, or M4A music files from your device
              </div>
            </button>
          </div>
        </div>

        {/* Option A: Built-in Playlist */}
        <div className="space-y-3">
          <div className="text-base font-bold text-slate-900">
            Option A · Built-in Alarm Playlist (Soft, Normal, Loud &amp; Traditional)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {BUILTIN_ALARM_PLAYLIST.map((track) => {
              const selected = alarmMode === 'playlist' && alarmTone === track.id;
              return (
                <div
                  key={track.id}
                  onClick={() => {
                    setAlarmTone(track.id);
                    setAlarmMode('playlist');
                  }}
                  className={`rounded-xl border p-4 cursor-pointer transition-colors ${
                    selected
                      ? 'border-[#1D6FE8] bg-[#EFF6FF]'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="font-semibold text-slate-900 text-sm">{track.label}</span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                        track.category === 'Loud'
                          ? 'bg-red-50 text-red-700 border border-red-200'
                          : track.category === 'Traditional'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : track.category === 'Normal'
                              ? 'bg-blue-50 text-[#1D6FE8] border border-blue-200'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      }`}
                    >
                      {track.category}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 mb-3 mt-0.5">{track.description}</div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePreviewPlaylist(track.id, `playlist_${track.id}`);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1D6FE8] hover:underline cursor-pointer"
                  >
                    {previewingId === `playlist_${track.id}` ? (
                      <Square className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                    {previewingId === `playlist_${track.id}` ? 'Stop Preview' : 'Preview Ringtone'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Option B: Saved Music File Picker */}
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Option B · Saved Music File (MP3 / WAV / M4A)
              </h2>
              <p className="text-xs text-slate-600">
                Stored locally on your device only (not uploaded to Firebase); preference saved for future alarms.
              </p>
            </div>
            <label className="min-h-[42px] px-4 rounded-xl bg-[#1D6FE8] text-white font-semibold text-sm inline-flex items-center gap-2 hover:bg-blue-700 cursor-pointer">
              <Upload className="w-4 h-4" />
              {customSoundName ? 'Change Music File' : 'Choose Music File'}
              <input
                type="file"
                accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,.mp3,.wav,.m4a,.ogg"
                className="hidden"
                onChange={(e) => void handleUploadCustomSound('default', e.target.files?.[0] || null)}
              />
            </label>
          </div>

          {customSoundName ? (
            <div
              className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 ${
                missingSlots.includes('default')
                  ? 'bg-amber-50 border-amber-300'
                  : 'bg-white border-slate-200'
              }`}
            >
              <div className="text-sm font-semibold text-slate-900 truncate max-w-xs">
                {missingSlots.includes('default')
                  ? `Missing File: ${customSoundName} — Please pick another file`
                  : `Selected: ${customSoundName}`}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handlePreviewCustom('default', 'custom_default')}
                  className="min-h-[36px] px-3 rounded-lg bg-blue-50 text-[#1D6FE8] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {previewingId === 'custom_default' ? <Square className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  {previewingId === 'custom_default' ? 'Stop' : 'Preview'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearCustomSound('default')}
                  className="min-h-[36px] px-3 rounded-lg bg-red-50 text-red-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              No saved music file selected yet. Supports MP3, WAV, M4A, and OGG.
            </p>
          )}
        </div>

        {/* Per-Box Alarm Sound Overrides (Morning / Afternoon / Evening) */}
        <div className="rounded-2xl border border-slate-200 p-5 space-y-4">
          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <div className="font-bold text-base text-slate-900">
                Use Different Ringtones for Morning, Afternoon &amp; Evening Boxes
              </div>
              <div className="text-sm text-slate-600">
                Turn off to use one ringtone for all 3 boxes, or turn on to customize each box individually
              </div>
            </div>
            <input
              type="checkbox"
              checked={usePerBoxSounds}
              onChange={(e) => setUsePerBoxSounds(e.target.checked)}
              className="w-6 h-6 accent-[#1D6FE8] cursor-pointer"
            />
          </label>

          {usePerBoxSounds && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
              {boxSlots.map((item) => {
                const isMissing = missingSlots.includes(item.slot);
                return (
                  <div key={item.slot} className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                    <div className="text-sm font-bold text-slate-900">{item.boxLabel}</div>
                    <select
                      aria-label={`${item.boxLabel} playlist tone`}
                      value={item.tone}
                      onChange={(e) => item.setTone(e.target.value as AlarmTone)}
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm text-slate-900"
                    >
                      {BUILTIN_ALARM_PLAYLIST.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.category}: {t.label}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handlePreviewPlaylist(item.tone, `box_preview_${item.slot}`)}
                        className="text-xs font-semibold text-[#1D6FE8] inline-flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Preview Tone
                      </button>
                      <label className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer">
                        + Saved Music
                        <input
                          type="file"
                          accept="audio/mpeg,audio/wav,audio/mp4,audio/ogg,.mp3,.wav,.m4a,.ogg"
                          className="hidden"
                          onChange={(e) => void handleUploadCustomSound(item.slot, e.target.files?.[0] || null)}
                        />
                      </label>
                    </div>
                    {item.customName && (
                      <div
                        className={`flex items-center justify-between gap-1 text-[11px] border rounded-lg px-2 py-1.5 ${
                          isMissing ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <span className="truncate font-medium">
                          {isMissing ? `Missing: ${item.customName}` : item.customName}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isMissing && (
                            <button
                              type="button"
                              onClick={() => void handlePreviewCustom(item.slot, `box_custom_${item.slot}`)}
                              className="text-[#1D6FE8] font-bold cursor-pointer"
                            >
                              Play
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleClearCustomSound(item.slot)}
                            className="text-red-600 font-bold cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Volume & Repetition Settings */}
        <div className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="alarm-volume" className="text-base font-bold text-slate-900">
                Alarm Volume
              </label>
              <span className="font-mono-tabular text-sm font-bold text-[#1D6FE8]">
                {alarmVolume}%
              </span>
            </div>
            <input
              id="alarm-volume"
              type="range"
              min={10}
              max={100}
              step={5}
              value={alarmVolume}
              onChange={(e) => setAlarmVolume(Number(e.target.value))}
              className="w-full accent-[#1D6FE8] cursor-pointer"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="followup-mins" className="block text-sm font-bold text-slate-900 mb-1">
                Patient Alarm Repeat (Min)
              </label>
              <p className="text-xs text-slate-500 mb-2">
                Repeats until TAKEN (default: 5 min)
              </p>
              <input
                id="followup-mins"
                type="number"
                min={1}
                max={60}
                value={followUpMinutes}
                onChange={(e) => setFollowUpMinutes(Number(e.target.value))}
                className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 font-mono-tabular text-base font-semibold text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="remind-me-mins" className="block text-sm font-bold text-slate-900 mb-1">
                &quot;REMIND ME&quot; Snooze (Min)
              </label>
              <p className="text-xs text-slate-500 mb-2">
                Short postpone window (1–30 min)
              </p>
              <input
                id="remind-me-mins"
                type="number"
                min={1}
                max={30}
                value={remindMeMinutes}
                onChange={(e) => setRemindMeMinutes(Number(e.target.value))}
                className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 font-mono-tabular text-base font-semibold text-slate-900"
              />
            </div>

            <div>
              <label htmlFor="family-alert-mins" className="block text-sm font-bold text-slate-900 mb-1">
                Family Delayed Repeat (Min)
              </label>
              <p className="text-xs text-slate-500 mb-2">
                Caregiver alert repeat until TAKEN
              </p>
              <input
                id="family-alert-mins"
                type="number"
                min={1}
                max={60}
                value={familyAlertMinutes}
                onChange={(e) => setFamilyAlertMinutes(Number(e.target.value))}
                className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 font-mono-tabular text-base font-semibold text-slate-900"
              />
            </div>
          </div>
        </div>

        {/* Accessibility, Timezone & Permissions */}
        <div className="space-y-3 pt-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Globe className="w-5 h-5 text-[#1D6FE8] shrink-0" />
              <div>
                <div className="font-semibold text-sm text-slate-900">Timezone-Aware Schedule Sync</div>
                <div className="text-xs text-slate-600 font-mono-tabular">
                  Detected: {detectedTimezone} (UTC{-new Date().getTimezoneOffset() >= 0 ? '+' : ''}
                  {Math.round(-new Date().getTimezoneOffset() / 60)}h)
                </div>
              </div>
            </div>
            <span className="text-xs font-bold text-emerald-700">Auto-Synced</span>
          </div>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-semibold text-base text-slate-900">Extra-Large Elderly Text Mode</div>
              <div className="text-sm text-slate-600">Increases headline and schedule text sizes across the dashboard</div>
            </div>
            <input
              type="checkbox"
              checked={largeText}
              onChange={(e) => setLargeText(e.target.checked)}
              className="w-6 h-6 accent-[#1D6FE8] cursor-pointer"
            />
          </label>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-slate-200 p-4">
            <div>
              <div className="font-semibold text-base text-slate-900">Screen &amp; Lock-Screen Notifications</div>
              <div className="text-sm text-slate-600">
                Permission status: <strong className="capitalize">{notifStatus}</strong>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleEnableBrowserNotifs()}
              className="min-h-[44px] px-4 rounded-xl border border-blue-200 bg-blue-50 text-[#1D6FE8] font-semibold text-sm flex items-center gap-2 hover:bg-blue-100 cursor-pointer whitespace-nowrap"
            >
              <Bell className="w-4 h-4" />
              Enable Notifications
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving || !isPatientOwner}
          className="w-full min-h-[52px] rounded-xl bg-[#1D6FE8] text-white font-bold text-lg flex items-center justify-center gap-2 hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
        >
          <Save className="w-5 h-5" />
          {!isPatientOwner
            ? 'Only Patient Owner Can Modify Patient Ringtone Settings'
            : saving
              ? 'Saving Settings...'
              : 'Save Alarm & Notification Settings'}
        </button>
      </form>

      {/* Dedicated Family-Alert Notification Channel (Caregiver Ringtone, Volume, Vibration & Permissions) */}
      <form
        onSubmit={(e) => void handleSaveFamilyChannel(e)}
        className="bg-white rounded-2xl border border-red-200 p-6 md:p-8 space-y-5"
      >
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-lg mb-2">
            Dedicated Channel · family_delayed_alarm_channel
          </div>
          <h2 className="text-xl font-bold text-slate-900">
            Family-Alert Notification Channel (Delayed Medicine Alarms)
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Completely separate from the patient&apos;s custom medicine ringtones. Approved family members receive high-priority alarms every {patientSpace.familyAlertMinutes || 5} min until confirmed TAKEN via App or ESP32.
          </p>
        </div>

        {savedFamilyNotice && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-sm font-semibold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5" />
            Family-Alert channel ringtone, volume, and vibration saved for your caregiver device.
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {FAMILY_ALERT_RINGTONES.map((track) => {
            const selected = familyAlertTone === track.id;
            return (
              <div
                key={track.id}
                onClick={() => setFamilyAlertTone(track.id)}
                className={`rounded-xl border p-4 cursor-pointer transition-colors ${
                  selected ? 'border-red-500 bg-red-50/70' : 'border-slate-200 bg-white hover:bg-slate-50'
                }`}
              >
                <div className="font-semibold text-sm text-slate-900">{track.label}</div>
                <p className="text-xs text-slate-600 mt-1 mb-3">{track.description}</p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePreviewFamilyTone(track.id);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                >
                  {previewingId === `family_${track.id}` ? (
                    <Square className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  {previewingId === `family_${track.id}` ? 'Stop Preview' : 'Preview Alarm'}
                </button>
              </div>
            );
          })}
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="family-alarm-volume" className="text-sm font-bold text-slate-900">
              Family-Alert Channel Volume
            </label>
            <span className="font-mono-tabular text-sm font-bold text-red-700">
              {familyAlertVolume}%
            </span>
          </div>
          <input
            id="family-alarm-volume"
            type="range"
            min={10}
            max={100}
            step={5}
            value={familyAlertVolume}
            onChange={(e) => setFamilyAlertVolume(Number(e.target.value))}
            className="w-full accent-red-600 cursor-pointer"
          />
        </div>

        <div className="space-y-3">
          <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-semibold text-sm text-slate-900">Vibrate on Delayed Medicine Alarm</div>
              <div className="text-xs text-slate-600">Triggers urgent vibration pattern alongside the audible family alarm</div>
            </div>
            <input
              type="checkbox"
              checked={familyVibrationEnabled}
              onChange={(e) => setFamilyVibrationEnabled(e.target.checked)}
              className="w-5 h-5 accent-red-600 cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 p-4 cursor-pointer hover:bg-slate-50">
            <div>
              <div className="font-semibold text-sm text-slate-900">Receive Delayed Medicine Alerts</div>
              <div className="text-xs text-slate-600">When off, this caregiver device will not sound repeated delayed medicine alarms</div>
            </div>
            <input
              type="checkbox"
              checked={familyNotifyOnMissed}
              onChange={(e) => setFamilyNotifyOnMissed(e.target.checked)}
              className="w-5 h-5 accent-red-600 cursor-pointer"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void handleEnableBrowserNotifs()}
            className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-slate-50 text-slate-800 font-semibold text-sm flex items-center gap-2 hover:bg-slate-100 cursor-pointer"
          >
            <Bell className="w-4 h-4 text-red-600" />
            Permission Status: {notifStatus} · Grant Permissions
          </button>

          {!isPatientOwner && onSaveCaregiverAlertSettings && (
            <button
              type="submit"
              disabled={savingFamilyChannel}
              className="min-h-[46px] px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm flex items-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingFamilyChannel ? 'Saving Family Channel...' : 'Save Family-Alert Channel'}
            </button>
          )}
        </div>
      </form>

      {/* Account & Utilities */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="font-bold text-slate-900">{profile.displayName}</div>
          <div className="text-sm text-slate-600 capitalize">
            Role: {profile.role} · Care Space: {patientSpace.patientName}
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onReplaySplash}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-slate-700 font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 cursor-pointer"
          >
            <Eye className="w-4 h-4" />
            View Splash Screen
          </button>
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="min-h-[44px] px-4 rounded-xl border border-red-200 bg-red-50 text-red-700 font-semibold text-sm flex items-center gap-2 hover:bg-red-100 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );
};
