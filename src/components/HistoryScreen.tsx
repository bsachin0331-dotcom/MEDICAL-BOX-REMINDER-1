import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Download, Edit3, History } from 'lucide-react';
import type { MedicineLog } from '../types/medicine';
import { formatTime12h } from './DashboardScreen';

interface HistoryScreenProps {
  logs: MedicineLog[];
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({ logs }) => {
  const [boxFilter, setBoxFilter] = useState<'all' | 1 | 2 | 3>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'taken' | 'delayed' | 'edited' | 'missed' | 'snoozed'>('all');

  const filtered = useMemo(() => {
    return logs.filter((log) => {
      if (boxFilter !== 'all' && log.boxNumber !== boxFilter) return false;
      if (statusFilter !== 'all' && log.status !== statusFilter) return false;
      return true;
    });
  }, [logs, boxFilter, statusFilter]);

  const handleExportCsv = () => {
    const headers = ['Date', 'Box', 'Period', 'Medicine', 'Scheduled Time', 'Status', 'Confirmed By', 'Notes'];
    const rows = filtered.map((l) => [
      l.dateKey,
      `Box ${l.boxNumber}`,
      l.periodLabel,
      `"${l.medicineName.replace(/"/g, '""')}"`,
      l.scheduledTime,
      l.status,
      l.confirmedBy,
      `"${l.notes.replace(/"/g, '""')}"`,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medicine-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-slate-900">
            Medicine Confirmation History
          </h1>
          <p className="text-base text-slate-600 mt-1">
            Complete audit log of mobile confirmations, caregiver updates, and ESP32 push-button presses.
          </p>
        </div>

        <button
          onClick={handleExportCsv}
          disabled={filtered.length === 0}
          className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-slate-800 font-semibold text-sm flex items-center gap-2 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Download CSV
        </button>
      </div>

      {/* Interactive Filter Controls */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
          {(['all', 1, 2, 3] as const).map((b) => (
            <button
              key={String(b)}
              onClick={() => setBoxFilter(b)}
              className={`px-3 py-1.5 text-sm font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                boxFilter === b ? 'bg-[#1D6FE8] text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {b === 'all' ? 'All Boxes' : `Box ${b}`}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl flex-wrap">
          {(['all', 'taken', 'delayed', 'edited', 'missed', 'snoozed'] as const).map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-sm font-semibold rounded-lg capitalize transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === st ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st === 'all' ? 'All Statuses' : st === 'edited' ? 'Schedule Edited' : st}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-12 text-center text-slate-500">
            <History className="w-8 h-8 mx-auto mb-2 text-slate-300" />
            <p className="text-base font-medium text-slate-700">No matching history records</p>
            <p className="text-sm mt-1">
              Confirm a medicine reminder on the Dashboard or via the ESP32 push button to create your first record.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3.5 px-5">Date &amp; Time</th>
                  <th className="py-3.5 px-5">Compartment</th>
                  <th className="py-3.5 px-5">Medicine</th>
                  <th className="py-3.5 px-5">Status</th>
                  <th className="py-3.5 px-5">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-4 px-5 font-mono-tabular text-slate-800 whitespace-nowrap">
                      {log.dateKey} · {formatTime12h(log.scheduledTime)}
                    </td>
                    <td className="py-4 px-5 font-semibold text-slate-900 whitespace-nowrap">
                      Box {log.boxNumber} ({log.periodLabel})
                    </td>
                    <td className="py-4 px-5 text-slate-900 font-medium">
                      <div>{log.medicineName}</div>
                      {log.notes && <div className="text-xs text-slate-500">{log.notes}</div>}
                    </td>
                    <td className="py-4 px-5 whitespace-nowrap">
                      {log.status === 'taken' ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                          <CheckCircle2 className="w-4 h-4" />
                          Taken
                        </span>
                      ) : log.status === 'delayed' ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800">
                          <Clock className="w-4 h-4" />
                          Delayed (Past Schedule)
                        </span>
                      ) : log.status === 'edited' ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#1D6FE8]">
                          <Edit3 className="w-4 h-4" />
                          Schedule Edited (Reset to Pending)
                        </span>
                      ) : log.status === 'missed' ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-red-700">
                          <AlertCircle className="w-4 h-4" />
                          Unconfirmed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                          <Clock className="w-4 h-4" />
                          Snoozed
                        </span>
                      )}
                    </td>
                    <td className="py-4 px-5 text-slate-600 whitespace-nowrap">
                      {log.confirmedBy === 'esp32'
                        ? 'ESP32 Physical Button'
                        : log.confirmedBy === 'caregiver'
                          ? 'Family Caregiver'
                          : 'Mobile / Web App'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
