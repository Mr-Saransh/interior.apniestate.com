// ==============================================================================
// APNI ESTATE INTERIORS - LICENSE-BASED MULTI-COMPANY AUTHENTICATION CONTEXT
// Supports:
// 1. Studio Owner registration (strict 6-digit Zoho OTP verified via backend)
// 2. Company-issued Member ID & Password licenses (2 / 3 / 5 per plan)
// 3. Same email across multiple companies (different pass -> direct workspace;
//    same pass -> "Choose Company" picker + top-right company/project switcher)
// 4. Instant license revocation & isolated Demo Account (apni@gmail.com / admin123)
// ==============================================================================

import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import {
  supabase,
  isSupabaseConfigured,
  getAppSessionToken,
  setAppSessionToken
} from '../lib/supabase';
import {
  Profile,
  Organization,
  SubscriptionStatus,
  AccessibleWorkspace,
  UserRole,
  PlanTier
} from '../types';
import { userService, RegisteredUser, DemoLicenseRecord, DEMO_USER_RECORD } from '../services/userService';
import { otpService } from '../services/otpService';

export interface MatchedCompanyOption {
  company_id: string;
  company_name: string;
  role: UserRole;
  account_type: 'owner' | 'license';
  plan?: string;
  subscription_status?: string;
}

export interface SignInResult {
  requiresCompanySelection: boolean;
  companies: MatchedCompanyOption[];
}

export interface AppAuthUser {
  id: string;
  email: string;
  account_type: 'owner' | 'license';
  created_at: string;
}

interface AuthContextType {
  user: AppAuthUser | null;
  session: { access_token: string } | null;
  profile: Profile | null;
  organization: Organization | null;
  currentUser: RegisteredUser | null;
  accessibleWorkspaces: AccessibleWorkspace[];
  hasPersonalOrganization: boolean;
  accountType: 'owner' | 'license';
  supabaseSchemaMissing: boolean;
  loading: boolean;
  isAuthenticated: boolean;
  isDemoMode: boolean;
  setIsDemoMode: (mode: boolean) => void;

  // Trial & Plan Entitlements
  trialStatus: SubscriptionStatus;
  isTrialExpired: boolean;
  daysRemaining: number;

  // Auth Operations
  signIn: (email: string, password: string, preferredOrgId?: string) => Promise<SignInResult>;
  completeSignUpWithOtp: (params: {
    email: string;
    password: string;
    otpCode: string;
  }) => Promise<{ hasPendingInvitations: boolean; invitedStudioName?: string | null }>;
  signOut: () => Promise<void>;
  changePassword: (newPassword: string) => Promise<void>;
  refreshProfile: () => Promise<void>;

  // Onboarding & Multi-Company Switching
  completeStudioProfile: (params: {
    studioName: string;
    fullName: string;
    phone: string;
    city: string;
    businessType?: string;
  }) => Promise<void>;
  requestTrial: () => Promise<void>;
  activateSubscription: (
    plan: 'standard' | 'professional' | 'prime',
    razorpayPaymentId?: string
  ) => Promise<void>;
  switchWorkspace: (organizationId: string) => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function isMissingSchemaError(error: any): boolean {
  const code = String(error?.code || '');
  const msg = String(error?.message || '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    code === '42883' ||
    code === '42P01' ||
    msg.includes('schema cache') ||
    msg.includes('could not find') ||
    msg.includes('does not exist')
  );
}

function mapDbSubStatus(raw?: string | null, trialEndsAt?: string | null): SubscriptionStatus {
  const s = (raw || '').toLowerCase().trim();
  if (s === 'active') return 'active';
  if (s === 'pending_approval') return 'pending_approval';
  if (s === 'pending_profile') return 'pending_profile';
  if (s === 'rejected') return 'rejected';
  if (s === 'expired' || s === 'cancelled') return 'expired';
  if (s === 'trial' || s === 'active_trial') {
    if (trialEndsAt && new Date(trialEndsAt).getTime() <= Date.now()) {
      return 'expired';
    }
    return 'active_trial';
  }
  return 'active_trial';
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isDemoMode, setIsDemoModeState] = useState<boolean>(() => userService.isDemoSessionActive());
  const [user, setUser] = useState<AppAuthUser | null>(null);
  const [sessionToken, setSessionTokenState] = useState<string | null>(() => getAppSessionToken());
  const [profile, setProfile] = useState<Profile | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [accessibleWorkspaces, setAccessibleWorkspaces] = useState<AccessibleWorkspace[]>([]);
  const [accountType, setAccountType] = useState<'owner' | 'license'>('owner');
  const [supabaseSchemaMissing, setSupabaseSchemaMissing] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const setIsDemoMode = useCallback((mode: boolean) => {
    userService.setDemoSessionActive(mode);
    setIsDemoModeState(mode);
  }, []);

