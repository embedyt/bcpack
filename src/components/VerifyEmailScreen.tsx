import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { CheckCircle2, LogOut, MailCheck, RefreshCw, Video } from 'lucide-react';

interface VerifyEmailScreenProps {
  email: string;
  initialCooldownSec?: number;
  checking: boolean;
  resending: boolean;
  signingOut: boolean;
  statusMessage: string | null;
  errorMessage: string | null;
  onCheckVerified: () => Promise<void>;
  onResendEmail: () => Promise<boolean>;
  onSignOut: () => Promise<void>;
}

const RESEND_COOLDOWN_SEC = 45;

export const VerifyEmailScreen: React.FC<VerifyEmailScreenProps> = ({
  email,
  initialCooldownSec = 0,
  checking,
  resending,
  signingOut,
  statusMessage,
  errorMessage,
  onCheckVerified,
  onResendEmail,
  onSignOut,
}) => {
  const [cooldownSec, setCooldownSec] = useState(initialCooldownSec);

  useEffect(() => {
    setCooldownSec(initialCooldownSec);
  }, [initialCooldownSec]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const busy = checking || resending || signingOut;

  const handleResend = async () => {
    if (busy || cooldownSec > 0) return;
    const sent = await onResendEmail();
    if (sent) {
      setCooldownSec(RESEND_COOLDOWN_SEC);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="h-full overflow-y-auto flex flex-col justify-between px-6 py-7 safe-top safe-bottom bg-gradient-to-b from-[#F4F8FD] via-white to-[#EEF4FC] dark:from-[#0E1523] dark:via-[#111927] dark:to-[#0C121D] transition-colors"
    >
      <div className="pt-2 flex items-center justify-center gap-2.5 shrink-0">
        <div className="w-10 h-10 rounded-2xl bg-[#1A73E8] text-white flex items-center justify-center shadow-md shadow-[#1A73E8]/25">
          <Video className="w-5 h-5" aria-hidden="true" />
        </div>
        <span className="font-display text-xl font-bold tracking-tight text-[#1A1D21] dark:text-[#F1F5F9]">
          BeamCall
        </span>
      </div>

      <div className="flex flex-col items-center text-center my-auto py-6">
        <div className="relative mb-6">
          <span
            aria-hidden="true"
            className="absolute -inset-3.5 rounded-full bg-[#1A73E8]/10 dark:bg-[#669DF6]/15 animate-duo-ring"
          />
          <div className="relative w-20 h-20 rounded-full bg-[#E8F0FE] dark:bg-[#192842] border border-[#C6DAFC] dark:border-[#2A4268] flex items-center justify-center shadow-sm">
            <MailCheck className="w-9 h-9 text-[#1A73E8] dark:text-[#8AB4F8]" aria-hidden="true" />
          </div>
        </div>

        <h1 className="font-display text-2xl font-bold tracking-tight text-[#1A1D21] dark:text-[#F1F5F9]">
          Verify your email
        </h1>
        <p className="mt-2.5 text-sm text-[#5F6368] dark:text-[#9AA5B4] max-w-[310px] leading-relaxed">
          Open the verification link sent to your inbox before activating your 8-digit BeamID.
        </p>

        <div className="mt-4 px-4 py-2.5 rounded-full bg-white dark:bg-[#141D2E] border border-[#DCE7F5] dark:border-[#263449] max-w-full">
          <p className="text-xs font-semibold text-[#1A73E8] dark:text-[#8AB4F8] truncate">
            {email}
          </p>
        </div>

        <div className="mt-6 w-full max-w-[330px] bg-white dark:bg-[#141D2E] border border-[#E4ECF7] dark:border-[#263449] rounded-3xl p-4 shadow-xs space-y-3 transition-colors">
          {errorMessage && (
            <p
              role="alert"
              className="text-xs font-medium text-[#C5221F] dark:text-[#F28B82] text-center bg-[#FCE8E6] dark:bg-[#411B1B] border border-[#FAD2CF] dark:border-[#6A2B2A] rounded-2xl px-3.5 py-2.5"
            >
              {errorMessage}
            </p>
          )}

          {statusMessage && (
            <p
              role="status"
              className="text-xs font-medium text-[#137333] dark:text-[#81C995] text-center bg-[#E6F4EA] dark:bg-[#143321] border border-[#CEEAD6] dark:border-[#245638] rounded-2xl px-3.5 py-2.5"
            >
              {statusMessage}
            </p>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void onCheckVerified()}
            className="w-full min-h-[48px] px-5 rounded-full bg-[#1A73E8] hover:bg-[#1765CC] active:scale-[0.99] disabled:opacity-60 text-white font-display text-sm font-semibold shadow-lg shadow-[#1A73E8]/25 flex items-center justify-center gap-2 transition-all cursor-pointer select-none"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {checking ? 'Checking status...' : 'I have verified my email'}
            </span>
          </button>

          <button
            type="button"
            disabled={busy || cooldownSec > 0}
            onClick={() => void handleResend()}
            className="w-full min-h-[44px] px-5 rounded-full bg-[#F4F8FD] dark:bg-[#1B2638] hover:bg-[#E8F0FE] dark:hover:bg-[#23324A] border border-[#DCE7F5] dark:border-[#2A3A52] disabled:opacity-60 text-[#1967D2] dark:text-[#8AB4F8] text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer select-none"
          >
            <RefreshCw
              className={`w-4 h-4 shrink-0 ${resending ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {resending
                ? 'Sending email...'
                : cooldownSec > 0
                  ? `Resend verification email (${cooldownSec}s)`
                  : 'Resend verification email'}
            </span>
          </button>
        </div>
      </div>

      <div className="pt-2 pb-1 flex justify-center">
        <button
          type="button"
          disabled={busy}
          onClick={() => void onSignOut()}
          className="min-h-[44px] px-5 rounded-full text-xs font-semibold text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-[#F1F5F9] hover:bg-white/80 dark:hover:bg-[#1E293B] disabled:opacity-60 flex items-center justify-center gap-2 transition-colors cursor-pointer select-none"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          <span>
            {signingOut ? 'Signing out...' : 'Sign out / Use another email'}
          </span>
        </button>
      </div>
    </motion.div>
  );
};
