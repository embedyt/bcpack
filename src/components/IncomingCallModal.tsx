import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { BellOff, Phone, PhoneOff, Video } from 'lucide-react';
import { IncomingCallPrompt } from '../hooks/useWebRTCCall';
import { CallType } from '../types/beamcall';
import { formatBeamId, maskBeamId } from '../utils/beamId';
import { AvatarBadge } from './AvatarBadge';

interface IncomingCallModalProps {
  incoming: IncomingCallPrompt | null;
  streamerMode: boolean;
  silentMode?: boolean;
  onAccept: (callType: CallType) => void;
  onDecline: () => void;
}

export const IncomingCallModal: React.FC<IncomingCallModalProps> = ({
  incoming,
  streamerMode,
  silentMode = false,
  onAccept,
  onDecline,
}) => {
  const displayCallerName = incoming
    ? streamerMode
      ? 'Hidden Caller'
      : incoming.callerName
    : '';
  const displayBeamId = incoming
    ? streamerMode
      ? maskBeamId()
      : formatBeamId(incoming.fromBeamId)
    : '';

  return (
    <AnimatePresence>
      {incoming && (
        <motion.div
          key={incoming.callId}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="incoming-caller-name"
        >
      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full max-w-[430px] h-dvh sm:h-[min(860px,calc(100dvh-2rem))] sm:rounded-[34px] beam-gradient-blue text-white flex flex-col items-center justify-between py-10 px-6 safe-top safe-bottom overflow-hidden shadow-2xl"
      >
        <div className="relative z-10 text-center mt-2">
          <p className="text-sm font-medium text-[#D2E3FC]">
            Incoming {incoming.callType === 'video' ? 'video' : 'voice'} call
          </p>
          <p className="mt-1 font-mono-tabular text-xs text-white/75">
            BeamID {displayBeamId}
          </p>
          {silentMode && (
            <span className="mt-2 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/12 border border-white/20 text-[11px] font-medium text-white/90">
              <BellOff className="w-3 h-3" aria-hidden="true" />
              <span>Silent mode</span>
            </span>
          )}
        </div>

        <div className="relative z-10 flex flex-col items-center">
          <div className="relative flex items-center justify-center w-44 h-44">
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 border-[#8AB4F8]/50 animate-duo-ring"
            />
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full border-2 border-[#8AB4F8]/35 animate-duo-ring-delayed"
            />
            <AvatarBadge
              name={displayCallerName}
              avatarId={incoming.callerAvatarId}
              avatarDataUrl={incoming.callerAvatarDataUrl}
              blurred={streamerMode}
              size="xl"
              className="relative z-10 w-28 h-28 text-3xl shadow-xl"
            />
          </div>

          <h2
            id="incoming-caller-name"
            className="mt-6 font-display text-3xl font-semibold tracking-tight text-white text-center"
          >
            {displayCallerName}
          </h2>
          <p className="mt-1.5 text-sm text-white/80">
            {streamerMode
              ? 'Streamer Mode · Caller hidden'
              : incoming.isTestPopup
                ? 'Incoming alert preview'
                : 'BeamCall encrypted peer call'}
          </p>
        </div>

        <div className="relative z-10 flex items-center justify-center gap-8 mb-4">
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={onDecline}
              aria-label="Decline call"
              className="w-16 h-16 rounded-full bg-[#EA4335] hover:bg-[#D93025] active:scale-95 text-white flex items-center justify-center shadow-lg transition-transform cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              <PhoneOff className="w-7 h-7" aria-hidden="true" />
            </button>
            <span className="text-xs font-medium text-white/90">Decline</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => onAccept('audio')}
              aria-label="Accept as voice call"
              className="w-16 h-16 rounded-full bg-[#34A853] hover:bg-[#2E964A] active:scale-95 text-white flex items-center justify-center shadow-lg transition-transform cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              <Phone className="w-7 h-7" aria-hidden="true" />
            </button>
            <span className="text-xs font-medium text-white/90">Audio</span>
          </div>

          {incoming.callType === 'video' && (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => onAccept('video')}
                aria-label="Accept as video call"
                className="w-16 h-16 rounded-full bg-[#1A73E8] hover:bg-[#1765CC] active:scale-95 text-white flex items-center justify-center shadow-lg transition-transform cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                <Video className="w-7 h-7" aria-hidden="true" />
              </button>
              <span className="text-xs font-medium text-white/90">Video</span>
            </div>
          )}
        </div>
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
};
