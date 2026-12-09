import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, DownloadCloud, RefreshCw, X } from 'lucide-react';
import { OtaManifest } from '../types/beamcall';
import { downloadAndApplyOtaUpdate } from '../services/otaUpdater';

interface OtaUpdateModalProps {
  open: boolean;
  currentVersion: string;
  manifest: OtaManifest | null;
  statusMessage?: string | null;
  onClose: () => void;
}

export const OtaUpdateModal: React.FC<OtaUpdateModalProps> = ({
  open,
  currentVersion,
  manifest,
  statusMessage,
  onClose,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleDownload = async () => {
    if (!manifest || downloading) return;
    setError(null);
    setProgress(0);
    setDone(false);
    setDownloading(true);

    const res = await downloadAndApplyOtaUpdate(manifest, (pct) => {
      setProgress(pct);
    });

    setDownloading(false);
    if (res.ok) {
      setDone(true);
    } else {
      setError(res.error ?? 'Не вдалося встановити оновлення.');
    }
  };

  const canDismiss = !manifest?.forceUpdate || Boolean(error);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="ota-update-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ota-update-modal-title"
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
                  <DownloadCloud className="w-4 h-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="ota-update-modal-title"
                    className="font-display text-base font-semibold text-[#1A1D21] dark:text-[#F1F5F9] truncate"
                  >
                    Оновлення BeamCall
                  </h2>
                  <p className="text-[11px] font-mono-tabular text-[#5F6368] dark:text-[#9AA5B4]">
                    Поточна: v{currentVersion}
                    {manifest ? ` -> Нова: v${manifest.version}` : ''}
                  </p>
                </div>
              </div>
              {canDismiss && !downloading && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Закрити вікно оновлення"
                  className="min-h-[36px] min-w-[36px] rounded-full hover:bg-[#F4F8FD] dark:hover:bg-[#1E293B] text-[#5F6368] dark:text-[#9AA5B4] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </div>

            {manifest ? (
              <div className="rounded-2xl bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#263449] p-3.5 space-y-2 text-xs">
                <p className="font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
                  Що нового у версії {manifest.version}:
                </p>
                <p className="text-[#5F6368] dark:text-[#9AA5B4] leading-relaxed whitespace-pre-line">
                  {manifest.patchNotes}
                </p>
                {manifest.forceUpdate && (
                  <p className="text-[11px] font-semibold text-[#B06000] dark:text-[#FDD663]">
                    Обов’язкове оновлення для стабільної роботи.
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-2xl bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#263449] p-3.5 text-xs text-[#5F6368] dark:text-[#9AA5B4]">
                {statusMessage || 'У вас встановлена актуальна версія BeamCall.'}
              </div>
            )}

            {(downloading || progress > 0) && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#1A1D21] dark:text-[#F1F5F9] flex items-center gap-1.5">
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-[#1A73E8] ${downloading ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{done ? 'Застосування оновлення...' : 'Завантаження бандлу...'}</span>
                  </span>
                  <span className="font-mono-tabular font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                    {progress}%
                  </span>
                </div>
                <div
                  className="w-full h-2.5 rounded-full bg-[#E6EEF8] dark:bg-[#1E293B] overflow-hidden"
                  role="progressbar"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${progress}%` }}
                    transition={{ duration: 0.2, ease: 'easeOut' }}
                    className="h-full rounded-full bg-[#1A73E8]"
                  />
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FCE8E6] dark:bg-[#491B1A] border border-[#FAD2CF] dark:border-[#6A2B2A] p-3 text-xs font-medium text-[#C5221F] dark:text-[#F28B82] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {done && (
              <div className="rounded-2xl bg-[#E6F4EA] dark:bg-[#163322] border border-[#CEEAD6] dark:border-[#255438] p-3 text-xs font-medium text-[#137333] dark:text-[#81C995] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Оновлення завантажено та активовано.</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              {canDismiss && !downloading && (
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] px-4 rounded-full bg-[#F4F8FD] dark:bg-[#1E293B] text-[#3C4043] dark:text-[#CBD5E1] text-xs font-semibold hover:bg-[#E8F0FE] dark:hover:bg-[#26364D] cursor-pointer"
                >
                  {manifest ? 'Пізніше' : 'Закрити'}
                </button>
              )}
              {manifest && !done && (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownload()}
                  className="min-h-[42px] px-5 rounded-full bg-[#1A73E8] text-white text-xs font-semibold hover:bg-[#1765CC] disabled:opacity-60 cursor-pointer"
                >
                  {downloading ? `Завантаження ${progress}%` : 'Оновити зараз'}
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
