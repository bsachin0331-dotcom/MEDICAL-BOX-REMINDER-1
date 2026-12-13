import React, { useState } from 'react';
import { CheckCircle2, HeartHandshake, LogIn, ShieldCheck, UserCheck } from 'lucide-react';
import type { UserRole } from '../types/medicine';

interface AuthScreenProps {
  isSigningIn: boolean;
  needsRegistration: boolean;
  defaultName: string;
  authError: string | null;
  onGoogleSignIn: () => Promise<void>;
  onCompleteRegistration: (params: {
    displayName: string;
    role: UserRole;
    careCodeToJoin?: string;
    relationship?: string;
    emergencyPhone?: string;
  }) => Promise<void>;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  isSigningIn,
  needsRegistration,
  defaultName,
  authError,
  onGoogleSignIn,
  onCompleteRegistration,
}) => {
  const [role, setRole] = useState<UserRole>('patient');
  const [displayName, setDisplayName] = useState(defaultName || '');
  const [careCodeToJoin, setCareCodeToJoin] = useState('');
  const [relationship, setRelationship] = useState('Family Caregiver');
  const [emergencyPhone, setEmergencyPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = displayName.trim();
    if (trimmedName.length < 2) {
      setFormError('Please enter your full name.');
      return;
    }
    if (role === 'caregiver' && careCodeToJoin.trim().length < 6) {
      setFormError('Please enter the 6-character Caregiver Code shared by your elderly family member.');
      return;
    }
    setSubmitting(true);
    try {
      await onCompleteRegistration({
        displayName: trimmedName.slice(0, 100),
        role,
        careCodeToJoin: role === 'caregiver' ? careCodeToJoin.trim().toUpperCase() : undefined,
        relationship: role === 'caregiver' ? relationship.trim().slice(0, 50) : undefined,
        emergencyPhone: emergencyPhone.trim().slice(0, 32),
      });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to finish registration.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7FAFC] flex items-center justify-center p-4 md:p-8">
      <div className="max-w-5xl w-full bg-white rounded-3xl border border-slate-200 overflow-hidden grid grid-cols-1 lg:grid-cols-2 items-stretch shadow-sm">
        {/* Left Brand & Product Visual */}
        <div className="bg-gradient-to-br from-[#EFF6FF] via-white to-[#ECFDF5] p-8 md:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-200">
          <div>
            <p className="text-sm font-semibold text-[#1D6FE8] mb-2">
              Smart 3-Box Medicine Reminder System
            </p>
            <h1 className="text-3xl font-bold text-slate-900 tracking-tight mb-4 text-balance">
              Clear, dependable daily medicine care.
            </h1>
            <p className="text-base text-slate-600 leading-relaxed mb-6">
              Built for elderly comfort with large readable controls, real-time audio and mobile reminders, family caregiver updates, and live ESP32 hardware box synchronization.
            </p>
          </div>

          <div className="rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 aspect-[16/9] mb-6">
            <img
              src="/src/assets/images/elderly_care_welcome_1795758698216.jpg"
              alt="Older adult checking daily medicine schedule with smartphone and 3-compartment pill organizer"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-700">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>3 Daily Compartments</span>
            </div>
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>ESP32 + DS3231 RTC Sync</span>
            </div>
          </div>
        </div>

        {/* Right Login / Registration Form */}
        <div className="p-8 md:p-10 flex flex-col justify-center">
          {!needsRegistration ? (
            <div>
              <h2 className="text-2xl font-bold text-slate-900 mb-2">
                Sign in to Smart Medicine Reminder
              </h2>
              <p className="text-base text-slate-600 mb-8 leading-relaxed">
                Sign in securely with your Google account to manage your 3-box schedule or monitor a loved one&apos;s doses.
              </p>

              {authError && (
                <div className="mb-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-800">
                  {authError}
                </div>
              )}

              <button
                onClick={() => void onGoogleSignIn()}
                disabled={isSigningIn}
                className="w-full min-h-[56px] rounded-xl bg-[#1D6FE8] text-white font-semibold text-lg flex items-center justify-center gap-3 hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <LogIn className="w-5 h-5" />
                {isSigningIn ? 'Signing in...' : 'Continue with Google'}
              </button>

              <div className="mt-8 pt-6 border-t border-slate-100 flex items-start gap-3 text-sm text-slate-600">
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <p>
                  This system only reminds users about schedules entered and verified by them or their caregiver. It never recommends or changes medicine dosages.
                </p>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleRegister(e)} className="space-y-5">
              <div>
                <h2 className="text-2xl font-bold text-slate-900 mb-1">
                  Complete Your Profile
                </h2>
                <p className="text-base text-slate-600">
                  Choose whether you are setting up your own 3-box dispenser or connecting as a family caregiver.
                </p>
              </div>

              {(formError || authError) && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-800">
                  {formError || authError}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRole('patient')}
                  className={`min-h-[64px] rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    role === 'patient'
                      ? 'border-[#1D6FE8] bg-blue-50 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <UserCheck className={`w-5 h-5 mb-1 ${role === 'patient' ? 'text-[#1D6FE8]' : 'text-slate-500'}`} />
                  <div className="font-semibold text-base">Elderly User</div>
                  <div className="text-xs text-slate-600">My 3-box schedule</div>
                </button>

                <button
                  type="button"
                  onClick={() => setRole('caregiver')}
                  className={`min-h-[64px] rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                    role === 'caregiver'
                      ? 'border-emerald-600 bg-emerald-50 text-slate-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <HeartHandshake className={`w-5 h-5 mb-1 ${role === 'caregiver' ? 'text-emerald-600' : 'text-slate-500'}`} />
                  <div className="font-semibold text-base">Family Member</div>
                  <div className="text-xs text-slate-600">Monitor &amp; receive alerts</div>
                </button>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5" htmlFor="reg-name">
                  Full Name
                </label>
                <input
                  id="reg-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={100}
                  required
                  placeholder="e.g., Eleanor Vance"
                  className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D6FE8]"
                />
              </div>

              {role === 'caregiver' ? (
                <>
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5" htmlFor="reg-code">
                      Patient Caregiver Pairing Code
                    </label>
                    <input
                      id="reg-code"
                      type="text"
                      value={careCodeToJoin}
                      onChange={(e) => setCareCodeToJoin(e.target.value.toUpperCase())}
                      maxLength={12}
                      required
                      placeholder="6-character code (e.g., MED492)"
                      className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 font-mono-tabular text-base uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1.5" htmlFor="reg-rel">
                      Relationship
                    </label>
                    <input
                      id="reg-rel"
                      type="text"
                      value={relationship}
                      onChange={(e) => setRelationship(e.target.value)}
                      maxLength={50}
                      placeholder="e.g., Daughter, Son, Nurse"
                      className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label className="block text-sm font-semibold text-slate-800 mb-1.5" htmlFor="reg-phone">
                    Emergency Contact Phone (Optional, private)
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    value={emergencyPhone}
                    onChange={(e) => setEmergencyPhone(e.target.value)}
                    maxLength={32}
                    placeholder="e.g., +1 555 234 5678"
                    className="w-full min-h-[48px] rounded-xl border border-slate-300 px-4 text-base text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1D6FE8]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[52px] rounded-xl bg-[#1D6FE8] text-white font-semibold text-lg hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? 'Setting up care space...' : 'Start Using App'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
