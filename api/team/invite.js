// ==============================================================================
// APNI ESTATE INTERIORS - EMAIL-ONLY TEAM INVITATION API
// Sends invitation email via Zoho SMTP (no temporary password generated).
// Invitees create their own account (with OTP) OR sign in with existing account,
// then select the shared workspace/project from their top-right account menu.
// ==============================================================================

import { parseBody, getSmtpConfig } from '../_lib/serverHelpers.js';

const ROLE_TITLES = {
  owner: 'Studio Owner',
  admin: 'Studio Administrator',
  designer: 'Interior Designer',
  supervisor: 'Site Supervisor',
  member: 'Studio Collaborator'
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = parseBody(req);
    const {
      email,
      role = 'designer',
      studioName = 'Apni Estate Studio',
      inviterName = 'Studio Owner',
      projectName = '',
      alreadyRegistered = false
    } = body;

    const cleanEmail = (email || '').toLowerCase().trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }

    const { smtpUser, transporter } = getSmtpConfig();
    if (!transporter) {
      return res.status(500).json({
        error: 'SMTP email service is not configured on the server.'
      });
    }

    const roleTitle = ROLE_TITLES[(role || 'designer').toLowerCase()] || 'Team Member';
    const scopeLine = projectName
      ? `for project <strong>${projectName}</strong> inside <strong>${studioName}</strong>`
      : `to collaborate on <strong>${studioName}</strong>`;

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #F8FAFC; margin: 0; padding: 40px 20px; color: #0F172A; }
          .card { max-width: 520px; margin: 0 auto; background: #FFFFFF; border-radius: 18px; padding: 36px 32px; border: 1px solid #E2E8F0; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05); }
          .logo { display: inline-block; padding: 8px 16px; background: #EFF6FF; border-radius: 8px; font-weight: 800; color: #1D4ED8; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 24px; border: 1px solid #DBEAFE; }
          .role-badge { display: inline-block; padding: 4px 12px; background: #EFF6FF; border: 1px solid #BFDBFE; border-radius: 9999px; font-weight: 700; color: #1D4ED8; font-size: 12px; margin-bottom: 16px; }
          h1 { font-size: 22px; font-weight: 800; color: #0F172A; margin: 0 0 12px 0; letter-spacing: -0.02em; }
          p { font-size: 14px; line-height: 1.65; color: #475569; margin: 0 0 18px 0; }
          .steps-box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 14px; padding: 20px; margin: 22px 0; }
          .step { font-size: 13px; color: #334155; margin-bottom: 10px; line-height: 1.5; }
          .step:last-child { margin-bottom: 0; }
          .btn { display: block; padding: 14px 28px; background: #1D4ED8; color: #FFFFFF !important; font-weight: 700; text-decoration: none; border-radius: 12px; font-size: 14px; text-align: center; margin: 24px 0 16px 0; box-shadow: 0 4px 12px rgba(29, 78, 216, 0.25); }
          .footer { font-size: 12px; color: #94A3B8; text-align: center; margin-top: 28px; border-top: 1px solid #F1F5F9; padding-top: 18px; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="logo">APNI ESTATE INTERIORS</div>
          <div>
            <span class="role-badge">INVITED AS ${roleTitle.toUpperCase()}</span>
          </div>
          <h1>You're invited to ${projectName || studioName}</h1>
          <p>Hello,</p>
          <p><strong>${inviterName}</strong> invited your email (<strong>${cleanEmail}</strong>) ${scopeLine} on Apni Estate Interiors.</p>

          <div class="steps-box">
            ${alreadyRegistered ? `
              <div class="step"><strong>1. Sign In:</strong> Open Apni Estate Interiors and sign in with your existing account (<strong>${cleanEmail}</strong>).</div>
              <div class="step"><strong>2. Switch Project:</strong> Click your <strong>profile menu in the top-right corner</strong> and select <strong>${projectName || studioName}</strong> — the project will open immediately.</div>
            ` : `
              <div class="step"><strong>Already have an account?</strong> Sign in with <strong>${cleanEmail}</strong>, then select <strong>${projectName || studioName}</strong> from your <strong>top-right profile menu</strong>.</div>
              <div class="step"><strong>New to Apni Estate?</strong> Click <strong>Create Account</strong> with <strong>${cleanEmail}</strong>, set your own password, verify the 6-digit Email OTP, and you'll go straight into the shared project.</div>
            `}
          </div>

          <a href="https://interior.apniestate.com" class="btn">Open Apni Estate Interiors →</a>

          <div class="footer">
            © ${new Date().getFullYear()} Apni Estate Interiors. All rights reserved.
          </div>
        </div>
      </body>
      </html>
    `;

    await transporter.sendMail({
      from: `"Apni Estate Interiors" <${smtpUser}>`,
      to: cleanEmail,
      subject: `Invitation: Join ${projectName ? `${projectName} (${studioName})` : studioName} on Apni Estate Interiors`,
      text: `${inviterName} invited you (${cleanEmail}) as ${roleTitle} to ${studioName}${projectName ? ` - ${projectName}` : ''}.\n\nOpen https://interior.apniestate.com and create your account (verified via Email OTP) or sign in if you already have one, then select ${projectName || studioName} from your top-right profile menu.`,
      html: htmlContent,
    });

    return res.status(200).json({
      success: true,
      message: `Invitation email sent to ${cleanEmail}.`
    });
  } catch (err) {
    console.error('[TeamInviteEmail] Error:', err);
    return res.status(500).json({
      error: err?.message || 'Failed to send invitation email.'
    });
  }
}
