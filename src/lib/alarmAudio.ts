import { getCustomAudioFile } from './customSoundStore';
import type { AlarmSoundSlot, AlarmTone, FamilyAlertTone, PatientSpace } from '../types/medicine';

export type RingtoneCategory = 'Soft' | 'Normal' | 'Loud' | 'Traditional';

export interface PlaylistTrack {
  id: AlarmTone;
  label: string;
  category: RingtoneCategory;
  description: string;
}

export interface FamilyAlertTrack {
  id: FamilyAlertTone;
  label: string;
  description: string;
}

export const FAMILY_ALERT_RINGTONES: FamilyAlertTrack[] = [
  {
    id: 'urgent_siren',
    label: 'Urgent Family Siren (Default)',
    description: 'High-priority two-tone caregiver alarm distinct from patient chimes',
  },
  {
    id: 'clinical_alert',
    label: 'Hospital Caregiver Alert',
    description: 'Sharp 3-pulse clinical alert tone for delayed medicine notifications',
  },
  {
    id: 'emergency_bell',
    label: 'Loud Emergency Bell',
    description: 'Rapid resonant bell ring for immediate family attention',
  },
];

export const BUILTIN_ALARM_PLAYLIST: PlaylistTrack[] = [
  {
    id: 'soft_harp',
    label: 'Soft Harp Reminder',
    category: 'Soft',
    description: 'Calm, gentle acoustic harp notes for light sleepers',
  },
  {
    id: 'chime',
    label: 'Gentle Morning Chime',
    category: 'Soft',
    description: 'Soft 3-note clinical chime (C5 · E5 · G5)',
  },
  {
    id: 'melody',
    label: 'Sunrise Normal Melody',
    category: 'Normal',
    description: 'Balanced ascending 5-note everyday alarm melody',
  },
  {
    id: 'bell',
    label: 'Traditional Clinical Bell',
    category: 'Traditional',
    description: 'Classic ringing mechanical alarm bell tone',
  },
  {
    id: 'pulse',
    label: 'Loud Urgent Buzzer',
    category: 'Loud',
    description: 'High-visibility loud alarm pulse for heavy sleepers',
  },
];

export interface StartAlarmResult {
  usedFallbackForMissingFile: boolean;
  missingFileName?: string;
}

class AlarmAudioEngine {
  private ctx: AudioContext | null = null;
  private intervalId: number | null = null;
  private previewTimeoutId: number | null = null;
  private activeAudioEl: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public playToneOnce(tone: AlarmTone = 'chime', volumePercent = 85): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const vol = Math.max(0.1, Math.min(1, volumePercent / 100));
    const now = ctx.currentTime;

    const notes =
      tone === 'chime'
        ? [523.25, 659.25, 783.99]
        : tone === 'bell'
          ? [880, 1174.66, 880, 1174.66]
          : tone === 'pulse'
            ? [987.77, 783.99, 987.77, 783.99]
            : tone === 'melody'
              ? [440, 523.25, 659.25, 783.99, 1046.5]
              : [392.0, 493.88, 587.33, 783.99];

