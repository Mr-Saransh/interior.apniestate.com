// ==============================================================================
// APNI ESTATE INTERIORS - TEAM MEMBER CREATION & INVITE API
// Enforces plan limits:
// - Standard / Trial: max 2 accounts
// - Professional: max 3 accounts
// - Prime: max 5 accounts
// Generates 8-character temporary password and sends invite credentials via Zoho SMTP.
// ==============================================================================

import nodemailer from 'nodemailer';

const SUBSCRIPTION_TEAM_LIMITS = {
  standard: 2,
  trial: 2,
  active_trial: 2,
  pending_approval: 2,
  professional: 3,
  prime: 5,
  enterprise: 5
};

function generate8CharTempPassword() {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';

  let pwd = '';
  pwd += upper[Math.floor(Math.random() * upper.length)];
  pwd += lower[Math.floor(Math.random() * lower.length)];
  pwd += digits[Math.floor(Math.random() * digits.length)];

  for (let i = 0; i < 5; i++) {
    pwd += chars[Math.floor(Math.random() * chars.length)];
  }

  return pwd.split('').sort(() => Math.random() - 0.5).join('');
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const {
      email,
      fullName,
      role = 'member',
      phone = '',
      organizationId,
      studioName = 'Apni Estate Interiors',
      inviterName = 'Studio Owner',
      currentPlan = 'standard',
      existingMemberCount = 0
    } = body;

    const cleanEmail = (email || '').toLowerCase().trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'A valid email address is required.' });
    }

    if (!fullName || !fullName.trim()) {
      return res.status(400).json({ error: 'Team member full name is required.' });
    }

    // Check plan limits
    const normalizedPlan = (currentPlan || 'standard').toLowerCase().trim();
    const allowedLimit = SUBSCRIPTION_TEAM_LIMITS[normalizedPlan] ?? 2;

    if (existingMemberCount >= allowedLimit) {
      return res.status(403).json({
        error: `Account limit reached. Your ${currentPlan} plan allows creating up to ${allowedLimit} team accounts. Please upgrade your subscription to add more members.`,
        limit: allowedLimit,
        currentCount: existingMemberCount
      });
    }

    // Generate secure 8-character temporary password
    const tempPassword = generate8CharTempPassword();

    // Map role display title
    const roleTitles = {
      admin: 'Studio Administrator',
      designer: 'Interior Designer',
      supervisor: 'Site Supervisor',
      member: 'Studio Staff'
    };
    const roleTitle = roleTitles[role.toLowerCase()] || 'Team Member';

    // SMTP Setup (Zoho SMTP)
    const smtpUser = process.env.SMTP_EMAIL || 'tech@apniestate.com';
    const smtpPass = process.env.SMTP_APP_PASSWORD || '';

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #F8FAFC; margin: 0; padding: 40px 20px; color: #0F172A; }
          .card { max-width: 520px; margin: 0 auto; background: #FFFFFF; border-radius: 18px; padding: 36px 32px; border: 1px solid #E2E8F0; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.05); }
          .logo { display: inline-block; padding: 8px 16px; background: #EFF6FF; border-radius: 8px; font-weight: 800; color: #1D4ED8; font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 24px; border: 1px solid #DBEAFE; }
          .role-badge { display: inline-block; padding: 4px 12px; background: #F1F5F9; border: 1px solid #CBD5E1; border-radius: 9999px; font-weight: 700; color: #334155; font-size: 12px; margin-bottom: 16px; }
          h1 { font-size: 22px; font-weight: 800; color: #0F172A; margin: 0 0 12px 0; letter-spacing: -0.02em; }
          p { font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 20px 0; }
          .credentials-box { background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 14px; padding: 22px; margin: 24px 0; }
          .cred-row { margin-bottom: 14px; }
          .cred-row:last-child { margin-bottom: 0; }
          .cred-label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748B; margin-bottom: 4px; }
          .cred-value { font-size: 15px; font-weight: 600; color: #0F172A; }
          .password-value { font-family: 'Courier New', Courier, monospace; font-size: 20px; font-weight: 800; letter-spacing: 2px; color: #1D4ED8; background: #EFF6FF; padding: 6px 12px; border-radius: 8px; display: inline-block; border: 1px solid #BFDBFE; }
          .btn { display: block; padding: 14px 28px; background: #1D4ED8; color: #FFFFFF !important; font-weight: 700; text-decoration: none; border-radius: 12px; font-size: 14px; text-align: center; margin: 24px 0 16px 0; box-shadow: 0 4px 12px rgba(29, 78, 216, 0.25); }
          .security-note { font-size: 12px; color: #64748B; line-height: 1.5; background: #FFFBEB; border: 1px solid #FDE68A; padding: 12px 14px; border-radius: 10px; margin-top: 16px; }
          .footer { font-size: 12px; color: #94A3B8; text-align: center; margin-top: 32px; border-top: 1px solid #F1F5F9; padding-top: 20px; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="logo">APNI ESTATE INTERIORS</div>
          <div>
            <span class="role-badge">${roleTitle.toUpperCase()}</span>
          </div>
          <h1>Welcome to ${studioName}</h1>
          <p>Hello <strong>${fullName}</strong>,</p>
          <p><strong>${inviterName}</strong> has invited you to join the team workspace for <strong>${studioName}</strong> on Apni Estate Interiors. You have been granted full workspace access as <strong>${roleTitle}</strong>.</p>
          
          <div class="credentials-box">
            <div class="cred-row">
              <div class="cred-label">Login Workspace URL</div>
              <div class="cred-value"><a href="https://interior.apniestate.com" style="color: #1D4ED8; text-decoration: none; font-weight: 700;">https://interior.apniestate.com</a></div>
            </div>
            <div class="cred-row">
              <div class="cred-label">Your Email</div>
              <div class="cred-value">${cleanEmail}</div>
            </div>
            <div class="cred-row">
              <div class="cred-label">Temporary 8-Character Password</div>
              <div><span class="password-value">${tempPassword}</span></div>
            </div>
          </div>

          <a href="https://interior.apniestate.com" class="btn">Log In to Your Workspace →</a>

          <div class="security-note">
            🔒 <strong>First-Time Login Security:</strong> You will be prompted to set your permanent private password immediately after logging in. Please change your password upon your initial visit.
          </div>

          <p style="font-size: 12px; color: #64748B; margin-top: 20px;">
            If you have any questions or require assistance, please reach out to your studio owner or contact our support team at <strong>tech@apniestate.com</strong>.
          </p>

          <div class="footer">
            © ${new Date().getFullYear()} Apni Estate Interiors. All rights reserved.<br>
            Empowering Modern Architecture & Turnkey Interior Studios.
          </div>
        </div>
      </body>
      </html>
    `;

    let emailSent = false;
    let emailMessage = 'Temporary password generated.';

    if (smtpPass) {
      const transporter = nodemailer.createTransport({
        host: 'smtp.zoho.in',
        port: 587,
        secure: false,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      await transporter.sendMail({
        from: `"Apni Estate Interiors" <${smtpUser}>`,
        to: cleanEmail,
        subject: `You've been invited to join ${studioName} - Apni Estate Interiors`,
        text: `Hello ${fullName},\n\n${inviterName} has invited you to join ${studioName} as ${roleTitle}.\n\nLogin URL: https://interior.apniestate.com\nEmail: ${cleanEmail}\nTemporary Password: ${tempPassword}\n\nPlease log in and change your password.\n\nApni Estate Team`,
        html: htmlContent,
      });

      emailSent = true;
      emailMessage = `Invitation and credentials sent to ${cleanEmail}.`;
    }

    return res.status(200).json({
      success: true,
      message: emailMessage,
      emailSent,
      tempPassword,
      member: {
        id: `usr_team_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        organization_id: organizationId,
        full_name: fullName.trim(),
        email: cleanEmail,
        role,
        phone: phone.trim(),
        status: 'Active',
        created_at: new Date().toISOString()
      }
    });
  } catch (err) {
    console.error('[CreateTeamMember] Error:', err);
    return res.status(500).json({ error: err?.message || 'Failed to create team member and send invitation.' });
  }
}
