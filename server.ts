import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

interface BridgeBoxSchedule {
  boxNumber: 1 | 2 | 3;
  periodLabel: 'Morning' | 'Afternoon' | 'Evening';
  medicineName: string;
  scheduledTime: string;
  enabled: boolean;
  lastStatus: 'pending' | 'taken' | 'missed' | 'snoozed' | 'delayed';
  lastTakenDate?: string;
  lastStatusDate?: string;
  modifiedAtMs?: number;
  currentDoseId?: string;
  scheduleVersion?: number;
}

interface PendingHardwareConfirmation {
  id: string;
  boxNumber: 1 | 2 | 3;
  confirmedAtIso: string;
  source: 'esp32_physical_button' | 'esp32_test_button';
}

interface HardwareTelemetry {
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
}

interface BridgeRecord {
  bridgeId: string;
  keyHash: Buffer;
  boxes: BridgeBoxSchedule[];
  activeAlarmBox: 1 | 2 | 3 | null;
  timezoneOffsetMinutes: number;
  repeatMinutes: number;
  lastAlarmFiredAtMs: Record<1 | 2 | 3, number>;
  telemetry: HardwareTelemetry;
  pendingConfirmations: PendingHardwareConfirmation[];
  testCommand: 'none' | 'self_test';
  updatedAtMs: number;
}

interface TempPhotoRecord {
  photoId: string;
  tokenHash: Buffer;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  buffer: Buffer;
  expiresAtMs: number;
}

const bridges = new Map<string, BridgeRecord>();
const tempPhotos = new Map<string, TempPhotoRecord>();

function getPatientLocalTimeParts(nowMs: number, timezoneOffsetMinutes: number) {
  const shifted = new Date(nowMs - timezoneOffsetMinutes * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const todayKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, hour, minute, todayKey };
}

function runBackendMedicineScheduler() {
  const nowMs = Date.now();
  for (const record of bridges.values()) {
    const { year, month, day, todayKey } = getPatientLocalTimeParts(
      nowMs,
      record.timezoneOffsetMinutes
    );
    const repeatIntervalMs = Math.max(1, record.repeatMinutes || 5) * 60 * 1000;

    for (const box of record.boxes) {
      if (!box.enabled) {
        record.lastAlarmFiredAtMs[box.boxNumber] = 0;
        continue;
      }

      const takenToday = box.lastStatus === 'taken' && box.lastTakenDate === todayKey;
      if (takenToday) {
        record.lastAlarmFiredAtMs[box.boxNumber] = 0;
        if (record.activeAlarmBox === box.boxNumber) {
          record.activeAlarmBox = null;
          if (record.testCommand === 'none') {
            record.telemetry.buzzerActive = false;
            record.telemetry.led1 = false;
            record.telemetry.led2 = false;
            record.telemetry.led3 = false;
          }
        }
        continue;
      }

      if (box.lastStatusDate && box.lastStatusDate !== todayKey) {
        box.lastStatus = 'pending';
        box.lastStatusDate = todayKey;
        box.lastTakenDate = '';
        record.lastAlarmFiredAtMs[box.boxNumber] = 0;
      }

      const [schedH, schedM] = box.scheduledTime.split(':').map(Number);
      const scheduledUtcMs =
        Date.UTC(year, month, day, schedH || 0, schedM || 0, 0, 0) +
        record.timezoneOffsetMinutes * 60 * 1000;
      const msSinceScheduled = nowMs - scheduledUtcMs;

      // Guard so editing a box to an earlier time of day does not trigger a stale overdue alert immediately
      const editedAfterScheduledMinute =
        typeof box.modifiedAtMs === 'number' && box.modifiedAtMs > scheduledUtcMs + 60 * 1000;

      if (msSinceScheduled < 0 || editedAfterScheduledMinute) {
        continue;
      }

      // Scheduled time has passed without confirmation -> mark DELAYED
      if (msSinceScheduled >= 60 * 1000 && box.lastStatus !== 'delayed') {
        box.lastStatus = 'delayed';
        box.lastStatusDate = todayKey;
      }

      // Trigger at scheduled time and repeat every 5 minutes until confirmed
      const lastFired = record.lastAlarmFiredAtMs[box.boxNumber] || 0;
      const shouldTriggerInitial = lastFired === 0 && msSinceScheduled >= 0;
      const shouldRepeat = lastFired > 0 && nowMs - lastFired >= repeatIntervalMs;

      if (shouldTriggerInitial || shouldRepeat) {
        record.lastAlarmFiredAtMs[box.boxNumber] = nowMs;
        record.activeAlarmBox = box.boxNumber;
        record.telemetry.buzzerActive = true;
        record.telemetry.led1 = box.boxNumber === 1;
        record.telemetry.led2 = box.boxNumber === 2;
        record.telemetry.led3 = box.boxNumber === 3;
      }
    }
  }
}

