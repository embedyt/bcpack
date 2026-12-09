import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Clock, Send, ShieldAlert, X, XCircle } from 'lucide-react';
import { PhoneChangeSession } from '../types/beamcall';
import { formatBeamId } from '../utils/beamId';

interface PhoneChangeModalProps {
  session: PhoneChangeSession | null;
  onCancel: () => void;
}

export const PhoneChangeModal: React.FC<PhoneChangeModalProps> = ({
  session,
  onCancel,
}) => {
  const [secondsLeft, setSecondsLeft] = useState(90);

  useEffect(() => {
    if (!session) return;
    const update = () => {
      const remaining = Math.max(0, Math.ceil((session.expiresAt - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [session]);

  const statusLabel = (() => {
    if (!session) return '';
    switch (session.status) {
      case 'pending_step1':
        return 'Крок 1/2: Натисніть «Підтвердити» у Telegram-боті.';
      case 'pending_step2':
        return 'Крок 2/2: Попередній номер буде відв’язано. Натисніть «Точно замінити номер» у боті.';
      case 'confirmed':
      case 'consumed':
        return 'Підтверджено! Відкриваємо зміну BeamID...';
      case 'cancelled':
        return 'Запит скасовано у Telegram-боті.';
      case 'expired':
        return 'Час очікування (90 с) вичерпано. Створіть новий запит.';
      default:
        return '';
    }
  })();

  const isTerminalError =
    session?.status === 'cancelled' || session?.status === 'expired';
  const isConfirmed =
    session?.status === 'confirmed' || session?.status === 'consumed';

  return (
    <AnimatePresence>
      {session && (
        <motion.div
          key="phone-change-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="phone-change-modal-title"
        >
          <motion.div
            initial={{ scale: 0.95, y: 10, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 8, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-[380px] bg-white dark:bg-[#141D2E] rounded-3xl border border-[#DCE7F5] dark:border-[#263449] shadow-2xl p-5 space-y-4 transition-colors"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#E8F0FE] dark:bg-[#1B2D48] text-[#1A73E8] dark:text-[#8AB4F8] flex items-center justify-center shrink-0">
                  <Send className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="phone-change-modal-title"
                    className="font-display text-sm font-semibold text-[#1A1D21] dark:text-[#F1F5F9] truncate"
                  >
                    Підтвердження в Telegram
                  </h2>
                  <p className="text-[11px] font-mono-tabular text-[#5F6368] dark:text-[#9AA5B4]">
                    ID запиту: {session.requestId}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCancel}
                aria-label="Закрити вікно підтвердження"
                className="min-h-[36px] min-w-[36px] rounded-full hover:bg-[#F4F8FD] dark:hover:bg-[#1E293B] text-[#5F6368] dark:text-[#9AA5B4] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-2xl bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#263449] p-3.5 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-[#5F6368] dark:text-[#9AA5B4]">Поточний номер:</span>
                <span className="font-mono-tabular font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
                  {formatBeamId(session.currentBeamId)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#5F6368] dark:text-[#9AA5B4]">Запитаний код / команда:</span>
                <span className="font-mono-tabular font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                  {session.requestedCode || session.command}
                </span>
              </div>
              {!isTerminalError && !isConfirmed && (
                <div className="flex justify-between gap-2 pt-1 border-t border-[#E6EEF8] dark:border-[#1E293B]">
                  <span className="flex items-center gap-1 text-[#5F6368] dark:text-[#9AA5B4]">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Залишилось:</span>
                  </span>
                  <span className="font-mono-tabular font-semibold text-[#B06000] dark:text-[#FDD663]">
                    {secondsLeft} с
                  </span>
                </div>
              )}
            </div>

            <div
              className={`rounded-2xl p-3 text-xs font-medium flex items-start gap-2.5 border ${
                isTerminalError
                  ? 'bg-[#FCE8E6] dark:bg-[#491B1A] border-[#FAD2CF] dark:border-[#6A2B2A] text-[#C5221F] dark:text-[#F28B82]'
                  : isConfirmed
                    ? 'bg-[#E6F4EA] dark:bg-[#163322] border-[#CEEAD6] dark:border-[#255438] text-[#137333] dark:text-[#81C995]'
                    : session.status === 'pending_step2'
                      ? 'bg-[#FEF7E0] dark:bg-[#3A2E11] border-[#F9AB00]/40 text-[#B06000] dark:text-[#FDD663]'
                      : 'bg-[#E8F0FE] dark:bg-[#1B2D48] border-[#D2E3FC] dark:border-[#2C456E] text-[#1967D2] dark:text-[#8AB4F8]'
              }`}
            >
              {isTerminalError ? (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : isConfirmed ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span className="leading-snug">{statusLabel}</span>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[40px] px-5 rounded-full bg-[#F4F8FD] dark:bg-[#1E293B] text-[#3C4043] dark:text-[#CBD5E1] text-xs font-semibold hover:bg-[#E8F0FE] dark:hover:bg-[#26364D] cursor-pointer"
              >
                {isTerminalError ? 'Закрити' : 'Скасувати (*0#)'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
