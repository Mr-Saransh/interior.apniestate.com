// ==============================================================================
// APNI ESTATE INTERIORS - OTP AUTHENTICATION SERVICE (ZOHO SMTP INTEGRATED)
// Strict server-verified HMAC OTP tokens. Zero client-side bypasses.
// ==============================================================================

export interface SendOtpResponse {
  success: boolean;
  message: string;
  error?: string;
}

export interface VerifyOtpResponse {
  success: boolean;
  error?: string;
}

export interface CompleteSignupOtpResponse {
  success: boolean;
  mode?: 'supabase_admin' | 'client_supabase';
  hasPendingInvitations?: boolean;
  invitedStudioName?: string | null;
  error?: string;
}

export interface LoginWithOtpResponse {
  success: boolean;
  email?: string;
  tokenHash?: string;
  error?: string;
}

class OTPService {
  private getTokenKey(cleanEmail: string) {
    return `otp_token_${cleanEmail}`;
  }

  /**
   * Request a real 6-digit OTP emailed via tech@apniestate.com (Zoho SMTP)
   */
  async sendOtp(email: string, type: 'signin' | 'signup' = 'signin'): Promise<SendOtpResponse> {
    const cleanEmail = email.trim().toLowerCase();

    try {
      const response = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, type }),
      });

      const data = await response.json();
      if (!response.ok || !data.success || !data.token) {
        return {
          success: false,
          message: '',
          error: data.error || 'Failed to send verification code. Please check your email address.',
        };
      }

      sessionStorage.setItem(this.getTokenKey(cleanEmail), data.token);

      return {
        success: true,
        message: data.message || `Verification code sent to ${cleanEmail}.`,
      };
    } catch (err: any) {
      return {
        success: false,
        message: '',
        error: err?.message || 'Network error while sending verification email. Please try again.',
      };
    }
  }

  /**
   * Atomically verify the 6-digit OTP and complete signup on the server
   */
  async completeSignupWithOtp(params: {
    email: string;
    password: string;
    code: string;
  }): Promise<CompleteSignupOtpResponse> {
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanCode = params.code.trim();
    const token = sessionStorage.getItem(this.getTokenKey(cleanEmail)) || '';

    if (!token) {
      return {
        success: false,
        error: 'Verification session expired or missing. Please click Resend code.',
      };
    }

    try {
      const response = await fetch('/api/auth/complete-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password: params.password,
          code: cleanCode,
          token,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return {
          success: false,
          error: data.error || 'Invalid or expired verification code.',
        };
      }

      sessionStorage.removeItem(this.getTokenKey(cleanEmail));
      return {
        success: true,
        mode: data.mode,
        hasPendingInvitations: Boolean(data.hasPendingInvitations),
        invitedStudioName: data.invitedStudioName || null,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Verification failed. Please try again.',
      };
    }
  }

  /**
   * Atomically verify 6-digit OTP for passwordless Sign In
   */
  async loginWithVerifiedOtp(params: {
    email: string;
    code: string;
  }): Promise<LoginWithOtpResponse> {
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanCode = params.code.trim();
    const token = sessionStorage.getItem(this.getTokenKey(cleanEmail)) || '';

    if (!token) {
      return {
        success: false,
        error: 'Verification session missing or expired. Please request a new code.',
      };
    }

    try {
      const response = await fetch('/api/auth/login-with-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          code: cleanCode,
          token,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        return {
          success: false,
          error: data.error || 'Invalid or expired verification code.',
        };
      }

      sessionStorage.removeItem(this.getTokenKey(cleanEmail));
      return {
        success: true,
        email: data.email || cleanEmail,
        tokenHash: data.tokenHash,
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'OTP verification failed. Please try again.',
      };
    }
  }

  /**
   * General verification check helper
   */
  async verifyOtp(email: string, code: string): Promise<VerifyOtpResponse> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();
    const token = sessionStorage.getItem(this.getTokenKey(cleanEmail)) || '';

    if (!token) {
      return {
        success: false,
        error: 'Verification session missing or expired. Please request a new code.',
      };
    }

    try {
      const response = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, code: cleanCode, token }),
      });

      const data = await response.json();
      if (response.ok && data.success) {
        sessionStorage.removeItem(this.getTokenKey(cleanEmail));
        return { success: true };
      }

      return {
        success: false,
        error: data.error || 'Invalid verification code. Please check and try again.',
      };
    } catch {
      return {
        success: false,
        error: 'Unable to verify code right now. Please try again.',
      };
    }
  }
}

export const otpService = new OTPService();
