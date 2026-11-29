// ==============================================================================
// APNI ESTATE INTERIORS - SUBSCRIPTION TEAM LIMITS & HELPERS
// Defines team account creation limits based on subscription tier:
// - Cheapest (Standard / Free Trial): max 2 accounts
// - Middle (Professional): max 3 accounts
// - Most Expensive (Prime / Enterprise): max 5 accounts
// ==============================================================================

export const SUBSCRIPTION_TEAM_LIMITS: Record<string, number> = {
  standard: 2,
  trial: 2,
  active_trial: 2,
  pending_approval: 2,
  professional: 3,
  prime: 5,
  enterprise: 5
};

export function getPlanTeamLimit(plan?: string): number {
  const normalized = (plan || 'standard').toLowerCase().trim();
  return SUBSCRIPTION_TEAM_LIMITS[normalized] ?? 2;
}

export function getPlanDisplayName(plan?: string): string {
  const normalized = (plan || 'standard').toLowerCase().trim();
  switch (normalized) {
    case 'prime':
    case 'enterprise':
      return 'Prime Plan';
    case 'professional':
    case 'pro':
      return 'Professional Plan';
    case 'trial':
    case 'active_trial':
      return '7-Day Trial (Standard)';
    case 'standard':
    default:
      return 'Standard Plan';
  }
}

export function getNextPlanUpgrade(plan?: string): { nextPlan: string; nextLimit: number } | null {
  const normalized = (plan || 'standard').toLowerCase().trim();
  if (normalized === 'prime' || normalized === 'enterprise') {
    return null; // Already highest tier
  }
  if (normalized === 'professional' || normalized === 'pro') {
    return { nextPlan: 'Prime', nextLimit: 5 };
  }
  return { nextPlan: 'Professional', nextLimit: 3 };
}

/**
 * Generates an unambiguous 8-character temporary password
 * Uses uppercase, lowercase letters and digits.
 */
export function generate8CharTempPassword(): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  let password = '';
  // Ensure at least one uppercase, one lowercase, and one number
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';

  password += upper[Math.floor(Math.random() * upper.length)];
  password += lower[Math.floor(Math.random() * lower.length)];
  password += digits[Math.floor(Math.random() * digits.length)];

  for (let i = 0; i < 5; i++) {
    password += chars[Math.floor(Math.random() * chars.length)];
  }

  // Shuffle the 8 characters
  return password.split('').sort(() => Math.random() - 0.5).join('');
}
