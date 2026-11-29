// ==============================================================================
// APNI ESTATE INTERIORS - SUBSCRIPTION PLAN LIMITS (TEAM & PROJECTS)
// Enforces plan entitlements consistently across UI, API, and Supabase RPCs:
// - Cheapest (Standard / Basic / Trial): max 2 team accounts, max 1 project
// - Middle (Professional): max 3 team accounts, max 3 projects
// - Most Expensive (Prime / Enterprise): max 5 team accounts, unlimited projects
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
  standard: 1,
  basic: 1,
  starter: 1,
  trial: 1,
  active_trial: 1,
  pending_approval: 1,
  professional: 3,
  studio: 3,
  pro: 3,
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
  return 1;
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
  return { nextPlan: 'Professional', nextLimit: 3, nextProjectLimit: '3' };
}
