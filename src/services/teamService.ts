// ==============================================================================
// APNI ESTATE INTERIORS - TEAM, INVITATIONS & WORKSPACE SWITCHING SERVICE
// Real Supabase multi-tenant backend + Zoho SMTP email invitations.
// No temporary passwords: invitees sign up on their own or use existing account.
// ==============================================================================

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { AccessibleWorkspace, StaffMember, UserRole } from '../types';

export interface InviteTeamMemberParams {
  email: string;
  role: UserRole;
  organizationId: string;
  studioName: string;
  inviterName: string;
  projectId?: string | null;
  projectName?: string | null;
}

export interface InviteTeamMemberResult {
  invitationId: string;
  email: string;
  role: UserRole;
  projectId?: string | null;
  projectName?: string | null;
  alreadyRegistered: boolean;
  emailSent: boolean;
  message: string;
}

function isMissingSchemaError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    code === '42883' ||
    code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

export const teamService = {
  async getTeamMembers(organizationId?: string): Promise<StaffMember[]> {
    if (!isSupabaseConfigured || !organizationId) return [];

    // 1. Prefer unified RPC returning active members + pending email invitations
    const { data: rpcData, error: rpcError } = await supabase.rpc('get_org_team_members', {
      p_org_id: organizationId
    });

    if (!rpcError && Array.isArray(rpcData)) {
      return rpcData.map((item: any) => ({
        id: item.id,
        organization_id: item.organization_id,
        full_name: item.full_name || item.email?.split('@')[0] || 'Team Member',
        email: item.email || '',
        role: (item.role || 'member') as UserRole,
        phone: item.phone || '',
        avatar_url: item.avatar_url,
        status: item.status === 'Invited' ? ('Invited' as const) : ('Active' as const),
        is_invite: Boolean(item.is_invite),
        project_id: item.project_id || undefined,
        project_name: item.project_name || undefined,
        created_at: item.created_at
      }));
    }

    if (rpcError && !isMissingSchemaError(rpcError)) {
      console.warn('[teamService.getTeamMembers] RPC warning:', rpcError.message);
    }

    // 2. Fallback to profiles table if older schema without RPC
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: true });

    if (error) {
      console.warn('[teamService.getTeamMembers]', error.message);
      return [];
    }

    return (data || []).map((item: any) => ({
      id: item.id,
      organization_id: item.organization_id,
      full_name: item.full_name,
      email: item.email || '',
      role: item.role as UserRole,
      phone: item.phone || '',
      avatar_url: item.avatar_url,
      status: 'Active' as const,
      is_invite: false,
      created_at: item.created_at,
      updated_at: item.updated_at
    }));
  },

  async inviteTeamMember(params: InviteTeamMemberParams): Promise<InviteTeamMemberResult> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured. Please check environment configuration.');
    }

    const cleanEmail = params.email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }

    // Verify we have an active Supabase session
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      throw new Error('Your session is not connected to Supabase Auth. Please sign out and sign in again.');
    }

    // 1. Save invitation & enforce plan limit in Supabase database
    const { data: inviteData, error: inviteError } = await supabase.rpc('invite_team_member', {
      p_email: cleanEmail,
      p_role: params.role,
      p_project_id: params.projectId || null
    });

    if (inviteError) {
      if (isMissingSchemaError(inviteError)) {
        throw new Error(
          'Database team tables/functions are not installed on Supabase yet. Please run supabase/COMPLETE_SETUP.sql in your Supabase SQL Editor first.'
        );
      }
      throw new Error(inviteError.message || 'Failed to create team invitation.');
    }

    const alreadyRegistered = Boolean(inviteData?.already_registered);
    const projectName = inviteData?.project_name || params.projectName || '';
    const studioName = inviteData?.organization_name || params.studioName;
    const inviterName = inviteData?.inviter_name || params.inviterName;

    // 2. Send email invitation via Zoho SMTP API (no temporary password!)
    let emailSent = false;
    let emailWarning = '';
    try {
      const emailRes = await fetch('/api/team/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          role: params.role,
          studioName,
          inviterName,
          projectName,
          alreadyRegistered
        })
      });
      const emailJson = await emailRes.json().catch(() => ({}));
      if (emailRes.ok && emailJson.success) {
        emailSent = true;
      } else {
        emailWarning = emailJson.error || 'Email delivery failed.';
      }
    } catch (err: any) {
      emailWarning = err?.message || 'Email request failed.';
    }

    return {
      invitationId: inviteData?.invitation_id || `inv_${Date.now()}`,
      email: cleanEmail,
      role: params.role,
      projectId: params.projectId,
      projectName,
      alreadyRegistered,
      emailSent,
      message: emailSent
        ? `Invitation sent to ${cleanEmail}! They can sign up or sign in to access ${projectName || studioName}.`
        : `Invitation saved to workspace, but email notice had a warning: ${emailWarning}`
    };
  },

  async updateMemberRole(profileId: string, newRole: UserRole): Promise<void> {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured.');

    const { error } = await supabase.rpc('update_org_member_role', {
      p_member_user_id: profileId,
      p_new_role: newRole
    });

    if (error) {
      if (isMissingSchemaError(error)) {
        const { error: legacyErr } = await supabase
          .from('profiles')
          .update({ role: newRole })
          .eq('id', profileId);
        if (legacyErr) throw legacyErr;
        return;
      }
      throw error;
    }
  },

  async removeTeamMemberOrInvite(targetId: string, isInvite = false): Promise<void> {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured.');

    const { error } = await supabase.rpc('remove_team_member_or_invite', {
      p_target_id: targetId,
      p_is_invite: isInvite
    });

    if (error) {
      if (isMissingSchemaError(error)) {
        throw new Error('Database team tables/functions are not installed on Supabase yet.');
      }
      throw error;
    }
  },

  async getMyWorkspacesAndProjects(): Promise<{
    workspaces: AccessibleWorkspace[];
    schemaMissing: boolean;
  }> {
    if (!isSupabaseConfigured) {
      return { workspaces: [], schemaMissing: false };
    }

    const { data, error } = await supabase.rpc('get_my_workspaces_and_projects');
    if (error) {
      if (isMissingSchemaError(error)) {
        return { workspaces: [], schemaMissing: true };
      }
      console.warn('[teamService.getMyWorkspacesAndProjects]', error.message);
      return { workspaces: [], schemaMissing: false };
    }

    const workspaces: AccessibleWorkspace[] = Array.isArray(data)
      ? data.map((w: any) => ({
          organization_id: w.organization_id,
          organization_name: w.organization_name,
          role: (w.role || 'member') as UserRole,
          plan: w.plan || 'standard',
          subscription_status: w.subscription_status || 'active',
          trial_ends_at: w.trial_ends_at,
          is_personal: Boolean(w.is_personal),
          is_active: Boolean(w.is_active),
          projects: Array.isArray(w.projects) ? w.projects : []
        }))
      : [];

    return { workspaces, schemaMissing: false };
  },

  async switchActiveOrganization(targetOrgId: string): Promise<any> {
    if (!isSupabaseConfigured) throw new Error('Supabase is not configured.');
    const { data, error } = await supabase.rpc('switch_active_organization', {
      p_target_org_id: targetOrgId
    });
    if (error) throw error;
    return data;
  }
};
