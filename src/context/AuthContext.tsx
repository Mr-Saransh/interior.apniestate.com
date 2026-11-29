// ==============================================================================
// APNI ESTATE INTERIORS - AUTHENTICATION & MULTI-WORKSPACE CONTEXT
// Real Supabase Auth + Zoho SMTP OTP verification + Multi-Organization switching.
// Dedicated Demo Account: apni@gmail.com / admin123 (100% isolated from real DB).
// ==============================================================================

import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  Profile,
  Organization,
  SubscriptionStatus,
  PlanTier,
  AccessibleWorkspace
} from '../types';
import { userService, RegisteredUser, DEMO_USER_RECORD } from '../services/userService';
import { otpService } from '../services/otpService';
import { teamService } from '../services/teamService';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: Profile | null;
  organization: Organization | null;
  currentUser: RegisteredUser | null;
  accessibleWorkspaces: AccessibleWorkspace[];
  hasPersonalOrganization: boolean;
  supabaseSchemaMissing: boolean;
  loading: boolean;
  isAuthenticated: boolean;
  isDemoMode: boolean;
  setIsDemoMode: (mode: boolean) => void;

  // Trial & Plan Entitlements
  trialStatus: SubscriptionStatus;
  isTrialExpired: boolean;
  daysRemaining: number;

  // Strict Auth Operations
  signIn: (email: string, password: string) => Promise<void>;
  completeSignUpWithOtp: (params: {
    email: string;
    password: string;
    otpCode: string;
  }) => Promise<{ hasPendingInvitations: boolean; invitedStudioName?: string | null }>;
  signInWithVerifiedOtp: (email: string, otpCode: string) => Promise<void>;
  signOut: () => Promise<void>;
  changePassword: (newPassword: string) => Promise<void>;
  refreshProfile: () => Promise<void>;

  // Onboarding & Multi-Workspace Actions
  completeInvitedProfile: (params: { fullName: string; phone?: string }) => Promise<void>;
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
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [accessibleWorkspaces, setAccessibleWorkspaces] = useState<AccessibleWorkspace[]>([]);
  const [supabaseSchemaMissing, setSupabaseSchemaMissing] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const setIsDemoMode = useCallback((mode: boolean) => {
    userService.setDemoSessionActive(mode);
    setIsDemoModeState(mode);
  }, []);

  const applyDemoSession = useCallback(() => {
    setIsDemoMode(true);
    setUser({
      id: DEMO_USER_RECORD.id,
      email: DEMO_USER_RECORD.email,
      user_metadata: {
        full_name: DEMO_USER_RECORD.fullName,
        studio_name: DEMO_USER_RECORD.studioName
      },
      app_metadata: {},
      aud: 'authenticated',
      created_at: DEMO_USER_RECORD.registeredAt
    } as User);
    setSession(null);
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
        role: 'owner',
        plan: 'prime',
        subscription_status: 'active',
        is_personal: true,
        is_active: true,
        projects: []
      }
    ]);
    setSupabaseSchemaMissing(false);
  }, [setIsDemoMode]);

  const clearAuthState = useCallback(() => {
    setUser(null);
    setSession(null);
    setProfile(null);
    setOrganization(null);
    setAccessibleWorkspaces([]);
  }, []);

  const loadSupabaseContext = useCallback(async (authUser: User) => {
    if (!isSupabaseConfigured) return;

    // Demo isolation check: apni@gmail.com only runs in Demo mode
    if (authUser.email?.toLowerCase() === 'apni@gmail.com') {
      applyDemoSession();
      return;
    }

    setSupabaseSchemaMissing(false);

    // 1. Sync any pending email invitations for this authenticated user
    const { error: syncErr } = await supabase.rpc('sync_my_invitations');
    if (syncErr && isMissingSchemaError(syncErr)) {
      setSupabaseSchemaMissing(true);
      setProfile({
        id: authUser.id,
        organization_id: '',
        email: authUser.email,
        full_name: authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || '',
        role: 'member',
        account_status: 'pending_profile',
        created_at: authUser.created_at,
        updated_at: authUser.created_at
      });
      setOrganization(null);
      setAccessibleWorkspaces([]);
      return;
    }

    // 2. Fetch profile
    const { data: profData, error: profErr } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (profErr && isMissingSchemaError(profErr)) {
      setSupabaseSchemaMissing(true);
      return;
    }

    // 3. Fetch all accessible workspaces & projects (personal + invited!)
    const { workspaces, schemaMissing } = await teamService.getMyWorkspacesAndProjects();
    if (schemaMissing) {
      setSupabaseSchemaMissing(true);
    }
    setAccessibleWorkspaces(workspaces);

    let activeProf = profData as Profile | null;

    // 4. Fetch active organization record
    let activeOrg: Organization | null = null;
    const targetOrgId = activeProf?.organization_id || workspaces[0]?.organization_id;

    if (targetOrgId) {
      const { data: orgData } = await supabase
        .from('organizations')
        .select('*')
        .eq('id', targetOrgId)
        .maybeSingle();

      if (orgData) {
        activeOrg = orgData as Organization;
      } else {
        const wsFallback = workspaces.find((w) => w.organization_id === targetOrgId);
        if (wsFallback) {
          activeOrg = {
            id: wsFallback.organization_id,
            name: wsFallback.organization_name,
            subscription_status: wsFallback.subscription_status || 'active',
            trial_started_at: new Date().toISOString(),
            trial_ends_at: wsFallback.trial_ends_at || new Date(Date.now() + 7 * 86400000).toISOString(),
            plan: wsFallback.plan || 'standard',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
        }
      }
    }

    // Check if an invited user still has 'pending_profile' vs already set up their name
    const hasActiveInvitedWs = workspaces.some(
      (w) => !w.is_personal && ['active', 'active_trial', 'trial'].includes((w.subscription_status || '').toLowerCase())
    );

    if (!activeProf) {
      activeProf = {
        id: authUser.id,
        organization_id: activeOrg?.id || '',
        email: authUser.email,
        full_name: authUser.user_metadata?.full_name || authUser.email?.split('@')[0] || '',
        role: (workspaces[0]?.role || 'member') as any,
        account_status: hasActiveInvitedWs ? 'pending_profile' : 'pending_profile',
        created_at: authUser.created_at,
        updated_at: authUser.created_at
      };
    }

    setProfile(activeProf);
    setOrganization(activeOrg);
  }, [applyDemoSession]);

  // Bootstrap Session
  useEffect(() => {
    let mounted = true;

    async function initAuth() {
      try {
        if (userService.isDemoSessionActive()) {
          if (mounted) applyDemoSession();
          return;
        }

        if (!isSupabaseConfigured) {
          return;
        }

        const { data: { session: currentSession } } = await supabase.auth.getSession();
        if (!mounted) return;

        if (currentSession?.user) {
          setSession(currentSession);
          setUser(currentSession.user);
          await loadSupabaseContext(currentSession.user);
        } else {
          clearAuthState();
        }
      } catch (err) {
        console.error('[AuthContext] Init error:', err);
      } finally {
        if (mounted) setLoading(false);
      }
    }

    initAuth();

    if (!isSupabaseConfigured) return;

    const { data: authSub } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!mounted) return;
      if (userService.isDemoSessionActive()) return;

      if (event === 'SIGNED_OUT' || !nextSession?.user) {
        clearAuthState();
        setLoading(false);
        return;
      }

      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        setSession(nextSession);
        setUser(nextSession.user);
        await loadSupabaseContext(nextSession.user);
        setLoading(false);
      }
    });

    return () => {
      mounted = false;
      authSub?.subscription?.unsubscribe();
    };
  }, [applyDemoSession, clearAuthState, loadSupabaseContext]);

  const refreshWorkspaces = useCallback(async () => {
    if (isDemoMode || !user) return;
    await loadSupabaseContext(user);
  }, [isDemoMode, user, loadSupabaseContext]);

  const refreshProfile = useCallback(async () => {
    if (isDemoMode || !user) return;
    await loadSupabaseContext(user);
  }, [isDemoMode, user, loadSupabaseContext]);

  // Derive currentUser (RegisteredUser compatibility view for App.tsx & Onboarding screens)
  const currentUser: RegisteredUser | null = useMemo(() => {
    if (isDemoMode) return DEMO_USER_RECORD;
    if (!user) return null;

    const activeWorkspace = accessibleWorkspaces.find((w) => w.organization_id === organization?.id);
    const isInvitedViewingShared = Boolean(
      activeWorkspace && !activeWorkspace.is_personal
    );

    let derivedStatus: RegisteredUser['status'] = 'pending_profile';

    if (!profile?.account_status || profile.account_status === 'pending_profile') {
      derivedStatus = 'pending_profile';
    } else if (organization) {
      const mapped = mapDbSubStatus(organization.subscription_status, organization.trial_ends_at);
      if (mapped === 'active') derivedStatus = 'active';
      else if (mapped === 'active_trial' || mapped === 'trial') derivedStatus = 'active_trial';
      else if (mapped === 'pending_approval') derivedStatus = 'pending_approval';
      else if (mapped === 'rejected') derivedStatus = 'rejected';
      else if (mapped === 'expired') derivedStatus = 'expired';
      else derivedStatus = 'active_trial';
    } else if (isInvitedViewingShared) {
      derivedStatus = 'active';
    } else if (profile.account_status === 'pending_approval') {
      derivedStatus = 'pending_approval';
    } else if (profile.account_status === 'active') {
      derivedStatus = 'active';
    }

    return {
      id: user.id,
      email: user.email || profile?.email || '',
      fullName: profile?.full_name || '',
      studioName: organization?.name || profile?.studio_name || '',
      phone: profile?.phone || '',
      city: organization?.city || profile?.city || '',
      businessType: profile?.business_type || '',
      emailVerified: true,
      status: derivedStatus,
      plan: (organization?.plan as any) || 'standard',
      trialEndsAt: organization?.trial_ends_at,
      registeredAt: user.created_at,
      organizationId: organization?.id || profile?.organization_id || '',
      role: profile?.role || 'member'
    };
  }, [isDemoMode, user, profile, organization, accessibleWorkspaces]);

  // Trial & Entitlement Calculation from active organization
  const trialCalculations = useMemo(() => {
    if (!currentUser) {
      return {
        trialStatus: 'trial' as SubscriptionStatus,
        isTrialExpired: false,
        daysRemaining: 7
      };
    }

    if (isDemoMode || currentUser.status === 'active') {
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
  }, [currentUser, isDemoMode]);

  // Strict Sign In (Password)
  const signIn = async (email: string, password: string): Promise<void> => {
    const cleanEmail = email.trim().toLowerCase();
    setLoading(true);
    try {
      // Dedicated isolated demo login
      if (cleanEmail === 'apni@gmail.com') {
        if (password !== 'admin123') {
          throw new Error('Invalid demo password. Use admin123 for the dedicated demo studio.');
        }
        if (isSupabaseConfigured) {
          await supabase.auth.signOut().catch(() => {});
        }
        applyDemoSession();
        return;
      }

      userService.setDemoSessionActive(false);
      setIsDemoModeState(false);

      if (!isSupabaseConfigured) {
        throw new Error('Backend authentication service is not configured.');
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password
      });

      if (error) {
        if (error.message?.toLowerCase().includes('email not confirmed')) {
          throw new Error(
            'Your email is awaiting confirmation. Check your inbox or disable "Confirm email" in Supabase Authentication settings so Zoho OTP confirms automatically.'
          );
        }
        if (error.message?.toLowerCase().includes('invalid login credentials')) {
          throw new Error(
            'Invalid email or password. If you received a team invitation, please switch to "Create Account" to set up your own account first.'
          );
        }
        throw new Error(error.message || 'Sign in failed.');
      }

      if (data.session && data.user) {
        setSession(data.session);
        setUser(data.user);
        await loadSupabaseContext(data.user);
      }
    } finally {
      setLoading(false);
    }
  };

  // Strict OTP-Verified Sign Up (Never creates user or logs in until OTP is verified!)
  const completeSignUpWithOtp = async (params: {
    email: string;
    password: string;
    otpCode: string;
  }): Promise<{ hasPendingInvitations: boolean; invitedStudioName?: string | null }> => {
    const cleanEmail = params.email.trim().toLowerCase();

    if (cleanEmail === 'apni@gmail.com') {
      throw new Error('apni@gmail.com is reserved for the Demo Studio. Please sign in with admin123.');
    }

    setLoading(true);
    try {
      // 1. Server verifies 6-digit OTP + HMAC token atomically BEFORE creating user
      const res = await otpService.completeSignupWithOtp({
        email: cleanEmail,
        password: params.password,
        code: params.otpCode
      });

      if (!res.success) {
        throw new Error(res.error || 'OTP verification failed. Account was not created.');
      }

      userService.setDemoSessionActive(false);
      setIsDemoModeState(false);

      if (!isSupabaseConfigured) {
        throw new Error('Supabase configuration is missing.');
      }

      if (res.mode === 'supabase_admin') {
        // User was created & email-confirmed atomically by backend API -> sign in cleanly
        const { data: loginData, error: loginErr } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: params.password
        });

        if (loginErr || !loginData?.user) {
          throw new Error(loginErr?.message || 'Account created, please sign in with your password.');
        }

        setSession(loginData.session);
        setUser(loginData.user);
        await loadSupabaseContext(loginData.user);
        return {
          hasPendingInvitations: Boolean(res.hasPendingInvitations),
          invitedStudioName: res.invitedStudioName
        };
      }

      // Fallback when SUPABASE_SERVICE_ROLE_KEY is not configured on Vercel yet:
      // Zoho OTP passed -> call Supabase client signUp cleanly
      const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
        email: cleanEmail,
        password: params.password,
        options: {
          data: {
            full_name: cleanEmail.split('@')[0]
          }
        }
      });

      if (signUpErr) {
        if (signUpErr.message?.toLowerCase().includes('already registered')) {
          throw new Error('An account with this email already exists. Please switch to Sign In.');
        }
        throw new Error(signUpErr.message || 'Could not create account.');
      }

      if (!signUpData.session) {
        throw new Error(
          'Email OTP verified and account created! To finish activating, please confirm the link sent by Supabase (or set SUPABASE_SERVICE_ROLE_KEY in Vercel / turn off "Confirm email" in Supabase Auth settings).'
        );
      }

      setSession(signUpData.session);
      setUser(signUpData.user);
      if (signUpData.user) {
        await loadSupabaseContext(signUpData.user);
      }

      return {
        hasPendingInvitations: false
      };
    } finally {
      setLoading(false);
    }
  };

  // Strict OTP-Verified Sign In
  const signInWithVerifiedOtp = async (email: string, otpCode: string): Promise<void> => {
    const cleanEmail = email.trim().toLowerCase();
    if (cleanEmail === 'apni@gmail.com') {
      throw new Error('Use password admin123 to explore the Demo Studio.');
    }

    setLoading(true);
    try {
      const res = await otpService.loginWithVerifiedOtp({
        email: cleanEmail,
        code: otpCode
      });

      if (!res.success || !res.tokenHash) {
        throw new Error(res.error || 'OTP login failed.');
      }

      userService.setDemoSessionActive(false);
      setIsDemoModeState(false);

      const { data, error } = await supabase.auth.verifyOtp({
        token_hash: res.tokenHash,
        type: 'magiclink'
      });

      if (error || !data?.user) {
        throw new Error(error?.message || 'Could not establish session from OTP.');
      }

      setSession(data.session);
      setUser(data.user);
      await loadSupabaseContext(data.user);
    } finally {
      setLoading(false);
    }
  };

  // Invited Collaborator Lightweight Profile Completion
  const completeInvitedProfile = async (params: { fullName: string; phone?: string }): Promise<void> => {
    const { error } = await supabase.rpc('complete_invited_profile', {
      p_full_name: params.fullName.trim(),
      p_phone: params.phone?.trim() || null
    });
    if (error) {
      throw new Error(error.message || 'Failed to save your collaborator profile.');
    }
    if (user) await loadSupabaseContext(user);
  };

  // New Studio Owner Profile Setup
  const completeStudioProfile = async (params: {
    studioName: string;
    fullName: string;
    phone: string;
    city: string;
    businessType?: string;
  }): Promise<void> => {
    const { error } = await supabase.rpc('create_trial_organization', {
      org_name: params.studioName.trim(),
      full_name: params.fullName.trim(),
      phone: params.phone.trim(),
      plan_name: 'standard',
      city_name: params.city.trim(),
      business_type_name: params.businessType || 'Turnkey Interior Contractor',
      sub_status: 'pending_profile'
    });
    if (error) {
      if (isMissingSchemaError(error)) {
        throw new Error(
          'Database tables/functions are not set up in Supabase yet. Please execute supabase/COMPLETE_SETUP.sql in your Supabase SQL Editor.'
        );
      }
      throw new Error(error.message || 'Failed to configure studio profile.');
    }
    if (user) await loadSupabaseContext(user);
  };

  const requestTrial = async (): Promise<void> => {
    const { error } = await supabase.rpc('update_my_subscription', {
      p_status: 'pending_approval',
      p_plan: (organization?.plan as string) || 'standard'
    });
    if (error) throw new Error(error.message || 'Failed to submit trial request.');
    if (user) await loadSupabaseContext(user);
  };

  const activateSubscription = async (
    plan: 'standard' | 'professional' | 'prime',
    _razorpayPaymentId?: string
  ): Promise<void> => {
    const { error } = await supabase.rpc('update_my_subscription', {
      p_status: 'active',
      p_plan: plan
    });
    if (error) throw new Error(error.message || 'Failed to activate subscription plan.');
    if (user) await loadSupabaseContext(user);
  };

  const switchWorkspace = async (targetOrgId: string): Promise<void> => {
    if (isDemoMode) return;
    if (!targetOrgId || targetOrgId === organization?.id) return;

    await teamService.switchActiveOrganization(targetOrgId);
    if (user) {
      await loadSupabaseContext(user);
    }
  };

  const changePassword = async (newPassword: string): Promise<void> => {
    if (isDemoMode) {
      throw new Error('Password cannot be changed on the shared Demo Studio account.');
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message || 'Failed to update password.');
  };

  const signOut = async (): Promise<void> => {
    setLoading(true);
    try {
      userService.setDemoSessionActive(false);
      setIsDemoModeState(false);
      if (isSupabaseConfigured) {
        await supabase.auth.signOut().catch(() => {});
      }
      clearAuthState();
    } finally {
      setLoading(false);
    }
  };

  const hasPersonalOrganization = Boolean(
    isDemoMode || profile?.personal_organization_id || accessibleWorkspaces.some((w) => w.is_personal)
  );

  const isAuthenticated = Boolean(isDemoMode || (user && session));

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile,
        organization,
        currentUser,
        accessibleWorkspaces,
        hasPersonalOrganization,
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
        signInWithVerifiedOtp,
        signOut,
        changePassword,
        refreshProfile,
        completeInvitedProfile,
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
