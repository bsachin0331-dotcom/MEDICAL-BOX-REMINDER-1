export interface PinConnection {
  component: string;
  pinLabel: string;
  esp32Gpio: string;
  notes: string;
}

export const HARDWARE_PIN_CONNECTIONS: PinConnection[] = [
  {
    component: 'DS3231 RTC Module',
    pinLabel: 'VCC / GND',
    esp32Gpio: '3.3V / GND',
    notes: 'Backup coin-cell (CR2032) maintains time when power or Wi-Fi is lost.',
  },
  {
    component: 'DS3231 RTC Module',
    pinLabel: 'SDA / SCL (I2C)',
    esp32Gpio: 'GPIO 21 (SDA) / GPIO 22 (SCL)',
    notes: 'Standard ESP32 hardware I2C bus using RTClib.',
  },
  {
    component: 'Box 1 LED (Morning)',
    pinLabel: 'Anode (+) via 220Ω',
    esp32Gpio: 'GPIO 25',
    notes: 'Illuminates Box 1 Morning compartment during scheduled alarm.',
  },
  {
    component: 'Box 2 LED (Afternoon)',
    pinLabel: 'Anode (+) via 220Ω',
    esp32Gpio: 'GPIO 26',
    notes: 'Illuminates Box 2 Afternoon compartment during scheduled alarm.',
  },
  {
    component: 'Box 3 LED (Evening)',
    pinLabel: 'Anode (+) via 220Ω',
    esp32Gpio: 'GPIO 27',
    notes: 'Illuminates Box 3 Evening compartment during scheduled alarm.',
  },
  {
    component: 'Active Piezo Buzzer',
    pinLabel: 'Signal (+) / GND (-)',
    esp32Gpio: 'GPIO 32',
    notes: 'Sounds audible reminder tone while any medicine box alarm is active.',
  },
  {
    component: 'Common Push Button',
    pinLabel: 'One leg to GPIO, other to GND',
    esp32Gpio: 'GPIO 33 (INPUT_PULLUP)',
    notes: 'Active-LOW with 50ms software debounce; confirms taken dose & silences alarm.',
  },
];

export function buildEsp32Sketch(bridgeId: string, bridgeKey: string, serverOrigin: string): string {
  return `/*
 * Smart 3-Box Medicine Reminder System - ESP32 + DS3231 Firmware
 * Hardware: ESP32 DevKit V1, DS3231 RTC, 3x LEDs, Active Buzzer, 1x Push Button
 * Features: 5-minute repeated alarm until confirmed via GPIO 33 button or App/Cloud sync
 * Libraries: WiFi.h, HTTPClient.h, ArduinoJson (v7+), Wire.h, RTClib (Adafruit)
 */

#include <WiFi.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include "RTClib.h"

// ---- Wi-Fi & Cloud Bridge Configuration ----
const char* WIFI_SSID   = "YOUR_HOME_WIFI_SSID";
const char* WIFI_PASS   = "YOUR_HOME_WIFI_PASSWORD";
const char* SERVER_BASE = "${serverOrigin}";
const char* BRIDGE_ID   = "${bridgeId}";
const char* BRIDGE_KEY  = "${bridgeKey}";

// ---- Hardware Pin Definitions ----
const int LED_BOX_1   = 25; // Morning
const int LED_BOX_2   = 26; // Afternoon
const int LED_BOX_3   = 27; // Evening
const int BUZZER_PIN  = 32; // Active Buzzer
const int BUTTON_PIN  = 33; // Common Confirmation Push Button (to GND)

const unsigned long REPEAT_INTERVAL_MS = 300000UL; // Repeat alarm every 5 minutes until confirmed

RTC_DS3231 rtc;

struct MedBox {
  int boxNumber;
  int hour;
  int minute;
  bool enabled;
  bool takenToday;
  int scheduleVersion;
  unsigned long lastRepeatMs;
};

MedBox boxes[3] = {
  {1, 8,  0, true, false, 1, 0},
  {2, 13, 0, true, false, 1, 0},
  {3, 20, 0, true, false, 1, 0}
};

int activeAlarmBox = 0; // 0 = none, 1..3 = active box
int lastButtonState = HIGH;
unsigned long lastDebounceMs = 0;
unsigned long lastSyncMs = 0;
unsigned long lastHeartbeatMs = 0;
int lastCheckedDay = -1;

void setBoxLeds(int boxNum) {
  digitalWrite(LED_BOX_1, boxNum == 1 ? HIGH : LOW);
  digitalWrite(LED_BOX_2, boxNum == 2 ? HIGH : LOW);
  digitalWrite(LED_BOX_3, boxNum == 3 ? HIGH : LOW);
}

void triggerAlarm(int boxNum) {
  activeAlarmBox = boxNum;
  boxes[boxNum - 1].lastRepeatMs = millis();
  setBoxLeds(boxNum);
  digitalWrite(BUZZER_PIN, HIGH);
  Serial.printf("[ALARM] Box %d LED & buzzer activated (5-min repeat active until confirmed)!\\n", boxNum);
}

void clearAlarm() {
  activeAlarmBox = 0;
  setBoxLeds(0);
  digitalWrite(BUZZER_PIN, LOW);
}

void syncWithServer() {
  if (WiFi.status() != WL_CONNECTED) return;

  HTTPClient http;
  String url = String(SERVER_BASE) + "/api/esp32/schedule?bridgeId=" + BRIDGE_ID + "&key=" + BRIDGE_KEY;
  http.begin(url);
  int code = http.GET();

  if (code == 200) {
    JsonDocument doc;
    if (deserializeJson(doc, http.getString()) == DeserializationError::Ok) {
      long epoch = doc["epochSeconds"] | 0L;
      if (epoch > 1700000000L) {
        DateTime serverDt((uint32_t)epoch);
        DateTime rtcDt = rtc.now();
        if (abs((long)serverDt.unixtime() - (long)rtcDt.unixtime()) > 5) {
          rtc.adjust(serverDt);
          Serial.println("[RTC] DS3231 synchronized to server time.");
        }
      }

      const char* cmd = doc["command"] | "none";
      if (strcmp(cmd, "self_test") == 0) {
        digitalWrite(LED_BOX_1, HIGH);
        digitalWrite(LED_BOX_2, HIGH);
        digitalWrite(LED_BOX_3, HIGH);
        digitalWrite(BUZZER_PIN, HIGH);
        delay(600);
        clearAlarm();
      }

      int serverActiveBox = doc["activeAlarmBox"] | 0;

      JsonArray arr = doc["boxes"].as<JsonArray>();
      for (int i = 0; i < 3 && i < (int)arr.size(); i++) {
        String timeStr = arr[i]["scheduledTime"] | "08:00";
        int incomingVer = arr[i]["scheduleVersion"] | 1;
        bool incomingEnabled = arr[i]["enabled"] | false;
        String status = arr[i]["lastStatus"] | "pending";
        bool isTaken = (status == "taken");

        // Clear active alarm immediately if dose is confirmed Taken, disabled, or edited
        if (boxes[i].scheduleVersion != incomingVer || !incomingEnabled || isTaken || status == "pending") {
          if (activeAlarmBox == boxes[i].boxNumber) {
            clearAlarm();
          }
          if (boxes[i].scheduleVersion != incomingVer || isTaken) {
            boxes[i].lastRepeatMs = 0;
          }
        }

        boxes[i].hour = timeStr.substring(0, 2).toInt();
        boxes[i].minute = timeStr.substring(3, 5).toInt();
        boxes[i].enabled = incomingEnabled;
        boxes[i].scheduleVersion = incomingVer;
        boxes[i].takenToday = isTaken;
      }

      if (serverActiveBox >= 1 && serverActiveBox <= 3 && !boxes[serverActiveBox - 1].takenToday && boxes[serverActiveBox - 1].enabled) {
        if (activeAlarmBox != serverActiveBox) {
          triggerAlarm(serverActiveBox);
        }
      } else if (serverActiveBox == 0 && activeAlarmBox > 0 && boxes[activeAlarmBox - 1].takenToday) {
        clearAlarm();
      }
    }
  }
  http.end();
}

void sendHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;
  DateTime now = rtc.now();
  char isoBuf[25];
  snprintf(isoBuf, sizeof(isoBuf), "%04d-%02d-%02dT%02d:%02d:%02dZ",
           now.year(), now.month(), now.day(), now.hour(), now.minute(), now.second());

  JsonDocument doc;
  doc["bridgeId"] = BRIDGE_ID;
  doc["key"] = BRIDGE_KEY;
  doc["wifiConnected"] = true;
  doc["wifiSsid"] = WiFi.SSID();
  doc["wifiRssi"] = WiFi.RSSI();
  doc["rtcSynced"] = !rtc.lostPower();
  doc["rtcTimeIso"] = isoBuf;
  doc["buzzerActive"] = (activeAlarmBox > 0);
  doc["led1"] = (digitalRead(LED_BOX_1) == HIGH);
  doc["led2"] = (digitalRead(LED_BOX_2) == HIGH);
  doc["led3"] = (digitalRead(LED_BOX_3) == HIGH);
  doc["firmwareVersion"] = "ESP32-MEDBOX-2.0.0";

  String payload;
  serializeJson(doc, payload);

  HTTPClient http;
  http.begin(String(SERVER_BASE) + "/api/esp32/heartbeat");
  http.addHeader("Content-Type", "application/json");
  http.POST(payload);
  http.end();
}

void sendConfirmation(int boxNum) {
  if (WiFi.status() != WL_CONNECTED) return;
  JsonDocument doc;
  doc["bridgeId"] = BRIDGE_ID;
  doc["key"] = BRIDGE_KEY;
  doc["boxNumber"] = boxNum;

  String payload;
  serializeJson(doc, payload);

  HTTPClient http;
  http.begin(String(SERVER_BASE) + "/api/esp32/confirm");
  http.addHeader("Content-Type", "application/json");
  int code = http.POST(payload);
  Serial.printf("[CONFIRM] Sent Box %d confirmation -> HTTP %d\\n", boxNum, code);
  http.end();
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_BOX_1, OUTPUT);
  pinMode(LED_BOX_2, OUTPUT);
  pinMode(LED_BOX_3, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  clearAlarm();

  Wire.begin(21, 22);
  if (!rtc.begin()) {
    Serial.println("[ERROR] DS3231 RTC not found!");
  } else if (rtc.lostPower()) {
    rtc.adjust(DateTime(F(__DATE__), F(__TIME__)));
  }

  WiFi.begin(WIFI_SSID, WIFI_PASS);
  unsigned long startAttempt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startAttempt < 12000) {
    delay(400);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.println("\\n[WIFI] Connected. Syncing schedules...");
    syncWithServer();
    sendHeartbeat();
  } else {
    Serial.println("\\n[WIFI] Offline - running autonomously via DS3231 RTC backup.");
  }
}

void loop() {
  DateTime now = rtc.now();
  int nowMinutes = now.hour() * 60 + now.minute();

  // Reset daily taken flags and repeat timers at midnight
  if (lastCheckedDay != now.day()) {
    lastCheckedDay = now.day();
    for (int i = 0; i < 3; i++) {
      boxes[i].takenToday = false;
      boxes[i].lastRepeatMs = 0;
    }
  }

  // Trigger at scheduled time & repeat every 5 minutes via DS3231 RTC until confirmed
  for (int i = 0; i < 3; i++) {
    if (!boxes[i].enabled || boxes[i].takenToday) continue;
    int schedMinutes = boxes[i].hour * 60 + boxes[i].minute;
    bool atScheduledMinute = (now.hour() == boxes[i].hour && now.minute() == boxes[i].minute && now.second() < 3 && boxes[i].lastRepeatMs == 0);
    bool repeatDue = (nowMinutes > schedMinutes && boxes[i].lastRepeatMs > 0 && (millis() - boxes[i].lastRepeatMs) >= REPEAT_INTERVAL_MS);

    if (atScheduledMinute || repeatDue) {
      triggerAlarm(boxes[i].boxNumber);
      break;
    }
  }

  // Debounced Common Confirmation Push Button (Active LOW)
  int reading = digitalRead(BUTTON_PIN);
  if (reading == LOW && lastButtonState == HIGH && (millis() - lastDebounceMs) > 250) {
    lastDebounceMs = millis();
    if (activeAlarmBox > 0) {
      int confirmedBox = activeAlarmBox;
      boxes[confirmedBox - 1].takenToday = true;
      boxes[confirmedBox - 1].lastRepeatMs = 0;
      clearAlarm();
      sendConfirmation(confirmedBox);
      sendHeartbeat();
    }
  }
  lastButtonState = reading;

  // Periodic Wi-Fi sync (every 15s) & heartbeat (every 20s)
  if (millis() - lastSyncMs > 15000) {
    lastSyncMs = millis();
    syncWithServer();
  }
  if (millis() - lastHeartbeatMs > 20000) {
    lastHeartbeatMs = millis();
    sendHeartbeat();
  }
  delay(20);
}
`;
}

