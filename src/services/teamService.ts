// ==============================================================================
// APNI ESTATE INTERIORS - LICENSE-BASED TEAM MANAGEMENT SERVICE
// Admin creates member Email ID + 8-char Password directly (2 / 3 / 5 per plan),
// emails credentials via Zoho SMTP, updates roles, and revokes licenses anytime.
// ==============================================================================

import { supabase, isSupabaseConfigured, getAppSessionToken, isValidUuid } from '../lib/supabase';
import { StaffMember, UserRole } from '../types';

export interface CreateTeamLicenseParams {
  email: string;
  fullName: string;
  role: UserRole;
  password: string;
  phone?: string;
  studioName: string;
  creatorName: string;
}

export interface CreateTeamLicenseResult {
  id: string;
  email: string;
  fullName: string;
  password: string;
  role: UserRole;
  studioName: string;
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
    if (!isSupabaseConfigured || !isValidUuid(organizationId) || !getAppSessionToken()) {
      return [];
    }

    const { data, error } = await supabase.rpc('app_get_org_licenses');
    if (error) {
      if (!isMissingSchemaError(error)) {
        console.warn('[teamService.getTeamMembers] RPC error:', error.message);
      }
      return [];
    }

    if (!Array.isArray(data)) return [];

    return data.map((item: any) => ({
      id: item.id,
      organization_id: item.organization_id || organizationId,
      full_name: item.full_name || item.email?.split('@')[0] || 'Team Member',
      email: item.email || '',
      role: (item.role || 'designer') as UserRole,
      phone: item.phone || '',
      avatar_url: item.avatar_url,
      status: item.status === 'Revoked' ? ('Inactive' as const) : ('Active' as const),
      is_invite: false,
      created_at: item.created_at
    }));
  },

  async createTeamLicense(params: CreateTeamLicenseParams): Promise<CreateTeamLicenseResult> {
    if (!isSupabaseConfigured) {
      throw new Error('Supabase is not configured. Check your environment setup.');
    }

    if (!getAppSessionToken()) {
      throw new Error('Your session has expired. Please sign out and sign in again.');
    }

    const cleanEmail = params.email.trim().toLowerCase();
    const cleanName = params.fullName.trim();
    const cleanPassword = params.password.trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid email ID for the team member.');
    }
    if (!cleanName) {
      throw new Error('Please enter the team member’s full name.');
    }
    if (cleanPassword.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    // 1. Create license in Supabase DB (enforces 2 / 3 / 5 license quota)
    const { data, error } = await supabase.rpc('app_create_license', {
      p_email: cleanEmail,
      p_full_name: cleanName,
      p_role: params.role,
      p_password: cleanPassword,
      p_phone: (params.phone || '').trim()
    });

    if (error) {
      if (isMissingSchemaError(error)) {
        throw new Error(
          'Database license tables are not installed on Supabase yet. Please run supabase/COMPLETE_SETUP.sql in your Supabase SQL Editor first.'
        );
      }
      throw new Error(error.message || 'Could not create team member license.');
    }

    const studioName = data?.organization_name || params.studioName || 'Apni Estate Studio';

    // 2. Email ID + 8-char password to team member via Zoho SMTP
    let emailSent = false;
    let emailWarning = '';
    try {
      const emailRes = await fetch('/api/team/send-license-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          fullName: cleanName,
          password: cleanPassword,
          role: params.role,
          studioName,
          creatorName: params.creatorName
        })
      });
      const emailJson = await emailRes.json().catch(() => ({}));
      if (emailRes.ok && emailJson.success && emailJson.emailSent !== false) {
        emailSent = true;
      } else {
        emailWarning = emailJson.error || emailJson.message || 'Email notice could not be delivered.';
      }
    } catch (err: any) {
      emailWarning = err?.message || 'Email delivery failed.';
    }

    return {
      id: data?.id || `lic_${Date.now()}`,
      email: cleanEmail,
      fullName: cleanName,
      password: cleanPassword,
      role: params.role,
      studioName,
      emailSent,
      message: emailSent
        ? `License created & credentials emailed to ${cleanEmail}!`
        : `License created! Share the ID & password manually (${emailWarning}).`
    };
  },

  async updateMemberRole(licenseId: string, newRole: UserRole): Promise<void> {
    if (!isSupabaseConfigured || !getAppSessionToken()) {
      throw new Error('Active session required to update roles.');
    }

    const { error } = await supabase.rpc('app_update_license_role', {
      p_license_id: licenseId,
      p_new_role: newRole
    });

    if (error) {
      throw new Error(error.message || 'Failed to update member role.');
    }
  },

  async revokeTeamLicense(licenseId: string): Promise<void> {
    if (!isSupabaseConfigured || !getAppSessionToken()) {
      throw new Error('Active session required to revoke a license.');
    }

    const { error } = await supabase.rpc('app_revoke_license', {
      p_license_id: licenseId
    });

    if (error) {
      if (isMissingSchemaError(error)) {
        throw new Error('Database license tables are not installed on Supabase yet.');
      }
      throw new Error(error.message || 'Failed to revoke team license.');
    }
  }
};