  const clearAuthState = useCallback(() => {
    setUser(null);
    setSessionTokenState(null);
    setProfile(null);
    setOrganization(null);
    setAccessibleWorkspaces([]);
    setAccountType('owner');
  }, []);

  const applyDemoSession = useCallback((demoMember?: DemoLicenseRecord | null) => {
    setAppSessionToken(null);
    setIsDemoMode(true);
    setSessionTokenState(null);
    userService.setActiveDemoMember(demoMember || null);

    if (demoMember) {
      setAccountType('license');
      setUser({
        id: demoMember.id,
        email: demoMember.email,
        account_type: 'license',
        created_at: demoMember.created_at
      });
      setProfile({
        id: demoMember.id,
        organization_id: 'org-demo-1',
        personal_organization_id: null,
        email: demoMember.email,
        full_name: demoMember.full_name,
        studio_name: DEMO_USER_RECORD.studioName,
        role: demoMember.role,
        account_status: 'active',
        phone: demoMember.phone || '',
        created_at: demoMember.created_at,
        updated_at: demoMember.created_at
      });
    } else {
      setAccountType('owner');
      setUser({
        id: DEMO_USER_RECORD.id,
        email: DEMO_USER_RECORD.email,
        account_type: 'owner',
        created_at: DEMO_USER_RECORD.registeredAt
      });
      setProfile({
        id: DEMO_USER_RECORD.id,
        organization_id: 'org-demo-1',
        personal_organization_id: 'org-demo-1',
        email: DEMO_USER_RECORD.email,
        full_name: DEMO_USER_RECORD.fullName,
        studio_name: DEMO_USER_RECORD.studioName,
        role: 'owner',
        account_status: 'active',
        phone: DEMO_USER_RECORD.phone,
        created_at: DEMO_USER_RECORD.registeredAt,
        updated_at: DEMO_USER_RECORD.registeredAt
      });
    }

    setOrganization({
      id: 'org-demo-1',
      name: 'Apni Estate Studio',
      subscription_status: 'active',
      trial_started_at: DEMO_USER_RECORD.registeredAt,
      trial_ends_at: new Date(Date.now() + 365 * 86400000).toISOString(),
      plan: 'prime',
      created_at: DEMO_USER_RECORD.registeredAt,
      updated_at: DEMO_USER_RECORD.registeredAt
    });
    setAccessibleWorkspaces([
      {
        organization_id: 'org-demo-1',
        organization_name: 'Apni Estate Studio (Demo)',
        role: demoMember ? demoMember.role : 'owner',
        plan: 'prime',
        subscription_status: 'active',
        is_personal: !demoMember,
        is_active: true,
        projects: []
      }
    ]);
    setSupabaseSchemaMissing(false);
  }, [setIsDemoMode]);

