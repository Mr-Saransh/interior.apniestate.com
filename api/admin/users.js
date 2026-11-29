import {
  parseBody,
  getSmtpConfig,
  callSupabaseRpc
} from '../_lib/serverHelpers.js';

const ADMIN_PASSCODE = process.env.ADMIN_PORTAL_PASSCODE || '1221';

export default async function handler(req, res) {
  const passcode = req.headers['x-admin-passcode'] || req.query?.passcode || '';
  if (String(passcode).trim() !== ADMIN_PASSCODE) {
    return res.status(401).json({ error: 'Unauthorized admin passcode.' });
  }

  try {
    if (req.method === 'GET') {
      const rpcRes = await callSupabaseRpc('app_admin_list_users', {
        p_passcode: String(passcode).trim()
      });

      if (!rpcRes.ok) {
        if (rpcRes.code === 'PGRST205' || /PGRST205|schema cache/i.test(rpcRes.error || '')) {
          return res.status(200).json({
            configured: false,
            users: [],
            message: 'Database schema is not applied yet. Run supabase/COMPLETE_SETUP.sql in Supabase SQL Editor.'
          });
        }
        return res.status(500).json({ configured: true, error: rpcRes.error });
      }

      return res.status(200).json({
        configured: true,
        users: Array.isArray(rpcRes.data) ? rpcRes.data : []
      });
    }

    if (req.method === 'POST') {
      const body = parseBody(req);
      const { action, userId, email, plan = 'standard' } = body;

      if (!userId) {
        return res.status(400).json({ error: 'userId is required.' });
      }

      const rpcRes = await callSupabaseRpc('app_admin_action', {
        p_passcode: String(passcode).trim(),
        p_action: action,
        p_user_id: userId,
        p_plan: plan
      });

      if (!rpcRes.ok) {
        return res.status(rpcRes.status || 400).json({ error: rpcRes.error || 'Admin action failed.' });
      }

      const result = rpcRes.data || {};
      const targetEmail = result.email || email;

      if (action === 'approve_trial' && targetEmail) {
        const { smtpUser, transporter } = getSmtpConfig();
        if (transporter) {
          const endDateText = result.trialEndsAt
            ? new Date(result.trialEndsAt).toLocaleDateString('en-IN')
            : '7 days';
          await transporter.sendMail({
            from: `"Apni Estate Interiors" <${smtpUser}>`,
            to: targetEmail,
            subject: 'Your 7-Day Free Trial is Activated! - Apni Estate Interiors',
            text: `Hello ${result.fullName || 'Studio Owner'},\n\nYour 7-day free trial is now live until ${endDateText}.\n\nLaunch workspace: https://interior.apniestate.com`,
            html: `<p>Hello <strong>${result.fullName || 'Studio Owner'}</strong>,</p><p>Your <strong>7-day free trial</strong> for <strong>${result.studioName || 'your studio'}</strong> is approved and live until ${endDateText}!</p><p><a href="https://interior.apniestate.com">Launch Workspace →</a></p>`
          }).catch((e) => console.warn('[AdminUsersAPI] Trial approval email skipped:', e?.message));
        }
      }

      return res.status(200).json({ success: true, ...result });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[AdminUsersAPI] Error:', err);
    return res.status(500).json({ error: err?.message || 'Admin API error' });
  }
}
