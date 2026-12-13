import React, { useState } from 'react';
import {
  Activity,
  Check,
  Clock,
  Code2,
  Copy,
  Cpu,
  Download,
  Lightbulb,
  Radio,
  Volume2,
  Wifi,
  WifiOff,
  Wrench,
} from 'lucide-react';
import {
  ANDROID_MANIFEST_XML,
  buildEsp32Sketch,
  buildFlutterMainDart,
  CLOUD_FUNCTIONS_TS,
  FIREBASE_STORAGE_RULES,
  FIRESTORE_PRODUCTION_RULES,
  FLUTTER_PUBSPEC_YAML,
  HARDWARE_PIN_CONNECTIONS,
} from '../lib/engineeringDeliverables';
import type { HardwareState, PatientSpace } from '../types/medicine';

interface HardwareScreenProps {
  patientSpace: PatientSpace;
  hardware: HardwareState;
  bridgeKey: string;
  activeAlarmBoxNumber: 1 | 2 | 3 | null;
  onTestConnection: () => Promise<{ ok: boolean; message: string }>;
  onRunSelfTest: () => Promise<void>;
  onClearSelfTest: () => Promise<void>;
  onSimulatePushButton: (boxNumber: 1 | 2 | 3) => Promise<void>;
}

type CodeTab = 'pinout' | 'esp32' | 'flutter' | 'firebase' | 'guide';

