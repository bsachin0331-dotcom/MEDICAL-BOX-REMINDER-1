import React, { useState } from 'react';
import { Camera, Clock, Lock, Trash2 } from 'lucide-react';
import type { PhotoShare } from '../types/medicine';

interface PhotoShareViewerProps {
  now: Date;
  photoShares: PhotoShare[];
  currentUid: string;
  isPatientOwner: boolean;
  onDeletePhotoShare: (share: PhotoShare) => Promise<void>;
}

export function formatOneHourCountdown(expiresAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
  if (diffSec <= 0) return 'Photo Expired';
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s remaining`;
}

export const PhotoShareViewer: React.FC<PhotoShareViewerProps> = ({
  now,
  photoShares,
  currentUid,
  isPatientOwner,
  onDeletePhotoShare,
}) => {
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const nowMs = now.getTime();

  const visibleShares = photoShares.filter(
    (s) => isPatientOwner || s.recipientUids.includes(currentUid)
  );

  return (
    <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
          <Camera className="w-5 h-5 text-[#1D6FE8]" />
          Shared Medicine Photos (1-Hour Limit)
        </h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Private to {isPatientOwner ? 'you and the approved family members you selected' : 'selected approved family members'}. Photos automatically expire and delete 1 hour after sharing.
        </p>
      </div>

      {visibleShares.length === 0 ? (
        <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 text-center text-slate-600">
          <p className="text-sm font-medium">
            No active shared medicine photos right now.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleShares.map((share) => {
            const expired = nowMs >= share.expiresAtMs || failedIds[share.id];
            const photoUrl = `/api/temp-photos/${encodeURIComponent(share.photoId)}?token=${encodeURIComponent(
              share.photoToken
            )}`;
            const uploadedStr = new Date(share.uploadedAtMs).toLocaleTimeString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });

            return (
              <div
                key={share.id}
                className={`rounded-2xl border p-4 space-y-3 ${
                  expired ? 'bg-slate-50 border-slate-200' : 'bg-[#F7FAFC] border-blue-200'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      {share.boxNumber > 0 ? `Box ${share.boxNumber} · ` : ''}
                      {share.medicineName}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      Uploaded at {uploadedStr}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-bold font-mono-tabular px-2.5 py-1 rounded-lg ${
                      expired
                        ? 'bg-red-50 text-red-700 border border-red-200'
                        : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    {formatOneHourCountdown(share.expiresAtMs, nowMs)}
                  </span>
                </div>

                {expired ? (
                  <div className="rounded-xl bg-white border border-slate-200 p-6 text-center space-y-2">
                    <Lock className="w-7 h-7 text-slate-400 mx-auto" />
                    <div className="text-base font-bold text-slate-800">Photo Expired</div>
                    <p className="text-xs text-slate-500">
                      This medicine confirmation photo reached its 1-hour limit and is no longer accessible.
                    </p>
                  </div>
                ) : (
                  <img
                    src={photoUrl}
                    alt={`Temporary medicine photo for ${share.medicineName}`}
                    referrerPolicy="no-referrer"
                    onError={() => setFailedIds((prev) => ({ ...prev, [share.id]: true }))}
                    className="w-full max-h-64 object-cover rounded-xl border border-slate-200 bg-slate-900"
                  />
                )}

                {isPatientOwner && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void onDeletePhotoShare(share)}
                      className="min-h-[38px] px-3 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete Photo Now
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
