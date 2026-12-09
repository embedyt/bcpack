import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Eye, EyeOff, Lock, Mail, Moon, ShieldCheck, Sun, Video } from 'lucide-react';
import { validateEmailAndPassword } from '../utils/authErrors';

export type AuthMode = 'signin' | 'signup';

interface AuthGateScreenProps {
  busy: boolean;
  error: string | null;
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
  onClearError: () => void;
  onSubmitAuth: (
    mode: AuthMode,
    email: string,
    password: string
  ) => Promise<void>;
}

export const AuthGateScreen: React.FC<AuthGateScreenProps> = ({
  busy,
  error,
  theme = 'light',
  onToggleTheme,
  onClearError,
  onSubmitAuth,
}) => {
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayedError = localError || error;

  const handleModeChange = (nextMode: AuthMode) => {
    if (busy || nextMode === mode) return;
    setMode(nextMode);
    setLocalError(null);
    onClearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;

    const validationError = validateEmailAndPassword(email, password);
    if (validationError) {
      setLocalError(validationError);
      return;
    }

    setLocalError(null);
    onClearError();
    await onSubmitAuth(mode, email.trim(), password);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="h-full overflow-y-auto flex flex-col justify-between px-6 py-7 safe-top safe-bottom bg-gradient-to-b from-[#F4F8FD] via-white to-[#EEF4FC] dark:from-[#0E1523] dark:via-[#111927] dark:to-[#0C121D] transition-colors"
    >
      <div className="pt-2 flex items-center justify-between gap-2.5 shrink-0">
        <div className="w-9" aria-hidden="true" />
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-[#1A73E8] text-white flex items-center justify-center shadow-md shadow-[#1A73E8]/25">
            <Video className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="font-display text-xl font-bold tracking-tight text-[#1A1D21] dark:text-[#F1F5F9]">
              BeamCall
            </span>
            <span className="text-[11px] font-medium text-[#5F6368] dark:text-[#9AA5B4]">
              v1.1
            </span>
          </div>
        </div>
        {onToggleTheme ? (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="min-h-[36px] min-w-[36px] rounded-full bg-white/80 dark:bg-[#1A2436] border border-[#DCE7F5] dark:border-[#263449] text-[#5F6368] dark:text-[#CBD5E1] hover:text-[#1A1D21] dark:hover:text-white flex items-center justify-center transition-colors cursor-pointer select-none"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        ) : (
          <div className="w-9" aria-hidden="true" />
        )}
      </div>

      <div className="flex flex-col items-center text-center my-auto py-5">
        <div className="relative mb-5">
          <span
            aria-hidden="true"
            className="absolute -inset-3.5 rounded-full bg-[#1A73E8]/10 dark:bg-[#669DF6]/15 animate-duo-ring"
          />
          <div className="relative w-20 h-20 rounded-full bg-[#E8F0FE] dark:bg-[#192842] border border-[#C6DAFC] dark:border-[#2A4268] flex items-center justify-center shadow-sm">
            <Video className="w-9 h-9 text-[#1A73E8] dark:text-[#8AB4F8]" aria-hidden="true" />
          </div>
        </div>

        <h1 className="font-display text-2xl font-bold tracking-tight text-[#1A1D21] dark:text-[#F1F5F9]">
          Private 8-digit calling
        </h1>
        <p className="mt-2 text-sm text-[#5F6368] dark:text-[#9AA5B4] max-w-[310px] leading-relaxed">
          Sign in or create an account to get your personal 8-digit BeamID and place voice or video calls.
        </p>

        <div className="mt-5 w-full max-w-[330px] bg-white dark:bg-[#141D2E] border border-[#E4ECF7] dark:border-[#263449] rounded-3xl p-4 shadow-xs text-left transition-colors">
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 gap-1 p-1 rounded-full bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#263449]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              disabled={busy}
              onClick={() => handleModeChange('signin')}
              className={`min-h-[38px] rounded-full text-xs font-semibold transition-all cursor-pointer select-none ${
                mode === 'signin'
                  ? 'bg-white dark:bg-[#1D2A40] text-[#1A73E8] dark:text-[#8AB4F8] shadow-xs'
                  : 'text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-[#F1F5F9]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              disabled={busy}
              onClick={() => handleModeChange('signup')}
              className={`min-h-[38px] rounded-full text-xs font-semibold transition-all cursor-pointer select-none ${
                mode === 'signup'
                  ? 'bg-white dark:bg-[#1D2A40] text-[#1A73E8] dark:text-[#8AB4F8] shadow-xs'
                  : 'text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-[#F1F5F9]'
              }`}
            >
              Create Account
            </button>
          </div>

          <form
            noValidate
            onSubmit={(e) => void handleSubmit(e)}
            className="mt-4 space-y-3"
          >
            <div>
              <label
                htmlFor="auth-email-input"
                className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA5B4] mb-1.5"
              >
                Email
              </label>
              <div className="relative flex items-center">
                <Mail
                  className="w-4 h-4 text-[#80868B] dark:text-[#7D8898] absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth-email-input"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  disabled={busy}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (localError) setLocalError(null);
                    if (error) onClearError();
                  }}
                  placeholder="you@example.com"
                  className="w-full h-11 pl-10 pr-4 rounded-full bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#2A3A52] text-sm text-[#1A1D21] dark:text-[#F1F5F9] placeholder:text-[#80868B] dark:placeholder:text-[#6B7788] focus:bg-white dark:focus:bg-[#182234] focus:border-[#1A73E8] focus:outline-none disabled:opacity-60 transition-colors"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="auth-password-input"
                className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA5B4] mb-1.5"
              >
                Password
              </label>
              <div className="relative flex items-center">
                <Lock
                  className="w-4 h-4 text-[#80868B] dark:text-[#7D8898] absolute left-3.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="auth-password-input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    mode === 'signup' ? 'new-password' : 'current-password'
                  }
                  disabled={busy}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (localError) setLocalError(null);
                    if (error) onClearError();
                  }}
                  placeholder="At least 6 characters"
                  className="w-full h-11 pl-10 pr-11 rounded-full bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#2A3A52] text-sm text-[#1A1D21] dark:text-[#F1F5F9] placeholder:text-[#80868B] dark:placeholder:text-[#6B7788] focus:bg-white dark:focus:bg-[#182234] focus:border-[#1A73E8] focus:outline-none disabled:opacity-60 transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 min-h-[36px] min-w-[36px] rounded-full text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-white hover:bg-[#E8F0FE] dark:hover:bg-[#1E293B] flex items-center justify-center transition-colors cursor-pointer select-none"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {displayedError && (
              <p
                role="alert"
                className="text-xs font-medium text-[#C5221F] dark:text-[#F28B82] text-center bg-[#FCE8E6] dark:bg-[#411B1B] border border-[#FAD2CF] dark:border-[#6A2B2A] rounded-2xl px-3.5 py-2.5"
              >
                {displayedError}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] px-6 rounded-full bg-[#1A73E8] hover:bg-[#1765CC] active:scale-[0.99] disabled:opacity-60 text-white font-display text-sm font-semibold shadow-lg shadow-[#1A73E8]/25 flex items-center justify-center transition-all cursor-pointer select-none"
            >
              {busy
                ? mode === 'signin'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'signin'
                  ? 'Sign In'
                  : 'Create Account'}
            </button>
          </form>
        </div>

        <div className="mt-4 w-full max-w-[330px] space-y-2 text-left">
          <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white dark:bg-[#141D2E] border border-[#E4ECF7] dark:border-[#263449] transition-colors">
            <ShieldCheck
              className="w-5 h-5 text-[#34A853] dark:text-[#81C995] shrink-0"
              aria-hidden="true"
            />
            <span className="text-xs text-[#3C4043] dark:text-[#CBD5E1] leading-snug">
              Camera &amp; microphone stay strictly off until you place or accept a call.
            </span>
          </div>
          <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white dark:bg-[#141D2E] border border-[#E4ECF7] dark:border-[#263449] transition-colors">
            <Lock
              className="w-5 h-5 text-[#1A73E8] dark:text-[#8AB4F8] shrink-0"
              aria-hidden="true"
            />
            <span className="text-xs text-[#3C4043] dark:text-[#CBD5E1] leading-snug">
              Private account sign-in protects your 8-digit BeamID directory entry.
            </span>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
