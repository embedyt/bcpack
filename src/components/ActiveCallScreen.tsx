import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Clock,
  Mic,
  MicOff,
  Phone,
  PhoneMissed,
  PhoneOff,
  RefreshCw,
  ShieldAlert,
  Signal,
  SignalLow,
  Video,
  VideoOff,
  Volume1,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ActiveCallInfo,
  CallEndedSummary,
  CallSessionPhase,
  NetworkQuality,
} from '../types/beamcall';
import { applyAudioOutputMode } from '../services/callAudio';
import {
  formatBeamId,
  formatCallDuration,
  isRawBeamIdLabel,
  maskBeamId,
} from '../utils/beamId';
import { AvatarBadge } from './AvatarBadge';

interface ActiveCallScreenProps {
  phase: CallSessionPhase;
  activeCall: ActiveCallInfo | null;
  endedSummary: CallEndedSummary | null;
  streamerMode: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  isMicMuted: boolean;
  isCameraOff: boolean;
  isSpeakerOn: boolean;
  facingMode: 'user' | 'environment';
  networkQuality: NetworkQuality;
  elapsedSec: number;
  mediaNotice?: string | null;
  onToggleMic: () => void;
  onToggleCamera: () => Promise<void> | void;
  onToggleSpeaker: () => void;
  onSwitchCamera: () => Promise<void> | void;
  onEndCall: () => void;
  onRedial: () => Promise<void> | void;
  onDismissEnded: () => void;
}

type CallGradientTone = 'blue' | 'green' | 'orange';

