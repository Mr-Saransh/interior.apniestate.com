// ==============================================================================
// APNI ESTATE INTERIORS - TEAM & STAFF SERVICE
// Multi-tenant profile listing, role management & member invitation.
// Safe client architecture: No service_role key, real organization RLS.
// ==============================================================================

import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { StaffMember, UserRole } from '../types';
import { userService } from './userService';

export interface CreateTeamMemberParams {
  email: string;
  fullName: string;
  role: UserRole;
  phone?: string;
  organizationId: string;
  studioName: string;
  inviterName: string;
  currentPlan?: string;
  existingMemberCount: number;
}

export interface CreateTeamMemberResult {
  member: StaffMember;
  tempPassword: string;
  message: string;
}

export const teamService = {
  async getTeamMembers(organizationId?: string): Promise<StaffMember[]> {
    const list: StaffMember[] = [];

    // 1. Fetch from Supabase if configured
    if (isSupabaseConfigured) {
      let query = supabase
        .from('profiles')
        .select('*')
        .order('created_at', { ascending: true });

      if (organizationId) {
        query = query.eq('organization_id', organizationId);
      }

      const { data, error } = await query;
      if (!error && data) {
        data.forEach((item: any) => {
          list.push({
            id: item.id,
            organization_id: item.organization_id,
            full_name: item.full_name,
            email: item.email || '',
            role: item.role as UserRole,
            phone: item.phone || '',
            avatar_url: item.avatar_url,
            status: 'Active' as const,
            created_at: item.created_at,
            updated_at: item.updated_at
          });
        });
      } else if (error) {
        console.warn('[teamService.getTeamMembers] Supabase warning:', error.message);
      }
    }

    // 2. Fetch and merge team members registered in userService for this organization
    if (organizationId) {
      const registeredTeam = userService.getTeamMembersByOrganization(organizationId);
      for (const reg of registeredTeam) {
        if (!list.some(m => m.id === reg.id || (reg.email && m.email?.toLowerCase() === reg.email.toLowerCase()))) {
          list.push({
            id: reg.id,
            organization_id: organizationId,
            full_name: reg.fullName,
            email: reg.email,
            role: reg.role || 'member',
            phone: reg.phone || '',
            status: 'Active',
            created_at: reg.registeredAt
          });
        }
      }
    }

    return list;
  },

  async createTeamMember(params: CreateTeamMemberParams): Promise<CreateTeamMemberResult> {
    // 1. Call the backend API to enforce subscription limit and send credentials email
    const response = await fetch('/api/team/create-member', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Failed to create team member.');
    }

    const tempPassword = data.tempPassword;

    // 2. Register member in local multi-tenant user storage so they can log in
    const regUser = userService.createTeamMember({
      email: params.email,
      fullName: params.fullName,
      role: params.role,
      phone: params.phone,
      organizationId: params.organizationId,
      studioName: params.studioName,
      plan: params.currentPlan as any,
      tempPassword,
      invitedBy: params.inviterName
    });

    // 3. If Supabase is configured, upsert into profiles
    if (isSupabaseConfigured) {
      try {
        await supabase.from('profiles').upsert({
          id: regUser.id,
          organization_id: params.organizationId,
          full_name: params.fullName,
          role: params.role,
          phone: params.phone || '',
          updated_at: new Date().toISOString()
        });
      } catch (err: any) {
        console.warn('[teamService.createTeamMember] Supabase profile upsert notice:', err?.message);
      }
    }

    const member: StaffMember = {
      id: regUser.id,
      organization_id: params.organizationId,
      full_name: regUser.fullName,
      email: regUser.email,
      role: params.role,
      phone: regUser.phone,
      status: 'Active',
      created_at: regUser.registeredAt
    };

    return {
      member,
      tempPassword,
      message: data.message || `Member created and login credentials sent to ${params.email}.`
    };
  },

  async updateMemberRole(profileId: string, newRole: UserRole): Promise<void> {
    if (isSupabaseConfigured) {
      const { error } = await supabase
        .from('profiles')
        .update({ role: newRole })
        .eq('id', profileId);

      if (error) {
        console.warn('[teamService.updateMemberRole] Supabase error:', error.message);
      }
    }

    // Also update role in userService if matching
    const users = userService.getUsers();
    const targetUser = users.find(u => u.id === profileId);
    if (targetUser) {
      targetUser.role = newRole;
      userService.saveUsers(users);
    }
  },

  async deleteTeamMember(memberId: string, email?: string, organizationId?: string): Promise<void> {
    if (isSupabaseConfigured) {
      try {
        await supabase
          .from('profiles')
          .delete()
          .eq('id', memberId);
      } catch (e: any) {
        console.warn('[teamService.deleteTeamMember] Supabase delete notice:', e?.message);
      }
    }

    // Remove from userService
    userService.removeTeamMember(memberId, organizationId);
    if (email) {
      userService.removeTeamMember(email, organizationId);
    }
  }
};
