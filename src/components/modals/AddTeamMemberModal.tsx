// ==============================================================================
// APNI ESTATE INTERIORS - CREATE TEAM LICENSE (ID & PASSWORD) MODAL
// Admin creates an Email ID + 8-char Password directly for a team member.
// Enforces plan license caps:
// - Standard / Trial: max 2 licenses
// - Professional: max 3 licenses
// - Prime: max 5 licenses
// ==============================================================================

import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';
import {
  getPlanTeamLimit,
  getPlanDisplayName,
  getNextPlanUpgrade,
  generate8CharPassword
} from '../../utils/teamLimits';
import {
  X,
  UserPlus,
  Mail,
  User,
  KeyRound,
  Phone,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  RefreshCw,
  Copy,
  Check
} from 'lucide-react';

interface AddTeamMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AddTeamMemberModal: React.FC<AddTeamMemberModalProps> = ({ isOpen, onClose }) => {
  const { createTeamLicense, teamMembers, setIsPricingModalOpen } = useApp();
  const { organization, currentUser, profile, isDemoMode } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('designer');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState(() => generate8CharPassword());

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [successInfo, setSuccessInfo] = useState<{
    email: string;
    fullName: string;
    password: string;
    role: string;
    studioName: string;
    emailSent: boolean;
    message: string;
  } | null>(null);

  if (!isOpen) return null;

  const currentPlan = organization?.plan || currentUser?.plan || 'standard';
  const planLimit = getPlanTeamLimit(currentPlan);
  const planName = getPlanDisplayName(currentPlan);
  const nextUpgrade = getNextPlanUpgrade(currentPlan);

  const usedTeamSlots = teamMembers.filter(
    (m) => m.role !== 'owner' && m.id !== profile?.id && m.id !== currentUser?.id
  ).length;
  const isLimitReached = !isDemoMode && usedTeamSlots >= planLimit;

  const handleRegenerate = () => {
    setPassword(generate8CharPassword());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLimitReached) return;

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password.trim();

