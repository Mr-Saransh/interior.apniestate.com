// ==============================================================================
// APNI ESTATE INTERIORS - TEAM LICENSE CREDENTIALS EMAIL API
// Emails an admin-created ID (email) + 8-character password via Zoho SMTP.
// License holders log in directly with zero payment/trial approval required.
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
      fullName = 'Team Member',
      password,
      role = 'designer',
      studioName = 'Apni Estate Studio',
      creatorName = 'Studio Admin'
    } = body;

    const cleanEmail = (email || '').toLowerCase().trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'License password is required.' });
    }

    const { smtpUser, transporter } = getSmtpConfig();
    if (!transporter) {
      return res.status(200).json({
        success: true,
        emailSent: false,
        message: 'License created in database, but SMTP_APP_PASSWORD is not configured so email could not be sent.'
      });
    }

    const roleTitle = ROLE_TITLES[(role || 'designer').toLowerCase()] || 'Team Member';

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #F8FAFC; margin: 0; padding: 40px 20px; color: #0F172A; }
          .card { max-width: 520px; margin: 0 auto; background: #FFFFFF; border-radius: 18px; padding: 36px 32px; border: 1px solid #E2E8F0; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05); }
          .logo { display: inline-block; padding: 8px 16px; background: #EFF6FF; border-radius: 8px; font-weight: 800; color: #1D4ED8; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 24px; border: 1px solid #DBEAFE; }
          .badge { display: inline-block; padding: 4px 12px; background: #ECFDF5; border: 1px solid #A7F3D0; border-radius: 9999px; font-weight: 700; color: #047857; font-size: 12px; margin-bottom: 16px; }
          h1 { font-size: 22px; font-weight: 800; color: #0F172A; margin: 0 0 12px 0; letter-spacing: -0.02em; }
          p { font-size: 14px; line-height: 1.65; color: #475569; margin: 0 0 16px 0; }
          .cred-box { background: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 14px; padding: 18px 20px; margin: 20px 0; }
          .cred-row { margin-bottom: 10px; font-size: 13px; color: #334155; }
          .cred-row:last-child { margin-bottom: 0; }
          .mono { display: inline-block; font-family: 'Courier New', monospace; font-size: 15px; font-weight: 800; color: #0F172A; background: #E2E8F0; padding: 3px 10px; border-radius: 6px; letter-spacing: 0.04em; }
          .btn { display: block; padding: 14px 28px; background: #1D4ED8; color: #FFFFFF !important; font-weight: 700; text-decoration: none; border-radius: 12px; font-size: 14px; text-align: center; margin: 22px 0 16px 0; }
          .note { font-size: 12px; color: #64748B; background: #F1F5F9; padding: 12px 14px; border-radius: 10px; line-height: 1.5; }
          .footer { font-size: 12px; color: #94A3B8; text-align: center; margin-top: 24px; border-top: 1px solid #F1F5F9; padding-top: 16px; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="logo">APNI ESTATE INTERIORS</div>
          <div>
            <span class="badge">COMPANY LICENSE ACTIVE • ${roleTitle.toUpperCase()}</span>
          </div>
          <h1>Your login ID &amp; password for ${studioName}</h1>
          <p>Hello <strong>${fullName}</strong>,</p>
          <p><strong>${creatorName}</strong> has created a team license for you inside <strong>${studioName}</strong>. Sign in directly using the credentials below — no payment or approval step is required.</p>

          <div class="cred-box">
            <div class="cred-row"><strong>Company:</strong> ${studioName}</div>
            <div class="cred-row"><strong>Login ID (Email):</strong> <span class="mono">${cleanEmail}</span></div>
            <div class="cred-row"><strong>Password:</strong> <span class="mono">${password}</span></div>
          </div>

          <a href="https://interior.apniestate.com" class="btn">Sign In to ${studioName} →</a>

          <div class="note">
            Working with more than one company using the same email? Your password opens that company's workspace directly — or if two companies share the exact same email &amp; password, you'll be able to choose your company right after signing in. You can update your password anytime from your top-right account menu.
          </div>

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
      subject: `Your Login Credentials for ${studioName} — Apni Estate Interiors`,
      text: `Hello ${fullName},\n\n${creatorName} created your team license for ${studioName} (${roleTitle}).\n\nLogin URL: https://interior.apniestate.com\nLogin ID: ${cleanEmail}\nPassword: ${password}\n\nNo payment or trial step is required — sign in directly to access projects.`,
      html: htmlContent,
    });

    return res.status(200).json({
      success: true,
      emailSent: true,
      message: `Login credentials emailed to ${cleanEmail}.`
    });
  } catch (err) {
    console.error('[SendLicenseEmail] Error:', err);
    return res.status(500).json({
      error: err?.message || 'Failed to send credentials email.'
    });
  }
}