  const applySessionPayload = useCallback((data: any, activeToken: string) => {
    const type: 'owner' | 'license' = data.account_type === 'license' ? 'license' : 'owner';
    const nowIso = new Date().toISOString();
    const orgPayload = data.organization || null;

    const mappedOrg: Organization | null = orgPayload
      ? {
          id: orgPayload.id,
          name: orgPayload.name || 'Apni Estate Studio',
          subscription_status: (orgPayload.subscription_status || 'active') as SubscriptionStatus,
          trial_started_at: orgPayload.trial_started_at || nowIso,
          trial_ends_at: orgPayload.trial_ends_at || new Date(Date.now() + 7 * 86400000).toISOString(),
          plan: (orgPayload.plan || 'standard') as PlanTier,
          city: orgPayload.city || data.city || '',
          gst_number: orgPayload.gst_number || undefined,
          address: orgPayload.address || undefined,
          company_email: orgPayload.company_email || undefined,
          company_phone: orgPayload.company_phone || undefined,
          website: orgPayload.website || undefined,
          currency: orgPayload.currency || 'INR',
          financial_year_start: orgPayload.financial_year_start || undefined,
          created_at: nowIso,
          updated_at: nowIso
        }
      : null;

    const mappedProfile: Profile = {
      id: data.user_id,
      organization_id: mappedOrg?.id || '',
      personal_organization_id: type === 'owner' ? mappedOrg?.id || null : null,
      email: data.email || '',
      full_name: data.full_name || data.email?.split('@')[0] || 'Studio User',
      studio_name: mappedOrg?.name || '',
      city: data.city || mappedOrg?.city || '',
      business_type: data.business_type || '',
      role: (data.role || (type === 'owner' ? 'owner' : 'designer')) as UserRole,
      account_status: data.account_status || 'pending_profile',
      phone: data.phone || '',
      created_at: nowIso,
      updated_at: nowIso
    };

    const workspaces: AccessibleWorkspace[] = Array.isArray(data.companies)
      ? data.companies.map((c: any) => ({
          organization_id: c.organization_id,
          organization_name: c.organization_name,
          role: (c.role || 'member') as UserRole,
          plan: (c.plan || 'standard') as PlanTier,
          subscription_status: (c.subscription_status || 'active') as SubscriptionStatus,
          trial_ends_at: c.trial_ends_at,
          is_personal: Boolean(c.is_personal),
          is_active: Boolean(c.is_active),
          projects: Array.isArray(c.projects) ? c.projects : []
        }))
      : [];

    setAccountType(type);
    setSessionTokenState(activeToken);
    setUser({
      id: data.user_id,
      email: data.email || '',
      account_type: type,
      created_at: nowIso
    });
    setProfile(mappedProfile);
    setOrganization(mappedOrg);
    setAccessibleWorkspaces(workspaces);
    setSupabaseSchemaMissing(false);
  }, []);

  const loadAppSession = useCallback(async () => {
    const token = getAppSessionToken();
    if (!isSupabaseConfigured || !token) {
      clearAuthState();
      return;
    }

    const { data, error } = await supabase.rpc('app_get_session');
    if (error) {
      if (isMissingSchemaError(error)) {
        setSupabaseSchemaMissing(true);
      } else {
        console.warn('[AuthContext.loadAppSession] RPC error:', error.message);
      }
      clearAuthState();
      return;
    }

    if (!data?.valid) {
      setAppSessionToken(null);
      clearAuthState();
      return;
    }

    applySessionPayload(data, token);
  }, [applySessionPayload, clearAuthState]);

