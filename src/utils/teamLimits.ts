// ==============================================================================
// APNI ESTATE INTERIORS - SUBSCRIPTION PLAN LIMITS (LICENSES & PROJECTS)
// - Standard / Trial (Cheapest): max 2 team licenses, max 2 projects
// - Professional (Middle): max 3 team licenses, max 5 projects
// - Prime / Enterprise (Most Expensive): max 5 team licenses, unlimited projects
// ==============================================================================

export const SUBSCRIPTION_TEAM_LIMITS: Record<string, number> = {
  standard: 2,
  basic: 2,
  starter: 2,
  trial: 2,
  active_trial: 2,
  pending_approval: 2,
  professional: 3,
  studio: 3,
  pro: 3,
  prime: 5,
  enterprise: 5
};

export const SUBSCRIPTION_PROJECT_LIMITS: Record<string, number | null> = {
  standard: 2,
  basic: 2,
  starter: 2,
  trial: 2,
  active_trial: 2,
  pending_approval: 2,
  professional: 5,
  studio: 5,
  pro: 5,
  prime: null,
  enterprise: null
};

export function getPlanTeamLimit(plan?: string | null): number {
  const normalized = (plan || 'standard').toLowerCase().trim();
  return SUBSCRIPTION_TEAM_LIMITS[normalized] ?? 2;
}

export function getPlanProjectLimit(plan?: string | null): number | null {
  const normalized = (plan || 'standard').toLowerCase().trim();
  if (normalized in SUBSCRIPTION_PROJECT_LIMITS) {
    return SUBSCRIPTION_PROJECT_LIMITS[normalized];
  }
  return 2;
}

export function getPlanDisplayName(plan?: string | null): string {
  const normalized = (plan || 'standard').toLowerCase().trim();
  switch (normalized) {
    case 'prime':
    case 'enterprise':
      return 'Prime Plan';
    case 'professional':
    case 'studio':
    case 'pro':
      return 'Professional Plan';
    case 'trial':
    case 'active_trial':
      return '7-Day Trial (Standard)';
    case 'standard':
    case 'basic':
    case 'starter':
    default:
      return 'Standard Plan';
  }
}

export function getNextPlanUpgrade(
  plan?: string | null
): { nextPlan: string; nextLimit: number; nextProjectLimit: string } | null {
  const normalized = (plan || 'standard').toLowerCase().trim();
  if (normalized === 'prime' || normalized === 'enterprise') {
    return null;
  }
  if (normalized === 'professional' || normalized === 'studio' || normalized === 'pro') {
    return { nextPlan: 'Prime', nextLimit: 5, nextProjectLimit: 'Unlimited' };
  }
  return { nextPlan: 'Professional', nextLimit: 3, nextProjectLimit: '5' };
}

/**
 * Generates a secure 8-character password with uppercase, lowercase, and numbers
 */
export function generate8CharPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const all = upper + lower + digits;

  const chars = [
    upper[Math.floor(Math.random() * upper.length)],
    lower[Math.floor(Math.random() * lower.length)],
    digits[Math.floor(Math.random() * digits.length)]
  ];

  for (let i = 0; i < 5; i++) {
    chars.push(all[Math.floor(Math.random() * all.length)]);
  }

  return chars.sort(() => Math.random() - 0.5).join('');
}
