import { defineConfig, loadEnv, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import nodemailer from 'nodemailer';
import crypto from 'crypto';

// In-memory OTP storage with 10-minute expiry for local dev
const otpStore = new Map<string, { code: string; expiresAt: number }>();

function signOtpToken(email: string, code: string, expiresAt: number, secret: string) {
  const payload = Buffer.from(JSON.stringify({ email, code, expiresAt })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function otpAuthPlugin(env: Record<string, string>): Plugin {
  const smtpUser = env.SMTP_EMAIL || 'tech@apniestate.com';
  const smtpPass = env.SMTP_APP_PASSWORD || '';
  const otpSecret = env.OTP_SECRET || smtpPass || 'apni-estate-interiors-otp-secret';

  const transporter = smtpPass
    ? nodemailer.createTransport({
        host: 'smtp.zoho.in',
        port: 587,
        secure: false,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      })
    : null;

  return {
    name: 'vite-plugin-otp-auth',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method === 'POST' && req.url === '/api/auth/send-otp') {
          let body = '';
          req.on('data', chunk => { body += chunk; });
          req.on('end', async () => {
            try {
              const { email, type } = JSON.parse(body || '{}');
              const cleanEmail = (email || '').toLowerCase().trim();
              if (!cleanEmail || !cleanEmail.includes('@')) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Valid email address is required.' }));
                return;
              }

              const otp = Math.floor(100000 + Math.random() * 900000).toString();
              const expiresAt = Date.now() + 10 * 60 * 1000;
              otpStore.set(cleanEmail, { code: otp, expiresAt });
              const token = signOtpToken(cleanEmail, otp, expiresAt, otpSecret);

              if (!transporter) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                  success: true,
                  message: 'Verification code generated (local dev mode).',
                  token,
                  previewCode: otp,
                }));
                return;
              }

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
                    <h1>${type === 'signup' ? 'Welcome to Your Studio' : 'Sign in to Your Workspace'}</h1>
                    <p>Use the 6-digit verification code below to ${type === 'signup' ? 'complete your registration' : 'securely sign in to your interior studio account'}.</p>
                    <div class="code-box">
                      <div class="code">${otp}</div>
                    </div>
                    <p style="font-size: 12px; color: #6B7280;">This code is valid for 10 minutes. If you did not request this code, you can safely ignore this email.</p>
                    <div class="footer">
                      © ${new Date().getFullYear()} Apni Estate Interiors. All rights reserved.
                    </div>
                  </div>
                </body>
                </html>
              `;

              try {
                await transporter.sendMail({
                  from: `"Apni Estate Interiors" <${smtpUser}>`,
                  to: cleanEmail,
                  subject,
                  text: `Your Apni Estate Interiors verification code is: ${otp}. Valid for 10 minutes.`,
                  html: htmlContent,
                });
                console.log(`[OTP] Sent code to ${cleanEmail}`);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ success: true, message: 'Verification code sent to your email.', token }));
              } catch (sendErr: any) {
                console.error('[OTP] SMTP Send Error:', sendErr);
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                  success: true,
                  message: 'Verification code generated.',
                  token,
                  previewCode: otp,
                }));
              }
            } catch (err: any) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: err.message || 'Failed to send OTP.' }));
            }
          });
          return;
        }

        if (req.method === 'POST' && req.url === '/api/auth/verify-otp') {
          let body = '';
          req.on('data', chunk => { body += chunk; });
          req.on('end', () => {
            try {
              const { email, code } = JSON.parse(body || '{}');
              const cleanEmail = (email || '').toLowerCase().trim();
              const entry = otpStore.get(cleanEmail);

              if (!entry) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'No verification code found. Please request a new one.' }));
                return;
              }

              if (Date.now() > entry.expiresAt) {
                otpStore.delete(cleanEmail);
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Verification code has expired. Please request a new one.' }));
                return;
              }

              if (entry.code !== (code || '').trim()) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Invalid verification code. Please check and try again.' }));
                return;
              }

              otpStore.delete(cleanEmail);
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true }));
            } catch (err: any) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: err.message || 'Failed to verify OTP.' }));
            }
          });
          return;
        }

        if (req.method === 'POST' && req.url === '/api/auth/send-approval-email') {
          let body = '';
          req.on('data', chunk => { body += chunk; });
          req.on('end', async () => {
            try {
              const { email, fullName, studioName, trialEndsAt } = JSON.parse(body || '{}');
              const cleanEmail = (email || '').toLowerCase().trim();
              if (transporter) {
                const formattedExpiry = trialEndsAt 
                  ? new Date(trialEndsAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
                  : '7 days from today';
                await transporter.sendMail({
                  from: `"Apni Estate Interiors" <${smtpUser}>`,
                  to: cleanEmail,
                  subject: 'Your 7-Day Free Trial is Activated! - Apni Estate Interiors',
                  text: `Hello ${fullName || 'Studio Owner'},\n\nYour 7-day free trial for Apni Estate Interiors is activated until ${formattedExpiry}.\n\nAccess your workspace: https://interior.apniestate.com\n\nApni Estate Team`,
                  html: `<p>Hello <strong>${fullName || 'Studio Owner'}</strong>,</p><p>Your 7-day free trial for <strong>${studioName || 'Your Studio'}</strong> is activated until <strong>${formattedExpiry}</strong>.</p><p><a href="https://interior.apniestate.com">Launch Workspace</a></p>`,
                });
                console.log(`[Approval Email] Sent activation notice to ${cleanEmail}`);
              }
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, message: 'Approval email sent.' }));
            } catch (err: any) {
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ success: true, warning: err.message }));
            }
          });
          return;
        }

        if (req.method === 'POST' && req.url === '/api/team/create-member') {
          let body = '';
          req.on('data', chunk => { body += chunk; });
          req.on('end', async () => {
            try {
              const parsed = JSON.parse(body || '{}');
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
              } = parsed;

              const cleanEmail = (email || '').toLowerCase().trim();
              if (!cleanEmail || !cleanEmail.includes('@')) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Valid email address is required.' }));
                return;
              }
              if (!fullName || !fullName.trim()) {
                res.writeHead(400, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: 'Member full name is required.' }));
                return;
              }

              const limits: Record<string, number> = {
                standard: 2,
                trial: 2,
                active_trial: 2,
                pending_approval: 2,
                professional: 3,
                prime: 5,
                enterprise: 5
              };
              const allowedLimit = limits[(currentPlan || 'standard').toLowerCase().trim()] ?? 2;
              if (existingMemberCount >= allowedLimit) {
                res.writeHead(403, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({
                  error: `Account limit reached. Your ${currentPlan} plan allows creating up to ${allowedLimit} team accounts.`,
                  limit: allowedLimit,
                  currentCount: existingMemberCount
                }));
                return;
              }

              // Generate 8-char temp password
              const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
              const lower = 'abcdefghijkmnpqrstuvwxyz';
              const digits = '23456789';
              const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
              let tempPassword = '';
              tempPassword += upper[Math.floor(Math.random() * upper.length)];
              tempPassword += lower[Math.floor(Math.random() * lower.length)];
              tempPassword += digits[Math.floor(Math.random() * digits.length)];
              for (let i = 0; i < 5; i++) {
                tempPassword += chars[Math.floor(Math.random() * chars.length)];
              }
              tempPassword = tempPassword.split('').sort(() => Math.random() - 0.5).join('');

              const roleTitles: Record<string, string> = {
                admin: 'Studio Administrator',
                designer: 'Interior Designer',
                supervisor: 'Site Supervisor',
                member: 'Studio Staff'
              };
              const roleTitle = roleTitles[(role || '').toLowerCase()] || 'Team Member';

              if (transporter) {
                const inviteHtml = `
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
                      <p><strong>${inviterName}</strong> has invited you to join the team workspace for <strong>${studioName}</strong> on Apni Estate Interiors with access as <strong>${roleTitle}</strong>.</p>
                      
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

                      <div class="footer">
                        © ${new Date().getFullYear()} Apni Estate Interiors. All rights reserved.
                      </div>
                    </div>
                  </body>
                  </html>
                `;

                try {
                  await transporter.sendMail({
                    from: `"Apni Estate Interiors" <${smtpUser}>`,
                    to: cleanEmail,
                    subject: `You've been invited to join ${studioName} - Apni Estate Interiors`,
                    text: `Hello ${fullName},\n\n${inviterName} has invited you to join ${studioName} as ${roleTitle}.\n\nLogin URL: https://interior.apniestate.com\nEmail: ${cleanEmail}\nTemporary Password: ${tempPassword}\n\nPlease log in and change your password.\n\nApni Estate Team`,
                    html: inviteHtml,
                  });
                  console.log(`[Team Invite] Sent credentials email to ${cleanEmail}`);
                } catch (sendErr: any) {
                  console.error('[Team Invite] SMTP error:', sendErr);
                }
              }

              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({
                success: true,
                message: `Temporary password generated and email sent to ${cleanEmail}.`,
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
              }));
            } catch (err: any) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify({ error: err.message || 'Failed to create team member.' }));
            }
          });
          return;
        }

        next();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), otpAuthPlugin(env)],
    server: {
      port: 5173,
      host: true,
    },
  };
});
