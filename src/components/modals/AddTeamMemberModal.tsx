// ==============================================================================
// APNI ESTATE INTERIORS - ADD TEAM MEMBER MODAL
// Multi-tenant team account invitation with subscription quota enforcement:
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
  User, 
  Phone, 
  ShieldCheck, 
  CheckCircle2, 
  AlertCircle, 
  Copy, 
  Check, 
  Sparkles, 
  Lock,
  ArrowRight
} from 'lucide-react';

interface AddTeamMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AddTeamMemberModal: React.FC<AddTeamMemberModalProps> = ({ isOpen, onClose }) => {
  const { addTeamMember, teamMembers, setIsPricingModalOpen } = useApp();
  const { organization, currentUser, profile } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('designer');
  const [phone, setPhone] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successData, setSuccessData] = useState<{
    email: string;
    tempPassword: string;
    fullName: string;
    role: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const currentPlan = organization?.plan || currentUser?.plan || 'standard';
  const planLimit = getPlanTeamLimit(currentPlan);
  const planName = getPlanDisplayName(currentPlan);
  const nextUpgrade = getNextPlanUpgrade(currentPlan);

  // Count non-owner created members
  const createdMembers = teamMembers.filter(
    (m) => m.role !== 'owner' && m.id !== profile?.id && m.id !== currentUser?.id
  );
  const currentCount = createdMembers.length;
  const isLimitReached = currentCount >= planLimit;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLimitReached) return;

    if (!fullName.trim()) {
      setError('Please provide the full name of the team member.');
      return;
    }

    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await addTeamMember({
        fullName: fullName.trim(),
        email: email.trim().toLowerCase(),
        role,
        phone: phone.trim()
      });

      setSuccessData({
        email: email.trim().toLowerCase(),
        tempPassword: res.tempPassword,
        fullName: fullName.trim(),
        role
      });
    } catch (err: any) {
      setError(err?.message || 'Failed to create team member.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCredentials = () => {
    if (!successData) return;
    const text = `Apni Estate Interiors Login Details\nWorkspace: https://interior.apniestate.com\nEmail: ${successData.email}\nTemporary Password: ${successData.tempPassword}\nRole: ${successData.role}\n\nPlease log in and change your password.`;
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleClose = () => {
    setFullName('');
    setEmail('');
    setPhone('');
    setRole('designer');
    setError(null);
    setSuccessData(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fadeIn">
      <div 
        className="bg-white rounded-3xl shadow-2xl border border-slate-100 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shadow-sm">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Add Team Member</h2>
              <p className="text-xs text-slate-500">Collaborate with staff across your studio workspace</p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Plan Quota Indicator Bar */}
          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-800">{planName}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                  {currentCount} of {planLimit} Accounts
                </span>
              </div>
              <span className={`text-[11px] font-bold ${isLimitReached ? 'text-amber-600' : 'text-emerald-600'}`}>
                {isLimitReached ? 'Quota Reached' : `${planLimit - currentCount} Slot${planLimit - currentCount > 1 ? 's' : ''} Remaining`}
              </span>
            </div>

            {/* Progress line */}
            <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
              <div 
                className={`h-full transition-all duration-300 rounded-full ${
                  isLimitReached ? 'bg-amber-500' : 'bg-blue-600'
                }`}
                style={{ width: `${Math.min(100, (currentCount / planLimit) * 100)}%` }}
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
              <span>Standard: 2 max</span>
              <span>Pro: 3 max</span>
              <span>Prime: 5 max</span>
            </div>
          </div>

          {/* Success View */}
          {successData ? (
            <div className="space-y-5 py-2 animate-fadeIn">
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto shadow-sm">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900">Team Member Invited!</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Login credentials and workspace instructions have been sent to <strong>{successData.email}</strong>.
                </p>
              </div>

              {/* Credentials Box */}
              <div className="p-4 rounded-2xl bg-blue-50/60 border border-blue-100 space-y-3">
                <div className="flex items-center justify-between text-xs font-bold text-blue-900">
                  <span>Generated Credentials</span>
                  <button
                    onClick={handleCopyCredentials}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-800 bg-white px-2.5 py-1 rounded-lg border border-blue-200 shadow-sm"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Details</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="bg-white p-2.5 rounded-xl border border-blue-100">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Email</span>
                    <span className="font-semibold text-slate-800 truncate block">{successData.email}</span>
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-blue-100">
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">Role</span>
                    <span className="font-semibold text-slate-800 capitalize block">{successData.role}</span>
                  </div>
                </div>

                <div className="bg-white p-3 rounded-xl border border-blue-200 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase font-bold block">8-Char Temporary Password</span>
                    <span className="font-mono text-base font-extrabold tracking-widest text-blue-700">{successData.tempPassword}</span>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                    Must change on login
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSuccessData(null);
                    setFullName('');
                    setEmail('');
                    setPhone('');
                  }}
                  className="flex-1 py-2.5 px-4 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
                >
                  Invite Another Member
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="flex-1 py-2.5 px-4 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-md transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          ) : isLimitReached ? (
            /* Limit Reached Upgrade Prompt */
            <div className="p-5 rounded-2xl bg-amber-50 border border-amber-200 text-center space-y-4 my-2">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-amber-900">Subscription Account Limit Reached</h3>
                <p className="text-xs text-amber-800 leading-relaxed max-w-sm mx-auto">
                  Your current <strong>{planName}</strong> allows up to <strong>{planLimit} team accounts</strong>. You have already created {currentCount} accounts.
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
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm transition-colors"
                  >
                    <span>Upgrade</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-700 underline"
                >
                  Close Window
                </button>
              </div>
            </div>
          ) : (
            /* Invitation Form */
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                  <span>{error}</span>
                </div>
              )}

              {/* Full Name */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  <span>Full Name *</span>
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Vikram Sharma"
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                />
              </div>

              {/* Email */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-slate-400" />
                  <span>Email Address *</span>
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="e.g. vikram@studio.com"
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                />
              </div>

              {/* Role Selection */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                  <span>Workspace Role *</span>
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors bg-white font-semibold text-slate-800"
                >
                  <option value="admin">Studio Administrator (Full Management)</option>
                  <option value="designer">Interior Designer (Projects, BOQ & Plans)</option>
                  <option value="supervisor">Site Supervisor (Site Logs, Materials & Photos)</option>
                  <option value="member">Staff Member (General Workspace Access)</option>
                </select>
              </div>

              {/* Phone (Optional) */}
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-slate-400" />
                  <span>Phone Number (Optional)</span>
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +91 98201 12345"
                  className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition-colors"
                />
              </div>

              {/* Security Hint */}
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-100 flex items-start gap-2.5 text-xs text-blue-900">
                <Lock className="w-4 h-4 shrink-0 text-blue-600 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  Web automatically generates a secure <strong>8-character temporary password</strong> and emails it to the new member. They will be required to change it on their first login.
                </p>
              </div>

              {/* Form Buttons */}
              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-md transition-colors disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      <span>Sending Invitation...</span>
                    </>
                  ) : (
                    <>
                      <Mail className="w-3.5 h-3.5" />
                      <span>Send Invite & Create Account</span>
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
