// ==============================================================================
// APNI ESTATE INTERIORS - DEMO & SESSION STORAGE HELPER
// Dedicated Demo Studio (apni@gmail.com / admin123 + demo team licenses) runs
// strictly isolated here. Fresh real accounts have zero demo data.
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

export interface DemoLicenseRecord {
  id: string;
  organization_id: string;
  email: string;
  full_name: string;
  role: UserRole;
  phone?: string;
  password: string;
  status: 'active' | 'revoked';
  created_at: string;
}

const DEMO_SESSION_KEY = 'apni_estate_demo_session_active';
const DEMO_LICENSES_KEY = 'apni_estate_demo_licenses';
const DEMO_ACTIVE_MEMBER_KEY = 'apni_estate_demo_active_member';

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

  public getDemoLicenses(): DemoLicenseRecord[] {
    try {
      const raw = localStorage.getItem(DEMO_LICENSES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveDemoLicenses(list: DemoLicenseRecord[]): void {
    try {
      localStorage.setItem(DEMO_LICENSES_KEY, JSON.stringify(list));
    } catch {}
  }

  public addDemoLicense(params: {
    email: string;
    fullName: string;
    role: UserRole;
    password: string;
    phone?: string;
  }): DemoLicenseRecord {
    const cleanEmail = params.email.trim().toLowerCase();
    const list = this.getDemoLicenses();
    const existingIdx = list.findIndex((l) => l.email.toLowerCase() === cleanEmail);

    const record: DemoLicenseRecord = {
      id: existingIdx >= 0 ? list[existingIdx].id : `demo-lic-${Date.now()}`,
      organization_id: 'org-demo-1',
      email: cleanEmail,
      full_name: params.fullName.trim(),
      role: params.role,
      phone: params.phone?.trim() || '',
      password: params.password.trim(),
      status: 'active',
      created_at: new Date().toISOString()
    };

    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.push(record);
    }
    this.saveDemoLicenses(list);
    return record;
  }

  public updateDemoLicenseRole(id: string, role: UserRole): void {
    const list = this.getDemoLicenses().map((l) => (l.id === id ? { ...l, role } : l));
    this.saveDemoLicenses(list);
  }

  public updateDemoLicensePassword(id: string, newPassword: string): void {
    const list = this.getDemoLicenses().map((l) =>
      l.id === id ? { ...l, password: newPassword.trim() } : l
    );
    this.saveDemoLicenses(list);
    const active = this.getActiveDemoMember();
    if (active && active.id === id) {
      this.setActiveDemoMember({ ...active, password: newPassword.trim() });
    }
  }

  public revokeDemoLicense(id: string): void {
    const list = this.getDemoLicenses().filter((l) => l.id !== id);
    this.saveDemoLicenses(list);
    const active = this.getActiveDemoMember();
    if (active && active.id === id) {
      this.setActiveDemoMember(null);
    }
  }

  public findDemoLicenseByCredentials(email: string, password: string): DemoLicenseRecord | null {
    const cleanEmail = email.trim().toLowerCase();
    const match = this.getDemoLicenses().find(
      (l) => l.status === 'active' && l.email.toLowerCase() === cleanEmail && l.password === password
    );
    return match || null;
  }

  public getActiveDemoMember(): DemoLicenseRecord | null {
    try {
      const raw = localStorage.getItem(DEMO_ACTIVE_MEMBER_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as DemoLicenseRecord;
      if (!parsed?.id) return null;
      // Verify still active in demo licenses list (respects revocation)
      const current = this.getDemoLicenses().find(
        (l) => l.id === parsed.id && l.status === 'active'
      );
      return current || null;
    } catch {
      return null;
    }
  }

  public setActiveDemoMember(member: DemoLicenseRecord | null): void {
    try {
      if (member) {
        localStorage.setItem(DEMO_ACTIVE_MEMBER_KEY, JSON.stringify(member));
      } else {
        localStorage.removeItem(DEMO_ACTIVE_MEMBER_KEY);
      }
    } catch {}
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