  // Bootstrap Session
  useEffect(() => {
    let mounted = true;

    async function initAuth() {
      try {
        if (userService.isDemoSessionActive()) {
          let hasMemberSession = false;
          try {
            hasMemberSession = Boolean(localStorage.getItem('apni_estate_demo_active_member'));
          } catch {}
          const activeDemoMember = userService.getActiveDemoMember();
          if (hasMemberSession && !activeDemoMember) {
            userService.setDemoSessionActive(false);
            userService.setActiveDemoMember(null);
            if (mounted) clearAuthState();
            return;
          }
          if (mounted) applyDemoSession(activeDemoMember);
          return;
        }
        if (mounted && getAppSessionToken()) {
          await loadAppSession();
        }
      } catch (err) {
        console.warn('[AuthContext] Session bootstrap failed:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initAuth();

    // Refresh session on tab focus so revoked team licenses sign out immediately
    const onFocus = () => {
      if (!userService.isDemoSessionActive() && getAppSessionToken()) {
        loadAppSession().catch(() => {});
      }
    };
    window.addEventListener('focus', onFocus);

    return () => {
      mounted = false;
      window.removeEventListener('focus', onFocus);
    };
  }, [applyDemoSession, loadAppSession]);

  const refreshProfile = useCallback(async () => {
    if (isDemoMode) return;
    await loadAppSession();
  }, [isDemoMode, loadAppSession]);

  const refreshWorkspaces = useCallback(async () => {
    if (isDemoMode) return;
    await loadAppSession();
  }, [isDemoMode, loadAppSession]);

  // Compute RegisteredUser status safely for UI gating
  const currentUser: RegisteredUser | null = useMemo(() => {
    if (isDemoMode && accountType === 'owner') return DEMO_USER_RECORD;
    if (!user || !profile) return null;

    let derivedStatus: SubscriptionStatus = 'pending_profile';

    if (accountType === 'license') {
      // License accounts never pay or wait for approval; honor revoked/rejected/expired only
      const orgSub = (organization?.subscription_status || 'active').toLowerCase();
      derivedStatus = orgSub === 'rejected' ? 'rejected' : 'active';
    } else if (organization) {
      const mapped = mapDbSubStatus(organization.subscription_status, organization.trial_ends_at);
      if (mapped === 'active') derivedStatus = 'active';
      else if (mapped === 'pending_profile') derivedStatus = 'pending_profile';
      else if (mapped === 'pending_approval') derivedStatus = 'pending_approval';
      else if (mapped === 'rejected') derivedStatus = 'rejected';
      else if (mapped === 'expired') derivedStatus = 'expired';
      else derivedStatus = 'active_trial';
    } else if (profile.account_status === 'pending_approval') {
      derivedStatus = 'pending_approval';
    } else if (profile.account_status === 'active') {
      derivedStatus = 'active';
    }

    return {
      id: user.id,
      email: user.email || profile.email || '',
      fullName: profile.full_name || '',
      studioName: organization?.name || profile.studio_name || '',
      phone: profile.phone || '',
      city: organization?.city || profile.city || '',
      businessType: profile.business_type || '',
      emailVerified: true,
      status: derivedStatus,
      plan: (organization?.plan as any) || 'standard',
      trialEndsAt: organization?.trial_ends_at,
      registeredAt: user.created_at,
      organizationId: organization?.id || profile.organization_id || '',
      role: profile.role || 'member'
    };
  }, [isDemoMode, user, profile, organization, accountType]);

  // Trial & Entitlement Calculation
  const trialCalculations = useMemo(() => {
    if (!currentUser) {
      return {
        trialStatus: 'trial' as SubscriptionStatus,
        isTrialExpired: false,
        daysRemaining: 7
      };
    }

    if (isDemoMode || currentUser.status === 'active' || accountType === 'license') {
      return {
        trialStatus: 'active' as SubscriptionStatus,
        isTrialExpired: false,
        daysRemaining: 365
      };
    }

    if (currentUser.status === 'pending_profile' || currentUser.status === 'pending_approval') {
      return {
        trialStatus: currentUser.status as SubscriptionStatus,
        isTrialExpired: false,
        daysRemaining: 7
      };
    }

    if (currentUser.status === 'expired' || currentUser.status === 'rejected') {
      return {
        trialStatus: currentUser.status as SubscriptionStatus,
        isTrialExpired: true,
        daysRemaining: 0
      };
    }

    if (currentUser.status === 'active_trial') {
      const endIso = currentUser.trialEndsAt;
      if (!endIso) {
        return {
          trialStatus: 'active_trial' as SubscriptionStatus,
          isTrialExpired: false,
          daysRemaining: 7
        };
      }
      const diffMs = new Date(endIso).getTime() - Date.now();
      const daysRemaining = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
      const isExpired = diffMs <= 0;
      return {
        trialStatus: isExpired ? ('expired' as SubscriptionStatus) : ('active_trial' as SubscriptionStatus),
        isTrialExpired: isExpired,
        daysRemaining
      };
    }

    return {
      trialStatus: 'active_trial' as SubscriptionStatus,
      isTrialExpired: false,
      daysRemaining: 7
    };
  }, [currentUser, isDemoMode, accountType]);

  // Sign In (handles apni@gmail.com demo, owners, and multi-company license routing)
  const signIn = async (
    email: string,
    password: string,
    preferredOrgId?: string
  ): Promise<SignInResult> => {
    const cleanEmail = email.trim().toLowerCase();
    setLoading(true);

    try {
      if (cleanEmail === 'apni@gmail.com') {
        if (password !== 'admin123') {
          throw new Error('Invalid demo password. Use admin123 for the dedicated demo studio.');
        }
        applyDemoSession(null);
        return { requiresCompanySelection: false, companies: [] };
      }

      const demoLicenseMatch = userService.findDemoLicenseByCredentials(cleanEmail, password);

      if (!isSupabaseConfigured) {
        if (demoLicenseMatch) {
          applyDemoSession(demoLicenseMatch);
          return { requiresCompanySelection: false, companies: [] };
        }
        throw new Error('Supabase configuration is missing. Check environment variables.');
      }

      const { data, error } = await supabase.rpc('app_login', {
        p_email: cleanEmail,
        p_password: password,
        p_preferred_org_id: preferredOrgId || null
      });

      if (error) {
        if (demoLicenseMatch) {
          applyDemoSession(demoLicenseMatch);
          return { requiresCompanySelection: false, companies: [] };
        }
        if (isMissingSchemaError(error)) {
          console.error('[AuthContext] Supabase tables/RPCs missing. Run supabase/COMPLETE_SETUP.sql in Supabase SQL Editor.');
          setSupabaseSchemaMissing(true);
          throw new Error(
            'Sign-in service is temporarily unavailable because workspace initialization is pending. Please contact support or try again shortly.'
          );
        }
        throw new Error(error.message || 'Invalid email or password.');
      }

      if (data?.requires_company_selection) {
        return {
          requiresCompanySelection: true,
          companies: Array.isArray(data.companies) ? data.companies : []
        };
      }

      if (!data?.session_token) {
        throw new Error('Could not establish login session. Please try again.');
      }

      userService.setDemoSessionActive(false);
      userService.setActiveDemoMember(null);
      setIsDemoModeState(false);
      setAppSessionToken(data.session_token);
      setSessionTokenState(data.session_token);
      await loadAppSession();

      return {
        requiresCompanySelection: false,
        companies: Array.isArray(data.companies) ? data.companies : []
      };
    } finally {
      setLoading(false);
    }
  };

  // Strict OTP-Verified Studio Owner Signup
  const completeSignUpWithOtp = async (params: {
    email: string;
    password: string;
    otpCode: string;
  }): Promise<{ hasPendingInvitations: boolean; invitedStudioName?: string | null }> => {
    const cleanEmail = params.email.trim().toLowerCase();
    if (cleanEmail === 'apni@gmail.com') {
      throw new Error('apni@gmail.com is reserved exclusively for the Demo Studio.');
    }

    setLoading(true);
    try {
      const otpRes = await otpService.completeSignupWithOtp({
        email: cleanEmail,
        password: params.password,
        code: params.otpCode
      });

      if (!otpRes.success || !otpRes.sessionToken) {
        if (
          otpRes.code === 'PGRST205' ||
          otpRes.code === 'PGRST202' ||
          /PGRST202|PGRST205|schema cache/i.test(otpRes.error || '')
        ) {
          setSupabaseSchemaMissing(true);
        }
        throw new Error(otpRes.error || 'Email verification failed.');
      }

      userService.setDemoSessionActive(false);
      userService.setActiveDemoMember(null);
      setIsDemoModeState(false);
      setAppSessionToken(otpRes.sessionToken);
      setSessionTokenState(otpRes.sessionToken);
      await loadAppSession();

      return { hasPendingInvitations: false };
    } finally {
      setLoading(false);
    }
  };

  // Studio Owner Profile Setup
  const completeStudioProfile = async (params: {
    studioName: string;
    fullName: string;
    phone: string;
    city: string;
    businessType?: string;
  }): Promise<void> => {
    const { data, error } = await supabase.rpc('app_complete_studio_setup', {
      p_studio_name: params.studioName.trim(),
      p_full_name: params.fullName.trim(),
      p_phone: params.phone.trim(),
      p_city: params.city.trim(),
      p_business_type: params.businessType || 'Turnkey Interior Contractor'
    });

    if (error) {
      if (isMissingSchemaError(error)) {
        setSupabaseSchemaMissing(true);
        throw new Error(
          'Database tables/functions are not set up in Supabase yet. Please execute supabase/COMPLETE_SETUP.sql in your Supabase SQL Editor.'
        );
      }
      throw new Error(error.message || 'Failed to configure studio profile.');
    }

    const token = getAppSessionToken();
    if (data?.valid && token) {
      applySessionPayload(data, token);
    } else {
      await loadAppSession();
    }
  };

  const requestTrial = async (): Promise<void> => {
    const { data, error } = await supabase.rpc('app_update_subscription', {
      p_status: 'pending_approval',
      p_plan: (organization?.plan as string) || 'standard'
    });
    if (error) throw new Error(error.message || 'Failed to submit trial request.');

    const token = getAppSessionToken();
    if (data?.valid && token) {
      applySessionPayload(data, token);
    } else {
      await loadAppSession();
    }
  };

  const activateSubscription = async (
    plan: 'standard' | 'professional' | 'prime',
    _razorpayPaymentId?: string
  ): Promise<void> => {
    const { data, error } = await supabase.rpc('app_update_subscription', {
      p_status: 'active',
      p_plan: plan
    });
    if (error) throw new Error(error.message || 'Failed to activate subscription plan.');

    const token = getAppSessionToken();
    if (data?.valid && token) {
      applySessionPayload(data, token);
    } else {
      await loadAppSession();
    }
  };

  const switchWorkspace = async (targetOrgId: string): Promise<void> => {
    if (isDemoMode) return;
    if (!targetOrgId || targetOrgId === organization?.id) return;

    const { data, error } = await supabase.rpc('app_switch_company', {
      p_target_org_id: targetOrgId
    });

    if (error) {
      throw new Error(error.message || 'Could not switch company workspace.');
    }

    const token = getAppSessionToken();
    if (data?.valid && token) {
      applySessionPayload(data, token);
    } else {
      await loadAppSession();
    }
  };

  const changePassword = async (newPassword: string): Promise<void> => {
    if (isDemoMode) {
      const activeDemoMember = userService.getActiveDemoMember();
      if (activeDemoMember) {
        userService.updateDemoLicensePassword(activeDemoMember.id, newPassword);
        return;
      }
      throw new Error('Password cannot be changed on the shared Demo Studio owner account.');
    }
    const { error } = await supabase.rpc('app_change_password', {
      p_new_password: newPassword
    });
    if (error) throw new Error(error.message || 'Failed to update password.');
  };

  const signOut = async (): Promise<void> => {
    setLoading(true);
    try {
      userService.setDemoSessionActive(false);
      userService.setActiveDemoMember(null);
      setIsDemoModeState(false);
      if (isSupabaseConfigured && getAppSessionToken()) {
        try {
          await supabase.rpc('app_logout');
        } catch {}
      }
      setAppSessionToken(null);
      setSupabaseSchemaMissing(false);
      clearAuthState();
    } finally {
      setLoading(false);
    }
  };

  const hasPersonalOrganization = Boolean(
    isDemoMode || accountType === 'owner' || profile?.personal_organization_id
  );

  const isAuthenticated = Boolean(isDemoMode || (user && sessionToken));

  return (
    <AuthContext.Provider
      value={{
        user,
        session: sessionToken ? { access_token: sessionToken } : null,
        profile,
        organization,
        currentUser,
        accessibleWorkspaces,
        hasPersonalOrganization,
        accountType,
        supabaseSchemaMissing,
        loading,
        isAuthenticated,
        isDemoMode,
        setIsDemoMode,
        trialStatus: trialCalculations.trialStatus,
        isTrialExpired: trialCalculations.isTrialExpired,
        daysRemaining: trialCalculations.daysRemaining,
        signIn,
        completeSignUpWithOtp,
        signOut,
        changePassword,
        refreshProfile,
        completeStudioProfile,
        requestTrial,
        activateSubscription,
        switchWorkspace,
        refreshWorkspaces
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
