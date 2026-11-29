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

    const supabaseAdmin = getSupabaseAdmin();
    if (!supabaseAdmin) {
      // Fallback: OTP is verified on server; frontend proceeds with standard Supabase Auth signUp
      return res.status(200).json({
        success: true,
        verified: true,
        mode: 'client_supabase'
      });
    }

    // 2. Prevent duplicate accounts
    const existing = await findAuthUserByEmail(supabaseAdmin, cleanEmail);
    if (existing) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please sign in instead.'
      });
    }

    // 3. Create confirmed Supabase Auth user
    const defaultName = cleanEmail.split('@')[0];
    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: defaultName
      }
    });

    if (createError || !created?.user) {
      return res.status(400).json({
        error: createError?.message || 'Could not create account in authentication service.'
      });
    }

    const userId = created.user.id;

    // 4. Create starter profile & check if email has pending team invitations
    let hasPendingInvitations = false;
    let invitedStudioName = null;

    try {
      await supabaseAdmin.from('profiles').upsert({
        id: userId,
        email: cleanEmail,
        full_name: defaultName,
        role: 'member',
        account_status: 'pending_profile'
      });

      const { data: invites } = await supabaseAdmin
        .from('team_invitations')
        .select('*')
        .ilike('email', cleanEmail)
        .eq('status', 'pending');

      if (invites && invites.length > 0) {
        hasPendingInvitations = true;
        invitedStudioName = invites[0].organization_name;
      }
    } catch (dbErr) {
      console.warn('[CompleteSignup] Profile/Invitation pre-sync notice:', dbErr?.message);
    }

    return res.status(200).json({
      success: true,
      verified: true,
      mode: 'supabase_admin',
      userId,
      hasPendingInvitations,
      invitedStudioName
    });
  } catch (err) {
    console.error('[CompleteSignup] Error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to complete registration.' });
  }
}
