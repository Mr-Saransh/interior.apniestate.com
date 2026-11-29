import {
  parseBody,
  getOtpSecret,
  verifyOtpToken,
  getSupabaseAdmin,
  findAuthUserByEmail
} from '../_lib/serverHelpers.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = parseBody(req);
    const cleanEmail = (body.email || '').toLowerCase().trim();
    const code = (body.code || '').trim();
    const token = body.token || '';

    // 1. Verify OTP strictly
    const verification = verifyOtpToken(token, cleanEmail, code, getOtpSecret());
    if (!verification.valid) {
      return res.status(400).json({ error: verification.error });
    }

    const supabaseAdmin = getSupabaseAdmin();
    if (!supabaseAdmin) {
      return res.status(503).json({
        error: 'Passwordless Email OTP login requires SUPABASE_SERVICE_ROLE_KEY on the server. Please sign in with your password instead.'
      });
    }

    const user = await findAuthUserByEmail(supabaseAdmin, cleanEmail);
    if (!user) {
      return res.status(404).json({
        error: 'No account found with this email. Please create an account first.'
      });
    }

    const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: cleanEmail
    });

    if (linkErr || !linkData?.properties?.hashed_token) {
      return res.status(500).json({
        error: linkErr?.message || 'Failed to create OTP login session.'
      });
    }

    return res.status(200).json({
      success: true,
      email: cleanEmail,
      tokenHash: linkData.properties.hashed_token
    });
  } catch (err) {
    console.error('[LoginWithOtp] Error:', err);
    return res.status(500).json({ error: err?.message || 'OTP login failed.' });
  }
}