    const stepSec = tone === 'pulse' ? 0.16 : tone === 'bell' ? 0.19 : 0.23;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type =
        tone === 'pulse'
          ? 'square'
          : tone === 'bell'
            ? 'triangle'
            : tone === 'soft_harp'
              ? 'sine'
              : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * stepSec);

      const basePeak =
        tone === 'pulse'
          ? 0.34
          : tone === 'bell'
            ? 0.3
            : tone === 'soft_harp'
              ? 0.2
              : 0.26;
      const peakGain = basePeak * vol;
      gain.gain.setValueAtTime(0.001, now + idx * stepSec);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + idx * stepSec + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * stepSec + stepSec - 0.02);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * stepSec);
      osc.stop(now + idx * stepSec + stepSec);
    });
  }

  public playFamilyUrgentOnce(
    volumePercent = 95,
    tone: FamilyAlertTone = 'urgent_siren'
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const vol = Math.max(0.15, Math.min(1, volumePercent / 100));
    const now = ctx.currentTime;
    const freqs =
      tone === 'clinical_alert'
        ? [1174.66, 1174.66, 1567.98]
        : tone === 'emergency_bell'
          ? [987.77, 1318.51, 987.77, 1318.51, 1567.98]
          : [1046.5, 880, 1046.5, 880];
    const oscType: OscillatorType =
      tone === 'clinical_alert' ? 'square' : tone === 'emergency_bell' ? 'triangle' : 'sawtooth';
    const step = tone === 'emergency_bell' ? 0.16 : 0.2;

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = oscType;
      osc.frequency.setValueAtTime(freq, now + idx * step);

      gain.gain.setValueAtTime(0.001, now + idx * step);
      gain.gain.exponentialRampToValueAtTime(0.24 * vol, now + idx * step + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * step + step - 0.02);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * step);
      osc.stop(now + idx * step + step - 0.01);
    });
  }

  public async playCustomFile(
    slot: AlarmSoundSlot,
    volumePercent = 85,
    loop = false
  ): Promise<boolean> {
    const stored = await getCustomAudioFile(slot);
    if (!stored) return false;

    this.stop();
    const url = URL.createObjectURL(stored.blob);
    const audio = new Audio(url);
    audio.volume = Math.max(0.1, Math.min(1, volumePercent / 100));
    audio.loop = loop;
    this.activeObjectUrl = url;
    this.activeAudioEl = audio;

    audio.onended = () => {
      if (!loop) {
        this.cleanupAudioEl();
      }
    };

    try {
      await audio.play();
      if (!loop) {
        this.previewTimeoutId = window.setTimeout(() => this.cleanupAudioEl(), 6000);
      }
      return true;
    } catch {
      this.cleanupAudioEl();
      return false;
    }
  }

  public async startPatientAlarm(
    patientSpace: PatientSpace | null,
    boxNumber: 1 | 2 | 3
  ): Promise<StartAlarmResult> {
    this.stop();
    const volume = patientSpace?.alarmVolume ?? 85;
    const usePerBox = Boolean(patientSpace?.usePerBoxSounds);
    const slot: AlarmSoundSlot = usePerBox ? (`box_${boxNumber}` as AlarmSoundSlot) : 'default';

    const resolvedTone: AlarmTone = usePerBox
      ? boxNumber === 1
        ? patientSpace?.box1Tone || patientSpace?.alarmTone || 'chime'
        : boxNumber === 2
          ? patientSpace?.box2Tone || patientSpace?.alarmTone || 'bell'
          : patientSpace?.box3Tone || patientSpace?.alarmTone || 'melody'
      : patientSpace?.alarmTone || 'chime';

    const expectedCustomName = usePerBox
      ? boxNumber === 1
        ? patientSpace?.box1CustomSoundName
        : boxNumber === 2
          ? patientSpace?.box2CustomSoundName
          : patientSpace?.box3CustomSoundName
      : patientSpace?.alarmMode === 'custom'
        ? patientSpace?.customSoundName
        : undefined;

    if (expectedCustomName) {
      const startedCustom = await this.playCustomFile(slot, volume, true);
      if (startedCustom) {
        return { usedFallbackForMissingFile: false };
      }
      // Graceful fallback to built-in tone while reporting missing music file
      this.playToneOnce(resolvedTone, volume);
      this.intervalId = window.setInterval(() => {
        this.playToneOnce(resolvedTone, volume);
      }, 2400);
      return {
        usedFallbackForMissingFile: true,
        missingFileName: expectedCustomName,
      };
    }

    this.playToneOnce(resolvedTone, volume);
    this.intervalId = window.setInterval(() => {
      this.playToneOnce(resolvedTone, volume);
    }, 2400);
    return { usedFallbackForMissingFile: false };
  }

  public triggerFamilyVibration(enabled = true): void {
    if (!enabled || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
      return;
    }
    try {
      navigator.vibrate([500, 200, 500, 200, 700]);
    } catch {
      // Ignore on unsupported browsers
    }
  }

  public startFamilyDelayedAlarm(
    volumePercent = 95,
    tone: FamilyAlertTone = 'urgent_siren',
    vibrate = true
  ): void {
    this.stop();
    this.playFamilyUrgentOnce(volumePercent, tone);
    this.triggerFamilyVibration(vibrate);
    this.intervalId = window.setInterval(() => {
      this.playFamilyUrgentOnce(volumePercent, tone);
      this.triggerFamilyVibration(vibrate);
    }, 2600);
  }

  public playOnce(tone: AlarmTone = 'chime', volumePercent = 85): void {
    this.playToneOnce(tone, volumePercent);
  }

  public startLoop(tone: AlarmTone = 'chime', volumePercent = 85): void {
    this.stop();
    this.playToneOnce(tone, volumePercent);
    this.intervalId = window.setInterval(() => {
      this.playToneOnce(tone, volumePercent);
    }, 2400);
  }

  private cleanupAudioEl(): void {
    if (this.previewTimeoutId !== null) {
      window.clearTimeout(this.previewTimeoutId);
      this.previewTimeoutId = null;
    }
    if (this.activeAudioEl) {
      this.activeAudioEl.pause();
      this.activeAudioEl.src = '';
      this.activeAudioEl = null;
    }
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }

  public stop(): void {
    if (this.intervalId !== null) {
      window.clearInterval(this.intervalId);
      this.intervalId = null;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(0);
      } catch {
        // Ignore
      }
    }
    this.cleanupAudioEl();
  }
}

export const alarmAudio = new AlarmAudioEngine();

export async function requestBrowserNotifications(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  return await Notification.requestPermission();
}

export function sendBrowserNotification(
  title: string,
  body: string,
  tag = 'smart-medicine-reminder',
  onClick?: () => void
): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      const notif = new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag,
        requireInteraction: true,
      });
      if (onClick) {
        notif.onclick = () => {
          window.focus();
          onClick();
          notif.close();
        };
      }
    } catch {
      // Ignore if running in a restricted iframe context
    }
  }
}
