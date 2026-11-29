import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { createClient } from '@supabase/supabase-js';

export function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body || '{}');
    } catch {
      return {};
    }
  }
  return req.body;
}

export function getOtpSecret(env = process.env) {
  return env.OTP_SECRET || env.SMTP_APP_PASSWORD || 'apni-estate-interiors-otp-secret';
}

export function signOtpToken(email, code, expiresAt, secret) {
  const payload = Buffer.from(JSON.stringify({ email, code, expiresAt })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyOtpToken(token, email, code, secret) {
  const cleanEmail = (email || '').toLowerCase().trim();
  const cleanCode = (code || '').trim();

  if (!cleanEmail || !cleanEmail.includes('@')) {
    return { valid: false, error: 'Valid email address is required.' };
  }
  if (!cleanCode || cleanCode.length !== 6) {
    return { valid: false, error: 'Please enter the complete 6-digit verification code.' };
  }
  if (!token || !token.includes('.')) {
    return { valid: false, error: 'Verification session missing or expired. Please request a new code.' };
  }

  const [payload, sig] = token.split('.');
  const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');

  const sigBuf = Buffer.from(sig || '');
  const expectedBuf = Buffer.from(expectedSig || '');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, error: 'Invalid verification session. Please request a new code.' };
  }

  let decoded;
  try {
    decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, error: 'Corrupted verification session. Please request a new code.' };
  }

  if ((decoded.email || '').toLowerCase().trim() !== cleanEmail) {
    return { valid: false, error: 'Email mismatch. Please request a new verification code.' };
  }

  if (Date.now() > Number(decoded.expiresAt || 0)) {
    return { valid: false, error: 'Verification code has expired. Please request a new one.' };
  }

  if (String(decoded.code || '').trim() !== cleanCode) {
    return { valid: false, error: 'Invalid 6-digit verification code. Please check your inbox and try again.' };
  }

  return { valid: true };
}

export function getSmtpConfig(env = process.env) {
  const smtpUser = env.SMTP_EMAIL || 'tech@apniestate.com';
  const smtpPass = env.SMTP_APP_PASSWORD || '';
  if (!smtpPass) {
    return { smtpUser, smtpPass: '', transporter: null };
  }
  const transporter = nodemailer.createTransport({
    host: 'smtp.zoho.in',
    port: 587,
    secure: false,
    auth: {
      user: smtpUser,
      pass: smtpPass,
    },
  });
  return { smtpUser, smtpPass, transporter };
}

export function getSupabaseRestConfig(env = process.env) {
  const url = (
    env.VITE_SUPABASE_URL ||
    env.NEXT_PUBLIC_SUPABASE_URL ||
    env.SUPABASE_URL ||
    ''
  ).trim().replace(/\/+$/, '');
  const key = (
    env.SUPABASE_SERVICE_ROLE_KEY ||
    env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  return { url, key };
}

export async function callSupabaseRpc(rpcName, params = {}, env = process.env) {
  const { url, key } = getSupabaseRestConfig(env);
  if (!url || !key) {
    return {
      ok: false,
      status: 500,
      code: 'CONFIG_MISSING',
      error: 'Supabase URL or publishable key is missing in server environment variables.'
    };
  }

  const response = await fetch(`${url}/rest/v1/rpc/${rpcName}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: key,
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(params || {}),
  });

  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      code: data?.code || '',
      error: data?.message || data?.error || data?.hint || text || `Supabase RPC ${rpcName} failed`,
    };
  }

  return { ok: true, status: response.status, data };
}

export function getSupabaseAdmin(env = process.env) {
  const url = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || env.SUPABASE_URL || '';
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function findAuthUserByEmail(supabaseAdmin, cleanEmail) {
  let page = 1;
  while (page <= 10) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
    if (error || !data?.users?.length) return null;
    const match = data.users.find((u) => (u.email || '').toLowerCase().trim() === cleanEmail);
    if (match) return match;
    if (data.users.length < 200) return null;
    page += 1;
  }
  return null;
}
