import { FormEvent, useEffect, useState } from 'react';
import { AxiosError } from 'axios';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { resolveBackendUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { TranslationDictionary, useLanguage } from '../context/LanguageContext';

export type AuthTab =
  | 'login'
  | 'register'
  | 'verify-email'
  | 'forgot-password-email'
  | 'forgot-password-reset';

interface AuthDossierCardProps {
  initialTab?: AuthTab;
  initialEmail?: string;
  onSuccess?: () => void;
  onClose?: () => void;
  showCloseButton?: boolean;
}

interface AuthModalProps {
  isOpen: boolean;
  initialTab?: AuthTab;
  initialEmail?: string;
  onClose: () => void;
}

interface AuthViewProps {
  initialTab?: AuthTab;
  initialEmail?: string;
  pendingLobbyCode?: string | null;
  onBackHome: () => void;
  onSuccess?: () => void;
}

interface ApiErrorPayload {
  message?: string | string[];
  statusCode?: number;
}

const USERNAME_REGEX = /^[a-zA-Z0-9_]+$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTP_REGEX = /^\d{6}$/;

function extractErrorMessage(err: unknown, t: TranslationDictionary): string {
  if (err instanceof AxiosError) {
    const status = err.response?.status;
    const data = err.response?.data as ApiErrorPayload | undefined;
    if (Array.isArray(data?.message)) {
      return data.message.join(' • ');
    }
    if (typeof data?.message === 'string' && data.message.trim().length > 0) {
      return data.message;
    }
    if (status === 429) {
      return t.authErrRateLimit;
    }
  }
  if (err instanceof Error) {
    return err.message;
  }
  return t.authErrGeneric;
}

export function AuthDossierCard({
  initialTab = 'login',
  initialEmail = '',
  onSuccess,
  onClose,
  showCloseButton = false,
}: AuthDossierCardProps) {
  const {
    login,
    register,
    verifyEmail,
    resendVerification,
    forgotPassword,
    resetPassword,
    authError,
    clearAuthError,
  } = useAuth();
  const { t } = useLanguage();

  const [activeTab, setActiveTab] = useState<AuthTab>(initialTab);

  const [loginInput, setLoginInput] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');

  const [targetEmail, setTargetEmail] = useState(initialEmail);
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  const [error, setError] = useState<string | null>(authError);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResending, setIsResending] = useState(false);

  useEffect(() => {
    setActiveTab(initialTab);
    if (initialEmail) {
      setTargetEmail(initialEmail);
    }
    setOtpCode('');
    setNewPassword('');
    setError(authError);
    setInfoMessage(null);
  }, [initialTab, initialEmail, authError]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const trimmedUsername = username.trim();
  const normalizedEmail = email.trim().toLowerCase();
  const normalizedTargetEmail = targetEmail.trim().toLowerCase();

  const passwordToCheck =
    activeTab === 'forgot-password-reset' ? newPassword : registerPassword;

  const passwordChecks = {
    minLength: passwordToCheck.length >= 8,
    hasUpper: /[A-Z]/.test(passwordToCheck),
    hasLower: /[a-z]/.test(passwordToCheck),
    hasNumber: /\d/.test(passwordToCheck),
  };

  const isPasswordStrong =
    passwordChecks.minLength &&
    passwordChecks.hasUpper &&
    passwordChecks.hasLower &&
    passwordChecks.hasNumber;

  const validateLogin = (): string | null => {
    if (loginInput.trim().length < 3) {
      return t.authErrLoginShort;
    }
    if (loginPassword.length < 8) {
      return t.authErrPasswordShort;
    }
    return null;
  };

  const validateRegister = (): string | null => {
    if (trimmedUsername.length < 3 || trimmedUsername.length > 20) {
      return t.authErrUsernameLength;
    }
    if (!USERNAME_REGEX.test(trimmedUsername)) {
      return t.authErrUsernameChars;
    }
    if (!EMAIL_REGEX.test(normalizedEmail)) {
      return t.authErrInvalidEmail;
    }
    if (!isPasswordStrong) {
      return t.authErrWeakPassword;
    }
    return null;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (activeTab === 'login') {
      const validationError = validateLogin();
      if (validationError) {
        setError(validationError);
        return;
      }
      setIsSubmitting(true);
      try {
        await login({
          login: loginInput.trim(),
          password: loginPassword,
        });
        onSuccess?.();
      } catch (err) {
        setError(extractErrorMessage(err, t));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (activeTab === 'register') {
      const validationError = validateRegister();
      if (validationError) {
        setError(validationError);
        return;
      }
      setIsSubmitting(true);
      try {
        const createdUser = await register({
          username: trimmedUsername,
          email: normalizedEmail,
          password: registerPassword,
        });
        setTargetEmail(createdUser.email);
        setOtpCode('');
        setResendCooldown(60);
        setInfoMessage(`${t.authInfoOtpSentPrefix}${createdUser.email}.`);
        setActiveTab('verify-email');
      } catch (err) {
        setError(extractErrorMessage(err, t));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (activeTab === 'verify-email') {
      if (!EMAIL_REGEX.test(normalizedTargetEmail)) {
        setError(t.authErrInvalidEmail);
        return;
      }
      if (!OTP_REGEX.test(otpCode.trim())) {
        setError(t.authErrOtpInvalid);
        return;
      }
      setIsSubmitting(true);
      try {
        await verifyEmail({
          email: normalizedTargetEmail,
          code: otpCode.trim(),
        });
        onSuccess?.();
      } catch (err) {
        setError(extractErrorMessage(err, t));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (activeTab === 'forgot-password-email') {
      if (!EMAIL_REGEX.test(normalizedTargetEmail)) {
        setError(t.authErrInvalidEmail);
        return;
      }
      setIsSubmitting(true);
      try {
        const msg = await forgotPassword(normalizedTargetEmail);
        setOtpCode('');
        setNewPassword('');
        setResendCooldown(60);
        setInfoMessage(msg);
        setActiveTab('forgot-password-reset');
      } catch (err) {
        setError(extractErrorMessage(err, t));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (activeTab === 'forgot-password-reset') {
      if (!OTP_REGEX.test(otpCode.trim())) {
        setError(t.authErrOtpInvalid);
        return;
      }
      if (!isPasswordStrong) {
        setError(t.authErrWeakPassword);
        return;
      }
      setIsSubmitting(true);
      try {
        const msg = await resetPassword({
          email: normalizedTargetEmail,
          code: otpCode.trim(),
          newPassword,
        });
        setLoginInput(normalizedTargetEmail);
        setLoginPassword('');
        setOtpCode('');
        setNewPassword('');
        setInfoMessage(msg);
        setActiveTab('login');
      } catch (err) {
        setError(extractErrorMessage(err, t));
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const handleResendCode = async () => {
    if (resendCooldown > 0 || isResending) return;
    setError(null);
    setInfoMessage(null);

    if (!EMAIL_REGEX.test(normalizedTargetEmail)) {
      setError(t.authErrInvalidEmail);
      return;
    }

    setIsResending(true);
    try {
      const msg =
        activeTab === 'verify-email'
          ? await resendVerification(normalizedTargetEmail)
          : await forgotPassword(normalizedTargetEmail);
      setResendCooldown(60);
      setInfoMessage(msg);
    } catch (err) {
      setError(extractErrorMessage(err, t));
    } finally {
      setIsResending(false);
    }
  };

  const switchTab = (tab: AuthTab) => {
    setActiveTab(tab);
    setError(null);
    setInfoMessage(null);
    clearAuthError();
  };

  const handleGoogleAuth = () => {
    window.location.href = resolveBackendUrl('/api/auth/google');
  };

  const kickerText =
    activeTab === 'login'
      ? t.authKickerLogin
      : activeTab === 'register'
        ? t.authKickerRegister
        : activeTab === 'verify-email'
          ? t.authKickerVerify
          : t.authKickerReset;

  const modalTitle =
    activeTab === 'login'
      ? t.authTitleLogin
      : activeTab === 'register'
        ? t.authTitleRegister
        : activeTab === 'verify-email'
          ? t.authTitleVerify
          : t.authTitleReset;

  const showTopTabs = activeTab === 'login' || activeTab === 'register';

  return (
    <div className="auth-modal">
      <div className="auth-modal-header">
        <div>
          <div className="auth-brand-wordmark-row">
            <span className="guessu-emblem sm" aria-hidden="true">
              <span className="guessu-emblem-glyph">G</span>
            </span>
            <span className="auth-brand-wordmark">{t.brandTitle}</span>
            <span className="auth-dossier-kicker">{kickerText}</span>
          </div>
          <div className="auth-modal-brand">
            <ShieldCheck size={19} strokeWidth={2} />
            <h2 id="auth-modal-title">{modalTitle}</h2>
          </div>
        </div>
        {showCloseButton && onClose && (
          <button
            type="button"
            className="modal-close-btn"
            onClick={() => {
              setError(null);
              setInfoMessage(null);
              clearAuthError();
              onClose();
            }}
            aria-label={t.modalCloseBtn}
          >
            <X size={17} strokeWidth={2} />
          </button>
        )}
      </div>

      <div className="auth-modal-body">

      {showTopTabs && (
        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'login'}
            className={activeTab === 'login' ? 'auth-tab active' : 'auth-tab'}
            onClick={() => switchTab('login')}
          >
            <LogIn size={15} strokeWidth={1.75} />
            <span>{t.authTabSignIn}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'register'}
            className={
              activeTab === 'register' ? 'auth-tab active' : 'auth-tab'
            }
            onClick={() => switchTab('register')}
          >
            <UserPlus size={15} strokeWidth={1.75} />
            <span>{t.authTabRegister}</span>
          </button>
        </div>
      )}

      {error && (
        <div className="auth-error-banner" role="alert">
          <AlertCircle size={17} strokeWidth={1.75} />
          <span>{error}</span>
        </div>
      )}

      {infoMessage && (
        <div className="auth-info-banner" role="status">
          <CheckCircle2 size={17} strokeWidth={1.75} />
          <span>{infoMessage}</span>
        </div>
      )}

      <form
        className="auth-form"
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
      >
        {activeTab === 'login' && (
          <>
            <div className="form-field">
              <label htmlFor="auth-login-input">{t.authLabelLogin}</label>
              <div className="input-wrapper">
                <UserIcon size={16} strokeWidth={1.75} />
                <input
                  id="auth-login-input"
                  type="text"
                  autoComplete="username"
                  value={loginInput}
                  onChange={(e) => setLoginInput(e.target.value)}
                  placeholder={t.authPlaceholderLogin}
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <div className="field-label-row">
                <label htmlFor="auth-login-password">{t.authLabelPassword}</label>
                <button
                  type="button"
                  className="inline-link-btn"
                  onClick={() => {
                    if (EMAIL_REGEX.test(loginInput.trim())) {
                      setTargetEmail(loginInput.trim().toLowerCase());
                    }
                    switchTab('forgot-password-email');
                  }}
                >
                  {t.authForgotPassword}
                </button>
              </div>
              <div className="input-wrapper">
                <Lock size={16} strokeWidth={1.75} />
                <input
                  id="auth-login-password"
                  type="password"
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                />
              </div>
            </div>
          </>
        )}

        {activeTab === 'register' && (
          <>
            <div className="form-field">
              <label htmlFor="auth-register-username">
                {t.authLabelUsername}{' '}
                <span className="field-hint">{t.authUsernameHint}</span>
              </label>
              <div className="input-wrapper">
                <UserIcon size={16} strokeWidth={1.75} />
                <input
                  id="auth-register-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t.authPlaceholderUsername}
                  maxLength={20}
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="auth-register-email">{t.authLabelEmail}</label>
              <div className="input-wrapper">
                <Mail size={16} strokeWidth={1.75} />
                <input
                  id="auth-register-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.authPlaceholderEmail}
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="auth-register-password">
                {t.authLabelPassword}
              </label>
              <div className="input-wrapper">
                <Lock size={16} strokeWidth={1.75} />
                <input
                  id="auth-register-password"
                  type="password"
                  autoComplete="new-password"
                  value={registerPassword}
                  onChange={(e) => setRegisterPassword(e.target.value)}
                  placeholder={t.authPlaceholderNewPassword}
                  required
                />
              </div>

              <ul
                className="password-checklist"
                aria-label={t.authLabelPassword}
              >
                <li className={passwordChecks.minLength ? 'met' : ''}>
                  <CheckCircle2 size={13} strokeWidth={1.75} /> {t.authPwMinLength}
                </li>
                <li className={passwordChecks.hasUpper ? 'met' : ''}>
                  <CheckCircle2 size={13} strokeWidth={1.75} /> {t.authPwUpper}
                </li>
                <li className={passwordChecks.hasLower ? 'met' : ''}>
                  <CheckCircle2 size={13} strokeWidth={1.75} /> {t.authPwLower}
                </li>
                <li className={passwordChecks.hasNumber ? 'met' : ''}>
                  <CheckCircle2 size={13} strokeWidth={1.75} /> {t.authPwNumber}
                </li>
              </ul>
            </div>
          </>
        )}

        {activeTab === 'verify-email' && (
          <>
            <p className="otp-description">
              {t.authVerifyDescPrefix}
              <strong>{normalizedTargetEmail || t.authLabelEmail}</strong>
              {t.authVerifyDescSuffix}
            </p>

            <div className="form-field">
              <label htmlFor="auth-verify-otp">{t.authLabelVerifyOtp}</label>
              <div className="input-wrapper otp-input-wrapper">
                <KeyRound size={16} strokeWidth={1.75} />
                <input
                  id="auth-verify-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) =>
                    setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  placeholder="123456"
                  required
                />
              </div>
            </div>
          </>
        )}

        {activeTab === 'forgot-password-email' && (
          <>
            <p className="otp-description">{t.authForgotDesc}</p>

            <div className="form-field">
              <label htmlFor="auth-forgot-email">{t.authLabelEmail}</label>
              <div className="input-wrapper">
                <Mail size={16} strokeWidth={1.75} />
                <input
                  id="auth-forgot-email"
                  type="email"
                  autoComplete="email"
                  value={targetEmail}
                  onChange={(e) => setTargetEmail(e.target.value)}
                  placeholder={t.authPlaceholderEmail}
                  required
                />
              </div>
            </div>
          </>
        )}

        {activeTab === 'forgot-password-reset' && (
          <>
            <p className="otp-description">
              {t.authResetDescPrefix}
              <strong>{normalizedTargetEmail}</strong>
              {t.authResetDescSuffix}
            </p>

            <div className="form-field">
              <label htmlFor="auth-reset-otp">{t.authLabelResetOtp}</label>
              <div className="input-wrapper otp-input-wrapper">
                <KeyRound size={16} strokeWidth={1.75} />
                <input
                  id="auth-reset-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) =>
                    setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  placeholder="123456"
                  required
                />
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="auth-reset-new-password">
                {t.authLabelNewPassword}
              </label>
              <div className="input-wrapper">
                <Lock size={16} strokeWidth={1.75} />
                <input
                  id="auth-reset-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={t.authPlaceholderNewPassword}
                  required
                />
              </div>

              <ul
                className="password-checklist"
                aria-label={t.authLabelNewPassword}
              >
                <li className={passwordChecks.minLength ? 'met' : ''}>
                  <CheckCircle2 size={13} strokeWidth={1.75} /> {t.authPwMinLength}
                </li>
                <li className={passwordChecks.hasUpper ? 'met' : ''}>
                  <CheckCircle2 size={13} strokeWidth={1.75} /> {t.authPwUpper}
                </li>
                <li className={passwordChecks.hasLower ? 'met' : ''}>
                  <CheckCircle2 size={13} strokeWidth={1.75} /> {t.authPwLower}
                </li>
                <li className={passwordChecks.hasNumber ? 'met' : ''}>
                  <CheckCircle2 size={13} strokeWidth={1.75} /> {t.authPwNumber}
                </li>
              </ul>
            </div>
          </>
        )}

        <button
          type="submit"
          className="btn-tactile btn-tactile-primary auth-submit-btn"
          disabled={isSubmitting}
        >
          {isSubmitting
            ? t.authSubmitting
            : activeTab === 'login'
              ? t.authSubmitLogin
              : activeTab === 'register'
                ? t.authSubmitRegister
                : activeTab === 'verify-email'
                  ? t.authSubmitVerify
                  : activeTab === 'forgot-password-email'
                    ? t.authSubmitSendReset
                    : t.authSubmitReset}
        </button>
      </form>

      {(activeTab === 'verify-email' ||
        activeTab === 'forgot-password-reset') && (
        <div className="otp-actions-row">
          <button
            type="button"
            className="btn-tactile btn-tactile-ghost sm resend-otp-btn"
            disabled={resendCooldown > 0 || isResending}
            onClick={() => void handleResendCode()}
          >
            <RefreshCw size={14} strokeWidth={1.75} />
            <span>
              {isResending
                ? t.authSending
                : resendCooldown > 0
                  ? `${t.authResendInPrefix}${resendCooldown}${t.mpSecondsShort}`
                  : t.authResendCode}
            </span>
          </button>

          <button
            type="button"
            className="inline-link-btn"
            onClick={() => switchTab('login')}
          >
            <ArrowLeft size={14} strokeWidth={1.75} />
            <span>{t.authBackToSignIn}</span>
          </button>
        </div>
      )}

      {activeTab === 'forgot-password-email' && (
        <div className="otp-actions-row single">
          <button
            type="button"
            className="inline-link-btn"
            onClick={() => switchTab('login')}
          >
            <ArrowLeft size={14} strokeWidth={1.75} />
            <span>{t.authBackToSignIn}</span>
          </button>
        </div>
      )}

      {showTopTabs && (
        <>
          <div className="oauth-divider" role="separator">
            <span>{t.authOrDivider}</span>
          </div>

          <button
            type="button"
            className="btn-tactile btn-tactile-secondary oauth-google-btn"
            onClick={handleGoogleAuth}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>{t.authContinueGoogle}</span>
          </button>
        </>
      )}
      </div>
    </div>
  );
}

export function AuthView({
  initialTab = 'login',
  initialEmail = '',
  pendingLobbyCode,
  onBackHome,
  onSuccess,
}: AuthViewProps) {
  const { t } = useLanguage();

  return (
    <section className="auth-view-shell" aria-labelledby="auth-modal-title">
      <div className="auth-view-inner">
        <button
          type="button"
          className="auth-back-link"
          onClick={onBackHome}
        >
          <ArrowLeft size={15} strokeWidth={1.75} />
          <span>{t.authBackToHome}</span>
        </button>

        {pendingLobbyCode && (
          <div className="auth-lobby-notice" role="status">
            <Users size={16} strokeWidth={1.75} />
            <span>
              {t.mpPendingInviteLogin} <code>{pendingLobbyCode}</code>.
            </span>
          </div>
        )}

        <AuthDossierCard
          initialTab={initialTab}
          initialEmail={initialEmail}
          onSuccess={onSuccess}
          showCloseButton={false}
        />
      </div>
    </section>
  );
}

export function AuthModal({
  isOpen,
  initialTab = 'login',
  initialEmail = '',
  onClose,
}: AuthModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <AuthDossierCard
        initialTab={initialTab}
        initialEmail={initialEmail}
        onSuccess={onClose}
        onClose={onClose}
        showCloseButton
      />
    </div>
  );
}