export const FLUTTER_PUBSPEC_YAML = `name: smart_medicine_reminder
description: Smart 3-Box Medicine Reminder System for Elderly People
publish_to: 'none'
version: 4.0.0+1

environment:
  sdk: '>=3.3.0 <4.0.0'

dependencies:
  flutter:
    sdk: flutter
  firebase_core: ^3.6.0
  firebase_auth: ^5.3.1
  cloud_firestore: ^5.4.4
  firebase_storage: ^12.3.2
  firebase_messaging: ^15.1.3
  flutter_local_notifications: ^17.2.3
  file_picker: ^8.1.2
  audioplayers: ^6.1.0
  shared_preferences: ^2.3.2
  permission_handler: ^11.3.1
  connectivity_plus: ^6.0.5
  camera: ^0.11.0+2
  path_provider: ^2.1.4
  timezone: ^0.9.4
  http: ^1.2.2
  intl: ^0.19.0

flutter:
  uses-material-design: true
  assets:
    - assets/audio/
`;

export const ANDROID_MANIFEST_XML = `<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.INTERNET" />
  <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
  <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />
  <uses-permission android:name="android.permission.USE_EXACT_ALARM" />
  <uses-permission android:name="android.permission.USE_FULL_SCREEN_INTENT" />
  <uses-permission android:name="android.permission.WAKE_LOCK" />
  <uses-permission android:name="android.permission.VIBRATE" />
  <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
  <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />
  <uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />
  <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
  <uses-permission android:name="android.permission.CAMERA" />

  <application
    android:label="Smart Medicine Reminder"
    android:name="\${applicationName}"
    android:icon="@mipmap/ic_launcher">

    <activity
      android:name=".MainActivity"
      android:exported="true"
      android:launchMode="singleTop"
      android:showWhenLocked="true"
      android:turnScreenOn="true"
      android:theme="@style/LaunchTheme"
      android:configChanges="orientation|keyboardHidden|keyboard|screenSize|locale|layoutDirection|fontScale|screenLayout|density|uiMode"
      android:hardwareAccelerated="true"
      android:windowSoftInputMode="adjustResize">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
    </activity>

    <!-- Default high-priority FCM channel -->
    <meta-data
      android:name="com.google.firebase.messaging.default_notification_channel_id"
      android:value="med_alarm_patient_channel" />

    <!-- Exact alarm & notification action receivers for flutter_local_notifications -->
    <receiver
      android:exported="false"
      android:name="com.dexterous.flutterlocalnotifications.ScheduledNotificationReceiver" />
    <receiver
      android:exported="false"
      android:name="com.dexterous.flutterlocalnotifications.ScheduledNotificationBootReceiver">
      <intent-filter>
        <action android:name="android.intent.action.BOOT_COMPLETED" />
        <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
      </intent-filter>
    </receiver>
    <receiver
      android:exported="false"
      android:name="com.dexterous.flutterlocalnotifications.ActionBroadcastReceiver" />
  </application>
</manifest>`;

