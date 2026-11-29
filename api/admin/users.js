import {
  parseBody,
  getSmtpConfig,
  getSupabaseAdmin
} from '../_lib/serverHelpers.js';

const ADMIN_PASSCODE = process.env.ADMIN_PORTAL_PASSCODE || '1221';

export default async function handler(req, res) {
  const passcode = req.headers['x-admin-passcode'] || req.query?.passcode || '';
  if (String(passcode).trim() !== ADMIN_PASSCODE) {
    return res.status(401).json({ error: 'Unauthorized admin passcode.' });
  }

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(200).json({
      configured: false,
      users: [],
      message: 'SUPABASE_SERVICE_ROLE_KEY not set on server.'
    });
  }

  try {
    if (req.method === 'GET') {
      const { data: profiles, error: profErr } = await supabaseAdmin
        .from('profiles')
        .select('id, email, full_name, studio_name, phone, city, business_type, role, account_status, organization_id, personal_organization_id, created_at')
        .order('created_at', { ascending: false });

      if (profErr) {
        return res.status(500).json({ configured: true, error: profErr.message });
      }

      const { data: orgs } = await supabaseAdmin
        .from('organizations')
        .select('id, name, owner_user_id, subscription_status, plan, trial_started_at, trial_ends_at, city, created_at');

      const orgById = new Map((orgs || []).map((o) => [o.id, o]));

      const mapped = (profiles || []).map((p) => {
        const org = orgById.get(p.personal_organization_id || p.organization_id);
        const status = org?.subscription_status || p.account_status || 'pending_profile';
        return {
          id: p.id,
          email: p.email || '',
          fullName: p.full_name || '',
          studioName: org?.name || p.studio_name || '',
          phone: p.phone || '',
          city: org?.city || p.city || '',
          businessType: p.business_type || '',
          emailVerified: true,
          status: status === 'trial' ? 'active_trial' : status,
          plan: org?.plan || 'standard',
          trialEndsAt: org?.trial_ends_at || null,
          registeredAt: p.created_at,
          organizationId: org?.id || p.organization_id || null
        };
      });

      return res.status(200).json({ configured: true, users: mapped });
    }

    if (req.method === 'POST') {
      const body = parseBody(req);
      const { action, userId, email, plan = 'standard' } = body;

      if (!userId) {
        return res.status(400).json({ error: 'userId is required.' });
      }

      const { data: prof } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single();

      const targetOrgId = prof?.personal_organization_id || prof?.organization_id;

      if (action === 'approve_trial') {
        const trialEndsAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
        if (targetOrgId) {
          await supabaseAdmin
            .from('organizations')
            .update({
              subscription_status: 'active_trial',
              trial_started_at: new Date().toISOString(),
              trial_ends_at: trialEndsAt,
              plan
            })
            .eq('id', targetOrgId);
        }
        await supabaseAdmin
          .from('profiles')
          .update({ account_status: 'active' })
          .eq('id', userId);

        const { smtpUser, transporter } = getSmtpConfig();
        if (transporter && email) {
          await transporter.sendMail({
            from: `"Apni Estate Interiors" <${smtpUser}>`,
            to: email,
            subject: 'Your 7-Day Free Trial is Activated! - Apni Estate Interiors',
            text: `Hello ${prof?.full_name || 'Studio Owner'},\n\nYour 7-day free trial is now live until ${new Date(trialEndsAt).toLocaleDateString('en-IN')}.\n\nLaunch workspace: https://interior.apniestate.com`,
            html: `<p>Hello <strong>${prof?.full_name || 'Studio Owner'}</strong>,</p><p>Your <strong>7-day free trial</strong> for <strong>${prof?.studio_name || 'your studio'}</strong> is approved and live!</p><p><a href="https://interior.apniestate.com">Launch Workspace →</a></p>`
          }).catch(() => {});
        }

        return res.status(200).json({ success: true, status: 'active_trial', trialEndsAt });
      }

      if (action === 'activate_subscription') {
        if (targetOrgId) {
          await supabaseAdmin
            .from('organizations')
            .update({
              subscription_status: 'active',
              plan
            })
            .eq('id', targetOrgId);
        }
        await supabaseAdmin
          .from('profiles')
          .update({ account_status: 'active' })
          .eq('id', userId);

        return res.status(200).json({ success: true, status: 'active', plan });
      }

      if (action === 'reject') {
        if (targetOrgId) {
          await supabaseAdmin
            .from('organizations')
            .update({ subscription_status: 'rejected' })
            .eq('id', targetOrgId);
        }
        await supabaseAdmin
          .from('profiles')
          .update({ account_status: 'rejected' })
          .eq('id', userId);

        return res.status(200).json({ success: true, status: 'rejected' });
      }

      if (action === 'delete') {
        await supabaseAdmin.auth.admin.deleteUser(userId);
        return res.status(200).json({ success: true });
      }

      return res.status(400).json({ error: 'Unknown admin action.' });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[AdminUsersAPI] Error:', err);
    return res.status(500).json({ error: err?.message || 'Admin API error' });
  }
}
