import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  DownloadCloud,
  Info,
  RefreshCw,
  ShieldCheck,
  Wifi,
  X,
  XCircle,
} from 'lucide-react';
import { ServiceModalKind, UserProfile } from '../types/beamcall';
import { formatBeamId } from '../utils/beamId';
import { getApiBaseUrl } from '../services/pushApi';
import {
  getCachedFcmToken,
  getNotificationPermissionStatus,
} from '../services/notifications';
import {
  APP_NATIVE_VERSION,
  checkForOtaUpdate,
  getCurrentAppVersion,
  OTA_MANIFEST_URL,
} from '../services/otaUpdater';

interface DiagnosticsResult {
  apiConfigured: boolean;
  apiBaseDisplay: string;
  backendReachable: boolean;
  pingMs: number | null;
  telegramConfigured: boolean | null;
  pushTokenPresent: boolean;
  notifPermission: string;
  otaReachable: boolean;
  currentBundleVersion: string;
  checkedAt: string;
}

interface ServiceCodeModalsProps {
  kind: ServiceModalKind | null;
  profile: UserProfile;
  onClose: () => void;
  onOpenOtaCheck: () => void;
}

export const ServiceCodeModals: React.FC<ServiceCodeModalsProps> = ({
  kind,
  profile,
  onClose,
  onOpenOtaCheck,
}) => {
  const [diagLoading, setDiagLoading] = useState(false);
  const [diag, setDiag] = useState<DiagnosticsResult | null>(null);
  const [bundleVersion, setBundleVersion] = useState<string>(APP_NATIVE_VERSION);
  const [tgBotLinked, setTgBotLinked] = useState<boolean | null>(null);

  const apiBase = getApiBaseUrl();

  const runDiagnostics = useCallback(async () => {
    setDiagLoading(true);
    const start = performance.now();
    const endpoint = apiBase ? `${apiBase}/api/health` : '/api/health';

    let backendReachable = false;
    let pingMs: number | null = null;
    let telegramConfigured: boolean | null = null;

    try {
      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer =
        controller !== null
          ? window.setTimeout(() => controller.abort(), 7000)
          : null;
      try {
        const res = await fetch(endpoint, {
          cache: 'no-store',
          ...(controller ? { signal: controller.signal } : {}),
        });
        pingMs = Math.max(1, Math.round(performance.now() - start));
        if (res.ok) {
          backendReachable = true;
          const payload = (await res.json().catch(() => null)) as {
            telegramConfigured?: boolean;
          } | null;
          if (payload && typeof payload.telegramConfigured === 'boolean') {
            telegramConfigured = payload.telegramConfigured;
          }
        }
      } finally {
        if (timer !== null) window.clearTimeout(timer);
      }
    } catch {
      backendReachable = false;
    }

    const [notifPermission, currentBundleVersion, otaRes] = await Promise.all([
      getNotificationPermissionStatus(),
      getCurrentAppVersion(),
      checkForOtaUpdate(),
    ]);

    setTgBotLinked(telegramConfigured);
    setBundleVersion(currentBundleVersion);
    setDiag({
      apiConfigured: Boolean(apiBase),
      apiBaseDisplay: apiBase || 'Локальний / відносний (/api)',
      backendReachable,
      pingMs,
      telegramConfigured,
      pushTokenPresent: Boolean(getCachedFcmToken()),
      notifPermission,
      otaReachable: otaRes.status !== 'unavailable',
      currentBundleVersion,
      checkedAt: new Date().toLocaleTimeString(),
    });
    setDiagLoading(false);
  }, [apiBase]);

  useEffect(() => {
    if (kind === 'diagnostics') {
      void runDiagnostics();
    } else if (kind === 'info') {
      void getCurrentAppVersion().then(setBundleVersion);
      const endpoint = apiBase ? `${apiBase}/api/health` : '/api/health';
      void fetch(endpoint, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { telegramConfigured?: boolean } | null) => {
          if (data && typeof data.telegramConfigured === 'boolean') {
            setTgBotLinked(data.telegramConfigured);
          }
        })
        .catch(() => setTgBotLinked(null));
    }
  }, [kind, apiBase, runDiagnostics]);

  const title =
    kind === 'info'
      ? 'Інфо — BeamCall'
      : kind === 'tutor'
        ? 'Тутор — Як користуватися'
        : 'Діагностика системи';

  const HeaderIcon =
    kind === 'info' ? Info : kind === 'tutor' ? BookOpen : Activity;

  return (
    <AnimatePresence>
      {kind && (
        <motion.div
          key={`service-modal-${kind}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="service-modal-title"
        >
          <motion.div
            initial={{ scale: 0.95, y: 10, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.96, y: 8, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-[390px] max-h-[85dvh] flex flex-col bg-white dark:bg-[#141D2E] rounded-3xl border border-[#DCE7F5] dark:border-[#263449] shadow-2xl overflow-hidden transition-colors"
          >
            <div className="px-5 pt-5 pb-3.5 border-b border-[#EEF3FA] dark:border-[#1E293B] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#E8F0FE] dark:bg-[#1B2D48] text-[#1A73E8] dark:text-[#8AB4F8] flex items-center justify-center shrink-0">
                  <HeaderIcon className="w-4 h-4" aria-hidden="true" />
                </div>
                <h2
                  id="service-modal-title"
                  className="font-display text-base font-semibold text-[#1A1D21] dark:text-[#F1F5F9] truncate"
                >
                  {title}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрити вікно"
                className="min-h-[38px] min-w-[38px] rounded-full hover:bg-[#F4F8FD] dark:hover:bg-[#1E293B] text-[#5F6368] dark:text-[#9AA5B4] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5 text-xs text-[#3C4043] dark:text-[#CBD5E1]">
              {kind === 'info' && (
                <>
                  <div className="rounded-2xl bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#263449] divide-y divide-[#E6EEF8] dark:divide-[#1E293B]">
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#5F6368] dark:text-[#9AA5B4]">Версія APK / бандл</span>
                      <span className="font-mono-tabular font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
                        v{APP_NATIVE_VERSION} ({bundleVersion})
                      </span>
                    </div>
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#5F6368] dark:text-[#9AA5B4]">Статус клієнта</span>
                      <span className="font-semibold text-[#137333] dark:text-[#81C995]">
                        Активний · Онлайн
                      </span>
                    </div>
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#5F6368] dark:text-[#9AA5B4]">Прив’язаний номер</span>
                      <span className="font-mono-tabular font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                        {formatBeamId(profile.beamId)}
                      </span>
                    </div>
                    <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[#5F6368] dark:text-[#9AA5B4]">Telegram-бот</span>
                      <span className="font-semibold">
                        {tgBotLinked === null
                          ? 'Очікується перевірка (*3#)'
                          : tgBotLinked
                            ? 'Підключено (2FA готовий)'
                            : 'Не налаштовано на сервері'}
                      </span>
                    </div>
                    <div className="px-3.5 py-2.5 space-y-1">
                      <span className="block text-[#5F6368] dark:text-[#9AA5B4]">
                        VITE_API_BASE_URL
                      </span>
                      <span className="block font-mono-tabular text-[11px] break-all text-[#1A1D21] dark:text-[#F1F5F9]">
                        {apiBase || 'Не задано (використовується поточний домен)'}
                      </span>
                    </div>
                    <div className="px-3.5 py-2.5 space-y-1">
                      <span className="block text-[#5F6368] dark:text-[#9AA5B4]">
                        OTA-маніфест
                      </span>
                      <span className="block font-mono-tabular text-[11px] break-all text-[#5F6368] dark:text-[#9AA5B4]">
                        {OTA_MANIFEST_URL}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenOtaCheck();
                    }}
                    className="w-full min-h-[42px] px-4 rounded-full bg-[#E8F0FE] dark:bg-[#1B2D48] hover:bg-[#D2E3FC] dark:hover:bg-[#23395B] text-[#1967D2] dark:text-[#8AB4F8] text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <DownloadCloud className="w-4 h-4" aria-hidden="true" />
                    <span>Перевірити OTA-оновлення</span>
                  </button>
                </>
              )}

              {kind === 'tutor' && (
                <>
                  <div className="p-3.5 rounded-2xl bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#263449] space-y-1.5">
                    <p className="font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
                      1. Як зателефонувати за BeamID
                    </p>
                    <p className="leading-relaxed text-[#5F6368] dark:text-[#9AA5B4]">
                      Введіть 8-значний ID співрозмовника на клавіатурі діалера та натисніть зелену кнопку для аудіо- або синю для відеодзвінка.
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#263449] space-y-1.5">
                    <p className="font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
                      2. Звук, мікрофон і дозволи
                    </p>
                    <p className="leading-relaxed text-[#5F6368] dark:text-[#9AA5B4]">
                      Надайте доступ до мікрофона, камери та сповіщень у налаштуваннях. Для швидкої перевірки рингтону і вібрації наберіть <span className="font-mono-tabular font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">*77#</span>.
                    </p>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#263449] space-y-2">
                    <p className="font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
                      3. Сервісні коди діалера
                    </p>
                    <div className="space-y-1.5 font-mono-tabular text-[11px]">
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">*1#</span>
                        <span className="font-sans text-right">Інфо про клієнт і версію</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">*2#</span>
                        <span className="font-sans text-right">Цей тутор</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">*3#</span>
                        <span className="font-sans text-right">Діагностика API, пінгу, push, ТГ</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">*0#</span>
                        <span className="font-sans text-right">Миттєве скасування / закрити вікна</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">*9#</span>
                        <span className="font-sans text-right">Виклик останнього контакту</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">*77#</span>
                        <span className="font-sans text-right">Тест зв’язку, рингтону та вібро</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">*404#</span>
                        <span className="font-sans text-right">Аварійне скидання стану і кешу</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">*1#XXXXX / *70747##</span>
                        <span className="font-sans text-right">Зміна номера (2-крок ТГ)</span>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {kind === 'diagnostics' && (
                <>
                  {diagLoading || !diag ? (
                    <div className="py-8 flex flex-col items-center justify-center gap-2 text-[#5F6368] dark:text-[#9AA5B4]">
                      <RefreshCw className="w-5 h-5 animate-spin text-[#1A73E8]" aria-hidden="true" />
                      <span>Виконується діагностика вузлів...</span>
                    </div>
                  ) : (
                    <div className="rounded-2xl bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#263449] divide-y divide-[#E6EEF8] dark:divide-[#1E293B]">
                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <Wifi className="w-3.5 h-3.5 text-[#1A73E8]" aria-hidden="true" />
                          <span>Бекенд / API</span>
                        </span>
                        <span className="flex items-center gap-1 font-semibold">
                          {diag.backendReachable ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#137333] dark:text-[#81C995]" aria-hidden="true" />
                              <span className="text-[#137333] dark:text-[#81C995]">
                                OK ({diag.pingMs ?? '-'} ms)
                              </span>
                            </>
                          ) : (
                            <>
                              <XCircle className="w-3.5 h-3.5 text-[#C5221F] dark:text-[#F28B82]" aria-hidden="true" />
                              <span className="text-[#C5221F] dark:text-[#F28B82]">
                                Недоступний
                              </span>
                            </>
                          )}
                        </span>
                      </div>

                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-[#5F6368] dark:text-[#9AA5B4]">Push-токен (FCM)</span>
                        <span className="font-semibold">
                          {diag.pushTokenPresent
                            ? 'Зареєстровано'
                            : `Відсутній (дозволи: ${diag.notifPermission})`}
                        </span>
                      </div>

                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-[#5F6368] dark:text-[#9AA5B4]">Прив’язка ТГ-бота</span>
                        <span className="font-semibold">
                          {diag.telegramConfigured === true
                            ? 'Підключено'
                            : diag.telegramConfigured === false
                              ? 'Не налаштовано'
                              : 'Невідомо (API офлайн)'}
                        </span>
                      </div>

                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[#5F6368] dark:text-[#9AA5B4]">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#1A73E8]" aria-hidden="true" />
                          <span>Сервісні коди</span>
                        </span>
                        <span className="font-semibold text-[#137333] dark:text-[#81C995]">
                          Активні (*0# – *70747##)
                        </span>
                      </div>

                      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-[#5F6368] dark:text-[#9AA5B4]">OTA-репозиторій</span>
                        <span className="font-semibold">
                          {diag.otaReachable ? `Доступний (${diag.currentBundleVersion})` : 'Немає маніфесту'}
                        </span>
                      </div>

                      <div className="px-3.5 py-2 text-[11px] text-[#5F6368] dark:text-[#9AA5B4] flex justify-between">
                        <span>URL: {diag.apiBaseDisplay}</span>
                        <span>{diag.checkedAt}</span>
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={diagLoading}
                    onClick={() => void runDiagnostics()}
                    className="w-full min-h-[42px] px-4 rounded-full bg-[#E8F0FE] dark:bg-[#1B2D48] hover:bg-[#D2E3FC] dark:hover:bg-[#23395B] text-[#1967D2] dark:text-[#8AB4F8] text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${diagLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>Повторити перевірку</span>
                  </button>
                </>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#EEF3FA] dark:border-[#1E293B] flex justify-end shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] px-5 rounded-full bg-[#1A73E8] text-white text-xs font-semibold hover:bg-[#1765CC] cursor-pointer"
              >
                Закрити (*0#)
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