export function buildFlutterMainDart(serverOrigin: string): string {
  return `// Complete Flutter + Android Implementation:
// 1. Customizable Alarms: Option A (device MP3/WAV via FilePicker) + Option B (built-in playlist + per-box sounds + volume)
// 2. WhatsApp-style high-priority screen notifications with TAKEN and REMIND ME action buttons
// 3. Repeated 5-minute alarms until TAKEN (stops immediately upon App or ESP32 confirmation)
// 4. Family Member Delayed Alarm & Notification (audible alarm + high-priority screen alert triggered by Firebase Cloud Functions)
// 5. Timezone-aware, deduplicated, offline-resilient sync, and post-TAKEN 1-hour optional photo sharing
// 6. Zero chatbots, zero AI tools, zero patient-family chat/messaging.

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:audioplayers/audioplayers.dart';
import 'package:camera/camera.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:file_picker/file_picker.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:firebase_storage/firebase_storage.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:timezone/data/latest.dart' as tz;
import 'package:timezone/timezone.dart' as tz;

final FlutterLocalNotificationsPlugin notificationsPlugin = FlutterLocalNotificationsPlugin();
const String kApiBaseUrl = '${serverOrigin}';
const int kDefaultRepeatMinutes = 5;
const int kRepeatHorizonCount = 12;

class PlaylistRingtoneMeta {
  final String id;
  final String label;
  final String category; // Soft | Normal | Loud | Traditional
  final String asset;
  final String rawResource;
  const PlaylistRingtoneMeta({
    required this.id,
    required this.label,
    required this.category,
    required this.asset,
    required this.rawResource,
  });
}

const Map<String, PlaylistRingtoneMeta> kPlaylistRingtones = {
  'soft_harp': PlaylistRingtoneMeta(
    id: 'soft_harp',
    label: 'Soft Harp Calm',
    category: 'Soft',
    asset: 'audio/soft_harp.wav',
    rawResource: 'soft_harp',
  ),
  'chime': PlaylistRingtoneMeta(
    id: 'chime',
    label: 'Gentle Morning Chime',
    category: 'Soft',
    asset: 'audio/chime.wav',
    rawResource: 'chime',
  ),
  'melody': PlaylistRingtoneMeta(
    id: 'melody',
    label: 'Warm Piano Melody',
    category: 'Normal',
    asset: 'audio/melody.wav',
    rawResource: 'melody',
  ),
  'bell': PlaylistRingtoneMeta(
    id: 'bell',
    label: 'Classic Temple Bell',
    category: 'Traditional',
    asset: 'audio/bell.wav',
    rawResource: 'bell',
  ),
  'pulse': PlaylistRingtoneMeta(
    id: 'pulse',
    label: 'Urgent Digital Pulse',
    category: 'Loud',
    asset: 'audio/pulse.wav',
    rawResource: 'pulse',
  ),
};

class FamilyAlertRingtoneMeta {
  final String id;
  final String label;
  final String asset;
  final String rawResource;
  const FamilyAlertRingtoneMeta({
    required this.id,
    required this.label,
    required this.asset,
    required this.rawResource,
  });
}

// Strictly separate from patient medicine ringtones (dedicated family-alert channel)
const Map<String, FamilyAlertRingtoneMeta> kFamilyAlertRingtones = {
  'urgent_siren': FamilyAlertRingtoneMeta(
    id: 'urgent_siren',
    label: 'Urgent Family Siren',
    asset: 'audio/family_delayed_alarm.wav',
    rawResource: 'family_delayed_alarm',
  ),
  'clinical_alert': FamilyAlertRingtoneMeta(
    id: 'clinical_alert',
    label: 'Hospital Caregiver Alert',
    asset: 'audio/family_clinical_alert.wav',
    rawResource: 'family_clinical_alert',
  ),
  'emergency_bell': FamilyAlertRingtoneMeta(
    id: 'emergency_bell',
    label: 'Loud Emergency Bell',
    asset: 'audio/family_emergency_bell.wav',
    rawResource: 'family_emergency_bell',
  ),
};

class ResolvedRingtone {
  final String channelId;
  final String channelName;
  final String? customFilePath;
  final String? fallbackRawResource;
  final String playlistToneId;
  final String? missingCustomFileName;

  const ResolvedRingtone({
    required this.channelId,
    required this.channelName,
    required this.customFilePath,
    required this.fallbackRawResource,
    required this.playlistToneId,
    this.missingCustomFileName,
  });
}

class AlarmAudioService {
  static final AudioPlayer _player = AudioPlayer();
  static final ValueNotifier<String?> missingRingtoneNotifier = ValueNotifier<String?>(null);

  static Future<ResolvedRingtone> resolveForBox(int boxNumber) async {
    final prefs = await SharedPreferences.getInstance();
    final usePerBox = prefs.getBool('use_per_box_sounds') ?? false;
    final mode = prefs.getString('alarm_mode') ?? 'playlist';

    final fallbackToneId = usePerBox
        ? (prefs.getString('tone_box_\$boxNumber') ?? prefs.getString('alarm_tone') ?? 'chime')
        : (prefs.getString('alarm_tone') ?? 'chime');
    final meta = kPlaylistRingtones[fallbackToneId] ?? kPlaylistRingtones['chime']!;

    String? configuredCustomPath;
    String? configuredCustomName;
    if (usePerBox) {
      configuredCustomPath = prefs.getString('custom_path_box_\$boxNumber');
      configuredCustomName = prefs.getString('custom_name_box_\$boxNumber');
    } else if (mode == 'custom') {
      configuredCustomPath = prefs.getString('custom_path_default');
      configuredCustomName = prefs.getString('custom_name_default');
    }

    if (configuredCustomPath != null && configuredCustomPath.isNotEmpty) {
      final f = File(configuredCustomPath);
      if (f.existsSync()) {
        return ResolvedRingtone(
          channelId: 'med_alarm_custom_box_\$boxNumber',
          channelName: 'Medicine Box \$boxNumber Custom Alarm',
          customFilePath: configuredCustomPath,
          fallbackRawResource: meta.rawResource,
          playlistToneId: meta.id,
        );
      } else {
        final missingLabel = configuredCustomName ?? 'Saved music file';
        missingRingtoneNotifier.value = missingLabel;
        return ResolvedRingtone(
          channelId: 'med_alarm_\${meta.id}',
          channelName: 'Medicine Alarm · \${meta.label}',
          customFilePath: null,
          fallbackRawResource: meta.rawResource,
          playlistToneId: meta.id,
          missingCustomFileName: missingLabel,
        );
      }
    }

    return ResolvedRingtone(
      channelId: 'med_alarm_\${meta.id}',
      channelName: 'Medicine Alarm · \${meta.label}',
      customFilePath: null,
      fallbackRawResource: meta.rawResource,
      playlistToneId: meta.id,
    );
  }

  static Future<void> playPatientAlarmForBox(int boxNumber) async {
    final prefs = await SharedPreferences.getInstance();
    final volume = ((prefs.getInt('alarm_volume') ?? 85) / 100.0).clamp(0.1, 1.0);
    final resolved = await resolveForBox(boxNumber);

    await _player.stop();
    await _player.setReleaseMode(ReleaseMode.loop);
    await _player.setVolume(volume);

    if (resolved.customFilePath != null) {
      try {
        await _player.play(DeviceFileSource(resolved.customFilePath!));
        return;
      } catch (_) {
        missingRingtoneNotifier.value = resolved.missingCustomFileName ?? 'Saved music file';
      }
    }

    final asset = (kPlaylistRingtones[resolved.playlistToneId] ?? kPlaylistRingtones['chime']!).asset;
    await _player.play(AssetSource(asset));
  }

  // Strictly separate audible urgent alarm for approved family caregivers when a dose is DELAYED
  static Future<void> playFamilyDelayedAlarm({
    String? overrideTone,
    int? overrideVolume,
    bool? overrideVibrate,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    final toneId = overrideTone ?? prefs.getString('family_alert_tone') ?? 'urgent_siren';
    final volPct = overrideVolume ?? prefs.getInt('family_alert_volume') ?? 95;
    final vibrate = overrideVibrate ?? prefs.getBool('family_alert_vibration') ?? true;
    final volume = (volPct / 100.0).clamp(0.2, 1.0);
    final meta = kFamilyAlertRingtones[toneId] ?? kFamilyAlertRingtones['urgent_siren']!;

    await _player.stop();
    await _player.setReleaseMode(ReleaseMode.loop);
    await _player.setVolume(volume);
    await _player.play(AssetSource(meta.asset));
    if (vibrate) {
      await HapticFeedback.vibrate();
    }
  }

  static Future<void> previewFamilyTone(String toneId, double volume, bool vibrate) async {
    final meta = kFamilyAlertRingtones[toneId] ?? kFamilyAlertRingtones['urgent_siren']!;
    await _player.stop();
    await _player.setReleaseMode(ReleaseMode.release);
    await _player.setVolume(volume.clamp(0.2, 1.0));
    await _player.play(AssetSource(meta.asset));
    if (vibrate) {
      await HapticFeedback.vibrate();
    }
  }

  static Future<bool> previewFile(String path, double volume) async {
    final f = File(path);
    if (!f.existsSync()) {
      return false;
    }
    await _player.stop();
    await _player.setReleaseMode(ReleaseMode.release);
    await _player.setVolume(volume.clamp(0.1, 1.0));
    await _player.play(DeviceFileSource(path));
    return true;
  }

  static Future<void> previewPlaylistTone(String toneId, double volume) async {
    await _player.stop();
    await _player.setReleaseMode(ReleaseMode.release);
    await _player.setVolume(volume.clamp(0.1, 1.0));
    final asset = (kPlaylistRingtones[toneId] ?? kPlaylistRingtones['chime']!).asset;
    await _player.play(AssetSource(asset));
  }

  static Future<void> stop() async {
    await _player.stop();
  }
}

@pragma('vm:entry-point')
void onNotificationActionBackground(NotificationResponse response) async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp();
  await _handleNotificationAction(response);
}

Future<void> _handleNotificationAction(NotificationResponse response) async {
  final payloadStr = response.payload;
  if (payloadStr == null || payloadStr.isEmpty) return;
  final payload = jsonDecode(payloadStr) as Map<String, dynamic>;
  final patientUid = payload['patientUid'] as String? ?? '';
  final medDocId = payload['medicineDocId'] as String? ?? '';
  final boxNumber = payload['boxNumber'] as int? ?? 1;
  final medicineName = payload['medicineName'] as String? ?? 'Medicine';

  if (response.actionId == 'taken_action') {
    await AlarmAudioService.stop();
    await MedicineAlarmService.confirmMedicineTaken(
      patientUid: patientUid,
      medicineDocId: medDocId,
      boxNumber: boxNumber,
      medicineName: medicineName,
      confirmedBy: 'app',
    );
  } else if (response.actionId == 'remind_me_action') {
    await AlarmAudioService.stop();
    final prefs = await SharedPreferences.getInstance();
    final remindMins = prefs.getInt('remind_me_minutes') ?? 5;
    await MedicineAlarmService.postponeAlarm(
      patientUid: patientUid,
      medicineDocId: medDocId,
      boxNumber: boxNumber,
      medicineName: medicineName,
      delayMinutes: remindMins,
    );
  }
}

@pragma('vm:entry-point')
Future<void> _firebaseBackgroundMessageHandler(RemoteMessage message) async {
  await Firebase.initializeApp();
  final data = message.data;
  final type = data['type'] as String? ?? '';

  if (type == 'cancel_delayed_alarm') {
    final boxNum = int.tryParse(data['boxNumber']?.toString() ?? '1') ?? 1;
    await AlarmAudioService.stop();
    await notificationsPlugin.cancel(9000 + boxNum);
    await notificationsPlugin.cancel(boxNum);
    return;
  }

  if (type == 'family_delayed_alarm') {
    final patientUid = data['patientUid'] as String? ?? '';
    final boxNum = int.tryParse(data['boxNumber']?.toString() ?? '1') ?? 1;
    final doseId = data['doseId'] as String? ?? '';
    final intervalSlot = data['intervalSlot']?.toString() ?? '0';
    final patientName = data['patientName'] as String? ?? 'Patient';
    final boxLabel = data['boxName'] as String? ?? 'Medicine Box \$boxNum';
    final schedTime = data['scheduledTime'] as String? ?? '';
    final tone = data['familyAlertTone'] as String?;
    final vibStr = data['vibrationEnabled']?.toString();
    final shouldRing = await MedicineAlarmService.showFamilyDelayedScreenNotification(
      patientUid: patientUid,
      boxNumber: boxNum,
      doseId: doseId,
      intervalSlot: intervalSlot,
      patientName: patientName,
      boxName: boxLabel,
      scheduledTime: schedTime,
      familyAlertTone: tone,
      vibrationEnabledOverride: vibStr == null ? null : vibStr == 'true',
    );
    if (shouldRing) {
      await AlarmAudioService.playFamilyDelayedAlarm(overrideTone: tone);
    }
  } else if (type == 'medicine_alarm') {
    final boxNum = int.tryParse(data['boxNumber']?.toString() ?? '1') ?? 1;
    await MedicineAlarmService.showPatientWhatsAppNotification(
      patientUid: data['patientUid'] as String? ?? '',
      medicineDocId: data['medicineDocId'] as String? ?? '',
      boxNumber: boxNum,
      periodLabel: data['periodLabel'] as String? ?? 'Scheduled',
      medicineName: data['medicineName'] as String? ?? 'Medicine',
      scheduledTime: data['scheduledTime'] as String? ?? '',
    );
    await AlarmAudioService.playPatientAlarmForBox(boxNum);
  }
}

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Firebase.initializeApp();
  FirebaseFirestore.instance.settings = const Settings(persistenceEnabled: true);
  tz.initializeTimeZones();
  FirebaseMessaging.onBackgroundMessage(_firebaseBackgroundMessageHandler);

  const androidSettings = AndroidInitializationSettings('@mipmap/ic_launcher');
  await notificationsPlugin.initialize(
    const InitializationSettings(android: androidSettings),
    onDidReceiveNotificationResponse: _handleNotificationAction,
    onDidReceiveBackgroundNotificationResponse: onNotificationActionBackground,
  );

  await MedicineAlarmService.createAndroidChannels();
  await MedicineAlarmService.requestAllRequiredPermissions();
  await MedicineAlarmService.registerFcmTokenAndTimezone();
  await OfflineConfirmationQueue.flush();

  FirebaseMessaging.onMessage.listen((msg) async {
    await _firebaseBackgroundMessageHandler(msg);
  });

  Connectivity().onConnectivityChanged.listen((_) async {
    await OfflineConfirmationQueue.flush();
  });

  runApp(const SmartMedicineReminderApp());
}

class SmartMedicineReminderApp extends StatelessWidget {
  const SmartMedicineReminderApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Smart Medicine Reminder',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF1D6FE8),
          secondary: const Color(0xFF10B981),
          surface: const Color(0xFFF7FAFC),
        ),
        textTheme: const TextTheme(
          headlineMedium: TextStyle(fontSize: 26, fontWeight: FontWeight.bold),
          titleLarge: TextStyle(fontSize: 21, fontWeight: FontWeight.w600),
          bodyLarge: TextStyle(fontSize: 18),
        ),
      ),
      home: const RoleRouterScreen(),
    );
  }
}

class RoleRouterScreen extends StatelessWidget {
  const RoleRouterScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      return const Scaffold(
        body: Center(child: Text('Sign in to access Smart Medicine Reminder.')),
      );
    }

    return StreamBuilder<DocumentSnapshot>(
      stream: FirebaseFirestore.instance.collection('users').doc(user.uid).snapshots(),
      builder: (context, snap) {
        if (!snap.hasData) return const Scaffold(body: Center(child: CircularProgressIndicator()));
        final data = snap.data!.data() as Map<String, dynamic>? ?? {};
        final role = data['role'] as String? ?? 'patient';
        final patientUid = data['activePatientId'] as String? ?? user.uid;

        if (role == 'caregiver') {
          return CaregiverDashboardScreen(patientUid: patientUid, caregiverUid: user.uid);
        }
        return PatientDashboardScreen(patientUid: patientUid);
      },
    );
  }
}

// =============================================================================
// OFFLINE CONFIRMATION QUEUE (SYNCS WHEN CONNECTIVITY RETURNS)
// =============================================================================
class OfflineConfirmationQueue {
  static const _key = 'offline_confirm_queue_v1';

  static Future<void> enqueue(Map<String, dynamic> item) async {
    final prefs = await SharedPreferences.getInstance();
    final existing = prefs.getStringList(_key) ?? <String>[];
    existing.add(jsonEncode(item));
    await prefs.setStringList(_key, existing);
  }

  static Future<void> flush() async {
    final prefs = await SharedPreferences.getInstance();
    final rawList = prefs.getStringList(_key) ?? <String>[];
    if (rawList.isEmpty) return;

    final remaining = <String>[];
    for (final raw in rawList) {
      try {
        final item = jsonDecode(raw) as Map<String, dynamic>;
        await FirebaseFirestore.instance
            .collection('patients')
            .doc(item['patientUid'] as String)
            .collection('boxes')
            .doc('box_\${item["boxNumber"]}')
            .update({
          'lastStatus': 'taken',
          'lastTakenDate': item['todayKey'],
          'lastStatusDate': item['todayKey'],
          'lastConfirmedAt': item['confirmedAtIso'],
          'lastConfirmedBy': item['confirmedBy'],
          'updatedAt': FieldValue.serverTimestamp(),
        });
      } catch (_) {
        remaining.add(raw);
      }
    }
    await prefs.setStringList(_key, remaining);
  }
}

// =============================================================================
// 1. WHATSAPP-STYLE NOTIFICATIONS, REPEATED ALARMS & DELAYED SERVICE
// =============================================================================
class MedicineAlarmService {
  static Future<void> createAndroidChannels() async {
    final androidImpl = notificationsPlugin
        .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    if (androidImpl == null) return;

    // Dedicated Android notification channel per built-in playlist ringtone so scheduled background alarms ring with the selected tone
    for (final meta in kPlaylistRingtones.values) {
      await androidImpl.createNotificationChannel(
        AndroidNotificationChannel(
          'med_alarm_\${meta.id}',
          'Medicine Alarm · \${meta.label}',
          description: 'Patient medicine reminder alarm using \${meta.label} (\${meta.category})',
          importance: Importance.max,
          playSound: true,
          sound: RawResourceAndroidNotificationSound(meta.rawResource),
          enableVibration: true,
        ),
      );
    }

    await androidImpl.createNotificationChannel(
      const AndroidNotificationChannel(
        'med_alarm_patient_channel',
        'Medicine Reminder Alarms (Fallback)',
        description: 'WhatsApp-style high-priority medicine alarms with TAKEN and REMIND ME actions',
        importance: Importance.max,
        playSound: true,
        enableVibration: true,
      ),
    );

    // Dedicated Family-Alert notification channels (separate ringtone + vibration config per Android 8+ requirement)
    final vibPattern = Int64List.fromList(<int>[0, 600, 300, 600, 300, 800]);
    for (final meta in kFamilyAlertRingtones.values) {
      await androidImpl.createNotificationChannel(
        AndroidNotificationChannel(
          'family_delayed_\${meta.id}_vib',
          'Family Delayed Alarm · \${meta.label}',
          description: 'Urgent audible + vibrating delayed alerts sent to approved family members',
          importance: Importance.max,
          playSound: true,
          sound: RawResourceAndroidNotificationSound(meta.rawResource),
          audioAttributesUsage: AudioAttributesUsage.alarm,
          enableVibration: true,
          vibrationPattern: vibPattern,
        ),
      );
      await androidImpl.createNotificationChannel(
        AndroidNotificationChannel(
          'family_delayed_\${meta.id}_novib',
          'Family Delayed Alarm · \${meta.label} (No Vibration)',
          description: 'Urgent audible delayed alerts sent to approved family members without vibration',
          importance: Importance.max,
          playSound: true,
          sound: RawResourceAndroidNotificationSound(meta.rawResource),
          audioAttributesUsage: AudioAttributesUsage.alarm,
          enableVibration: false,
        ),
      );
    }

    await androidImpl.createNotificationChannel(
      AndroidNotificationChannel(
        'family_delayed_alarm_channel',
        'Family Delayed Medicine Alarms',
        description: 'Audible urgent alarm alerts sent to approved family members when medicine is delayed',
        importance: Importance.max,
        playSound: true,
        sound: const RawResourceAndroidNotificationSound('family_delayed_alarm'),
        audioAttributesUsage: AudioAttributesUsage.alarm,
        enableVibration: true,
        vibrationPattern: vibPattern,
      ),
    );
  }

  static Future<Map<String, bool>> checkFamilyNotificationReadiness() async {
    final notif = await Permission.notification.isGranted;
    final exactAlarm = await Permission.scheduleExactAlarm.isGranted;
    final batteryExempt = await Permission.ignoreBatteryOptimizations.isGranted;
    return {
      'notificationsGranted': notif,
      'exactAlarmGranted': exactAlarm,
      'batteryOptimizationExempt': batteryExempt,
    };
  }

  static Future<void> requestAllRequiredPermissions() async {
    await Permission.notification.request();
    if (await Permission.scheduleExactAlarm.isDenied) {
      await Permission.scheduleExactAlarm.request();
    }
    if (await Permission.ignoreBatteryOptimizations.isDenied) {
      await Permission.ignoreBatteryOptimizations.request();
    }
  }

  static Future<void> registerFcmTokenAndTimezone() async {
    await FirebaseMessaging.instance.requestPermission(alert: true, sound: true, badge: true);
    final token = await FirebaseMessaging.instance.getToken();
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) return;

    final now = DateTime.now();
    await FirebaseFirestore.instance.collection('users').doc(user.uid).set({
      if (token != null) 'fcmToken': token,
      'timezoneName': now.timeZoneName,
      'updatedAt': FieldValue.serverTimestamp(),
    }, SetOptions(merge: true));
  }

  static NotificationDetails _patientWhatsAppDetails({
    required String boxTitle,
    required String message,
    required ResolvedRingtone ringtone,
  }) {
    final AndroidNotificationSound? sound = ringtone.customFilePath != null
        ? UriAndroidNotificationSound(File(ringtone.customFilePath!).uri.toString())
        : (ringtone.fallbackRawResource != null
            ? RawResourceAndroidNotificationSound(ringtone.fallbackRawResource!)
            : null);

    return NotificationDetails(
      android: AndroidNotificationDetails(
        ringtone.channelId,
        ringtone.channelName,
        channelDescription: 'WhatsApp-style high-priority medicine reminder notifications',
        importance: Importance.max,
        priority: Priority.max,
        category: AndroidNotificationCategory.alarm,
        visibility: NotificationVisibility.public,
        fullScreenIntent: true,
        ongoing: true,
        autoCancel: false,
        playSound: true,
        sound: sound,
        additionalFlags: Int32List.fromList(<int>[4]), // FLAG_INSISTENT repeats until TAKEN
        styleInformation: BigTextStyleInformation(
          message,
          contentTitle: boxTitle,
          summaryText: 'Tap TAKEN or REMIND ME',
        ),
        actions: const <AndroidNotificationAction>[
          AndroidNotificationAction(
            'taken_action',
            'TAKEN',
            showsUserInterface: true,
            cancelNotification: true,
          ),
          AndroidNotificationAction(
            'remind_me_action',
            'REMIND ME',
            showsUserInterface: false,
            cancelNotification: true,
          ),
        ],
      ),
    );
  }

  static Future<void> showPatientWhatsAppNotification({
    required String patientUid,
    required String medicineDocId,
    required int boxNumber,
    required String periodLabel,
    required String medicineName,
    required String scheduledTime,
  }) async {
    final ringtone = await AlarmAudioService.resolveForBox(boxNumber);
    final payload = jsonEncode({
      'patientUid': patientUid,
      'medicineDocId': medicineDocId,
      'boxNumber': boxNumber,
      'medicineName': medicineName,
    });
    await notificationsPlugin.show(
      boxNumber,
      'Box \$boxNumber · \$periodLabel (\$scheduledTime)',
      'Medicine Time! Your \$periodLabel medicine (\$medicineName) is ready.',
      _patientWhatsAppDetails(
        boxTitle: 'Medicine Time! Box \$boxNumber · \$periodLabel',
        message: 'Medicine Time! Your \$periodLabel medicine (\$medicineName) at \$scheduledTime is ready.',
        ringtone: ringtone,
      ),
      payload: payload,
    );
  }

  static Future<bool> showFamilyDelayedScreenNotification({
    required String patientUid,
    required int boxNumber,
    required String doseId,
    required String intervalSlot,
    required String patientName,
    required String boxName,
    required String scheduledTime,
    String? familyAlertTone,
    bool? vibrationEnabledOverride,
  }) async {
    final prefs = await SharedPreferences.getInstance();

    // 1. Prevent duplicate alerts for the same dose + repeat interval slot
    final dedupKey = '\${doseId.isNotEmpty ? doseId : "box_\$boxNumber"}_slot_\$intervalSlot';
    final notifiedSlots = prefs.getStringList('notified_family_slots') ?? <String>[];
    if (notifiedSlots.contains(dedupKey)) {
      return false;
    }

    // 2. Verify dose has NOT already been confirmed TAKEN before ringing family phone
    if (patientUid.isNotEmpty) {
      try {
        final boxSnap = await FirebaseFirestore.instance
            .collection('patients')
            .doc(patientUid)
            .collection('boxes')
            .doc('box_\$boxNumber')
            .get();
        final status = boxSnap.data()?['lastStatus'] as String?;
        if (status == 'taken') {
          await AlarmAudioService.stop();
          await notificationsPlugin.cancel(9000 + boxNumber);
          return false;
        }
      } catch (_) {
        // Offline: proceed with alert
      }
    }

    notifiedSlots.add(dedupKey);
    if (notifiedSlots.length > 40) notifiedSlots.removeAt(0);
    await prefs.setStringList('notified_family_slots', notifiedSlots);

    final toneId = familyAlertTone ?? prefs.getString('family_alert_tone') ?? 'urgent_siren';
    final vibrate = vibrationEnabledOverride ?? prefs.getBool('family_alert_vibration') ?? true;
    final meta = kFamilyAlertRingtones[toneId] ?? kFamilyAlertRingtones['urgent_siren']!;
    final channelId = 'family_delayed_\${meta.id}_\${vibrate ? "vib" : "novib"}';
    final vibPattern = Int64List.fromList(<int>[0, 600, 300, 600, 300, 800]);

    final body = 'MEDICINE DELAYED! The patient has not yet confirmed the scheduled medicine.\\n'
        'Patient: \$patientName · \$boxName · Scheduled: \$scheduledTime';
    await notificationsPlugin.show(
      9000 + boxNumber,
      'MEDICINE DELAYED! (\$patientName)',
      body,
      NotificationDetails(
        android: AndroidNotificationDetails(
          channelId,
          'Family Delayed Alarm · \${meta.label}',
          channelDescription: 'Urgent audible delayed medicine alarm for family caregivers',
          importance: Importance.max,
          priority: Priority.max,
          category: AndroidNotificationCategory.alarm,
          visibility: NotificationVisibility.public,
          fullScreenIntent: true,
          ongoing: true,
          autoCancel: false,
          playSound: true,
          sound: RawResourceAndroidNotificationSound(meta.rawResource),
          enableVibration: vibrate,
          vibrationPattern: vibrate ? vibPattern : null,
          additionalFlags: Int32List.fromList(<int>[4]), // FLAG_INSISTENT rings continuously until TAKEN
          styleInformation: BigTextStyleInformation(
            body,
            contentTitle: 'MEDICINE DELAYED! (\$patientName)',
            summaryText: '\$boxName · \$scheduledTime',
          ),
        ),
      ),
    );
    return true;
  }

  static Future<void> scheduleBoxAlarms({
    required String patientUid,
    required String medicineDocId,
    required int boxNumber,
    required String periodLabel,
    required String medicineName,
    required String scheduledTime,
    required bool enabled,
    int repeatMinutes = kDefaultRepeatMinutes,
  }) async {
    await cancelBoxAlarms(boxNumber);
    if (!enabled) return;

    final ringtone = await AlarmAudioService.resolveForBox(boxNumber);
    final parts = scheduledTime.split(':');
    final hour = int.tryParse(parts[0]) ?? 8;
    final minute = int.tryParse(parts[1]) ?? 0;

    final now = tz.TZDateTime.now(tz.local);
    var firstTrigger = tz.TZDateTime(tz.local, now.year, now.month, now.day, hour, minute);
    if (firstTrigger.isBefore(now)) {
      firstTrigger = firstTrigger.add(const Duration(days: 1));
    }

    final payload = jsonEncode({
      'patientUid': patientUid,
      'medicineDocId': medicineDocId,
      'boxNumber': boxNumber,
      'medicineName': medicineName,
    });

    for (var i = 0; i <= kRepeatHorizonCount; i++) {
      final fireAt = firstTrigger.add(Duration(minutes: i * repeatMinutes));
      final notifId = boxNumber * 100 + i;
      final title = i == 0
          ? 'Medicine Time! Box \$boxNumber · \$periodLabel'
          : 'Repeated Alarm (\${i * repeatMinutes}m): Box \$boxNumber · \$periodLabel';
      await notificationsPlugin.zonedSchedule(
        notifId,
        title,
        'Medicine Time! Your \$periodLabel medicine (\$medicineName) at \$scheduledTime is ready.',
        fireAt,
        _patientWhatsAppDetails(
          boxTitle: title,
          message: 'Medicine Time! Your \$periodLabel medicine (\$medicineName) at \$scheduledTime is ready.',
          ringtone: ringtone,
        ),
        payload: payload,
        androidScheduleMode: AndroidScheduleMode.exactAllowWhileIdle,
        uiLocalNotificationDateInterpretation: UILocalNotificationDateInterpretation.absoluteTime,
      );
    }
  }

  static Future<void> rescheduleAllPatientBoxes(String patientUid) async {
    final snap = await FirebaseFirestore.instance
        .collection('patients')
        .doc(patientUid)
        .collection('boxes')
        .get();
    final prefs = await SharedPreferences.getInstance();
    final repeatMinutes = prefs.getInt('follow_up_minutes') ?? kDefaultRepeatMinutes;

    for (final doc in snap.docs) {
      final m = doc.data();
      await scheduleBoxAlarms(
        patientUid: patientUid,
        medicineDocId: doc.id,
        boxNumber: (m['boxNumber'] as num?)?.toInt() ?? 1,
        periodLabel: m['periodLabel'] as String? ?? 'Morning',
        medicineName: m['medicineName'] as String? ?? 'Medicine',
        scheduledTime: m['scheduledTime'] as String? ?? '08:00',
        enabled: m['enabled'] as bool? ?? true,
        repeatMinutes: repeatMinutes,
      );
    }
  }

  static Future<void> postponeAlarm({
    required String patientUid,
    required String medicineDocId,
    required int boxNumber,
    required String medicineName,
    required int delayMinutes,
  }) async {
    await cancelBoxAlarms(boxNumber);
    final ringtone = await AlarmAudioService.resolveForBox(boxNumber);
    final fireAt = tz.TZDateTime.now(tz.local).add(Duration(minutes: delayMinutes));
    await notificationsPlugin.zonedSchedule(
      boxNumber * 100 + 99,
      'Reminder Postponed: Box \$boxNumber',
      'Medicine Time! Please confirm \$medicineName as TAKEN.',
      fireAt,
      _patientWhatsAppDetails(
        boxTitle: 'Medicine Reminder: Box \$boxNumber',
        message: 'Medicine Time! Please confirm \$medicineName as TAKEN.',
        ringtone: ringtone,
      ),
      payload: jsonEncode({
        'patientUid': patientUid,
        'medicineDocId': medicineDocId,
        'boxNumber': boxNumber,
        'medicineName': medicineName,
      }),
      androidScheduleMode: AndroidScheduleMode.exactAllowWhileIdle,
      uiLocalNotificationDateInterpretation: UILocalNotificationDateInterpretation.absoluteTime,
    );
  }

  static Future<void> cancelBoxAlarms(int boxNumber) async {
    await AlarmAudioService.stop();
    await notificationsPlugin.cancel(boxNumber);
    await notificationsPlugin.cancel(9000 + boxNumber);
    for (var i = 0; i <= kRepeatHorizonCount + 100; i++) {
      await notificationsPlugin.cancel(boxNumber * 100 + i);
    }
  }

  static Future<void> confirmMedicineTaken({
    required String patientUid,
    required String medicineDocId,
    required int boxNumber,
    required String medicineName,
    required String confirmedBy,
  }) async {
    final now = DateTime.now();
    final todayKey = '\${now.year}-\${now.month.toString().padLeft(2, "0")}-\${now.day.toString().padLeft(2, "0")}';
    final nowIso = now.toIso8601String();

    await cancelBoxAlarms(boxNumber);

    try {
      await FirebaseFirestore.instance
          .collection('patients')
          .doc(patientUid)
          .collection('boxes')
          .doc('box_\$boxNumber')
          .update({
        'lastStatus': 'taken',
        'lastTakenDate': todayKey,
        'lastStatusDate': todayKey,
        'lastConfirmedAt': nowIso,
        'lastConfirmedBy': confirmedBy,
        'updatedAt': FieldValue.serverTimestamp(),
      });

      await FirebaseFirestore.instance
          .collection('patients')
          .doc(patientUid)
          .collection('alerts')
          .add({
        'ownerId': patientUid,
        'type': 'confirmed',
        'boxNumber': boxNumber,
        'medicineName': medicineName,
        'alarmRequired': false,
        'message': 'Box \$boxNumber (\$medicineName) confirmed TAKEN via \$confirmedBy. Patient & family alarms stopped.',
        'acknowledged': false,
        'createdAt': FieldValue.serverTimestamp(),
      });
    } catch (_) {
      await OfflineConfirmationQueue.enqueue({
        'patientUid': patientUid,
        'boxNumber': boxNumber,
        'todayKey': todayKey,
        'confirmedAtIso': nowIso,
        'confirmedBy': confirmedBy,
      });
    }

    await http.post(
      Uri.parse('\$kApiBaseUrl/api/esp32/bridge/sync'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'bridgeId': 'ESP32-MAIN',
        'bridgeKey': 'REPLACE_WITH_KEY',
        'activeAlarmBox': null,
      }),
    ).catchError((_) => http.Response('', 503));
  }
}

// =============================================================================
// 2. CUSTOMIZABLE ALARM RINGTONES (OPTION A: BUILT-IN PLAYLIST + OPTION B: SAVED MUSIC)
// =============================================================================
class AlarmSettingsScreen extends StatefulWidget {
  final String patientUid;
  const AlarmSettingsScreen({super.key, required this.patientUid});

  @override
  State<AlarmSettingsScreen> createState() => _AlarmSettingsScreenState();
}

class _AlarmSettingsScreenState extends State<AlarmSettingsScreen> {
  String _mode = 'playlist';
  String _tone = 'chime';
  bool _usePerBox = false;
  double _volume = 85;
  int _repeatMins = 5;
  int _remindMeMins = 5;
  int _familyAlertMins = 5;
  String? _customName;
  String? _customPath;
  final Map<int, String> _boxTones = {1: 'chime', 2: 'bell', 3: 'melody'};
  final Map<int, String> _boxCustomNames = {};
  final Map<int, String> _boxCustomPaths = {};
  final List<String> _missingFiles = [];
  bool _loading = true;
  bool _saving = false;

  static const Map<int, String> _boxPeriodNames = {
    1: 'Box 1 · Morning',
    2: 'Box 2 · Afternoon',
    3: 'Box 3 · Evening',
  };

  @override
  void initState() {
    super.initState();
    _loadSavedPreferences();
  }

  Future<void> _loadSavedPreferences() async {
    final prefs = await SharedPreferences.getInstance();
    Map<String, dynamic> remote = {};
    try {
      final doc = await FirebaseFirestore.instance.collection('patients').doc(widget.patientUid).get();
      remote = doc.data() ?? {};
    } catch (_) {
      // Offline: continue from local SharedPreferences
    }

    final mode = prefs.getString('alarm_mode') ?? (remote['alarmMode'] as String?) ?? 'playlist';
    final tone = prefs.getString('alarm_tone') ?? (remote['alarmTone'] as String?) ?? 'chime';
    final usePerBox = prefs.getBool('use_per_box_sounds') ?? (remote['usePerBoxSounds'] as bool?) ?? false;
    final volume = (prefs.getInt('alarm_volume') ?? (remote['alarmVolume'] as num?)?.toInt() ?? 85).toDouble();
    final repeatMins = prefs.getInt('follow_up_minutes') ?? (remote['followUpMinutes'] as num?)?.toInt() ?? 5;
    final remindMeMins = prefs.getInt('remind_me_minutes') ?? (remote['remindMeMinutes'] as num?)?.toInt() ?? 5;
    final familyAlertMins = (remote['familyAlertMinutes'] as num?)?.toInt() ?? 5;

    final missing = <String>[];
    final defPath = prefs.getString('custom_path_default');
    final defName = prefs.getString('custom_name_default') ?? (remote['customSoundName'] as String?);
    String? validDefPath;
    if (defPath != null && File(defPath).existsSync()) {
      validDefPath = defPath;
    } else if (mode == 'custom' && defName != null) {
      missing.add('All-Box Saved Music: \$defName');
    }

    final boxTones = <int, String>{
      1: prefs.getString('tone_box_1') ?? (remote['box1Tone'] as String?) ?? 'chime',
      2: prefs.getString('tone_box_2') ?? (remote['box2Tone'] as String?) ?? 'bell',
      3: prefs.getString('tone_box_3') ?? (remote['box3Tone'] as String?) ?? 'melody',
    };
    final boxPaths = <int, String>{};
    final boxNames = <int, String>{};
    for (final b in [1, 2, 3]) {
      final bp = prefs.getString('custom_path_box_\$b');
      final bn = prefs.getString('custom_name_box_\$b') ?? (remote['box\${b}CustomSoundName'] as String?);
      if (bn != null) boxNames[b] = bn;
      if (bp != null && File(bp).existsSync()) {
        boxPaths[b] = bp;
      } else if (usePerBox && bn != null) {
        missing.add('\${_boxPeriodNames[b]}: \$bn');
      }
    }

    if (!mounted) return;
    setState(() {
      _mode = mode;
      _tone = tone;
      _usePerBox = usePerBox;
      _volume = volume.clamp(10, 100);
      _repeatMins = repeatMins;
      _remindMeMins = remindMeMins;
      _familyAlertMins = familyAlertMins;
      _customPath = validDefPath;
      _customName = defName;
      _boxTones
        ..clear()
        ..addAll(boxTones);
      _boxCustomPaths
        ..clear()
        ..addAll(boxPaths);
      _boxCustomNames
        ..clear()
        ..addAll(boxNames);
      _missingFiles
        ..clear()
        ..addAll(missing);
      _loading = false;
    });
  }

  Future<void> _pickAudioFile({int? boxNumber}) async {
    final result = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['mp3', 'wav', 'm4a'],
    );
    if (result == null || result.files.single.path == null) return;
    final src = File(result.files.single.path!);
    final docsDir = await getApplicationDocumentsDirectory();
    final key = boxNumber == null ? 'default' : 'box_\$boxNumber';
    final ext = result.files.single.extension ?? 'mp3';
    final destPath = '\${docsDir.path}/custom_alarm_\$key.\$ext';
    await src.copy(destPath);

    // Keep audio binary strictly on the user's phone (SharedPreferences + App Documents); never upload to Firebase
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('custom_path_\$key', destPath);
    await prefs.setString('custom_name_\$key', result.files.single.name);
    if (boxNumber == null) {
      await prefs.setString('alarm_mode', 'custom');
    }

    setState(() {
      if (boxNumber == null) {
        _customPath = destPath;
        _customName = result.files.single.name;
        _mode = 'custom';
      } else {
        _boxCustomPaths[boxNumber] = destPath;
        _boxCustomNames[boxNumber] = result.files.single.name;
      }
      _missingFiles.clear();
    });
  }

  Future<void> _clearCustomAudio({int? boxNumber}) async {
    final prefs = await SharedPreferences.getInstance();
    final key = boxNumber == null ? 'default' : 'box_\$boxNumber';
    await prefs.remove('custom_path_\$key');
    await prefs.remove('custom_name_\$key');

    setState(() {
      if (boxNumber == null) {
        _customPath = null;
        _customName = null;
        _mode = 'playlist';
      } else {
        _boxCustomPaths.remove(boxNumber);
        _boxCustomNames.remove(boxNumber);
      }
    });
  }

  Future<void> _previewCustomOrWarn(String? path, {int? boxNumber}) async {
    if (path != null) {
      final ok = await AlarmAudioService.previewFile(path, _volume / 100.0);
      if (ok) return;
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          boxNumber == null
              ? 'Saved music file could not be found. Please pick another music file or built-in ringtone.'
              : 'Saved music file for Box \$boxNumber could not be found. Please select another ringtone.',
        ),
      ),
    );
  }

  Future<void> _savePreferences() async {
    setState(() => _saving = true);
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setInt('alarm_volume', _volume.round());
      await prefs.setString('alarm_mode', _mode);
      await prefs.setString('alarm_tone', _tone);
      await prefs.setBool('use_per_box_sounds', _usePerBox);
      await prefs.setInt('follow_up_minutes', _repeatMins);
      await prefs.setInt('remind_me_minutes', _remindMeMins);
      for (final entry in _boxTones.entries) {
        await prefs.setString('tone_box_\${entry.key}', entry.value);
      }

      // Store ringtone selection metadata only (personal music files stay local on device)
      await FirebaseFirestore.instance.collection('patients').doc(widget.patientUid).update({
        'alarmMode': _mode,
        'alarmTone': _tone,
        'alarmVolume': _volume.round(),
        'followUpMinutes': _repeatMins,
        'remindMeMinutes': _remindMeMins,
        'familyAlertMinutes': _familyAlertMins,
        'usePerBoxSounds': _usePerBox,
        'box1Tone': _boxTones[1],
        'box2Tone': _boxTones[2],
        'box3Tone': _boxTones[3],
        'customSoundName': _customName,
        'box1CustomSoundName': _boxCustomNames[1],
        'box2CustomSoundName': _boxCustomNames[2],
        'box3CustomSoundName': _boxCustomNames[3],
        'timezoneName': DateTime.now().timeZoneName,
        'timezoneOffsetMinutes': -DateTime.now().timeZoneOffset.inMinutes,
        'updatedAt': FieldValue.serverTimestamp(),
      });

      AlarmAudioService.missingRingtoneNotifier.value = null;
      await MedicineAlarmService.rescheduleAllPatientBoxes(widget.patientUid);
      if (mounted) Navigator.pop(context);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  void dispose() {
    AlarmAudioService.stop();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }

    return Scaffold(
      appBar: AppBar(
        title: const Text('Alarm Ringtone & Settings'),
        actions: [
          TextButton.icon(
            onPressed: () => AlarmAudioService.stop(),
            icon: const Icon(Icons.stop_circle_outlined),
            label: const Text('Stop Preview'),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (_missingFiles.isNotEmpty)
            Card(
              color: const Color(0xFFFFFBEB),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
                side: const BorderSide(color: Color(0xFFF59E0B), width: 1.5),
              ),
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Row(
                      children: [
                        Icon(Icons.warning_amber_rounded, color: Color(0xFFB45309)),
                        SizedBox(width: 8),
                        Text('Saved Music File Missing', style: TextStyle(fontWeight: FontWeight.bold, color: Color(0xFF78350F))),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'These music files were removed or moved (\${_missingFiles.join(", ")}). Alarms will play a built-in ringtone as fallback until you choose another ringtone.',
                      style: const TextStyle(color: Color(0xFF78350F)),
                    ),
                  ],
                ),
              ),
            ),

          const SizedBox(height: 8),
          const Text('Option A: Built-in Playlist', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 19)),
          const Text('Soft, Normal, Loud & Traditional tones — tap Play to preview before choosing.', style: TextStyle(color: Colors.black54)),
          const SizedBox(height: 8),
          ...kPlaylistRingtones.values.map((meta) => Card(
                child: RadioListTile<String>(
                  title: Text('\${meta.label} (\${meta.category})', style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text('Tone type: \${meta.category}'),
                  value: meta.id,
                  groupValue: _mode == 'playlist' ? _tone : null,
                  secondary: IconButton(
                    icon: const Icon(Icons.play_circle_fill, color: Color(0xFF1D6FE8), size: 32),
                    onPressed: () => AlarmAudioService.previewPlaylistTone(meta.id, _volume / 100.0),
                  ),
                  onChanged: (v) => setState(() {
                    _tone = v!;
                    _mode = 'playlist';
                  }),
                ),
              )),

          const Divider(height: 32),
          const Text('Option B: Saved Music (MP3, WAV, M4A)', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 19)),
          const Text('Stored locally on your phone only (never uploaded to Firebase).', style: TextStyle(color: Colors.black54)),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: ElevatedButton.icon(
                  icon: const Icon(Icons.library_music),
                  label: Text(_customName ?? 'Choose MP3 / WAV / M4A from Phone'),
                  onPressed: () => _pickAudioFile(),
                ),
              ),
              if (_customPath != null) ...[
                const SizedBox(width: 8),
                IconButton.filledTonal(
                  icon: const Icon(Icons.play_arrow),
                  tooltip: 'Preview saved music',
                  onPressed: () => _previewCustomOrWarn(_customPath),
                ),
                IconButton(
                  icon: const Icon(Icons.delete_outline),
                  tooltip: 'Clear saved music',
                  onPressed: () => _clearCustomAudio(),
                ),
              ],
            ],
          ),

          const Divider(height: 32),
          const Text('Individual Medicine Alarm Settings', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 19)),
          SwitchListTile(
            title: const Text('Use different ringtones for Morning, Afternoon & Evening'),
            subtitle: Text(_usePerBox ? 'Per-box ringtones active' : 'One ringtone used for all 3 boxes'),
            value: _usePerBox,
            onChanged: (v) => setState(() => _usePerBox = v),
          ),

          if (_usePerBox)
            ...[1, 2, 3].map((box) => Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(_boxPeriodNames[box]!, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Expanded(
                              child: DropdownButtonFormField<String>(
                                value: _boxTones[box] ?? 'chime',
                                decoration: const InputDecoration(
                                  labelText: 'Built-in Fallback / Playlist',
                                  border: OutlineInputBorder(),
                                  isDense: true,
                                ),
                                items: kPlaylistRingtones.values
                                    .map((m) => DropdownMenuItem(value: m.id, child: Text('\${m.label} (\${m.category})')))
                                    .toList(),
                                onChanged: (v) {
                                  if (v != null) setState(() => _boxTones[box] = v);
                                },
                              ),
                            ),
                            const SizedBox(width: 8),
                            IconButton(
                              icon: const Icon(Icons.play_arrow),
                              onPressed: () => AlarmAudioService.previewPlaylistTone(_boxTones[box] ?? 'chime', _volume / 100.0),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton.icon(
                                icon: const Icon(Icons.audio_file),
                                label: Text(_boxCustomNames[box] ?? 'Or Pick Saved Music (MP3/WAV/M4A)'),
                                onPressed: () => _pickAudioFile(boxNumber: box),
                              ),
                            ),
                            if (_boxCustomPaths[box] != null) ...[
                              IconButton(
                                icon: const Icon(Icons.play_circle_outline),
                                onPressed: () => _previewCustomOrWarn(_boxCustomPaths[box], boxNumber: box),
                              ),
                              IconButton(
                                icon: const Icon(Icons.close),
                                onPressed: () => _clearCustomAudio(boxNumber: box),
                              ),
                            ],
                          ],
                        ),
                      ],
                    ),
                  ),
                )),

          const SizedBox(height: 16),
          Text('Patient Alarm Volume: \${_volume.round()}%', style: const TextStyle(fontWeight: FontWeight.bold)),
          Slider(value: _volume, min: 10, max: 100, divisions: 18, onChanged: (v) => setState(() => _volume = v)),
          const Text(
            'Note: Family delayed medicine alarms remain on a separate urgent alarm tone and are unaffected by patient ringtone choices.',
            style: TextStyle(fontSize: 13, color: Colors.black54),
          ),
          const SizedBox(height: 16),
          SizedBox(
            height: 54,
            child: FilledButton.icon(
              icon: _saving ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.save),
              label: Text(_saving ? 'Saving & Rescheduling...' : 'Save Alarm Ringtone Preferences'),
              onPressed: _saving ? null : _savePreferences,
            ),
          ),
        ],
      ),
    );
  }
}

// =============================================================================
// 3. PATIENT DASHBOARD (NO PHOTO BAR ON BOXES; SHOWS OPTIONAL SHARE PHOTO ON TAKEN)
// =============================================================================
class PatientDashboardScreen extends StatelessWidget {
  final String patientUid;
  const PatientDashboardScreen({super.key, required this.patientUid});

  void _showPostTakenSharePrompt(
    BuildContext context, {
    required int boxNumber,
    required String medicineName,
  }) {
    showModalBottomSheet<void>(
      context: context,
      builder: (sheetCtx) => Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Box \$boxNumber · \$medicineName Confirmed TAKEN',
              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 18),
            ),
            const SizedBox(height: 8),
            const Text(
              'Optional: You can take and share a photo with selected approved family members. The photo expires and deletes after 1 hour.',
            ),
            const SizedBox(height: 16),
            FilledButton.icon(
              icon: const Icon(Icons.camera_alt),
              label: const Text('Share Photo (Optional · 1-Hour Expiry)'),
              onPressed: () {
                Navigator.pop(sheetCtx);
                Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => OptionalPhotoCaptureScreen(
                      patientUid: patientUid,
                      boxNumber: boxNumber,
                      medicineName: medicineName,
                    ),
                  ),
                );
              },
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              onPressed: () => Navigator.pop(sheetCtx),
              child: const Text('Done'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final db = FirebaseFirestore.instance;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Smart Medicine Reminder'),
        actions: [
          IconButton(
            icon: const Icon(Icons.music_note),
            tooltip: 'Alarm Ringtones',
            onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => AlarmSettingsScreen(patientUid: patientUid))),
          ),
        ],
      ),
      body: Column(
        children: [
          ValueListenableBuilder<String?>(
            valueListenable: AlarmAudioService.missingRingtoneNotifier,
            builder: (context, missingFile, _) {
              if (missingFile == null) return const SizedBox.shrink();
              return Container(
                margin: const EdgeInsets.fromLTRB(16, 12, 16, 0),
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: const Color(0xFFF59E0B), width: 1.5),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.warning_amber_rounded, color: Color(0xFFB45309)),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        'Saved music "\$missingFile" was missing, so a built-in ringtone played. Choose another ringtone.',
                        style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: Color(0xFF78350F)),
                      ),
                    ),
                    TextButton(
                      onPressed: () => Navigator.push(
                        context,
                        MaterialPageRoute(builder: (_) => AlarmSettingsScreen(patientUid: patientUid)),
                      ),
                      child: const Text('Choose'),
                    ),
                  ],
                ),
              );
            },
          ),
          Expanded(
            child: StreamBuilder<QuerySnapshot>(
              stream: db.collection('patients').doc(patientUid).collection('boxes').orderBy('boxNumber').snapshots(),
              builder: (context, snap) {
                if (!snap.hasData) return const Center(child: CircularProgressIndicator());
                return ListView(
                  padding: const EdgeInsets.all(16),
                  children: snap.data!.docs.map((doc) {
                    final m = doc.data() as Map<String, dynamic>;
                    final status = m['lastStatus'] as String? ?? 'pending';
                    final boxNumber = m['boxNumber'] as int;
                    final medicineName = m['medicineName'] as String;
                    final isTaken = status == 'taken';

                    return Card(
                      margin: const EdgeInsets.only(bottom: 12),
                      child: Padding(
                        padding: const EdgeInsets.all(16),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Box \$boxNumber · \$medicineName', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 19)),
                            const SizedBox(height: 4),
                            Text('Time: \${m["scheduledTime"]} · Status: \${status.toUpperCase()}'),
                            const SizedBox(height: 12),
                            if (!isTaken)
                              SizedBox(
                                width: double.infinity,
                                height: 52,
                                child: FilledButton.icon(
                                  icon: const Icon(Icons.check_circle),
                                  label: const Text('TAKEN'),
                                  onPressed: () async {
                                    await MedicineAlarmService.confirmMedicineTaken(
                                      patientUid: patientUid,
                                      medicineDocId: doc.id,
                                      boxNumber: boxNumber,
                                      medicineName: medicineName,
                                      confirmedBy: 'app',
                                    );
                                    if (context.mounted) {
                                      _showPostTakenSharePrompt(
                                        context,
                                        boxNumber: boxNumber,
                                        medicineName: medicineName,
                                      );
                                    }
                                  },
                                ),
                              )
                            else
                              const Row(
                                children: [
                                  Icon(Icons.check_circle, color: Colors.green, size: 20),
                                  SizedBox(width: 8),
                                  Text('Confirmed Taken Today', style: TextStyle(fontWeight: FontWeight.w600, color: Colors.green)),
                                ],
                              ),
                          ],
                        ),
                      ),
                    );
                  }).toList(),
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

// =============================================================================
// 4. OPTIONAL CAMERA PHOTO CAPTURE (APPROVED FAMILY SELECTION · 1-HOUR EXPIRY)
// =============================================================================
class OptionalPhotoCaptureScreen extends StatefulWidget {
  final String patientUid;
  final int boxNumber;
  final String medicineName;
  const OptionalPhotoCaptureScreen({super.key, required this.patientUid, required this.boxNumber, required this.medicineName});

  @override
  State<OptionalPhotoCaptureScreen> createState() => _OptionalPhotoCaptureScreenState();
}

class _OptionalPhotoCaptureScreenState extends State<OptionalPhotoCaptureScreen> {
  CameraController? _controller;
  XFile? _capturedFile;
  bool _uploading = false;
  final Set<String> _selectedCaregivers = {};

  @override
  void initState() {
    super.initState();
    _initCamera();
  }

  Future<void> _initCamera() async {
    final cameras = await availableCameras();
    if (cameras.isEmpty) return;
    _controller = CameraController(cameras.first, ResolutionPreset.medium, enableAudio: false);
    await _controller!.initialize();
    if (mounted) setState(() {});
  }

  @override
  void dispose() {
    _controller?.dispose();
    super.dispose();
  }

  Future<void> _sendPhoto() async {
    if (_capturedFile == null || _selectedCaregivers.isEmpty) return;
    setState(() => _uploading = true);

    final photoId = 'photo_\${DateTime.now().millisecondsSinceEpoch}';
    final uploadedAtMs = DateTime.now().millisecondsSinceEpoch;
    final expiresAtMs = uploadedAtMs + 3600000;
    final storagePath = 'medicine_photos/\${widget.patientUid}/\$photoId.jpg';
    final recipients = [widget.patientUid, ..._selectedCaregivers];

    await FirebaseStorage.instance.ref(storagePath).putFile(
      File(_capturedFile!.path),
      SettableMetadata(
        contentType: 'image/jpeg',
        customMetadata: {
          'patientUid': widget.patientUid,
          'expiresAtMs': expiresAtMs.toString(),
          'recipientUids': _selectedCaregivers.join(','),
        },
      ),
    );

    await FirebaseFirestore.instance.collection('patients').doc(widget.patientUid).collection('photoShares').doc(photoId).set({
      'photoId': photoId,
      'ownerId': widget.patientUid,
      'boxNumber': widget.boxNumber,
      'medicineName': widget.medicineName,
      'recipientUids': recipients,
      'storagePath': storagePath,
      'uploadedAtMs': uploadedAtMs,
      'expiresAtMs': expiresAtMs,
      'createdAt': FieldValue.serverTimestamp(),
    });

    await FirebaseFirestore.instance.collection('patients').doc(widget.patientUid).collection('alerts').add({
      'ownerId': widget.patientUid,
      'viewerUids': recipients,
      'type': 'photo_shared',
      'boxNumber': widget.boxNumber,
      'medicineName': widget.medicineName,
      'photoId': photoId,
      'photoExpiresAtMs': expiresAtMs,
      'message': 'Shared an optional medicine confirmation photo (auto-deletes after 1 hour).',
      'acknowledged': false,
      'createdAt': FieldValue.serverTimestamp(),
    });
    if (mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('Share Photo · Box \${widget.boxNumber} (Optional)')),
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          children: [
            Expanded(
              flex: 2,
              child: _capturedFile != null
                  ? Image.file(File(_capturedFile!.path), fit: BoxFit.contain)
                  : (_controller != null && _controller!.value.isInitialized)
                      ? CameraPreview(_controller!)
                      : const Center(child: CircularProgressIndicator()),
            ),
            const SizedBox(height: 12),
            if (_capturedFile != null)
              Expanded(
                flex: 2,
                child: StreamBuilder<QuerySnapshot>(
                  stream: FirebaseFirestore.instance
                      .collection('patients')
                      .doc(widget.patientUid)
                      .collection('caregivers')
                      .snapshots(),
                  builder: (context, snap) {
                    final docs = snap.data?.docs ?? [];
                    if (docs.isEmpty) {
                      return const Center(
                        child: Text('No approved family members linked yet.'),
                      );
                    }
                    return ListView(
                      children: [
                        const Text(
                          'Select Approved Family Members:',
                          style: TextStyle(fontWeight: FontWeight.bold),
                        ),
                        ...docs.map((d) {
                          final data = d.data() as Map<String, dynamic>;
                          final cgId = data['caregiverId'] as String? ?? d.id;
                          final cgName = data['caregiverName'] as String? ?? 'Family Member';
                          final rel = data['relationship'] as String? ?? 'Caregiver';
                          return CheckboxListTile(
                            title: Text('\$cgName (\$rel)'),
                            value: _selectedCaregivers.contains(cgId),
                            onChanged: (checked) {
                              setState(() {
                                if (checked == true) {
                                  _selectedCaregivers.add(cgId);
                                } else {
                                  _selectedCaregivers.remove(cgId);
                                }
                              });
                            },
                          );
                        }),
                      ],
                    );
                  },
                ),
              ),
            const SizedBox(height: 8),
            if (_capturedFile == null)
              FilledButton.icon(
                icon: const Icon(Icons.camera),
                label: const Text('Take Photo'),
                onPressed: () async {
                  if (_controller == null || !_controller!.value.isInitialized) return;
                  final file = await _controller!.takePicture();
                  setState(() => _capturedFile = file);
                },
              )
            else
              FilledButton(
                onPressed: (_uploading || _selectedCaregivers.isEmpty) ? null : _sendPhoto,
                child: Text(_uploading ? 'Uploading...' : 'Send to Selected Family (1-Hr Expiry)'),
              ),
          ],
        ),
      ),
    );
  }
}

// =============================================================================
// 5. CAREGIVER DASHBOARD & DEDICATED FAMILY-ALERT CHANNEL SETTINGS
// =============================================================================
class FamilyAlertSettingsScreen extends StatefulWidget {
  final String patientUid;
  final String caregiverUid;
  const FamilyAlertSettingsScreen({super.key, required this.patientUid, required this.caregiverUid});

  @override
  State<FamilyAlertSettingsScreen> createState() => _FamilyAlertSettingsScreenState();
}

class _FamilyAlertSettingsScreenState extends State<FamilyAlertSettingsScreen> {
  String _tone = 'urgent_siren';
  double _volume = 95;
  bool _vibration = true;
  bool _notifyOnMissed = true;
  Map<String, bool> _perms = {};
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final prefs = await SharedPreferences.getInstance();
    final perms = await MedicineAlarmService.checkFamilyNotificationReadiness();
    Map<String, dynamic> remote = {};
    try {
      final doc = await FirebaseFirestore.instance
          .collection('patients')
          .doc(widget.patientUid)
          .collection('caregivers')
          .doc(widget.caregiverUid)
          .get();
      remote = doc.data() ?? {};
    } catch (_) {}

    if (!mounted) return;
    setState(() {
      _tone = prefs.getString('family_alert_tone') ?? (remote['familyAlertTone'] as String?) ?? 'urgent_siren';
      _volume = (prefs.getInt('family_alert_volume') ?? (remote['familyAlertVolume'] as num?)?.toInt() ?? 95).toDouble();
      _vibration = prefs.getBool('family_alert_vibration') ?? (remote['familyVibrationEnabled'] as bool?) ?? true;
      _notifyOnMissed = (remote['notifyOnMissed'] as bool?) ?? true;
      _perms = perms;
      _loading = false;
    });
  }

  Future<void> _save() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('family_alert_tone', _tone);
    await prefs.setInt('family_alert_volume', _volume.round());
    await prefs.setBool('family_alert_vibration', _vibration);

    await FirebaseFirestore.instance
        .collection('patients')
        .doc(widget.patientUid)
        .collection('caregivers')
        .doc(widget.caregiverUid)
        .update({
      'notifyOnMissed': _notifyOnMissed,
      'familyAlertTone': _tone,
      'familyAlertVolume': _volume.round(),
      'familyVibrationEnabled': _vibration,
    });
    if (mounted) Navigator.pop(context);
  }

  @override
  void dispose() {
    AlarmAudioService.stop();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Scaffold(body: Center(child: CircularProgressIndicator()));
    final allOk = (_perms['notificationsGranted'] ?? false) && (_perms['batteryOptimizationExempt'] ?? false);

    return Scaffold(
      appBar: AppBar(title: const Text('Family-Alert Channel Settings')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            color: allOk ? const Color(0xFFECFDF5) : const Color(0xFFFFFBEB),
            child: ListTile(
              leading: Icon(
                allOk ? Icons.verified_user : Icons.notifications_active,
                color: allOk ? Colors.green : Colors.orange,
              ),
              title: Text(allOk ? 'Permissions & Background Ready' : 'Grant Notification & Background Permissions'),
              subtitle: const Text('Ensures delayed medicine alarms ring & vibrate reliably even when the app is closed.'),
              trailing: TextButton(
                onPressed: () async {
                  await MedicineAlarmService.requestAllRequiredPermissions();
                  await MedicineAlarmService.registerFcmTokenAndTimezone();
                  await _load();
                },
                child: const Text('Grant'),
              ),
            ),
          ),
          const SizedBox(height: 16),
          const Text('Dedicated Family-Alert Ringtone', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
          const Text('Separate from the patient medicine ringtones.', style: TextStyle(color: Colors.black54)),
          ...kFamilyAlertRingtones.values.map((meta) => RadioListTile<String>(
                title: Text(meta.label),
                value: meta.id,
                groupValue: _tone,
                secondary: IconButton(
                  icon: const Icon(Icons.play_arrow),
                  onPressed: () => AlarmAudioService.previewFamilyTone(meta.id, _volume / 100.0, _vibration),
                ),
                onChanged: (v) => setState(() => _tone = v!),
              )),
          const SizedBox(height: 12),
          Text('Family-Alert Channel Volume: \${_volume.round()}%', style: const TextStyle(fontWeight: FontWeight.bold)),
          Slider(value: _volume, min: 10, max: 100, divisions: 18, onChanged: (v) => setState(() => _volume = v)),
          SwitchListTile(
            title: const Text('Vibrate on Delayed Medicine Alarm'),
            value: _vibration,
            onChanged: (v) => setState(() => _vibration = v),
          ),
          SwitchListTile(
            title: const Text('Receive Delayed Medicine Alarms'),
            value: _notifyOnMissed,
            onChanged: (v) => setState(() => _notifyOnMissed = v),
          ),
          const SizedBox(height: 16),
          FilledButton.icon(
            icon: const Icon(Icons.save),
            label: const Text('Save Family-Alert Channel'),
            onPressed: _save,
          ),
        ],
      ),
    );
  }
}

class CaregiverDashboardScreen extends StatefulWidget {
  final String patientUid;
  final String caregiverUid;
  const CaregiverDashboardScreen({super.key, required this.patientUid, required this.caregiverUid});

  @override
  State<CaregiverDashboardScreen> createState() => _CaregiverDashboardScreenState();
}

class _CaregiverDashboardScreenState extends State<CaregiverDashboardScreen> {
  bool _needsPermissions = false;

  @override
  void initState() {
    super.initState();
    _checkPerms();
  }

  Future<void> _checkPerms() async {
    final perms = await MedicineAlarmService.checkFamilyNotificationReadiness();
    if (!mounted) return;
    setState(() {
      _needsPermissions = !((perms['notificationsGranted'] ?? false) && (perms['batteryOptimizationExempt'] ?? false));
    });
  }

  @override
  Widget build(BuildContext context) {
    final db = FirebaseFirestore.instance;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Family Member Dashboard'),
        actions: [
          IconButton(
            icon: const Icon(Icons.tune),
            tooltip: 'Family-Alert Channel Settings',
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute(
                builder: (_) => FamilyAlertSettingsScreen(
                  patientUid: widget.patientUid,
                  caregiverUid: widget.caregiverUid,
                ),
              ),
            ),
          ),
          IconButton(
            icon: const Icon(Icons.volume_off),
            tooltip: 'Silence Family Alarm',
            onPressed: () => AlarmAudioService.stop(),
          ),
        ],
      ),
      body: StreamBuilder<DocumentSnapshot>(
        stream: db.collection('patients').doc(widget.patientUid).snapshots(),
        builder: (context, patientSnap) {
          final patientName = (patientSnap.data?.data() as Map<String, dynamic>?)?['patientName'] as String? ?? 'Patient';
          return StreamBuilder<QuerySnapshot>(
            stream: db.collection('patients').doc(widget.patientUid).collection('boxes').orderBy('boxNumber').snapshots(),
            builder: (context, snap) {
              if (!snap.hasData) return const Center(child: CircularProgressIndicator());
              final delayedDocs = snap.data!.docs
                  .where((d) => (d.data() as Map<String, dynamic>)['lastStatus'] == 'delayed')
                  .toList();
              if (delayedDocs.isEmpty) {
                AlarmAudioService.stop();
                for (final b in [1, 2, 3]) {
                  notificationsPlugin.cancel(9000 + b);
                }
              }
              return ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  if (_needsPermissions)
                    Card(
                      color: const Color(0xFFFFFBEB),
                      child: ListTile(
                        leading: const Icon(Icons.notifications_off, color: Color(0xFFB45309)),
                        title: const Text('Enable Family Notification & Background Permissions', style: TextStyle(fontWeight: FontWeight.bold)),
                        subtitle: const Text('Required so urgent delayed medicine alarms ring & vibrate reliably.'),
                        trailing: TextButton(
                          onPressed: () async {
                            await MedicineAlarmService.requestAllRequiredPermissions();
                            await MedicineAlarmService.registerFcmTokenAndTimezone();
                            await _checkPerms();
                          },
                          child: const Text('Grant'),
                        ),
                      ),
                    ),
                  if (delayedDocs.isNotEmpty)
                    Card(
                      color: const Color(0xFFFEF2F2),
                      child: ListTile(
                        leading: const Icon(Icons.warning_amber_rounded, color: Colors.red, size: 36),
                        title: const Text(
                          'MEDICINE DELAYED! The patient has not yet confirmed the scheduled medicine.',
                          style: TextStyle(fontWeight: FontWeight.bold, color: Colors.red),
                        ),
                        subtitle: Text(
                          'Patient: \$patientName · Box \${(delayedDocs.first.data() as Map)["boxNumber"]} (\${(delayedDocs.first.data() as Map)["medicineName"]}) · Scheduled: \${(delayedDocs.first.data() as Map)["scheduledTime"]}',
                        ),
                        trailing: TextButton(
                          onPressed: () => AlarmAudioService.stop(),
                          child: const Text('Silence'),
                        ),
                      ),
                    ),
                  ...snap.data!.docs.map((d) {
                    final m = d.data() as Map<String, dynamic>;
                    return Card(
                      child: ListTile(
                        title: Text('Box \${m["boxNumber"]} · \${m["medicineName"]}'),
                        subtitle: Text('Scheduled: \${m["scheduledTime"]} · Status: \${(m["lastStatus"] ?? "pending").toString().toUpperCase()}'),
                      ),
                    );
                  }),
                ],
              );
            },
          );
        },
      ),
    );
  }
}
`;
}

