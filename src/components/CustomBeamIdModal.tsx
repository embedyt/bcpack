import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { KeyRound, X } from 'lucide-react';
import { formatBeamId, isValidBeamId, sanitizeBeamIdDigits } from '../utils/beamId';

interface CustomBeamIdModalProps {
  open: boolean;
  currentBeamId: string;
  onClose: () => void;
  onSaveCustomBeamId: (newBeamId: string) => Promise<void>;
}

export const CustomBeamIdModal: React.FC<CustomBeamIdModalProps> = ({
  open,
  currentBeamId,
  onClose,
  onSaveCustomBeamId,
}) => {
  const [digits, setDigits] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDigits('');
      setError(null);
      setSaving(false);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidBeamId(digits)) {
      setError('Enter exactly 8 numeric digits (0-9).');
      return;
    }
    if (digits === currentBeamId) {
      setError('Choose a different 8-digit BeamID.');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSaveCustomBeamId(digits);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to update BeamID.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="custom-beamid-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="custom-beamid-modal-title"
        >
      <motion.div
        initial={{ scale: 0.95, y: 10, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[380px] bg-white dark:bg-[#141D2E] rounded-3xl border border-[#DCE7F5] dark:border-[#263449] shadow-2xl p-6 transition-colors"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#E8F0FE] dark:bg-[#1B2D48] text-[#1A73E8] dark:text-[#8AB4F8] flex items-center justify-center">
              <KeyRound className="w-4 h-4" aria-hidden="true" />
            </div>
            <h2
              id="custom-beamid-modal-title"
              className="font-display text-base font-semibold text-[#1A1D21] dark:text-[#F1F5F9]"
            >
              Custom BeamID unlocked
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close custom BeamID dialog"
            className="min-h-[40px] min-w-[40px] rounded-full hover:bg-[#F4F8FD] dark:hover:bg-[#1E293B] text-[#5F6368] dark:text-[#9AA5B4] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mt-2 text-xs text-[#5F6368] dark:text-[#9AA5B4]">
          Current ID: <span className="font-mono-tabular font-semibold">{formatBeamId(currentBeamId)}</span>. Enter any available 8-digit numeric BeamID.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4">
          <div>
            <label htmlFor="unlocked-custom-beamid" className="sr-only">
              New 8-digit BeamID
            </label>
            <input
              id="unlocked-custom-beamid"
              type="text"
              inputMode="numeric"
              autoFocus
              value={formatBeamId(digits)}
              onChange={(e) => {
                setError(null);
                setDigits(sanitizeBeamIdDigits(e.target.value));
              }}
              placeholder="0000 0000"
              className="w-full h-13 px-4 rounded-full bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#2A3A52] text-center font-mono-tabular text-xl font-semibold tracking-wider text-[#1A1D21] dark:text-[#F1F5F9] focus:bg-white dark:focus:bg-[#182234] focus:border-[#1A73E8] focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-medium text-[#C5221F] dark:text-[#F28B82] text-center">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-5 rounded-full bg-[#F4F8FD] dark:bg-[#1E293B] text-[#3C4043] dark:text-[#CBD5E1] text-sm font-medium hover:bg-[#E8F0FE] dark:hover:bg-[#26364D] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !isValidBeamId(digits)}
              className="min-h-[44px] px-6 rounded-full bg-[#1A73E8] text-white text-sm font-medium hover:bg-[#1765CC] disabled:opacity-55 cursor-pointer"
            >
              {saving ? 'Checking...' : 'Set BeamID'}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
      )}
    </AnimatePresence>
  );
};