// Backend 10-second medicine scheduler + 15-second TTL cleanup for 1-hour temporary shared photos
setInterval(() => {
  runBackendMedicineScheduler();
  const now = Date.now();
  for (const [id, item] of tempPhotos.entries()) {
    if (now >= item.expiresAtMs) {
      tempPhotos.delete(id);
    }
  }
}, 10000);

function hashSecret(key: string): Buffer {
  return crypto.createHash('sha256').update(key, 'utf8').digest();
}

function verifySecret(expectedHash: Buffer, providedKey: unknown): boolean {
  if (typeof providedKey !== 'string' || providedKey.length < 4 || providedKey.length > 128) {
    return false;
  }
  const providedHash = hashSecret(providedKey);
  return crypto.timingSafeEqual(expectedHash, providedHash);
}

function isValidBridgeId(val: unknown): val is string {
  return typeof val === 'string' && val.length >= 4 && val.length <= 64 && /^[a-zA-Z0-9_\-]+$/.test(val);
}

function sanitizeString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || Number.isNaN(val) || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function createInitialRecord(bridgeId: string, key: string): BridgeRecord {
  const nowIso = new Date().toISOString();
  return {
    bridgeId,
    keyHash: hashSecret(key),
    boxes: [
      { boxNumber: 1, periodLabel: 'Morning', medicineName: 'Morning Dose', scheduledTime: '08:00', enabled: true, lastStatus: 'pending' },
      { boxNumber: 2, periodLabel: 'Afternoon', medicineName: 'Afternoon Dose', scheduledTime: '13:00', enabled: true, lastStatus: 'pending' },
      { boxNumber: 3, periodLabel: 'Evening', medicineName: 'Evening Dose', scheduledTime: '20:00', enabled: true, lastStatus: 'pending' },
    ],
    activeAlarmBox: null,
    timezoneOffsetMinutes: 0,
    repeatMinutes: 5,
    lastAlarmFiredAtMs: { 1: 0, 2: 0, 3: 0 },
    telemetry: {
      esp32Connected: false,
      wifiConnected: false,
      wifiSsid: 'Not paired yet',
      wifiRssi: -75,
      rtcSynced: false,
      rtcTimeIso: nowIso,
      rtcDriftSeconds: 0,
      buzzerActive: false,
      led1: false,
      led2: false,
      led3: false,
      lastHeartbeatAt: '',
      firmwareVersion: 'ESP32-MEDBOX-1.0.0',
    },
    pendingConfirmations: [],
    testCommand: 'none',
    updatedAtMs: Date.now(),
  };
}