export const FIRESTORE_PRODUCTION_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isSignedIn() { return request.auth != null; }
    function isPatient(patientId) { return isSignedIn() && request.auth.uid == patientId; }
    function isLinkedCaregiver(patientId) {
      return isSignedIn() &&
        exists(/databases/$(database)/documents/patients/$(patientId)/caregivers/$(request.auth.uid));
    }

    match /users/{uid} {
      allow read, write: if isSignedIn() && request.auth.uid == uid;
    }

    match /patients/{patientId} {
      allow read: if isPatient(patientId) || isLinkedCaregiver(patientId);
      allow write: if isPatient(patientId);

      match /caregivers/{caregiverId} {
        allow read: if isPatient(patientId) || request.auth.uid == caregiverId;
        allow write: if isPatient(patientId) || request.auth.uid == caregiverId;
      }

      match /boxes/{boxId} {
        allow read: if isPatient(patientId) || isLinkedCaregiver(patientId);
        allow write: if isPatient(patientId) || isLinkedCaregiver(patientId);
      }

      match /logs/{logId} {
        allow read: if isPatient(patientId) || isLinkedCaregiver(patientId);
        allow create: if isPatient(patientId) || isLinkedCaregiver(patientId);
      }

      match /alerts/{alertId} {
        allow read: if isPatient(patientId) || isLinkedCaregiver(patientId);
        allow create, update: if isPatient(patientId) || isLinkedCaregiver(patientId);
      }

      match /photoShares/{photoId} {
        allow read: if isSignedIn() &&
          (isPatient(patientId) ||
           (request.auth.uid in resource.data.recipientUids && request.time.toMillis() < resource.data.expiresAtMs));
        allow create: if isPatient(patientId) &&
          request.resource.data.expiresAtMs == request.resource.data.uploadedAtMs + 3600000;
        allow delete: if isPatient(patientId);
      }
    }
  }
}`;

export const FIREBASE_STORAGE_RULES = `rules_version = '2';
service firebase.storage {
  match /b/{bucket}/o {
    // Private temporary medicine confirmation photos: 1-hour expiry enforced in rules
    match /medicine_photos/{patientUid}/{fileName} {
      allow create: if request.auth != null
        && request.auth.uid == patientUid
        && request.resource.size < 3 * 1024 * 1024
        && request.resource.contentType.matches('image/(jpeg|png|webp)')
        && request.resource.metadata.expiresAtMs != null;

      allow read: if request.auth != null
        && (
          request.auth.uid == patientUid ||
          request.auth.uid in resource.metadata.recipientUids.split(',')
        )
        && request.time.toMillis() < int(resource.metadata.expiresAtMs);

      allow delete: if request.auth != null && request.auth.uid == patientUid;
    }
  }
}`;

export const CLOUD_FUNCTIONS_TS = `import * as admin from 'firebase-admin';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';

