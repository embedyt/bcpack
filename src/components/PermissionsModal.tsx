import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BellRing, CheckCircle2, Mic, ShieldCheck, Video, X } from 'lucide-react';
import {
  getNotificationPermissionStatus,
  NotificationPermissionState,
  requestNotificationPermission,
} from '../services/notifications';

type MediaPermState = 'prompt' | 'granted' | 'denied' | 'unknown';

interface PermissionsModalProps {
  open: boolean;
  onComplete: () => void;
}

async function queryMediaPerm(name: 'microphone' | 'camera'): Promise<MediaPermState> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.permissions ||
    typeof navigator.permissions.query !== 'function'
  ) {
    return 'unknown';
  }
  try {
    const res = await navigator.permissions.query({
      name: name as PermissionName,
    });
    if (res.state === 'granted' || res.state === 'denied' || res.state === 'prompt') {
      return res.state;
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

export const PermissionsModal: React.FC<PermissionsModalProps> = ({
  open,
  onComplete,
}) => {
  const [micState, setMicState] = useState<MediaPermState>('prompt');
  const [camState, setCamState] = useState<MediaPermState>('prompt');
  const [notifState, setNotifState] =
    useState<NotificationPermissionState>('default');
  const [requesting, setRequesting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const mountedRef = React.useRef(true);
  const inFlightRef = React.useRef(false);
  const completedRef = React.useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      inFlightRef.current = false;
      setRequesting(false);
      return;
    }
    let active = true;
    completedRef.current = false;
    setFeedback(null);
    setRequesting(false);

    void Promise.all([
      queryMediaPerm('microphone'),
      queryMediaPerm('camera'),
      getNotificationPermissionStatus(),
    ])
      .then(([mic, cam, notif]) => {
        if (!active || !mountedRef.current) return;
        setMicState(mic);
        setCamState(cam);
        setNotifState(notif);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [open]);

  const finishOnce = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    onComplete();
  };

  const handleRequestAll = async () => {
    if (inFlightRef.current || requesting) return;
    inFlightRef.current = true;
    setRequesting(true);
    setFeedback(null);

    let micNext: MediaPermState = micState;
    let camNext: MediaPermState = camState;
    let nextNotif: NotificationPermissionState = notifState;

    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === 'function'
      ) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: true,
          });
          stream.getTracks().forEach((track) => track.stop());
          micNext = 'granted';
          camNext = 'granted';
        } catch {
          try {
            const audioStream = await navigator.mediaDevices.getUserMedia({
              audio: true,
              video: false,
            });
            audioStream.getTracks().forEach((t) => t.stop());
            micNext = 'granted';
          } catch {
            micNext = 'denied';
          }
          try {
            const videoStream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: true,
            });
            videoStream.getTracks().forEach((t) => t.stop());
            camNext = 'granted';
          } catch {
            camNext = 'denied';
          }
        }
      }

      if (mountedRef.current) {
        setMicState(micNext);
        setCamState(camNext);
      }

      try {
        nextNotif = await requestNotificationPermission();
      } catch {
        nextNotif = 'default';
      }

      if (mountedRef.current) {
        setNotifState(nextNotif);
      }
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) {
        setRequesting(false);
      }
    }

    if (!mountedRef.current) return;

    if (
      micNext === 'granted' &&
      (camNext === 'granted' || camNext === 'unknown') &&
      (nextNotif === 'granted' || nextNotif === 'unsupported')
    ) {
      finishOnce();
      return;
    }

    setFeedback(
      'Some permissions were skipped or denied. You can continue now and adjust them anytime in device settings.'
    );
  };

  const renderBadge = (granted: boolean, denied: boolean) => {
    if (granted) {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#137333] dark:text-[#81C995] shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Allowed</span>
        </span>
      );
    }
    if (denied) {
      return (
        <span className="text-[11px] font-semibold text-[#C5221F] dark:text-[#F28B82] shrink-0">
          Denied
        </span>
      );
    }
    return (
      <span className="text-[11px] font-medium text-[#5F6368] dark:text-[#9AA5B4] shrink-0">
        Required
      </span>
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="permissions-modal"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="permissions-modal-title"
      >
        <motion.div
          initial={{ scale: 0.95, y: 12, opacity: 0 }}
          animate={{ scale: 1, y: 0, opacity: 1 }}
          exit={{ scale: 0.95, y: 12, opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-[380px] bg-white dark:bg-[#141D2E] rounded-3xl border border-[#DCE7F5] dark:border-[#263449] shadow-2xl p-6 space-y-4 transition-colors"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#E8F0FE] dark:bg-[#1B2D48] text-[#1A73E8] dark:text-[#8AB4F8] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="permissions-modal-title"
                  className="font-display text-base font-bold text-[#1A1D21] dark:text-[#F1F5F9]"
                >
                  Allow call permissions
                </h2>
                <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4]">
                  Ready your microphone, camera, and call alerts
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={finishOnce}
              aria-label="Skip permissions setup"
              className="min-h-[36px] min-w-[36px] rounded-full hover:bg-[#F4F8FD] dark:hover:bg-[#1E293B] text-[#5F6368] dark:text-[#9AA5B4] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="p-3 rounded-2xl bg-[#F4F8FD] dark:bg-[#1B2638] border border-[#DCE7F5] dark:border-[#2A3A52] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Mic
                  className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8] shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
                    Microphone
                  </p>
                  <p className="text-[11px] text-[#5F6368] dark:text-[#9AA5B4] truncate">
                    Used only during active voice and video calls
                  </p>
                </div>
              </div>
              {renderBadge(micState === 'granted', micState === 'denied')}
            </div>

            <div className="p-3 rounded-2xl bg-[#F4F8FD] dark:bg-[#1B2638] border border-[#DCE7F5] dark:border-[#2A3A52] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Video
                  className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8] shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
                    Camera
                  </p>
                  <p className="text-[11px] text-[#5F6368] dark:text-[#9AA5B4] truncate">
                    Stays off until you start or switch to video
                  </p>
                </div>
              </div>
              {renderBadge(camState === 'granted', camState === 'denied')}
            </div>

            <div className="p-3 rounded-2xl bg-[#F4F8FD] dark:bg-[#1B2638] border border-[#DCE7F5] dark:border-[#2A3A52] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <BellRing
                  className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8] shrink-0"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
                    Incoming Call Alerts
                  </p>
                  <p className="text-[11px] text-[#5F6368] dark:text-[#9AA5B4] truncate">
                    Ringtone full-screen call alert on incoming calls
                  </p>
                </div>
              </div>
              {renderBadge(
                notifState === 'granted',
                notifState === 'denied'
              )}
            </div>
          </div>

          {feedback && (
            <p className="text-xs text-[#B06000] dark:text-[#FDD663] bg-[#FEF7E0] dark:bg-[#3A2E11] border border-[#F9AB00]/30 rounded-2xl px-3.5 py-2.5 leading-snug">
              {feedback}
            </p>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={requesting}
              onClick={() => void handleRequestAll()}
              className="w-full min-h-[46px] px-5 rounded-full bg-[#1A73E8] hover:bg-[#1765CC] active:scale-[0.99] disabled:opacity-60 text-white font-display text-sm font-semibold shadow-lg shadow-[#1A73E8]/25 transition-all cursor-pointer select-none"
            >
              {requesting ? 'Requesting access...' : 'Allow Microphone, Camera & Calls'}
            </button>
            <button
              type="button"
              disabled={requesting}
              onClick={finishOnce}
              className="w-full min-h-[40px] px-5 rounded-full text-xs font-semibold text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-[#F1F5F9] hover:bg-[#F4F8FD] dark:hover:bg-[#1E293B] transition-colors cursor-pointer select-none"
            >
              {feedback ? 'Continue into BeamCall' : 'Skip for now'}
            </button>
          </div>
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
};