    if (!cleanName) {
      setError('Please enter the team member’s full name.');
      return;
    }
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (cleanEmail === currentUser?.email?.toLowerCase()) {
      setError('You are already the Studio Owner for this company.');
      return;
    }
    if (cleanPass.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await createTeamLicense({
        email: cleanEmail,
        fullName: cleanName,
        role,
        password: cleanPass,
        phone: phone.trim() || undefined
      });

      setSuccessInfo({
        email: res.email,
        fullName: res.fullName,
        password: res.password,
        role: res.role,
        studioName: res.studioName,
        emailSent: res.emailSent,
        message: res.message
      });
    } catch (err: any) {
      setError(err?.message || 'Could not create team member license.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCredentials = () => {
    if (!successInfo) return;
    const text = `Company: ${successInfo.studioName}\nURL: https://interior.apniestate.com\nLogin ID: ${successInfo.email}\nPassword: ${successInfo.password}`;
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const resetForm = () => {
    setFullName('');
    setEmail('');
    setPhone('');
    setRole('designer');
    setPassword(generate8CharPassword());
    setError(null);
    setCopied(false);
    setSuccessInfo(null);
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div
        className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shadow-sm">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Create Team ID &amp; Password</h2>
              <p className="text-xs text-slate-500">Issue a direct login license — no payment needed for teammates</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Plan Quota Bar */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-800">{planName}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  {usedTeamSlots} of {planLimit} Licenses
                </span>
              </div>
              <span className={`text-[11px] font-bold ${isLimitReached ? 'text-amber-600' : 'text-emerald-600'}`}>
                {isLimitReached ? 'License Cap Reached' : `${Math.max(0, planLimit - usedTeamSlots)} Slot${planLimit - usedTeamSlots === 1 ? '' : 's'} Left`}
              </span>
            </div>

            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
              <div
                className={`h-full transition-all duration-300 rounded-full ${
                  isLimitReached ? 'bg-amber-500' : 'bg-blue-600'
                }`}
                style={{ width: `${Math.min(100, (usedTeamSlots / planLimit) * 100)}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
              <span>Standard: 2 licenses</span>
              <span>Professional: 3 licenses</span>
              <span>Prime: 5 licenses</span>
            </div>
          </div>

          {successInfo ? (
            <div className="space-y-4 py-1 animate-fadeIn">
              <div className="text-center space-y-1.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto shadow-sm">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Member License Active!</h3>
                <p className="text-xs text-slate-600 max-w-sm mx-auto">
                  {successInfo.message}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-900 text-slate-100 space-y-2.5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="font-bold text-blue-300">{successInfo.studioName}</span>
                  <span className="uppercase text-[10px] font-bold bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded">
                    {successInfo.role}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Login ID:</span>
                  <span className="font-mono font-bold text-white">{successInfo.email}</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400">Password:</span>
                  <span className="font-mono font-bold text-amber-300 text-sm tracking-wider">{successInfo.password}</span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCredentials}
                  className="w-full mt-2 py-2 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied ID & Password!' : 'Copy Credentials'}</span>
                </button>
              </div>

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-[11px] text-blue-900 leading-relaxed">
                {isDemoMode ? (
                  <span><strong>Demo Preview Only:</strong> In Demo Mode (<code>apni@gmail.com</code>), teammates are previewed in this session only and cannot log in separately. Sign in with a real studio account to issue live credentials.</span>
                ) : (
                  <span><strong>{successInfo.fullName}</strong> can sign in immediately without any payment or approval gate. You can revoke this ID &amp; password anytime from Team Settings.</span>
                )}
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={resetForm}
                  className="flex-1 py-2.5 px-4 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  Create Another ID
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="flex-1 py-2.5 px-4 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-md transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          ) : isLimitReached ? (
            <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-center space-y-4 my-2">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-amber-900">Team License Limit Reached</h3>
                <p className="text-xs text-amber-800 leading-relaxed max-w-sm mx-auto">
                  Your current <strong>{planName}</strong> includes up to <strong>{planLimit} team licenses</strong>. Revoke an unused license or upgrade your plan to add more.
                </p>
              </div>

              {nextUpgrade && (
                <div className="bg-white p-3.5 rounded-xl border border-amber-200 text-xs text-slate-700 flex items-center justify-between">
                  <div className="text-left">
                    <span className="font-bold text-slate-900 block">Upgrade to {nextUpgrade.nextPlan}</span>
                    <span className="text-slate-500 text-[11px]">Unlocks {nextUpgrade.nextLimit} licenses &amp; {nextUpgrade.nextProjectLimit} projects</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      setIsPricingModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm transition-colors cursor-pointer"
                  >
                    <span>Upgrade</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={handleClose}
                className="text-xs font-semibold text-slate-500 hover:text-slate-700 underline cursor-pointer"
              >
                Close Window
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-500 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-slate-400" />
                    <span>Member Full Name *</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Riya Kapoor"
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-slate-400" />
                    <span>Phone (Optional)</span>
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98201 00000"
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  <span>Login ID (Email Address) *</span>
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teammate@studio.com"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 transition-colors"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-slate-400" />
                  <span>8-Character Password *</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="flex-1 px-3.5 py-2.5 text-xs font-mono font-bold tracking-wider rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={handleRegenerate}
                    className="px-3 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
                    title="Generate new 8-character password"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Regenerate</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                  <span>Workspace Role *</span>
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 bg-white font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="designer">Interior Designer (Projects, BOQ &amp; Plans)</option>
                  <option value="supervisor">Site Supervisor (Site Logs, Materials &amp; Photos)</option>
                  <option value="admin">Studio Administrator (Full Studio Management)</option>
                  <option value="member">Staff Member (General Workspace Access)</option>
                </select>
              </div>

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-[11px] text-blue-900 leading-relaxed">
                {isDemoMode ? (
                  <span><strong>Demo Studio Preview:</strong> Creating a team entry here previews the UI inside <code>apni@gmail.com</code> Demo Mode only. Sign in with a company owner account to issue real login IDs &amp; passwords.</span>
                ) : (
                  <span>This member can sign in directly at <strong>interior.apniestate.com</strong> — no subscription payment required. Even if another studio uses the same email, different passwords open each studio cleanly (or let them choose if passwords match).</span>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-md transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Creating License...</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Create ID &amp; Email Credentials</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
