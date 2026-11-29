import crypto from 'crypto';
import {
  parseBody,
  getOtpSecret,
  signOtpToken,
  getSmtpConfig,
  getSupabaseAdmin,
  findAuthUserByEmail
} from '../_lib/serverHelpers.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = parseBody(req);
    const { email, type = 'signin' } = body;
    const cleanEmail = (email || '').toLowerCase().trim();

    if (!cleanEmail || !cleanEmail.includes('@')) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }

    const supabaseAdmin = getSupabaseAdmin();
    if (supabaseAdmin) {
      const existingUser = await findAuthUserByEmail(supabaseAdmin, cleanEmail);
      if (type === 'signin' && !existingUser) {
        return res.status(404).json({
          error: 'No account found with this email. Please create an account first.'
        });
      }
      if (type === 'signup' && existingUser) {
        return res.status(409).json({
          error: 'An account with this email already exists. Please switch to Sign In.'
        });
      }
    }

    const { smtpUser, transporter } = getSmtpConfig();
    if (!transporter) {
      return res.status(500).json({
        error: 'Email service (SMTP_APP_PASSWORD) is not configured on the server.'
      });
    }

    const otpSecret = getOtpSecret();
    const otp = crypto.randomInt(100000, 999999).toString();
    const expiresAt = Date.now() + 10 * 60 * 1000;
    const token = signOtpToken(cleanEmail, otp, expiresAt, otpSecret);

    const subject = type === 'signup'
      ? 'Your Apni Estate Interiors Verification Code'
      : 'Your Apni Estate Interiors Login Code';

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #F4F6FA; margin: 0; padding: 40px 20px; color: #111827; }
          .card { max-width: 480px; margin: 0 auto; background: #FFFFFF; border-radius: 16px; padding: 36px 32px; border: 1px solid #E5E7EB; box-shadow: 0 4px 12px rgba(0,0,0,0.04); }
          .logo { display: inline-block; padding: 8px 16px; background: #EFF6FF; border-radius: 8px; font-weight: 700; color: #1D4ED8; font-size: 13px; letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 24px; }
          h1 { font-size: 22px; font-weight: 700; color: #111827; margin: 0 0 12px 0; }
          p { font-size: 14px; line-height: 1.6; color: #4B5563; margin: 0 0 24px 0; }
          .code-box { background: #F8FAFC; border: 1px dashed #BFDBFE; border-radius: 12px; padding: 20px; text-align: center; margin-bottom: 24px; }
          .code { font-family: 'Courier New', monospace; font-size: 32px; font-weight: 800; letter-spacing: 8px; color: #1D4ED8; }
          .footer { font-size: 12px; color: #9CA3AF; text-align: center; margin-top: 32px; }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="logo">APNI ESTATE INTERIORS</div>
          <h1>${type === 'signup' ? 'Verify Your Email Address' : 'Sign in to Your Workspace'}</h1>
          <p>Use the 6-digit verification code below to ${type === 'signup' ? 'complete your registration' : 'securely sign in to your interior studio account'}.</p>
          <div class="code-box">
            <div class="code">${otp}</div>
          </div>
          <p style="font-size: 12px; color: #6B7280;">This code expires in 10 minutes. Do not share this code with anyone.</p>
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
      subject,
      text: `Your Apni Estate Interiors verification code is: ${otp}. Valid for 10 minutes.`,
      html: htmlContent,
    });

    return res.status(200).json({
      success: true,
      message: `Verification code sent to ${cleanEmail}. Check your inbox.`,
      token,
    });
  } catch (err) {
    console.error('[OTP] Send error:', err);
    return res.status(500).json({
      error: err?.message || 'Failed to send verification code email. Please verify your email and try again.'
    });
  }
}