export const HardwareScreen: React.FC<HardwareScreenProps> = ({
  patientSpace,
  hardware,
  bridgeKey,
  activeAlarmBoxNumber,
  onTestConnection,
  onRunSelfTest,
  onClearSelfTest,
  onSimulatePushButton,
}) => {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [simBox, setSimBox] = useState<1 | 2 | 3>(activeAlarmBoxNumber || 1);
  const [activeCodeTab, setActiveCodeTab] = useState<CodeTab>('pinout');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  const serverOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'https://your-app-url.run.app';

  const esp32Code = buildEsp32Sketch(patientSpace.hardwareBridgeId, bridgeKey, serverOrigin);
  const flutterCode = buildFlutterMainDart(serverOrigin);

  const handleCopy = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePing = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await onTestConnection();
      setTestResult(res.message);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
            ESP32 Hardware Connection Dashboard
          </h1>
          <p className="text-base text-slate-600 mt-1">
            Monitor Wi-Fi, DS3231 RTC backup sync, Box 1–3 LEDs, buzzer state, and physical push-button confirmations.
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            onClick={() => void handlePing()}
            disabled={testing}
            className="min-h-[48px] px-5 rounded-xl bg-[#1D6FE8] text-white font-semibold text-sm flex items-center gap-2 hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Radio className="w-4 h-4" />
            {testing ? 'Testing...' : 'Test Connection'}
          </button>

          {hardware.buzzerActive ? (
            <button
              onClick={() => void onClearSelfTest()}
              className="min-h-[48px] px-5 rounded-xl bg-amber-600 text-white font-semibold text-sm flex items-center gap-2 hover:bg-amber-700 transition-colors cursor-pointer"
            >
              <Volume2 className="w-4 h-4" />
              Stop Buzzer &amp; LEDs
            </button>
          ) : (
            <button
              onClick={() => void onRunSelfTest()}
              className="min-h-[48px] px-5 rounded-xl border border-slate-200 bg-white text-slate-800 font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Activity className="w-4 h-4 text-[#1D6FE8]" />
              Test LEDs &amp; Buzzer
            </button>
          )}
        </div>
      </div>

      {testResult && (
        <div className="rounded-xl border border-blue-200 bg-[#EFF6FF] p-4 text-sm font-semibold text-[#1D6FE8]">
          {testResult}
        </div>
      )}

      {/* Top Hardware Overview Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Hardware Visual Card */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
          <div className="rounded-xl overflow-hidden bg-slate-100 border border-slate-200 aspect-[4/3] mb-4 flex items-center justify-center">
            {!imgFailed ? (
              <img
                src="/src/assets/images/smart_med_box_hero_1795758697857.jpg"
                alt="Smart 3-Box Medicine Reminder physical enclosure with Morning, Afternoon, Evening compartments and confirmation button"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="p-6 text-center text-slate-500">
                <Cpu className="w-10 h-10 mx-auto mb-2 text-[#1D6FE8]" />
                <div className="font-semibold text-slate-800">3-Box ESP32 Medicine Unit</div>
              </div>
            )}
          </div>

          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Bridge Device ID</span>
              <span className="font-mono-tabular font-semibold text-slate-900">
                {patientSpace.hardwareBridgeId}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600">Bridge Pairing Key</span>
              <button
                onClick={() => void handleCopy('bridgeKey', bridgeKey)}
                className="inline-flex items-center gap-1.5 font-mono-tabular font-semibold text-[#1D6FE8] hover:underline cursor-pointer"
              >
                {bridgeKey}
                {copiedId === 'bridgeKey' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>

        {/* Telemetry & LEDs Grid (7 cols) */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-slate-600">ESP32 Connection</span>
              <Cpu className="w-5 h-5 text-[#1D6FE8]" />
            </div>
            <div className={`text-xl font-bold ${hardware.esp32Connected ? 'text-emerald-700' : 'text-amber-700'}`}>
              {hardware.esp32Connected ? 'Online & Synced' : 'Awaiting Heartbeat'}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono-tabular">
              Firmware: {hardware.firmwareVersion || 'ESP32-MEDBOX-1.0.0'}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-slate-600">Wi-Fi Status</span>
              {hardware.wifiConnected ? (
                <Wifi className="w-5 h-5 text-emerald-600" />
              ) : (
                <WifiOff className="w-5 h-5 text-slate-400" />
              )}
            </div>
            <div className="text-xl font-bold text-slate-900 truncate">
              {hardware.wifiConnected ? hardware.wifiSsid || 'Connected' : 'Not Connected'}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono-tabular">
              Signal: {hardware.wifiRssi} dBm
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-slate-600">DS3231 RTC Backup</span>
              <Clock className="w-5 h-5 text-[#1D6FE8]" />
            </div>
            <div className={`text-xl font-bold ${hardware.rtcSynced ? 'text-emerald-700' : 'text-slate-800'}`}>
              {hardware.rtcSynced ? 'Synchronized' : 'Standby Clock'}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono-tabular">
              Drift: {hardware.rtcDriftSeconds}s · Auto-backup on Wi-Fi loss
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-slate-600">Buzzer &amp; Last Comm</span>
              <Volume2 className={`w-5 h-5 ${hardware.buzzerActive ? 'text-amber-600' : 'text-slate-400'}`} />
            </div>
            <div className={`text-xl font-bold ${hardware.buzzerActive ? 'text-amber-700' : 'text-slate-900'}`}>
              {hardware.buzzerActive ? 'Buzzer Sounding' : 'Buzzer Silent'}
            </div>
            <div className="text-xs text-slate-500 mt-1 font-mono-tabular truncate">
              Last Sync: {hardware.lastHeartbeatAt ? new Date(hardware.lastHeartbeatAt).toLocaleTimeString() : 'Never'}
            </div>
          </div>

          {/* Individual 3-Box LED Status */}
          <div className="sm:col-span-2 bg-white rounded-2xl border border-slate-200 p-5">
            <div className="text-sm font-semibold text-slate-700 mb-3">
              Compartment LED Indicators (GPIO 25, 26, 27)
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[
                { num: 1, label: 'Box 1 · Morning', on: hardware.led1 },
                { num: 2, label: 'Box 2 · Afternoon', on: hardware.led2 },
                { num: 3, label: 'Box 3 · Evening', on: hardware.led3 },
              ].map((led) => (
                <div
                  key={led.num}
                  className={`rounded-xl border p-3 flex items-center gap-2.5 ${
                    led.on
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <Lightbulb className={`w-5 h-5 shrink-0 ${led.on ? 'text-emerald-600' : 'text-slate-400'}`} />
                  <div>
                    <div className="text-xs font-semibold">{led.label}</div>
                    <div className="text-sm font-bold font-mono-tabular">
                      {led.on ? 'LED ON' : 'LED OFF'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Physical Push Button Desk Verification Tool */}
      <section className="bg-[#EFF6FF] rounded-2xl border border-blue-200 p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Verify Physical Confirmation Button Loop
          </h2>
          <p className="text-sm text-slate-700 mt-1">
            When testing without a wired ESP32 on your desk, send a simulated GPIO 33 push-button press through the Express bridge to verify real-time Firestore logging and family alert dispatch.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <select
            aria-label="Select compartment for push button verification"
            value={simBox}
            onChange={(e) => setSimBox(Number(e.target.value) as 1 | 2 | 3)}
            className="min-h-[48px] rounded-xl border border-blue-200 bg-white px-3 text-sm font-semibold text-slate-900"
          >
            <option value={1}>Box 1 (Morning)</option>
            <option value={2}>Box 2 (Afternoon)</option>
            <option value={3}>Box 3 (Evening)</option>
          </select>
          <button
            onClick={() => void onSimulatePushButton(simBox)}
            className="min-h-[48px] px-5 rounded-xl bg-emerald-600 text-white font-semibold text-sm hover:bg-emerald-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            Simulate ESP32 Button Press
          </button>
        </div>
      </section>

      {/* Complete Engineering Source Hub (ESP32 C++, Pinout, Flutter/Dart, Firebase Storage & Cloud Functions) */}
      <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Wrench className="w-6 h-6 text-[#1D6FE8]" />
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                Complete Engineering Deliverables (Flutter, Firebase, Cloud Functions &amp; ESP32)
              </h2>
              <p className="text-sm text-slate-600">
                Pre-configured with your live Bridge ID ({patientSpace.hardwareBridgeId}) and server URL.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
            {(
              [
                { id: 'pinout', label: 'Pin Connections' },
                { id: 'esp32', label: 'ESP32 Arduino C++' },
                { id: 'flutter', label: 'Flutter / Dart' },
                { id: 'firebase', label: 'Firebase & Functions' },
                { id: 'guide', label: 'Setup & Test Guide' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveCodeTab(tab.id)}
                className={`px-3 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeCodeTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-6">
          {activeCodeTab === 'pinout' && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                    <th className="py-3 pr-4">Hardware Component</th>
                    <th className="py-3 pr-4">Component Pin</th>
                    <th className="py-3 pr-4">ESP32 GPIO</th>
                    <th className="py-3">Engineering Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {HARDWARE_PIN_CONNECTIONS.map((row, i) => (
                    <tr key={i}>
                      <td className="py-3.5 pr-4 font-semibold text-slate-900">{row.component}</td>
                      <td className="py-3.5 pr-4 text-slate-700">{row.pinLabel}</td>
                      <td className="py-3.5 pr-4 font-mono-tabular font-semibold text-[#1D6FE8]">{row.esp32Gpio}</td>
                      <td className="py-3.5 text-slate-600">{row.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeCodeTab === 'esp32' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                  <Code2 className="w-4 h-4 text-[#1D6FE8]" />
                  <span>smart_medicine_box_esp32.ino</span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => void handleCopy('esp32', esp32Code)}
                    className="min-h-[40px] px-3.5 rounded-lg border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === 'esp32' ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                    {copiedId === 'esp32' ? 'Copied' : 'Copy Sketch'}
                  </button>
                  <button
                    onClick={() => handleDownload('smart_medicine_box_esp32.ino', esp32Code)}
                    className="min-h-[40px] px-3.5 rounded-lg bg-[#1D6FE8] text-white text-sm font-semibold hover:bg-blue-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Download .ino
                  </button>
                </div>
              </div>
              <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono-tabular overflow-x-auto max-h-[460px]">
                {esp32Code}
              </pre>
            </div>
          )}

          {activeCodeTab === 'flutter' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">pubspec.yaml</span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => void handleCopy('pubspec', FLUTTER_PUBSPEC_YAML)}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedId === 'pubspec' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy pubspec.yaml
                    </button>
                    <button
                      onClick={() => handleDownload('pubspec.yaml', FLUTTER_PUBSPEC_YAML)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#1D6FE8] text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download pubspec.yaml
                    </button>
                  </div>
                </div>
                <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono-tabular overflow-x-auto">
                  {FLUTTER_PUBSPEC_YAML}
                </pre>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    android/app/src/main/AndroidManifest.xml (Exact Alarms, Heads-Up Full-Screen Intent &amp; Audio Permissions)
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => void handleCopy('manifest', ANDROID_MANIFEST_XML)}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedId === 'manifest' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy AndroidManifest.xml
                    </button>
                    <button
                      onClick={() => handleDownload('AndroidManifest.xml', ANDROID_MANIFEST_XML)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#1D6FE8] text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download AndroidManifest.xml
                    </button>
                  </div>
                </div>
                <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono-tabular overflow-x-auto max-h-[340px]">
                  {ANDROID_MANIFEST_XML}
                </pre>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    lib/main.dart (Option A/B Alarm Sounds, WhatsApp-Style Notifications, Repeated Alarms, Delayed Family Alarms &amp; Post-Taken Photos)
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => void handleCopy('flutter', flutterCode)}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedId === 'flutter' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy main.dart
                    </button>
                    <button
                      onClick={() => handleDownload('main.dart', flutterCode)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#1D6FE8] text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download main.dart
                    </button>
                  </div>
                </div>
                <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono-tabular overflow-x-auto max-h-[460px]">
                  {flutterCode}
                </pre>
              </div>
            </div>
          )}

          {activeCodeTab === 'firebase' && (
            <div className="space-y-6">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    functions/src/index.ts (Timezone-Aware Scheduler, Family Delayed Alarm FCM, Instant Stop-on-Taken &amp; 1-Hour Photo Cleanup)
                  </span>
                  <div className="flex gap-2">
                    <button
                      onClick={() => void handleCopy('functions', CLOUD_FUNCTIONS_TS)}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedId === 'functions' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy index.ts
                    </button>
                    <button
                      onClick={() => handleDownload('index.ts', CLOUD_FUNCTIONS_TS)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#1D6FE8] text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download index.ts
                    </button>
                  </div>
                </div>
                <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono-tabular overflow-x-auto max-h-[380px]">
                  {CLOUD_FUNCTIONS_TS}
                </pre>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    storage.rules (Private 1-Hour Photo Access Control)
                  </span>
                  <button
                    onClick={() => void handleCopy('storageRules', FIREBASE_STORAGE_RULES)}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === 'storageRules' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy storage.rules
                  </button>
                </div>
                <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono-tabular overflow-x-auto">
                  {FIREBASE_STORAGE_RULES}
                </pre>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    firestore.rules (users, patientCaregivers, medicines, medicineHistory, photoShares, notifications)
                  </span>
                  <button
                    onClick={() => void handleCopy('fsRules', FIRESTORE_PRODUCTION_RULES)}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedId === 'fsRules' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy firestore.rules
                  </button>
                </div>
                <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono-tabular overflow-x-auto max-h-[380px]">
                  {FIRESTORE_PRODUCTION_RULES}
                </pre>
              </div>
            </div>
          )}

          {activeCodeTab === 'guide' && (
            <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
              <div>
                <h3 className="text-base font-bold text-slate-900 mb-1">1. Wire the Hardware Enclosure</h3>
                <p>
                  Connect DS3231 SDA/SCL to GPIO 21/22 (3.3V power + CR2032 coin battery), connect three LEDs with 220Ω resistors to GPIO 25, 26, and 27, connect the active buzzer to GPIO 32, and wire the common push button between GPIO 33 and GND.
                </p>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 mb-1">2. Flash ESP32 Firmware</h3>
                <p>
                  In Arduino IDE, install <strong>ArduinoJson</strong> and <strong>Adafruit RTClib</strong>. Download <code>smart_medicine_box_esp32.ino</code> from the tab above, fill in your <code>WIFI_SSID</code> and <code>WIFI_PASS</code> (your Bridge ID and Bridge Key are already embedded), and upload to your ESP32 DevKit V1.
                </p>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 mb-1">3. Deploy Firebase Rules &amp; Cloud Functions</h3>
                <p>
                  Copy <code>functions/src/index.ts</code>, <code>firestore.rules</code>, and <code>storage.rules</code> from the <strong>Firebase &amp; Functions</strong> tab into your Firebase CLI project and run <code>firebase deploy --only functions,firestore:rules,storage</code>. This enables background timezone-aware repeated patient alarms, immediate Firestore-triggered delayed family FCM alarms (<code>onBoxStatusDelayed</code>), deduplicated interval repeats, instant stop-on-confirmation, and strict 1-hour photo cleanup.
                </p>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 mb-1">4. Flutter Android APK Setup (Alarms &amp; WhatsApp-Style Notifications)</h3>
                <p>
                  Create a Flutter project (<code>flutter create smart_medicine_reminder</code>), add <code>google-services.json</code>, and copy <code>pubspec.yaml</code>, <code>AndroidManifest.xml</code>, and <code>lib/main.dart</code> from the <strong>Flutter / Dart</strong> tab. Place the 5 patient playlist audio files plus the 3 family alarm audio files (<code>family_delayed_alarm.wav</code>, <code>family_clinical_alert.wav</code>, <code>family_emergency_bell.wav</code>) in <code>assets/audio/</code> AND copy all 8 WAVs into <code>android/app/src/main/res/raw/</code> so background Android notification channels play the exact chosen ringtone even when the app is closed. Grant <code>POST_NOTIFICATIONS</code>, <code>SCHEDULE_EXACT_ALARM</code>, and battery-optimization exemption on first launch.
                </p>
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 mb-1">5. Synchronize &amp; Test End-to-End</h3>
                <p>
                  Configure patient ringtones in <strong>Alarm &amp; Settings</strong> (leaving patient custom ringtone settings untouched) and configure each caregiver&apos;s dedicated <strong>Family-Alert Notification Channel</strong> (ringtone, volume, vibration, and repeat interval). At the scheduled time, the heads-up notification (with <strong>TAKEN</strong> and <strong>REMIND ME</strong> actions) and ESP32 LED + buzzer activate and repeat every 5 minutes until confirmed. If unconfirmed past the scheduled time, the box becomes <code>DELAYED</code> and immediately sends a deduplicated high-priority screen notification, audible family alarm ringtone, and vibration to all approved family caregivers until the patient confirms <code>TAKEN</code> via the app or GPIO 33 button.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
