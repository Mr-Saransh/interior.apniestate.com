import {
  parseBody,
  getOtpSecret,
  verifyOtpToken,
  callSupabaseRpc
} from '../_lib/serverHelpers.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = parseBody(req);
    const cleanEmail = (body.email || '').toLowerCase().trim();
    const password = body.password || '';
    const code = (body.code || '').trim();
    const token = body.token || '';

    if (!password || password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    // 1. Strictly verify the HMAC-signed OTP token + 6-digit code
    const verification = verifyOtpToken(token, cleanEmail, code, getOtpSecret());
    if (!verification.valid) {
      return res.status(400).json({ error: verification.error });
    }

    // 2. Register verified owner directly in Supabase Postgres via RPC (uses publishable key; zero service-role key needed)
    const rpcRes = await callSupabaseRpc('app_register_owner', {
      p_email: cleanEmail,
      p_password: password
    });

    if (!rpcRes.ok || !rpcRes.data?.session_token) {
      if (rpcRes.code === 'PGRST205' || rpcRes.code === 'PGRST202' || /PGRST205|PGRST202|schema cache/i.test(rpcRes.error || '')) {
        console.error('[CompleteSignup] Supabase schema not applied yet — run supabase/COMPLETE_SETUP.sql in Supabase SQL Editor.');
        return res.status(503).json({
          code: rpcRes.code || 'PGRST205',
          error: 'Workspace backend initialization is pending on Supabase. Please contact the studio administrator.'
        });
      }
      const status = /already exists/i.test(rpcRes.error || '') ? 409 : (rpcRes.status || 400);
      return res.status(status).json({
        error: rpcRes.error || 'Could not create owner account.'
      });
    }

    return res.status(200).json({
      success: true,
      verified: true,
      sessionToken: rpcRes.data.session_token,
      user: {
        id: rpcRes.data.user_id,
        email: rpcRes.data.email,
        accountStatus: rpcRes.data.account_status || 'pending_profile'
      }
    });
  } catch (err) {
    console.error('[CompleteSignup] Error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to complete registration.' });
  }
}