function sanitizeBoxes(raw: unknown): BridgeBoxSchedule[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 3) return null;
  const cleaned: BridgeBoxSchedule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const obj = item as Record<string, unknown>;
    const boxNumber = obj.boxNumber;
    if (boxNumber !== 1 && boxNumber !== 2 && boxNumber !== 3) return null;
    const periodLabel = boxNumber === 1 ? 'Morning' : boxNumber === 2 ? 'Afternoon' : 'Evening';
    const scheduledTime = typeof obj.scheduledTime === 'string' && /^([01]\d|2[0-3]):([0-5]\d)$/.test(obj.scheduledTime)
      ? obj.scheduledTime
      : '08:00';
    const lastStatus =
      obj.lastStatus === 'taken' ||
      obj.lastStatus === 'missed' ||
      obj.lastStatus === 'snoozed' ||
      obj.lastStatus === 'delayed'
        ? obj.lastStatus
        : 'pending';
    cleaned.push({
      boxNumber,
      periodLabel,
      medicineName: sanitizeString(obj.medicineName, 100, `Box ${boxNumber}`),
      scheduledTime,
      enabled: Boolean(obj.enabled),
      lastStatus,
      ...(typeof obj.lastTakenDate === 'string' ? { lastTakenDate: sanitizeString(obj.lastTakenDate, 16) } : {}),
      ...(typeof obj.lastStatusDate === 'string' ? { lastStatusDate: sanitizeString(obj.lastStatusDate, 16) } : {}),
      ...(typeof obj.modifiedAtMs === 'number' ? { modifiedAtMs: clampNumber(obj.modifiedAtMs, 0, Number.MAX_SAFE_INTEGER, 0) } : {}),
      ...(typeof obj.currentDoseId === 'string' ? { currentDoseId: sanitizeString(obj.currentDoseId, 128) } : {}),
      ...(typeof obj.scheduleVersion === 'number' ? { scheduleVersion: clampNumber(obj.scheduleVersion, 1, 1000000, 1) } : {}),
    });
  }
  return cleaned;
}

