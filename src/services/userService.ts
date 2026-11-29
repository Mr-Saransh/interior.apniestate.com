// ==============================================================================
// APNI ESTATE INTERIORS - DEMO & LEGACY LOCAL STORAGE HELPER
// Dedicated demo account (apni@gmail.com / admin123) runs strictly isolated here.
// Real multi-user accounts use Supabase Auth + Postgres RLS + Zoho SMTP OTP.
// ==============================================================================

import { UserRole } from '../types';

export interface RegisteredUser {
  id: string;
  email: string;
  password?: string;
  fullName: string;
  studioName: string;
  phone: string;
  city: string;
  businessType?: string;
  emailVerified: boolean;
  status: 'pending_profile' | 'pending_approval' | 'active_trial' | 'active' | 'expired' | 'rejected';
  plan?: 'standard' | 'professional' | 'prime';
  trialRequestedAt?: string;
  trialApprovedAt?: string;
  trialEndsAt?: string;
  subscriptionStartedAt?: string;
  razorpayPaymentId?: string;
  registeredAt: string;
  notes?: string;
  organizationId?: string;
  role?: UserRole;
}

const DEMO_SESSION_KEY = 'apni_estate_demo_session_active';

export const DEMO_USER_RECORD: RegisteredUser = {
  id: 'usr_demo_apni',
  email: 'apni@gmail.com',
  fullName: 'Aarav Mehta',
  studioName: 'Apni Estate Studio',
  phone: '+91 98765 43210',
  city: 'Mumbai',
  businessType: 'Turnkey Luxury Interiors',
  emailVerified: true,
  status: 'active',
  plan: 'prime',
  organizationId: 'org-demo-1',
  role: 'owner',
  registeredAt: '2026-01-15T10:00:00Z'
};

class UserService {
  public isDemoSessionActive(): boolean {
    try {
      return localStorage.getItem(DEMO_SESSION_KEY) === 'true';
    } catch {
      return false;
    }
  }

  public setDemoSessionActive(active: boolean): void {
    try {
      if (active) {
        localStorage.setItem(DEMO_SESSION_KEY, 'true');
      } else {
        localStorage.removeItem(DEMO_SESSION_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }

  public async sendTrialApprovalEmail(params: {
    email: string;
    fullName?: string;
    studioName?: string;
    trialEndsAt?: string;
  }): Promise<void> {
    try {
      await fetch('/api/auth/send-approval-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
    } catch (e) {
      console.warn('[UserService] Approval email notice:', e);
    }
  }
}

export const userService = new UserService();