export const ActiveCallScreen: React.FC<ActiveCallScreenProps> = ({
  phase,
  activeCall,
  endedSummary,
  streamerMode,
  localStream,
  remoteStream,
  isMicMuted,
  isCameraOff,
  isSpeakerOn,
  facingMode,
  networkQuality,
  elapsedSec,
  mediaNotice,
  onToggleMic,
  onToggleCamera,
  onToggleSpeaker,
  onSwitchCamera,
  onEndCall,
  onRedial,
  onDismissEnded,
}) => {
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [redialBusy, setRedialBusy] = useState(false);

  const [pipPos, setPipPos] = useState<{ x: number; y: number }>({
    x: 16,
    y: 84,
  });
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const hasRemoteVideo = Boolean(
    remoteStream &&
      remoteStream.getVideoTracks().some((t) => t.readyState === 'live')
  );
  const hasLocalVideo =
    !isCameraOff &&
    Boolean(
      localStream &&
        localStream.getVideoTracks().some((t) => t.readyState === 'live')
    );

  const unlockRemotePlayback = useCallback(() => {
    const audioEl = remoteAudioRef.current;
    if (audioEl && audioEl.srcObject) {
      void applyAudioOutputMode(audioEl, isSpeakerOn);
      audioEl.play().catch(() => undefined);
    }
    const videoEl = remoteVideoRef.current;
    if (videoEl && videoEl.srcObject) {
      videoEl.play().catch(() => undefined);
    }
    const localEl = localVideoRef.current;
    if (localEl && localEl.srcObject) {
      localEl.play().catch(() => undefined);
    }
  }, [isSpeakerOn]);

  useEffect(() => {
    const stageWidth = stageRef.current?.clientWidth ?? 390;
    setPipPos({
      x: Math.max(16, stageWidth - 128),
      y: 84,
    });
  }, [activeCall?.callId]);

  useEffect(() => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) return;
    if (remoteStream) {
      audioEl.srcObject = remoteStream;
      void applyAudioOutputMode(audioEl, isSpeakerOn);
      audioEl.play().catch(() => undefined);
    } else {
      audioEl.srcObject = null;
    }
  }, [remoteStream, phase, isSpeakerOn]);

  useEffect(() => {
    const videoEl = remoteVideoRef.current;
    if (!videoEl) return;
    if (remoteStream && hasRemoteVideo) {
      videoEl.srcObject = remoteStream;
      videoEl.play().catch(() => undefined);
    } else {
      videoEl.srcObject = null;
    }
  }, [remoteStream, hasRemoteVideo]);

  useEffect(() => {
    const localEl = localVideoRef.current;
    if (!localEl) return;
    if (localStream && hasLocalVideo) {
      localEl.srcObject = localStream;
      localEl.muted = true;
      localEl.play().catch(() => undefined);
    } else {
      localEl.srcObject = null;
    }
  }, [localStream, hasLocalVideo]);

  const isEnded = phase === 'ended' && Boolean(endedSummary);
  const currentSubject = activeCall ?? endedSummary;
  const isVisible =
    Boolean(currentSubject) &&
    (phase === 'outgoing' ||
      phase === 'connecting' ||
      phase === 'connected' ||
      phase === 'ended');

  useEffect(() => {
    setRedialBusy(false);
  }, [currentSubject?.callId, phase]);

  const handlePipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pipPos.x,
      origY: pipPos.y,
    };
  };

  const handlePipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state || !state.dragging) return;
    const dx = e.clientX - state.startX;
    const dy = e.clientY - state.startY;
    const width = stageRef.current?.clientWidth ?? 390;
    const height = stageRef.current?.clientHeight ?? 760;
    const maxX = Math.max(16, width - 124);
    const maxY = Math.max(80, height - 210);
    setPipPos({
      x: Math.min(maxX, Math.max(16, state.origX + dx)),
      y: Math.min(maxY, Math.max(76, state.origY + dy)),
    });
  };

  const handlePipPointerUp = () => {
    dragStateRef.current = null;
  };

  const displayPeerName = currentSubject
    ? streamerMode &&
      isRawBeamIdLabel(currentSubject.peerName, currentSubject.peerBeamId)
      ? 'Hidden Caller'
      : currentSubject.peerName
    : '';
  const displayPeerBeamId = currentSubject
    ? streamerMode
      ? maskBeamId()
      : formatBeamId(currentSubject.peerBeamId)
    : '';

  const isPoorOrReconnecting =
    (phase === 'connected' &&
      (networkQuality === 'reconnecting' ||
        networkQuality === 'disconnected' ||
        networkQuality === 'good')) ||
    (phase === 'connecting' && networkQuality === 'disconnected');

  const gradientTone: CallGradientTone = isPoorOrReconnecting
    ? 'orange'
    : phase === 'connected'
      ? 'green'
      : 'blue';

  const gradientClass =
    gradientTone === 'orange'
      ? 'beam-gradient-orange'
      : gradientTone === 'green'
        ? 'beam-gradient-green'
        : 'beam-gradient-blue';

  const statusLabel =
    phase === 'outgoing'
      ? 'Calling...'
      : phase === 'connecting'
        ? 'Connecting...'
        : formatCallDuration(elapsedSec);

  const qualityLabel = isPoorOrReconnecting
    ? networkQuality === 'good'
      ? 'Weak signal'
      : 'Reconnecting'
    : phase === 'connected'
      ? 'Connected'
      : 'Ringing';

  const glowEdgeColor =
    gradientTone === 'orange'
      ? 'rgba(249, 171, 0, 0.48)'
      : gradientTone === 'green'
        ? 'rgba(52, 168, 83, 0.42)'
        : 'rgba(66, 133, 244, 0.46)';

  const ringBorderColor =
    gradientTone === 'orange'
      ? 'border-[#FBBC04]/55'
      : gradientTone === 'green'
        ? 'border-[#5BB974]/50'
        : 'border-[#669DF6]/50';

  const endedTitle = !endedSummary
    ? ''
    : endedSummary.reason === 'declined'
      ? 'Call not accepted'
      : endedSummary.reason === 'no_answer'
        ? 'No answer'
        : endedSummary.reason === 'blocked'
          ? 'Call restricted'
          : endedSummary.reason === 'failed'
            ? 'Connection failed'
            : 'Call ended';

  const endedSubtitle = !endedSummary
    ? ''
    : endedSummary.reason === 'declined'
      ? `${displayPeerName} did not accept the call`
      : endedSummary.reason === 'no_answer'
        ? `${displayPeerName} did not answer`
        : endedSummary.reason === 'blocked'
          ? `${displayPeerName} has blocked you`
          : endedSummary.reason === 'failed'
            ? `Unable to connect with ${displayPeerName}`
            : endedSummary.reason === 'completed'
              ? `${endedSummary.callType === 'video' ? 'Video' : 'Voice'} call completed`
              : 'Call ended before connecting';

  const canRedial = Boolean(endedSummary && endedSummary.reason !== 'blocked');

  const handleRedialClick = async () => {
    if (redialBusy) return;
    setRedialBusy(true);
    try {
      await onRedial();
    } finally {
      setRedialBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {isVisible && currentSubject && (
        <motion.div
          key={currentSubject.callId}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={
            isEnded
              ? `${endedTitle} with ${displayPeerName}`
              : `Active ${currentSubject.callType} call with ${displayPeerName}`
          }
        >
        <motion.div
          ref={stageRef}
          initial={{ scale: 0.97, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.97, opacity: 0 }}
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
          onPointerDown={unlockRemotePlayback}
          className="relative w-full max-w-[430px] h-dvh sm:h-[min(860px,calc(100dvh-2rem))] sm:rounded-[34px] bg-[#0B1422] text-white flex flex-col justify-between overflow-hidden shadow-2xl"
        >
          {isEnded && endedSummary ? (
            <motion.div
              key="ended-summary"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="relative flex-1 flex flex-col items-center justify-between py-12 px-6 safe-top safe-bottom"
              style={{
                background:
                  endedSummary.reason === 'completed'
                    ? 'linear-gradient(160deg, #091B18 0%, #0E2A23 48%, #0B1422 100%)'
                    : 'linear-gradient(160deg, #161322 0%, #1F1726 48%, #0B1422 100%)',
              }}
            >
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none"
                style={{
                  background:
                    endedSummary.reason === 'completed'
                      ? 'radial-gradient(circle at 50% 34%, rgba(52, 168, 83, 0.22), transparent 62%)'
                      : 'radial-gradient(circle at 50% 34%, rgba(234, 67, 53, 0.2), transparent 62%)',
                }}
              />

              <div className="relative z-10 text-center mt-2">
                <span
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold border ${
                    endedSummary.reason === 'completed'
                      ? 'bg-[#34A853]/18 border-[#5BB974]/35 text-[#A8DAB5]'
                      : 'bg-[#EA4335]/18 border-[#F28B82]/35 text-[#F6AEA9]'
                  }`}
                >
                  {endedSummary.reason === 'blocked' ? (
                    <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : endedSummary.reason === 'failed' ? (
                    <WifiOff className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : endedSummary.reason === 'declined' ||
                    endedSummary.reason === 'no_answer' ? (
                    <PhoneMissed className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>{endedTitle}</span>
                </span>
              </div>

              <div className="relative z-10 flex flex-col items-center text-center">
                <AvatarBadge
                  name={displayPeerName}
                  avatarId={endedSummary.peerAvatarId}
                  avatarDataUrl={endedSummary.peerAvatarDataUrl}
                  blurred={streamerMode}
                  size="xl"
                  className="w-28 h-28 text-3xl shadow-2xl ring-2 ring-white/15"
                />

                <h2 className="mt-6 font-display text-2xl font-semibold text-white">
                  {displayPeerName}
                </h2>
                <p className="mt-1 font-mono-tabular text-sm text-white/70">
                  {displayPeerBeamId}
                </p>

                <p className="mt-4 text-sm font-medium text-white/90 max-w-xs">
                  {endedSubtitle}
                </p>

                {endedSummary.reason === 'completed' &&
                  endedSummary.durationSec > 0 && (
                    <div
                      data-testid="ended-call-duration"
                      className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-white/10 border border-white/15 text-white"
                    >
                      <Clock
                        className="w-4 h-4 text-[#81C995]"
                        aria-hidden="true"
                      />
                      <span className="text-xs text-white/80">Talk time</span>
                      <span className="font-mono-tabular text-base font-semibold tracking-wide">
                        {formatCallDuration(endedSummary.durationSec)}
                      </span>
                    </div>
                  )}
              </div>

              <div className="relative z-10 flex items-center justify-center gap-10 mb-3">
                <div className="flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={onDismissEnded}
                    aria-label="Close call window"
                    className="w-16 h-16 rounded-full bg-white/15 hover:bg-white/25 active:scale-95 border border-white/20 text-white flex items-center justify-center shadow-lg transition-all cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
                  >
                    <X className="w-7 h-7" aria-hidden="true" />
                  </button>
                  <span className="text-xs font-medium text-white/90">
                    Close
                  </span>
                </div>

                {canRedial && (
                  <div className="flex flex-col items-center gap-2">
                    <button
                      type="button"
                      disabled={redialBusy}
                      onClick={() => void handleRedialClick()}
                      aria-label="Call again"
                      className={`w-16 h-16 rounded-full text-white flex items-center justify-center shadow-lg transition-all cursor-pointer select-none active:scale-95 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white ${
                        endedSummary.callType === 'video'
                          ? 'bg-[#1A73E8] hover:bg-[#1765CC]'
                          : 'bg-[#34A853] hover:bg-[#2E964A]'
                      }`}
                    >
                      {endedSummary.callType === 'video' ? (
                        <Video className="w-7 h-7" aria-hidden="true" />
                      ) : (
                        <Phone className="w-7 h-7" aria-hidden="true" />
                      )}
                    </button>
                    <span className="text-xs font-medium text-white/90">
                      Call again
                    </span>
                  </div>
                )}
              </div>
            </motion.div>
          ) : (
            <>
              <audio
                ref={remoteAudioRef}
                autoPlay
                playsInline
                muted={false}
                aria-hidden="true"
                className="absolute w-0 h-0 opacity-0 pointer-events-none"
              />

              {hasRemoteVideo ? (
                <>
                  <video
                    ref={remoteVideoRef}
                    autoPlay
                    muted
                    playsInline
                    onLoadedMetadata={(e) => {
                      void e.currentTarget.play().catch(() => undefined);
                    }}
                    aria-label="Remote participant video"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none transition-all duration-700"
                    style={{
                      boxShadow: `inset 0 0 64px 12px ${glowEdgeColor}`,
                    }}
                  />
                  <div
                    aria-hidden="true"
                    className={`absolute inset-x-0 top-0 h-32 opacity-35 pointer-events-none transition-opacity duration-700 ${gradientClass}`}
                    style={{
                      maskImage:
                        'linear-gradient(to bottom, black 0%, transparent 100%)',
                      WebkitMaskImage:
                        'linear-gradient(to bottom, black 0%, transparent 100%)',
                    }}
                  />
                </>
              ) : (
                <div
                  className={`absolute inset-0 ${gradientClass} flex flex-col items-center justify-center px-6 pointer-events-none transition-all duration-700`}
                  data-call-gradient={gradientTone}
                >
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 beam-aurora-overlay pointer-events-none"
                    style={{
                      background:
                        gradientTone === 'orange'
                          ? 'radial-gradient(circle at 30% 25%, rgba(251, 188, 4, 0.28), transparent 58%), radial-gradient(circle at 75% 75%, rgba(234, 67, 53, 0.24), transparent 55%)'
                          : gradientTone === 'green'
                            ? 'radial-gradient(circle at 30% 25%, rgba(52, 168, 83, 0.30), transparent 58%), radial-gradient(circle at 75% 75%, rgba(26, 115, 232, 0.20), transparent 55%)'
                            : 'radial-gradient(circle at 30% 25%, rgba(102, 157, 246, 0.34), transparent 58%), radial-gradient(circle at 75% 75%, rgba(26, 115, 232, 0.28), transparent 55%)',
                    }}
                  />
                  <div className="relative flex items-center justify-center">
                    {(phase === 'outgoing' || isPoorOrReconnecting) && (
                      <span
                        aria-hidden="true"
                        className={`absolute -inset-2 rounded-full border-2 ${ringBorderColor} animate-duo-ring`}
                      />
                    )}
                    {phase === 'connected' && !isPoorOrReconnecting && (
                      <span
                        aria-hidden="true"
                        className="absolute -inset-2 rounded-full border border-[#81C995]/35"
                      />
                    )}
                    <AvatarBadge
                      name={displayPeerName}
                      avatarId={currentSubject.peerAvatarId}
                      avatarDataUrl={currentSubject.peerAvatarDataUrl}
                      size="xl"
                      className="relative z-10 w-28 h-28 text-3xl shadow-2xl"
                    />
                  </div>
                  <h2 className="relative z-10 mt-6 font-display text-2xl font-semibold text-white text-center drop-shadow-xs">
                    {displayPeerName}
                  </h2>
                  <p className="relative z-10 mt-1 font-mono-tabular text-sm text-white/80">
                    {displayPeerBeamId}
                  </p>
                  {currentSubject.isTestPopup && (
                    <p className="relative z-10 mt-3 text-xs text-white/85 max-w-xs text-center">
                      Test call preview active — camera and microphone release on end.
                    </p>
                  )}
                </div>
              )}

              <div className="relative z-10 bg-gradient-to-b from-black/60 via-black/25 to-transparent px-5 py-4 safe-top pointer-events-none">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-display text-base font-semibold text-white truncate">
                      {displayPeerName}
                    </p>
                    <div className="flex items-center gap-2 text-xs text-white/85">
                      <span className="font-mono-tabular" data-testid="call-timer">
                        {statusLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{currentSubject.callType}</span>
                      <span aria-hidden="true">·</span>
                      <span>{isSpeakerOn ? 'Speaker' : 'Earpiece'}</span>
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-1.5 text-xs font-medium text-white/95 shrink-0"
                    data-testid="network-quality"
                  >
                    {isPoorOrReconnecting ? (
                      <SignalLow className="w-4 h-4 text-[#FBBC04]" aria-hidden="true" />
                    ) : phase === 'connected' ? (
                      <Signal className="w-4 h-4 text-[#5BB974]" aria-hidden="true" />
                    ) : (
                      <Signal className="w-4 h-4 text-[#8AB4F8]" aria-hidden="true" />
                    )}
                    <span>{qualityLabel}</span>
                  </div>
                </div>

                {mediaNotice && (
                  <div className="mt-2 inline-flex items-center px-3 py-1 rounded-full bg-black/55 border border-white/15 text-[11px] text-[#FCE8B2]">
                    {mediaNotice}
                  </div>
                )}
              </div>

              <div
                onPointerDown={handlePipPointerDown}
                onPointerMove={handlePipPointerMove}
                onPointerUp={handlePipPointerUp}
                style={{
                  transform: `translate3d(${pipPos.x}px, ${pipPos.y}px, 0)`,
                }}
                aria-label="Local self-view picture-in-picture, drag to reposition"
                className="absolute top-0 left-0 z-20 w-[108px] h-[152px] rounded-2xl overflow-hidden bg-[#1D2B3A] border border-white/25 shadow-2xl touch-none cursor-grab active:cursor-grabbing flex items-center justify-center transition-shadow"
              >
                {hasLocalVideo ? (
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    onLoadedMetadata={(e) => {
                      void e.currentTarget.play().catch(() => undefined);
                    }}
                    className={`w-full h-full object-cover ${
                      facingMode === 'user' ? '-scale-x-100' : ''
                    }`}
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-white/75">
                    <VideoOff className="w-5 h-5" aria-hidden="true" />
                    <span className="text-[11px]">Camera off</span>
                  </div>
                )}
              </div>

              <div className="relative z-30 pb-7 safe-bottom px-3 flex justify-center pointer-events-none">
                <div className="pointer-events-auto bg-white/92 dark:bg-[#131C2B]/90 backdrop-blur-xl rounded-full px-3 py-2 shadow-2xl border border-white/60 dark:border-white/15 flex items-center gap-2 transition-colors">
                  <button
                    type="button"
                    onClick={() => {
                      unlockRemotePlayback();
                      onToggleMic();
                    }}
                    aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                    aria-pressed={isMicMuted}
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer select-none ${
                      isMicMuted
                        ? 'bg-[#FCE8E6] text-[#C5221F] dark:bg-[#491B1A] dark:text-[#F28B82]'
                        : 'bg-[#F1F5FA] text-[#1A1D21] hover:bg-[#E2EAF5] dark:bg-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-[#2B394F]'
                    }`}
                  >
                    {isMicMuted ? (
                      <MicOff className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Mic className="w-5 h-5" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      unlockRemotePlayback();
                      void onToggleCamera();
                    }}
                    aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                    aria-pressed={isCameraOff}
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer select-none ${
                      isCameraOff
                        ? 'bg-[#FCE8E6] text-[#C5221F] dark:bg-[#491B1A] dark:text-[#F28B82]'
                        : 'bg-[#F1F5FA] text-[#1A1D21] hover:bg-[#E2EAF5] dark:bg-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-[#2B394F]'
                    }`}
                  >
                    {isCameraOff ? (
                      <VideoOff className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Video className="w-5 h-5" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      unlockRemotePlayback();
                      onToggleSpeaker();
                    }}
                    aria-label={
                      isSpeakerOn ? 'Turn speaker mode off' : 'Turn speaker mode on'
                    }
                    aria-pressed={isSpeakerOn}
                    className={`w-11 h-11 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer select-none ${
                      isSpeakerOn
                        ? 'bg-[#E8F0FE] text-[#1967D2] dark:bg-[#17335A] dark:text-[#8AB4F8]'
                        : 'bg-[#F1F5FA] text-[#1A1D21] hover:bg-[#E2EAF5] dark:bg-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-[#2B394F]'
                    }`}
                  >
                    {isSpeakerOn ? (
                      <Volume2 className="w-5 h-5" aria-hidden="true" />
                    ) : (
                      <Volume1 className="w-5 h-5" aria-hidden="true" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      unlockRemotePlayback();
                      void onSwitchCamera();
                    }}
                    aria-label="Switch camera"
                    className="w-11 h-11 rounded-full bg-[#F1F5FA] text-[#1A1D21] hover:bg-[#E2EAF5] dark:bg-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-[#2B394F] flex items-center justify-center transition-all active:scale-95 cursor-pointer select-none"
                  >
                    <RefreshCw className="w-5 h-5" aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    onClick={() => void onEndCall()}
                    aria-label="End call"
                    className="w-[52px] h-11 rounded-full bg-[#EA4335] hover:bg-[#D93025] active:scale-95 text-white flex items-center justify-center shadow-md transition-all cursor-pointer select-none"
                  >
                    <PhoneOff className="w-5 h-5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          )}
        </motion.div>
      </motion.div>
      )}
    </AnimatePresence>
  );
};
