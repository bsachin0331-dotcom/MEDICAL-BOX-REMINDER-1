import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Clock,
  RefreshCw,
  Send,
  ShieldCheck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { CaregiverLink, MedicineBox, PatientSpace } from '../types/medicine';

interface ShareMedicinePhotoModalProps {
  isOpen: boolean;
  patientSpace: PatientSpace;
  boxes: MedicineBox[];
  caregivers: CaregiverLink[];
  defaultBoxNumber?: 0 | 1 | 2 | 3;
  onClose: () => void;
  onSharePhoto: (params: {
    dataUrl: string;
    boxNumber: 0 | 1 | 2 | 3;
    medicineName: string;
    selectedCaregiverUids: string[];
  }) => Promise<void>;
}

async function compressImageDataUrl(sourceDataUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Unsupported image format.'));
    img.onload = () => {
      const maxDim = 1024;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas unavailable.'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    img.src = sourceDataUrl;
  });
}

function getTodayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const ShareMedicinePhotoModal: React.FC<ShareMedicinePhotoModalProps> = ({
  isOpen,
  patientSpace,
  boxes,
  caregivers,
  defaultBoxNumber = 1,
  onClose,
  onSharePhoto,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayKey = getTodayKey(new Date());
  const takenBoxes = boxes
    .filter((b) => b.lastStatus === 'taken' && b.lastTakenDate === todayKey)
    .sort((a, b) => a.boxNumber - b.boxNumber);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);
  const [selectedBox, setSelectedBox] = useState<0 | 1 | 2 | 3>(
    takenBoxes.some((b) => b.boxNumber === defaultBoxNumber)
      ? defaultBoxNumber
      : takenBoxes[0]?.boxNumber || 1
  );
  const [selectedCaregiverIds, setSelectedCaregiverIds] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (isOpen) {
      const currentTodayKey = getTodayKey(new Date());
      const currentTaken = boxes
        .filter((b) => b.lastStatus === 'taken' && b.lastTakenDate === currentTodayKey)
        .sort((a, b) => a.boxNumber - b.boxNumber);
      const nextDefault = currentTaken.some((b) => b.boxNumber === defaultBoxNumber)
        ? defaultBoxNumber
        : currentTaken[0]?.boxNumber || 1;
      setSelectedBox(nextDefault);
      setSelectedCaregiverIds(caregivers.map((c) => c.caregiverId));
      setCapturedPreview(null);
      setErrorMsg(null);
      setCameraError(null);
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [isOpen, defaultBoxNumber, caregivers, boxes]);

  const startCamera = async () => {
    setCameraError(null);
    setErrorMsg(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Live browser camera is unavailable. Use "Camera App / Upload" below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      }, 60);
    } catch {
      setCameraError('Camera permission denied or unavailable. Use "Camera App / Upload" below.');
    }
  };

  const handleCaptureFrame = async () => {
    if (!videoRef.current) return;
    const video = videoRef.current;
    const w = video.videoWidth || 800;
    const h = video.videoHeight || 600;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, w, h);
    const raw = canvas.toDataURL('image/jpeg', 0.85);
    const compressed = await compressImageDataUrl(raw);
    stopCamera();
    setCapturedPreview(compressed);
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setErrorMsg('Please capture or choose a JPEG, PNG, or WebP photo.');
      return;
    }
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const compressed = await compressImageDataUrl(String(reader.result));
        stopCamera();
        setCapturedPreview(compressed);
      };
      reader.readAsDataURL(file);
    } catch {
      setErrorMsg('Could not load selected photo.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const toggleRecipient = (caregiverId: string) => {
    setErrorMsg(null);
    setSelectedCaregiverIds((prev) =>
      prev.includes(caregiverId) ? prev.filter((id) => id !== caregiverId) : [...prev, caregiverId]
    );
  };

  const handleSend = async () => {
    if (!capturedPreview) return;
    setErrorMsg(null);
    const matchedBox = takenBoxes.find((b) => b.boxNumber === selectedBox);
    if (!matchedBox) {
      setErrorMsg('Please confirm a medicine dose as Taken before sharing a photo.');
      return;
    }

    const recipientIds = selectedCaregiverIds;

    if (caregivers.length > 0 && recipientIds.length === 0) {
      setErrorMsg('Please select at least one approved family member to receive this photo.');
      return;
    }

    const medicineName = matchedBox.medicineName;

    setSending(true);
    try {
      await onSharePhoto({
        dataUrl: capturedPreview,
        boxNumber: matchedBox.boxNumber,
        medicineName,
        selectedCaregiverUids: recipientIds,
      });
      stopCamera();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send confirmation photo.');
    } finally {
      setSending(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-photo-title"
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-3xl border border-slate-200 max-w-xl w-full p-6 md:p-7 space-y-5 shadow-xl my-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg mb-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              Optional · Auto-Deletes After 1 Hour
            </span>
            <h2 id="share-photo-title" className="text-2xl font-bold text-slate-900">
              Share Medicine Photo
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Optionally capture a photo of your medicine or box to reassure family members. You can always confirm medicine without taking a photo.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Cancel photo sharing"
            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Camera Capture or Preview Stage */}
        {takenBoxes.length === 0 ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm font-medium text-amber-900">
            Confirm at least one medicine box as <strong>Taken</strong> first. Optional photo sharing is only available after taking a scheduled medicine.
          </div>
        ) : (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-4">
          {capturedPreview ? (
            <div className="space-y-3">
              <div className="text-sm font-semibold text-slate-800">Photo Preview</div>
              <img
                src={capturedPreview}
                alt="Medicine confirmation preview"
                className="w-full max-h-72 object-contain rounded-xl bg-slate-900"
              />
              <button
                type="button"
                onClick={() => {
                  setCapturedPreview(null);
                  void startCamera();
                }}
                className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold inline-flex items-center gap-2 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Retake Photo
              </button>
            </div>
          ) : cameraActive ? (
            <div className="space-y-3">
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full max-h-72 rounded-xl bg-slate-900 object-cover"
              />
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void handleCaptureFrame()}
                  className="flex-1 min-h-[52px] rounded-xl bg-[#1D6FE8] text-white font-bold text-base flex items-center justify-center gap-2 hover:bg-blue-700 cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  Take Photo
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="min-h-[52px] px-4 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-sm cursor-pointer"
                >
                  Close Camera
                </button>
              </div>
            </div>
          ) : (
            <div className="py-4 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-blue-50 border border-blue-200 text-[#1D6FE8] flex items-center justify-center mx-auto">
                <Camera className="w-7 h-7" />
              </div>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="min-h-[52px] px-5 rounded-xl bg-[#1D6FE8] text-white font-bold text-base flex items-center justify-center gap-2 hover:bg-blue-700 cursor-pointer"
                >
                  <Camera className="w-5 h-5" />
                  Take Photo
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[52px] px-5 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-base flex items-center justify-center gap-2 hover:bg-slate-100 cursor-pointer"
                >
                  <Upload className="w-5 h-5" />
                  Camera App / Photo
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={(e) => void handleFilePicked(e)}
                  className="hidden"
                />
              </div>
              {cameraError && (
                <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
                  {cameraError}
                </p>
              )}
            </div>
          )}
        </div>
        )}

        {/* Box Association & Family Recipient Selector */}
        {capturedPreview && takenBoxes.length > 0 && (
          <div className="space-y-4">
            <div>
              <label htmlFor="share-box-select" className="block text-sm font-semibold text-slate-800 mb-1.5">
                Confirmed Taken Medicine Box
              </label>
              <select
                id="share-box-select"
                value={selectedBox}
                onChange={(e) => setSelectedBox(Number(e.target.value) as 1 | 2 | 3)}
                className="w-full min-h-[48px] rounded-xl border border-slate-300 bg-white px-3.5 text-base font-medium text-slate-900"
              >
                {takenBoxes.map((box) => (
                  <option key={box.boxNumber} value={box.boxNumber}>
                    Box {box.boxNumber} ({box.periodLabel}) — {box.medicineName} (Taken)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <span className="text-sm font-semibold text-slate-800 flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#1D6FE8]" />
                  Select Approved Family Members ({selectedCaregiverIds.length} of {caregivers.length})
                </span>
                {caregivers.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedCaregiverIds(caregivers.map((c) => c.caregiverId))}
                      className={`text-xs font-semibold px-2.5 py-1 rounded-lg border cursor-pointer ${
                        selectedCaregiverIds.length === caregivers.length
                          ? 'bg-[#1D6FE8] text-white border-[#1D6FE8]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedCaregiverIds([])}
                      className="text-xs font-semibold px-2.5 py-1 rounded-lg border bg-white text-slate-700 border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                )}
              </div>

              {caregivers.length === 0 ? (
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">
                  No approved family members are linked yet. Link family members in the Family tab using your Care Code; until then, this 1-hour photo stays private to {patientSpace.patientName}&apos;s space.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {caregivers.map((cg) => {
                    const checked = selectedCaregiverIds.includes(cg.caregiverId);
                    return (
                      <button
                        key={cg.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleRecipient(cg.caregiverId)}
                        className={`min-h-[46px] px-3.5 rounded-xl border text-left flex items-center justify-between gap-2 text-sm cursor-pointer transition-colors ${
                          checked
                            ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">
                          {cg.caregiverName} ({cg.relationship})
                        </span>
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 flex items-center gap-2.5 text-xs font-medium text-[#1D6FE8]">
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                Private access only · Automatically deleted from storage and Firestore after exactly 1 hour.
              </span>
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm font-medium text-red-800">
            {errorMsg}
          </div>
        )}

        {/* Explicit Send Photo / Cancel Actions */}
        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          <button
            type="button"
            disabled={!capturedPreview || sending || takenBoxes.length === 0}
            onClick={() => void handleSend()}
            className="flex-1 min-h-[54px] rounded-xl bg-emerald-600 text-white font-bold text-lg flex items-center justify-center gap-2 hover:bg-emerald-700 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <Send className="w-5 h-5" />
            {sending ? 'Sending Photo...' : 'Send Photo'}
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="min-h-[54px] px-6 rounded-xl border border-slate-300 bg-white text-slate-800 font-bold text-base hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};
