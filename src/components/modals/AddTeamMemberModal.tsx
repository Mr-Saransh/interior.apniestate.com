// ==============================================================================
// APNI ESTATE INTERIORS - EMAIL-ONLY TEAM INVITATION MODAL
// Sends invitation email via Zoho SMTP (no temporary passwords).
// Enforces plan team limits:
// - Standard / Trial: max 2 accounts
// - Professional: max 3 accounts
// - Prime: max 5 accounts
// ==============================================================================

import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';
import {
  getPlanTeamLimit,
  getPlanDisplayName,
  getNextPlanUpgrade
} from '../../utils/teamLimits';
import {
  X,
  UserPlus,
  Mail,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  FolderKanban,
  Send
} from 'lucide-react';

interface AddTeamMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AddTeamMemberModal: React.FC<AddTeamMemberModalProps> = ({ isOpen, onClose }) => {
  const { inviteTeamMember, teamMembers, projects, setIsPricingModalOpen } = useApp();
  const { organization, currentUser, profile, isDemoMode } = useAuth();

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('designer');
  const [selectedProjectId, setSelectedProjectId] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    email: string;
    role: string;
    alreadyRegistered: boolean;
    message: string;
  } | null>(null);

  if (!isOpen) return null;

  const currentPlan = organization?.plan || currentUser?.plan || 'standard';
  const planLimit = getPlanTeamLimit(currentPlan);
  const planName = getPlanDisplayName(currentPlan);
  const nextUpgrade = getNextPlanUpgrade(currentPlan);

  // Count active non-owner members + pending invites against plan quota
  const usedTeamSlots = teamMembers.filter(
    (m) => m.role !== 'owner' && m.id !== profile?.id && m.id !== currentUser?.id
  ).length;
  const isLimitReached = !isDemoMode && usedTeamSlots >= planLimit;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLimitReached) return;

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    if (cleanEmail === currentUser?.email?.toLowerCase()) {
      setError('You are already part of this workspace.');
      return;
    }

    setLoading(true);
    setError(null);

    const chosenProject = projects.find((p) => p.id === selectedProjectId);

    try {
      const res = await inviteTeamMember({
        email: cleanEmail,
        role,
        projectId: chosenProject?.id || null,
        projectName: chosenProject?.name || null
      });

      setSuccessInfo({
        email: cleanEmail,
        role,
        alreadyRegistered: res.alreadyRegistered,
        message: res.message
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to send invitation.');
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    setEmail('');
    setRole('designer');
    setSelectedProjectId('');
    setError(null);
    setSuccessInfo(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div
        className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shadow-sm">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Invite Team Member</h2>
              <p className="text-xs text-slate-500">Add a collaborator simply using their email</p>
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
                  {usedTeamSlots} of {planLimit} Team Seats
                </span>
              </div>
              <span className={`text-[11px] font-bold ${isLimitReached ? 'text-amber-600' : 'text-emerald-600'}`}>
                {isLimitReached ? 'Quota Reached' : `${Math.max(0, planLimit - usedTeamSlots)} Slot${planLimit - usedTeamSlots === 1 ? '' : 's'} Left`}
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
              <span>Standard: 2 max</span>
              <span>Pro: 3 max</span>
              <span>Prime: 5 max</span>
            </div>
          </div>

          {successInfo ? (
            <div className="space-y-5 py-2 animate-fadeIn text-center">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto shadow-sm">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-slate-900">Invitation Sent!</h3>
                <p className="text-xs text-slate-600 max-w-sm mx-auto leading-relaxed">
                  {successInfo.message}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-100 text-xs text-blue-900 text-left space-y-1">
                <div className="font-bold">How they access your workspace:</div>
                {successInfo.alreadyRegistered ? (
                  <p className="text-[11px] text-blue-800 leading-relaxed">
                    <strong>{successInfo.email}</strong> already has an account — this project is now available in their <strong>top-right profile dropdown</strong> immediately upon sign in!
                  </p>
                ) : (
                  <p className="text-[11px] text-blue-800 leading-relaxed">
                    They simply click the link in their email to <strong>create their own account with Email OTP</strong>. Once signed in, this workspace opens automatically from their top-right profile menu.
                  </p>
                )}
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSuccessInfo(null);
                    setEmail('');
                  }}
                  className="flex-1 py-2.5 px-4 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
                >
                  Invite Another Email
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
                <h3 className="text-sm font-bold text-amber-900">Team Account Limit Reached</h3>
                <p className="text-xs text-amber-800 leading-relaxed max-w-sm mx-auto">
                  Your current <strong>{planName}</strong> allows up to <strong>{planLimit} team accounts</strong>.
                </p>
              </div>

              {nextUpgrade && (
                <div className="bg-white p-3.5 rounded-xl border border-amber-200 text-xs text-slate-700 flex items-center justify-between">
                  <div className="text-left">
                    <span className="font-bold text-slate-900 block">Upgrade to {nextUpgrade.nextPlan}</span>
                    <span className="text-slate-500 text-[11px]">Unlocks up to {nextUpgrade.nextLimit} team accounts</span>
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
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-500 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {/* Email ONLY */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  <span>Collaborator Email Address *</span>
                </label>
                <input
                  type="email"
                  required
                  autoFocus
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="teammate@studio.com"
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                />
              </div>

              {/* Workspace Role */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                  <span>Workspace Role *</span>
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors bg-white font-semibold text-slate-800 cursor-pointer"
                >
                  <option value="designer">Interior Designer (Projects, BOQ &amp; Plans)</option>
                  <option value="supervisor">Site Supervisor (Site Logs, Materials &amp; Photos)</option>
                  <option value="admin">Studio Administrator (Full Studio Management)</option>
                  <option value="member">Staff Member (General Workspace Access)</option>
                </select>
              </div>

              {/* Optional Project Highlight */}
              {projects.length > 0 && (
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <FolderKanban className="w-3.5 h-3.5 text-slate-400" />
                    <span>Project Focus (Optional)</span>
                  </label>
                  <select
                    value={selectedProjectId}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors bg-white font-semibold text-slate-800 cursor-pointer"
                  >
                    <option value="">All Projects in {organization?.name || 'Studio'}</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 text-[11px] text-blue-900 leading-relaxed">
                We email an invitation link to this address. They set their own account &amp; password (or use their existing account) and select this project directly from their top-right profile menu.
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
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
                      <span>Sending Invite...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Send Email Invitation</span>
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
