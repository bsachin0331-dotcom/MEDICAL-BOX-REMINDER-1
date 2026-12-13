import React from 'react';
import { Pill, ShieldCheck } from 'lucide-react';

interface SplashScreenProps {
  onContinue: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onContinue }) => {
  return (
    <div className="min-h-screen bg-gradient-to-b from-[#EFF6FF] via-white to-[#ECFDF5] flex flex-col items-center justify-center p-6">
      <div className="max-w-md w-full bg-white rounded-3xl border border-slate-200 p-8 md:p-10 text-center shadow-sm">
        <div className="w-20 h-20 mx-auto rounded-2xl bg-[#1D6FE8] flex items-center justify-center text-white mb-6">
          <Pill className="w-10 h-10" />
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-slate-900 tracking-tight mb-3">
          Smart Medicine Reminder
        </h1>
        <p className="text-base text-slate-600 leading-relaxed mb-8">
          Smart 3-Box Medicine Reminder System for Elderly Care — real-time alarms, family notifications, and ESP32 hardware sync.
        </p>
        <div className="flex items-center justify-center gap-2 text-sm font-medium text-emerald-700 mb-8">
          <ShieldCheck className="w-5 h-5" />
          <span>Morning · Afternoon · Evening Verified Care</span>
        </div>
        <button
          onClick={onContinue}
          className="w-full min-h-[52px] rounded-xl bg-[#1D6FE8] text-white font-semibold text-lg hover:bg-blue-700 transition-colors cursor-pointer"
        >
          Continue
        </button>
      </div>
    </div>
  );
};