admin.initializeApp();
const db = admin.firestore();
const bucket = admin.storage().bucket();

function getPatientLocalTime(nowMs: number, timezoneOffsetMinutes: number) {
  const shifted = new Date(nowMs - timezoneOffsetMinutes * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  const day = shifted.getUTCDate();
  const todayKey = \`\${year}-\${String(month + 1).padStart(2, '0')}-\${String(day).padStart(2, '0')}\`;
  return { year, month, day, todayKey };
}

async function sendDeduplicatedFamilyDelayedAlert(params: {
  patientId: string;
  patientName: string;
  viewerUids: string[];
  boxNumber: number;
  periodLabel: string;
  medicineName: string;
  scheduledTime: string;
  doseId: string;
  intervalSlot: number;
}) {
  const {
    patientId,
    patientName,
    viewerUids,
    boxNumber,
    periodLabel,
    medicineName,
    scheduledTime,
    doseId,
    intervalSlot,
  } = params;

  const dedupAlertId = \`\${doseId}_delayed_\${intervalSlot}\`;
  const alertRef = db.collection('patients').doc(patientId).collection('alerts').doc(dedupAlertId);

  // Atomic .create() guarantees zero duplicate delayed alerts even if scheduler & Firestore trigger overlap
  try {
    await alertRef.create({
      ownerId: patientId,
      viewerUids,
      type: 'delayed',
      boxNumber,
      medicineName,
      scheduledTime,
      dedupKey: dedupAlertId,
      alarmRequired: true,
      message: \`MEDICINE DELAYED! The patient has not yet confirmed the scheduled medicine. Patient: \${patientName} · Box \${boxNumber} (\${periodLabel}: \${medicineName}) · Scheduled: \${scheduledTime}.\`,
      acknowledged: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  } catch {
    // Already created for this doseId + intervalSlot -> prevent duplicate notification
    return;
  }

  // Send only to approved family members in caregivers subcollection who have missed alerts enabled
  const caregiversSnap = await db.collection('patients').doc(patientId).collection('caregivers').get();
  if (caregiversSnap.empty) return;

  await Promise.all(
    caregiversSnap.docs.map(async (cgDoc) => {
      const cg = cgDoc.data();
      if (cg.notifyOnMissed === false) return;
      const cgUid = String(cg.caregiverId ?? cgDoc.id);
      const cgUser = await db.collection('users').doc(cgUid).get();
      const token = cgUser.get('fcmToken') as string | undefined;
      if (!token) return;

      const tone = String(cg.familyAlertTone ?? 'urgent_siren');
      const vibrate = cg.familyVibrationEnabled !== false;
      const channelId = \`family_delayed_\${tone}_\${vibrate ? 'vib' : 'novib'}\`;
      const soundName =
        tone === 'clinical_alert'
          ? 'family_clinical_alert'
          : tone === 'emergency_bell'
            ? 'family_emergency_bell'
            : 'family_delayed_alarm';

      await admin.messaging().send({
        token,
        android: {
          priority: 'high',
          notification: {
            channelId,
            sound: soundName,
            title: \`MEDICINE DELAYED! (\${patientName})\`,
            body: \`MEDICINE DELAYED! The patient has not yet confirmed the scheduled medicine. Box \${boxNumber} · \${periodLabel} (\${medicineName}) · Scheduled: \${scheduledTime}\`,
          },
        },
        data: {
          type: 'family_delayed_alarm',
          patientUid: patientId,
          patientName,
          boxNumber: String(boxNumber),
          boxName: \`Box \${boxNumber} · \${periodLabel} (\${medicineName})\`,
          scheduledTime,
          doseId,
          intervalSlot: String(intervalSlot),
          familyAlertTone: tone,
          vibrationEnabled: String(vibrate),
          alertMessage: 'MEDICINE DELAYED! The patient has not yet confirmed the scheduled medicine.',
        },
      });
    })
  );
}

// 1A. Immediate Firestore trigger when box status transitions to DELAYED
export const onBoxStatusDelayed = onDocumentUpdated(
  'patients/{patientId}/boxes/{boxId}',
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;
    if (before.lastStatus === 'delayed' || after.lastStatus !== 'delayed') return;

    const patientId = event.params.patientId;
    const patientSnap = await db.collection('patients').doc(patientId).get();
    const patient = patientSnap.data();
    if (!patient) return;

    const tzOffset = Number(patient.timezoneOffsetMinutes ?? 0);
    const { todayKey } = getPatientLocalTime(Date.now(), tzOffset);
    // Never notify if already confirmed TAKEN today
    if (after.lastTakenDate === todayKey) return;

    const boxNumber = Number(after.boxNumber ?? 1);
    const doseId = String(after.currentDoseId ?? \`dose_\${todayKey}_box\${boxNumber}\`);
    await sendDeduplicatedFamilyDelayedAlert({
      patientId,
      patientName: String(patient.patientName ?? 'Patient'),
      viewerUids: (patient.viewerUids as string[] | undefined) ?? [patientId],
      boxNumber,
      periodLabel: String(after.periodLabel ?? 'Scheduled'),
      medicineName: String(after.medicineName ?? 'Medicine'),
      scheduledTime: String(after.scheduledTime ?? '08:00'),
      doseId,
      intervalSlot: 0,
    });
  }
);

// 1B. Timezone-aware 1-minute backend scheduler:
//     - Triggers patient 5-minute repeated alarms via high-priority FCM even if app is closed
//     - Transitions unconfirmed overdue boxes to DELAYED
//     - Repeats audible high-priority FCM alarms to ALL approved family members at configurable intervals
export const backendMedicineAlarmScheduler = onSchedule('every 1 minutes', async () => {
  const nowMs = Date.now();
  const patientsSnap = await db.collection('patients').get();

  for (const patientDoc of patientsSnap.docs) {
    const patient = patientDoc.data();
    const patientId = patientDoc.id;
    const patientName = String(patient.patientName ?? 'Patient');
    const tzOffset = Number(patient.timezoneOffsetMinutes ?? 0);
    const patientRepeatMs = Math.max(1, Number(patient.followUpMinutes ?? 5)) * 60 * 1000;
    const familyIntervalMins = Math.max(1, Number(patient.familyAlertMinutes ?? 5));
    const viewerUids = (patient.viewerUids as string[] | undefined) ?? [patientId];

    const { year, month, day, todayKey } = getPatientLocalTime(nowMs, tzOffset);
    const boxesSnap = await patientDoc.ref.collection('boxes').get();

    for (const boxDoc of boxesSnap.docs) {
      const box = boxDoc.data();
      if (box.enabled !== true) continue;

      const status = String(box.lastStatus ?? 'pending');
      const lastTakenDate = String(box.lastTakenDate ?? '');
      // Never send repeated or delayed alerts if already confirmed TAKEN today
      if (status === 'taken' && lastTakenDate === todayKey) continue;

      // Daily reset on new local day
      if (box.repeatDaily !== false && box.lastStatusDate !== todayKey) {
        await boxDoc.ref.update({
          lastStatus: 'pending',
          lastStatusDate: todayKey,
          lastTakenDate: '',
          lastConfirmedAt: '',
          lastConfirmedBy: '',
          lastRepeatAlarmAtMs: 0,
          updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
        continue;
      }

      const [schedH, schedM] = String(box.scheduledTime ?? '08:00').split(':').map(Number);
      const scheduledUtcMs = Date.UTC(year, month, day, schedH || 0, schedM || 0, 0, 0) + tzOffset * 60 * 1000;
      const msSinceScheduled = nowMs - scheduledUtcMs;
      const modifiedAtMs = Number(box.modifiedAtMs ?? 0);
      if (msSinceScheduled < 0 || modifiedAtMs > scheduledUtcMs + 60000) continue;

      const boxNumber = Number(box.boxNumber ?? 1);
      const periodLabel = String(box.periodLabel ?? 'Scheduled');
      const medicineName = String(box.medicineName ?? 'Medicine');
      const scheduledTime = String(box.scheduledTime ?? '08:00');
      const doseId = String(box.currentDoseId ?? \`dose_\${todayKey}_box\${boxNumber}\`);

      // A. Patient 5-minute repeated alarm via high-priority FCM
      const lastRepeatMs = Number(box.lastRepeatAlarmAtMs ?? 0);
      if (lastRepeatMs === 0 || nowMs - lastRepeatMs >= patientRepeatMs) {
        await boxDoc.ref.update({ lastRepeatAlarmAtMs: nowMs });
        const userSnap = await db.collection('users').doc(patientId).get();
        const fcmToken = userSnap.get('fcmToken') as string | undefined;
        if (fcmToken) {
          await admin.messaging().send({
            token: fcmToken,
            android: {
              priority: 'high',
              notification: {
                channelId: 'med_alarm_patient_channel',
                title: \`Box \${boxNumber} · \${periodLabel} (\${scheduledTime})\`,
                body: \`Medicine Time! Your \${periodLabel} medicine (\${medicineName}) is ready.\`,
              },
            },
            data: {
              type: 'medicine_alarm',
              patientUid: patientId,
              medicineDocId: boxDoc.id,
              boxNumber: String(boxNumber),
              periodLabel,
              medicineName,
              scheduledTime,
            },
          });
        }
      }

      // B. DELAYED transition + deduplicated repeating audible Family Member FCM alarm
      if (msSinceScheduled >= 60000) {
        if (status !== 'delayed') {
          await boxDoc.ref.update({
            lastStatus: 'delayed',
            lastStatusDate: todayKey,
            updatedAt: admin.firestore.FieldValue.serverTimestamp(),
          });
        }

        const elapsedMinutes = Math.floor(msSinceScheduled / 60000);
        const intervalSlot = Math.floor((elapsedMinutes - 1) / familyIntervalMins);
        await sendDeduplicatedFamilyDelayedAlert({
          patientId,
          patientName,
          viewerUids,
          boxNumber,
          periodLabel,
          medicineName,
          scheduledTime,
          doseId,
          intervalSlot,
        });
      }
    }
  }
});

// 2. Immediately stop all family delayed alarms & notifications when dose becomes TAKEN (via App or ESP32)
export const stopAlarmsOnConfirmation = onDocumentUpdated(
  'patients/{patientId}/boxes/{boxId}',
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;
    if (before.lastStatus === 'taken' || after.lastStatus !== 'taken') return;

    const patientId = event.params.patientId;
    const targetUids = new Set<string>([patientId]);
    const caregiversSnap = await db.collection('patients').doc(patientId).collection('caregivers').get();
    for (const cgDoc of caregiversSnap.docs) {
      targetUids.add(String(cgDoc.get('caregiverId') ?? cgDoc.id));
    }

    const tokens: string[] = [];
    for (const uid of targetUids) {
      const userDoc = await db.collection('users').doc(uid).get();
      const token = userDoc.get('fcmToken') as string | undefined;
      if (token) tokens.push(token);
    }
    if (tokens.length === 0) return;

    await admin.messaging().sendEachForMulticast({
      tokens,
      android: { priority: 'high' },
      data: {
        type: 'cancel_delayed_alarm',
        boxNumber: String(after.boxNumber ?? 1),
        doseId: String(after.currentDoseId ?? ''),
      },
    });
  }
);

// 3. Scheduled backend cleanup: permanently delete Storage file + Firestore doc after 1 hour
export const cleanupExpiredMedicinePhotos = onSchedule('every 5 minutes', async () => {
  const nowMs = Date.now();
  const patientsSnap = await db.collection('patients').get();

  for (const patientDoc of patientsSnap.docs) {
    const expiredSnap = await patientDoc.ref
      .collection('photoShares')
      .where('expiresAtMs', '<=', nowMs)
      .limit(100)
      .get();

    if (expiredSnap.empty) continue;

    const batch = db.batch();
    await Promise.all(
      expiredSnap.docs.map(async (docSnap) => {
        const storagePath = docSnap.get('storagePath') as string | undefined;
        if (storagePath) {
          await bucket.file(storagePath).delete({ ignoreNotFound: true });
        }
        batch.delete(docSnap.ref);
      })
    );
    await batch.commit();
  }
});

// 4. Notify selected approved family members when an optional 1-hour photo is shared after TAKEN
export const notifyFamilyOnPhotoShare = onDocumentCreated(
  'patients/{patientId}/photoShares/{photoId}',
  async (event) => {
    const data = event.data?.data();
    if (!data) return;
    const recipientUids = ((data.recipientUids as string[] | undefined) ?? []).filter(
      (uid) => uid !== data.ownerId
    );
    if (recipientUids.length === 0) return;

    const tokens: string[] = [];
    for (const uid of recipientUids) {
      const userDoc = await db.collection('users').doc(uid).get();
      const token = userDoc.get('fcmToken') as string | undefined;
      if (token) tokens.push(token);
    }
    if (tokens.length === 0) return;

    await admin.messaging().sendEachForMulticast({
      tokens,
      notification: {
        title: 'Temporary Medicine Photo Shared',
        body: 'An optional confirmation photo is available for 1 hour.',
      },
      data: {
        type: 'photo_shared',
        photoId: String(data.photoId ?? ''),
        expiresAtMs: String(data.expiresAtMs ?? 0),
      },
    });
  }
);
`;
