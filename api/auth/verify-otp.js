import { parseBody, getOtpSecret, verifyOtpToken } from '../_lib/serverHelpers.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = parseBody(req);
    const cleanEmail = (body.email || '').toLowerCase().trim();
    const cleanCode = (body.code || '').trim();
    const token = body.token || '';

    const result = verifyOtpToken(token, cleanEmail, cleanCode, getOtpSecret());
    if (!result.valid) {
      return res.status(400).json({ error: result.error });
    }

    return res.status(200).json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'Failed to verify OTP.' });
  }
}