async function startServer() {
  const app = express();

  // Temporary Photo Sharing upload (needs larger limit before standard 64kb middleware)
  app.post('/api/temp-photos', express.json({ limit: '3mb' }), (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body.dataUrl !== 'string') {
      res.status(400).json({ error: 'Image dataUrl is required.' });
      return;
    }

    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(body.dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Only JPEG, PNG, or WebP images are supported.' });
      return;
    }

    const mimeType = match[1] as 'image/jpeg' | 'image/png' | 'image/webp';
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
      res.status(400).json({ error: 'Temporary photo must be under 2 MB.' });
      return;
    }

    // Strictly enforce exact 1-hour (3,600,000 ms) expiry for medicine confirmation photos
    const ONE_HOUR_MS = 60 * 60 * 1000;
    const uploadedAtMs = Date.now();
    const expiresAtMs = uploadedAtMs + ONE_HOUR_MS;
    const photoId = crypto.randomUUID();
    const photoToken = crypto.randomBytes(18).toString('hex');

    tempPhotos.set(photoId, {
      photoId,
      tokenHash: hashSecret(photoToken),
      mimeType,
      buffer,
      expiresAtMs,
    });

    res.json({
      photoId,
      photoToken,
      uploadedAtMs,
      expiresAtMs,
    });
  });

  app.get('/api/temp-photos/:photoId', (req: Request, res: Response) => {
    const rawId = req.params.photoId;
    const photoId = Array.isArray(rawId) ? rawId[0] : rawId;
    const token = req.query.token;
    if (!photoId || !/^[a-zA-Z0-9\-]+$/.test(photoId)) {
      res.status(400).json({ error: 'Invalid photo ID.' });
      return;
    }

    const record = tempPhotos.get(photoId);
    if (!record) {
      res.status(410).json({ error: 'Photo Expired' });
      return;
    }

    if (!verifySecret(record.tokenHash, token)) {
      res.status(401).json({ error: 'Unauthorized photo access token.' });
      return;
    }

    if (Date.now() >= record.expiresAtMs) {
      tempPhotos.delete(photoId);
      res.status(410).json({ error: 'Photo Expired' });
      return;
    }

    res.setHeader('Content-Type', record.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.send(record.buffer);
  });

  app.delete('/api/temp-photos/:photoId', (req: Request, res: Response) => {
    const rawId = req.params.photoId;
    const photoId = Array.isArray(rawId) ? rawId[0] : rawId;
    const token = req.query.token;
    if (!photoId || !/^[a-zA-Z0-9\-]+$/.test(photoId)) {
      res.status(400).json({ error: 'Invalid photo ID.' });
      return;
    }

    const record = tempPhotos.get(photoId);
    if (!record) {
      res.json({ ok: true, deleted: true });
      return;
    }

    if (!verifySecret(record.tokenHash, token)) {
      res.status(401).json({ error: 'Unauthorized photo token.' });
      return;
    }

    tempPhotos.delete(photoId);
    res.json({ ok: true, deleted: true });
  });

  app.use(express.json({ limit: '64kb' }));

  // Health & Server Clock endpoint (used for DS3231 RTC comparison)
  app.get('/api/health', (_req: Request, res: Response) => {
    const now = new Date();
    res.json({
      ok: true,
      serverTimeIso: now.toISOString(),
      epochSeconds: Math.floor(now.getTime() / 1000),
    });
  });

  // React client syncs schedules + active alarm state and drains ESP32 confirmations
  app.post('/api/esp32/bridge/sync', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || !isValidBridgeId(body.bridgeId) || typeof body.bridgeKey !== 'string' || body.bridgeKey.length < 4) {
      res.status(400).json({ error: 'Valid bridgeId and bridgeKey are required.' });
      return;
    }

    let record = bridges.get(body.bridgeId);
    if (!record) {
      record = createInitialRecord(body.bridgeId, body.bridgeKey);
      bridges.set(body.bridgeId, record);
    } else if (!verifySecret(record.keyHash, body.bridgeKey)) {
      res.status(401).json({ error: 'Invalid bridge key for this device ID.' });
      return;
    }

    if (typeof body.timezoneOffsetMinutes === 'number') {
      record.timezoneOffsetMinutes = clampNumber(body.timezoneOffsetMinutes, -840, 840, 0);
    }
    if (typeof body.repeatMinutes === 'number') {
      record.repeatMinutes = clampNumber(body.repeatMinutes, 1, 60, 5);
    }

    const boxes = sanitizeBoxes(body.boxes);
    if (boxes) {
      for (const incoming of boxes) {
        const prev = record.boxes.find((b) => b.boxNumber === incoming.boxNumber);
        if (incoming.lastStatus === 'taken' || (prev && prev.scheduleVersion !== incoming.scheduleVersion)) {
          record.lastAlarmFiredAtMs[incoming.boxNumber] = 0;
        }
      }
      record.boxes = boxes;
    }

    const activeAlarmBox = body.activeAlarmBox;
    if (activeAlarmBox === 1 || activeAlarmBox === 2 || activeAlarmBox === 3 || activeAlarmBox === null) {
      record.activeAlarmBox = activeAlarmBox;
      if (activeAlarmBox !== null) {
        record.telemetry.buzzerActive = true;
        record.telemetry.led1 = activeAlarmBox === 1;
        record.telemetry.led2 = activeAlarmBox === 2;
        record.telemetry.led3 = activeAlarmBox === 3;
        if (!record.lastAlarmFiredAtMs[activeAlarmBox]) {
          record.lastAlarmFiredAtMs[activeAlarmBox] = Date.now();
        }
      } else if (record.testCommand === 'none') {
        record.telemetry.buzzerActive = false;
        record.telemetry.led1 = false;
        record.telemetry.led2 = false;
        record.telemetry.led3 = false;
      }
    }

    if (record.telemetry.lastHeartbeatAt) {
      const lastMs = Date.parse(record.telemetry.lastHeartbeatAt);
      if (!Number.isNaN(lastMs) && Date.now() - lastMs > 45000) {
        record.telemetry.esp32Connected = false;
      }
    }

    const drainedConfirmations = record.pendingConfirmations.splice(0, record.pendingConfirmations.length);
    record.updatedAtMs = Date.now();

    res.json({
      ok: true,
      serverTimeIso: new Date().toISOString(),
      telemetry: record.telemetry,
      activeAlarmBox: record.activeAlarmBox,
      boxes: record.boxes,
      confirmations: drainedConfirmations,
    });
  });

  // Physical ESP32 pulls latest 3-box schedules & NTP/server epoch time
  app.get('/api/esp32/schedule', (req: Request, res: Response) => {
    const bridgeId = req.query.bridgeId;
    const key = req.query.key;
    if (!isValidBridgeId(bridgeId) || typeof key !== 'string') {
      res.status(400).json({ error: 'Valid bridgeId and key query parameters are required.' });
      return;
    }

    const record = bridges.get(bridgeId);
    if (!record || !verifySecret(record.keyHash, key)) {
      res.status(401).json({ error: 'Unauthorized ESP32 bridge credentials.' });
      return;
    }

    runBackendMedicineScheduler();

    const now = new Date();
    const command = record.testCommand;
    record.testCommand = 'none';

    res.json({
      serverTimeIso: now.toISOString(),
      epochSeconds: Math.floor(now.getTime() / 1000),
      activeAlarmBox: record.activeAlarmBox,
      command,
      boxes: record.boxes,
    });
  });

  // Physical ESP32 sends Wi-Fi, DS3231 RTC, LED, and Buzzer telemetry
  app.post('/api/esp32/heartbeat', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || !isValidBridgeId(body.bridgeId) || typeof body.key !== 'string') {
      res.status(400).json({ error: 'Valid bridgeId and key are required.' });
      return;
    }

    const record = bridges.get(body.bridgeId);
    if (!record || !verifySecret(record.keyHash, body.key)) {
      res.status(401).json({ error: 'Unauthorized ESP32 bridge credentials.' });
      return;
    }

    const now = new Date();
    const rtcTimeIso = sanitizeString(body.rtcTimeIso, 64, now.toISOString());
    const rtcParsed = Date.parse(rtcTimeIso);
    const drift = Number.isNaN(rtcParsed) ? 0 : Math.round((rtcParsed - now.getTime()) / 1000);

    record.telemetry = {
      esp32Connected: true,
      wifiConnected: Boolean(body.wifiConnected ?? true),
      wifiSsid: sanitizeString(body.wifiSsid, 64, 'Home_WiFi'),
      wifiRssi: clampNumber(body.wifiRssi, -120, 0, -54),
      rtcSynced: Boolean(body.rtcSynced ?? true),
      rtcTimeIso,
      rtcDriftSeconds: clampNumber(drift, -86400, 86400, 0),
      buzzerActive: Boolean(body.buzzerActive),
      led1: Boolean(body.led1),
      led2: Boolean(body.led2),
      led3: Boolean(body.led3),
      lastHeartbeatAt: now.toISOString(),
      firmwareVersion: sanitizeString(body.firmwareVersion, 32, 'ESP32-MEDBOX-1.0.0'),
    };
    record.updatedAtMs = Date.now();
    runBackendMedicineScheduler();

    res.json({
      ok: true,
      serverTimeIso: now.toISOString(),
      epochSeconds: Math.floor(now.getTime() / 1000),
      activeAlarmBox: record.activeAlarmBox,
    });
  });

  // Physical ESP32 reports that the common confirmation push button was pressed
  app.post('/api/esp32/confirm', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || !isValidBridgeId(body.bridgeId) || typeof body.key !== 'string') {
      res.status(400).json({ error: 'Valid bridgeId and key are required.' });
      return;
    }

    const record = bridges.get(body.bridgeId);
    if (!record || !verifySecret(record.keyHash, body.key)) {
      res.status(401).json({ error: 'Unauthorized ESP32 bridge credentials.' });
      return;
    }

    const boxNumber = body.boxNumber;
    if (boxNumber !== 1 && boxNumber !== 2 && boxNumber !== 3) {
      res.status(400).json({ error: 'boxNumber must be 1, 2, or 3.' });
      return;
    }

    const confirmedAtIso = new Date().toISOString();
    const { todayKey } = getPatientLocalTimeParts(Date.now(), record.timezoneOffsetMinutes);
    record.activeAlarmBox = null;
    record.lastAlarmFiredAtMs[boxNumber] = 0;
    const confirmedBox = record.boxes.find((b) => b.boxNumber === boxNumber);
    if (confirmedBox) {
      confirmedBox.lastStatus = 'taken';
      confirmedBox.lastTakenDate = todayKey;
      confirmedBox.lastStatusDate = todayKey;
    }
    record.telemetry.buzzerActive = false;
    record.telemetry.led1 = false;
    record.telemetry.led2 = false;
    record.telemetry.led3 = false;
    record.telemetry.esp32Connected = true;
    record.telemetry.lastHeartbeatAt = confirmedAtIso;

    record.pendingConfirmations.push({
      id: crypto.randomUUID(),
      boxNumber,
      confirmedAtIso,
      source: 'esp32_physical_button',
    });

    res.json({
      ok: true,
      boxNumber,
      confirmedAtIso,
    });
  });

  // Hardware Dashboard self-test & desk-verification endpoint
  app.post('/api/esp32/test-command', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || !isValidBridgeId(body.bridgeId) || typeof body.bridgeKey !== 'string') {
      res.status(400).json({ error: 'Valid bridgeId and bridgeKey are required.' });
      return;
    }

    let record = bridges.get(body.bridgeId);
    if (!record) {
      record = createInitialRecord(body.bridgeId, body.bridgeKey);
      bridges.set(body.bridgeId, record);
    } else if (!verifySecret(record.keyHash, body.bridgeKey)) {
      res.status(401).json({ error: 'Invalid bridge key.' });
      return;
    }

    const action = body.action;
    const nowIso = new Date().toISOString();

    if (action === 'ping') {
      res.json({
        ok: true,
        bridgeReachable: true,
        serverTimeIso: nowIso,
        telemetry: record.telemetry,
      });
      return;
    }

    if (action === 'self_test') {
      record.testCommand = 'self_test';
      record.telemetry = {
        ...record.telemetry,
        esp32Connected: true,
        wifiConnected: true,
        wifiSsid: record.telemetry.wifiSsid === 'Not paired yet' ? 'Bridge_Verified_WiFi' : record.telemetry.wifiSsid,
        wifiRssi: -48,
        rtcSynced: true,
        rtcTimeIso: nowIso,
        rtcDriftSeconds: 0,
        buzzerActive: true,
        led1: true,
        led2: true,
        led3: true,
        lastHeartbeatAt: nowIso,
      };
      res.json({ ok: true, telemetry: record.telemetry });
      return;
    }

    if (action === 'clear_test') {
      record.testCommand = 'none';
      record.telemetry.buzzerActive = false;
      record.telemetry.led1 = false;
      record.telemetry.led2 = false;
      record.telemetry.led3 = false;
      record.telemetry.lastHeartbeatAt = nowIso;
      res.json({ ok: true, telemetry: record.telemetry });
      return;
    }

    if (action === 'simulate_button') {
      const boxNumber = body.boxNumber === 1 || body.boxNumber === 2 || body.boxNumber === 3 ? body.boxNumber : 1;
      const { todayKey } = getPatientLocalTimeParts(Date.now(), record.timezoneOffsetMinutes);
      record.activeAlarmBox = null;
      record.lastAlarmFiredAtMs[boxNumber] = 0;
      const confirmedBox = record.boxes.find((b) => b.boxNumber === boxNumber);
      if (confirmedBox) {
        confirmedBox.lastStatus = 'taken';
        confirmedBox.lastTakenDate = todayKey;
        confirmedBox.lastStatusDate = todayKey;
      }
      record.telemetry = {
        ...record.telemetry,
        esp32Connected: true,
        wifiConnected: true,
        rtcSynced: true,
        rtcTimeIso: nowIso,
        rtcDriftSeconds: 0,
        buzzerActive: false,
        led1: false,
        led2: false,
        led3: false,
        lastHeartbeatAt: nowIso,
      };
      record.pendingConfirmations.push({
        id: crypto.randomUUID(),
        boxNumber,
        confirmedAtIso: nowIso,
        source: 'esp32_test_button',
      });
      res.json({ ok: true, boxNumber, confirmedAtIso: nowIso, telemetry: record.telemetry });
      return;
    }

    res.status(400).json({ error: 'Unknown test action.' });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Medicine Reminder server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
