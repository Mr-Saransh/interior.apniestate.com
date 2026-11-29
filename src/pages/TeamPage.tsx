// ==============================================================================
// APNI ESTATE INTERIORS - TEAM & STAFF MANAGEMENT PAGE
// Displays active team members & pending email invitations for active org.
// Enforces plan limits: Standard/Trial (2), Professional (3), Prime (5).
// Strictly isolates demo members to apni@gmail.com Demo Mode.
// ==============================================================================

import React, { useState } from 'react';
import { useApp, isDemoStaffItem } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { UserRole, StaffMember } from '../types';
import { formatDate } from '../utils/formatters';
import {
  getPlanTeamLimit,
  getPlanDisplayName,
  getNextPlanUpgrade
} from '../utils/teamLimits';
import { AddTeamMemberModal } from '../components/modals/AddTeamMemberModal';
import {
  Users,
  ShieldCheck,
  Phone,
  Mail,
  Crown,
  Palette,
  HardHat,
  UserPlus,
  Trash2,
  ArrowUpRight,
  AlertCircle,
  Clock,
  FolderKanban
} from 'lucide-react';

const ROLE_DISPLAY: Record<UserRole, { title: string; badge: string; icon: any }> = {
  owner: { title: 'Owner', badge: 'bg-amber-50 text-amber-800 border-amber-200', icon: Crown },
  admin: { title: 'Admin', badge: 'bg-purple-50 text-purple-800 border-purple-200', icon: ShieldCheck },
  designer: { title: 'Designer', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200', icon: Palette },
  supervisor: { title: 'Supervisor', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200', icon: HardHat },
  member: { title: 'Staff', badge: 'bg-slate-50 text-slate-800 border-slate-200', icon: Users }
};

export const TeamPage: React.FC = () => {
  const { teamMembers, updateMemberRole, deleteTeamMember, setIsPricingModalOpen } = useApp();
  const { profile, organization, isDemoMode, user, currentUser } = useAuth();

  const [roleUpdatingId, setRoleUpdatingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  const isOwnerOrAdmin = profile?.role === 'owner' || profile?.role === 'admin' || isDemoMode;
  const currentPlan = organization?.plan || currentUser?.plan || 'standard';
  const planLimit = getPlanTeamLimit(currentPlan);
  const planName = getPlanDisplayName(currentPlan);
  const nextUpgrade = getNextPlanUpgrade(currentPlan);

  const displayMembers = teamMembers.filter((m) => {
    if (isDemoMode) return true;
    return !isDemoStaffItem(m);
  });

  // Count active non-owner members + pending invites toward plan quota
  const nonOwnerCount = displayMembers.filter(
    (m) => m.role !== 'owner' && m.id !== profile?.id && m.id !== user?.id
  ).length;
  const isLimitReached = !isDemoMode && nonOwnerCount >= planLimit;

  const handleRoleChange = async (memberId: string, newRole: UserRole) => {
    if (newRole === 'owner') {
      alert('Primary Owner role cannot be reassigned through this panel.');
      return;
    }
    setRoleUpdatingId(memberId);
    try {
      await updateMemberRole(memberId, newRole);
    } catch (err: any) {
      alert(err.message || 'Failed to update member role.');
    } finally {
      setRoleUpdatingId(null);
    }
  };

  const handleDeleteMember = async (member: StaffMember) => {
    if (member.role === 'owner' && !member.is_invite) {
      alert('The primary owner account cannot be deleted.');
      return;
    }
    const label = member.is_invite ? `invitation for ${member.email}` : `${member.full_name || member.email}`;
    const confirmed = window.confirm(
      `Remove ${label} from ${organization?.name || 'this studio'}? This frees up 1 account slot.`
    );
    if (!confirmed) return;

    setDeletingId(member.id);
    try {
      await deleteTeamMember(member.id, Boolean(member.is_invite));
    } catch (err: any) {
      alert(err.message || 'Failed to remove member or invitation.');
    } finally {
      setDeletingId(null);
    }
  };

  const activeCount = displayMembers.filter((m) => !m.is_invite && m.status === 'Active').length;
  const pendingCount = displayMembers.filter((m) => m.is_invite || m.status === 'Invited').length;

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header Card */}
      <div className="bg-white border border-[#E5E7EB] rounded-2xl p-5 sm:p-6 space-y-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-xl sm:text-2xl font-bold text-[#111827] tracking-tight">
                Studio Team
              </h1>
              <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                {activeCount} active{pendingCount > 0 ? ` • ${pendingCount} invited` : ''}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Invite collaborators using just their email — they sign up or sign in with their own account and switch right into your project.
            </p>
          </div>

          {isOwnerOrAdmin && (
            <button
              onClick={() => setIsAddModalOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              <span>Invite by Email</span>
            </button>
          )}
        </div>

        {/* Subscription Plan Quota Banner */}
        <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
            <div>
              <span className="font-bold text-slate-800">{planName} Team Limit: </span>
              <span className="text-slate-600">
                <strong className="text-blue-700 font-extrabold">{nonOwnerCount}</strong> of <strong>{planLimit}</strong> team seats used
              </span>
              <span className="text-slate-400 text-[11px] ml-2">
                (Standard: 2 max • Pro: 3 max • Prime: 5 max)
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isLimitReached ? (
              <span className="inline-flex items-center gap-1 font-bold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-lg border border-amber-200 text-[11px]">
                <AlertCircle className="w-3.5 h-3.5" />
                <span>Limit Reached</span>
              </span>
            ) : (
              <span className="text-emerald-700 font-bold bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 text-[11px]">
                {Math.max(0, planLimit - nonOwnerCount)} {planLimit - nonOwnerCount === 1 ? 'slot' : 'slots'} available
              </span>
            )}

            {nextUpgrade && (
              <button
                onClick={() => setIsPricingModalOpen(true)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800 bg-white hover:bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 shadow-sm transition-colors cursor-pointer"
              >
                <span>Upgrade to {nextUpgrade.nextPlan}</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        {/* Metric Cards */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#64748B]">Active Members</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            </div>
            <p className="text-lg font-bold text-emerald-700 tabular-nums mt-1">{activeCount}</p>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#64748B]">Pending Invites</span>
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
            </div>
            <p className="text-lg font-bold text-amber-700 tabular-nums mt-1">{pendingCount}</p>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] bg-[#F8FAFC] p-3 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[#64748B]">Seats Remaining</span>
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
            </div>
            <p className="text-lg font-bold text-[#1D4ED8] tabular-nums mt-1">{Math.max(0, planLimit - nonOwnerCount)}</p>
          </div>
        </div>
      </div>

      {/* Staff & Pending Invites Grid */}
      {displayMembers.length <= 1 && isOwnerOrAdmin && (
        <div className="bg-blue-50/50 border border-blue-200/80 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-slate-900">Ready to invite your team?</h3>
            <p className="text-xs text-slate-600 max-w-xl">
              Enter your designer or site supervisor's email. Existing users get instant access in their top-right menu; new users verify via Email OTP with their own password.
            </p>
          </div>
          <button
            onClick={() => setIsAddModalOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-sm shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />
            <span>Invite Teammate</span>
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {displayMembers.map((member) => {
          const isInvite = Boolean(member.is_invite || member.status === 'Invited');
          const roleKey = (member.role in ROLE_DISPLAY) ? (member.role as UserRole) : 'member';
          const roleInfo = ROLE_DISPLAY[roleKey];
          const RoleIcon = roleInfo.icon;
          const isCurrentUser =
            !isInvite &&
            (member.id === profile?.id ||
              member.id === user?.id ||
              (member.email && member.email.toLowerCase() === user?.email?.toLowerCase()));
          const isTargetOwner = member.role === 'owner' && !isInvite;
          const initials = (member.full_name || member.email || 'TM')
            .split(/[\s@]+/)
            .filter(Boolean)
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase() || '')
            .join('');

          return (
            <div
              key={member.id}
              className={`bg-white p-5 rounded-2xl border transition-all shadow-sm flex flex-col justify-between ${
                isCurrentUser
                  ? 'border-[#1D4ED8] ring-1 ring-blue-100'
                  : isInvite
                  ? 'border-amber-200 bg-amber-50/15'
                  : 'border-[#E5E7EB] hover:border-slate-300'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    {member.avatar_url ? (
                      <img
                        src={member.avatar_url}
                        alt={member.full_name}
                        className="w-11 h-11 rounded-xl object-cover border border-[#E5E7EB] shrink-0"
                      />
                    ) : (
                      <div
                        className={`w-11 h-11 rounded-xl border flex items-center justify-center font-bold text-sm shrink-0 ${
                          isInvite
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-[#EFF6FF] text-[#1D4ED8] border-blue-200'
                        }`}
                      >
                        {initials || 'TM'}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-slate-900 flex items-center gap-1.5 truncate">
                        <span className="truncate">{member.full_name || member.email}</span>
                        {isCurrentUser && (
                          <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200 shrink-0">
                            You
                          </span>
                        )}
                      </h3>
                      <span className="text-[11px] text-slate-400">
                        {isInvite
                          ? `Invited ${member.created_at ? formatDate(member.created_at) : 'Recently'}`
                          : member.created_at
                          ? `Joined ${formatDate(member.created_at)}`
                          : 'Active Member'}
                      </span>
                    </div>
                  </div>

                  {isOwnerOrAdmin && !isCurrentUser && !isTargetOwner && (
                    <button
                      onClick={() => handleDeleteMember(member)}
                      disabled={deletingId === member.id}
                      title={isInvite ? 'Revoke invitation' : 'Remove member from workspace'}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0"
                    >
                      {deletingId === member.id ? (
                        <div className="w-3.5 h-3.5 border-2 border-red-500 border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {/* Role Selector or Badge */}
                <div className="mb-4">
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1">
                    Workspace Role
                  </label>
                  {isOwnerOrAdmin && !isCurrentUser && !isTargetOwner && !isInvite ? (
                    <select
                      value={member.role}
                      disabled={roleUpdatingId === member.id}
                      onChange={(e) => handleRoleChange(member.id, e.target.value as UserRole)}
                      className={`w-full px-3 py-1.5 text-xs font-bold rounded-xl border focus:outline-none transition-colors cursor-pointer ${roleInfo.badge}`}
                    >
                      <option value="admin">Admin</option>
                      <option value="designer">Designer</option>
                      <option value="supervisor">Supervisor</option>
                      <option value="member">Staff</option>
                    </select>
                  ) : (
                    <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${roleInfo.badge}`}>
                      <RoleIcon className="w-3.5 h-3.5" />
                      <span>{roleInfo.title}</span>
                    </div>
                  )}
                </div>

                {/* Contact Info */}
                <div className="space-y-1.5 text-xs text-slate-600 border-t border-slate-100 pt-3">
                  {member.email && (
                    <div className="flex items-center gap-2">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{member.email}</span>
                    </div>
                  )}
                  {member.phone && (
                    <div className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{member.phone}</span>
                    </div>
                  )}
                  {member.project_name && (
                    <div className="flex items-center gap-2 text-blue-700 font-medium">
                      <FolderKanban className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                      <span className="truncate">Project: {member.project_name}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Card Footer */}
              <div className="pt-3 mt-4 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
                {isInvite ? (
                  <span className="flex items-center gap-1.5 text-amber-700 font-semibold">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Awaiting Account Signup</span>
                  </span>
                ) : (
                  <span className="flex items-center gap-1.5 text-emerald-600 font-semibold">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>Active Workspace</span>
                  </span>
                )}
                <span className="capitalize font-medium text-slate-500">{member.role}</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Invite Modal */}
      <AddTeamMemberModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
      />
    </div>
  );
};
