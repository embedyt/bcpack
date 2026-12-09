import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActiveCallInfo,
  BlockedNumber,
  CallDirection,
  CallEndedSummary,
  CallEndReason,
  CallHistoryItem,
  CallSessionPhase,
  CallSignal,
  CallStatus,
  CallType,
  Contact,
  IceCandidatePayload,
  NetworkQuality,
  UserProfile,
} from '../types/beamcall';
import {
  checkIsBlockedByPeer,
  cleanupSignalsForUser,
  createCloudCallHistory,
  deleteCallSignal,
  ensureBlockedLookupEntry,
  lookupBeamDirectory,
  pollIncomingSignals,
  sendCallSignal,
  subscribeIncomingSignals,
} from '../services/beamDataService';
import { saveLocalCallHistoryItem } from '../services/indexedDb';
import {
  acquireCallWakeLock,
  releaseCallWakeLock,
  startIncomingRingtone,
  startOutgoingRingback,
  startReconnectingTone,
  stopAllCallTones,
  stopIncomingRingtone,
  stopOutgoingRingback,
  stopReconnectingTone,
} from '../services/callAudio';
import {
  dismissIncomingCallNotification,
  initializeNotifications,
  showIncomingCallNotification,
} from '../services/notifications';
import { auth } from '../services/firebase';
import {
  sendIncomingCallPush,
  sendMissedCallPush,
} from '../services/pushApi';
import { playCallChime } from '../utils/toneGenerator';
import {
  buildRtcConfiguration,
  deriveNetworkQuality,
  IceCandidateBuffer,
  sortSignalsForProcessing,
  validateOutgoingCallTarget,
} from '../utils/webrtcSignaling';
import { formatBeamId, isRawBeamIdLabel } from '../utils/beamId';

export interface IncomingCallPrompt {
  callId: string;
  fromUid: string;
  fromBeamId: string;
  callerName: string;
  callerAvatarId: string;
  callerAvatarDataUrl?: string;
  callType: CallType;
  offerSdp?: string;
  isTestPopup: boolean;
}

interface UseWebRTCCallParams {
  profile: UserProfile | null;
  authUid: string | null;
  contacts: Contact[];
  blockedNumbers?: BlockedNumber[];
  onHistoryRecorded: (item: CallHistoryItem) => void;
}

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

function createSilentAudioTrack(): MediaStreamTrack | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    const dest = ctx.createMediaStreamDestination();
    osc.connect(gain);
    gain.connect(dest);
    osc.start();
    const track = dest.stream.getAudioTracks()[0] ?? null;
    if (!track) {
      void ctx.close().catch(() => undefined);
      return null;
    }
    const origStop = track.stop.bind(track);
    track.stop = () => {
      origStop();
      try {
        osc.stop();
      } catch {
        void 0;
      }
      void ctx.close().catch(() => undefined);
    };
    return track;
  } catch {
    return null;
  }
}

async function requestCameraStreamWithFallback(
  mode: 'user' | 'environment',
  withAudio: boolean
): Promise<MediaStream> {
  const audioOpt: boolean | MediaTrackConstraints = withAudio
    ? AUDIO_CONSTRAINTS
    : false;
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: audioOpt,
      video: { facingMode: mode },
    });
  } catch {
    return await navigator.mediaDevices.getUserMedia({
      audio: audioOpt,
      video: true,
    });
  }
}

export function useWebRTCCall({
  profile,
  authUid,
  contacts,
  blockedNumbers = [],
  onHistoryRecorded,
}: UseWebRTCCallParams) {
  const [phase, setPhase] = useState<CallSessionPhase>('idle');
  const [activeCall, setActiveCall] = useState<ActiveCallInfo | null>(null);
  const [endedSummary, setEndedSummary] = useState<CallEndedSummary | null>(null);
  const [incomingCall, setIncomingCall] = useState<IncomingCallPrompt | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [networkQuality, setNetworkQuality] =
    useState<NetworkQuality>('excellent');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [callError, setCallError] = useState<string | null>(null);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const iceBufferRef = useRef<IceCandidateBuffer>(new IceCandidateBuffer());
  const pendingIceByCallIdRef = useRef<Map<string, IceCandidatePayload[]>>(
    new Map()
  );
  const processedSignalIdsRef = useRef<Set<string>>(new Set());
  const signalQueueRef = useRef<Promise<void>>(Promise.resolve());
  const activeCallRef = useRef<ActiveCallInfo | null>(null);
  const endedSummaryRef = useRef<CallEndedSummary | null>(null);
  const phaseRef = useRef<CallSessionPhase>('idle');
  const incomingCallRef = useRef<IncomingCallPrompt | null>(null);
  const isMicMutedRef = useRef(false);
  const isCameraOffRef = useRef(false);
  const isSpeakerOnRef = useRef(true);
  const facingModeRef = useRef<'user' | 'environment'>('user');
  const blockedSetRef = useRef<Set<string>>(
    new Set(blockedNumbers.map((b) => b.beamId))
  );
  const silentModeRef = useRef<boolean>(Boolean(profile?.silentMode));
  const callTimeoutRef = useRef<number | null>(null);
  const connectingTimeoutRef = useRef<number | null>(null);
  const iceRestartAttemptedRef = useRef<boolean>(false);
  const acceptRef = useRef<(callType: CallType) => Promise<void>>(async () => undefined);
  const declineRef = useRef<() => Promise<void>>(async () => undefined);
  const finishCallRef = useRef<
    (
      opts?:
        | CallStatus
        | {
            statusOverride?: CallStatus;
            endReason?: CallEndReason;
            keepEndedScreen?: boolean;
            skipHangupSignal?: boolean;
          }
    ) => Promise<void>
  >(async () => undefined);
  const renegotiateRef = useRef<(callTypeOverride?: CallType) => Promise<void>>(
    async () => undefined
  );

  blockedSetRef.current = new Set(blockedNumbers.map((b) => b.beamId));
  silentModeRef.current = Boolean(profile?.silentMode);

  useEffect(() => {
    if (profile?.silentMode) {
      stopAllCallTones();
    }
  }, [profile?.silentMode]);

  useEffect(() => {
    if (phase === 'outgoing' && !profile?.silentMode) {
      startOutgoingRingback({ silent: Boolean(profile?.silentMode) });
    } else {
      stopOutgoingRingback();
    }
  }, [phase, profile?.silentMode]);

  useEffect(() => {
    const isReconnecting =
      Boolean(activeCall?.connectedAt) &&
      (networkQuality === 'reconnecting' || networkQuality === 'disconnected');
    if (phase === 'connected' && isReconnecting && !profile?.silentMode) {
      startReconnectingTone({ silent: Boolean(profile?.silentMode) });
    } else {
      stopReconnectingTone();
    }
  }, [phase, activeCall?.connectedAt, networkQuality, profile?.silentMode]);

  const setActiveCallSync = useCallback(
    (
      next:
        | ActiveCallInfo
        | null
        | ((prev: ActiveCallInfo | null) => ActiveCallInfo | null)
    ) => {
      if (typeof next === 'function') {
        setActiveCall((prev) => {
          const resolved = next(prev);
          activeCallRef.current = resolved;
          return resolved;
        });
      } else {
        activeCallRef.current = next;
        setActiveCall(next);
      }
    },
    []
  );

  const setPhaseSync = useCallback(
    (
      next:
        | CallSessionPhase
        | ((prev: CallSessionPhase) => CallSessionPhase)
    ) => {
      if (typeof next === 'function') {
        setPhase((prev) => {
          const resolved = next(prev);
          phaseRef.current = resolved;
          return resolved;
        });
      } else {
        phaseRef.current = next;
        setPhase(next);
      }
    },
    []
  );

  const setIncomingCallSync = useCallback(
    (next: IncomingCallPrompt | null) => {
      incomingCallRef.current = next;
      setIncomingCall(next);
    },
    []
  );

  const setEndedSummarySync = useCallback(
    (next: CallEndedSummary | null) => {
      endedSummaryRef.current = next;
      setEndedSummary(next);
    },
    []
  );

  useEffect(() => {
    facingModeRef.current = facingMode;
  }, [facingMode]);

  const resolvePeerContact = useCallback(
    (beamId: string) => contacts.find((c) => c.beamId === beamId),
    [contacts]
  );

  const resolvePeerDisplayName = useCallback(
    (beamId: string, fallbackName: string) => {
      const contact = resolvePeerContact(beamId);
      if (contact) return contact.name;
      return fallbackName || formatBeamId(beamId);
    },
    [resolvePeerContact]
  );

  const recordHistory = useCallback(
    async (params: {
      peerBeamId: string;
      peerName: string;
      peerAvatarId: string;
      direction: CallDirection;
      callType: CallType;
      status: CallStatus;
      durationSec: number;
      startedAt: number;
    }) => {
      if (!authUid) return;
      try {
        const item = await createCloudCallHistory(authUid, params);
        onHistoryRecorded(item);
        return;
      } catch {
        const localItem: CallHistoryItem = {
          id: `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          ownerUid: authUid,
          ...params,
          createdAt: Date.now(),
        };
        await saveLocalCallHistoryItem(localItem);
        onHistoryRecorded(localItem);
      }
    },
    [authUid, onHistoryRecorded]
  );

  const teardownMediaAndPeers = useCallback(() => {
    stopAllCallTones();
    void dismissIncomingCallNotification();
    void releaseCallWakeLock();

    if (callTimeoutRef.current !== null) {
      window.clearTimeout(callTimeoutRef.current);
      callTimeoutRef.current = null;
    }
    if (connectingTimeoutRef.current !== null) {
      window.clearTimeout(connectingTimeoutRef.current);
      connectingTimeoutRef.current = null;
    }
    iceRestartAttemptedRef.current = false;
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((t) => t.stop());
      remoteStreamRef.current = null;
    }
    iceBufferRef.current.reset();
    isMicMutedRef.current = false;
    isCameraOffRef.current = false;
    isSpeakerOnRef.current = true;
    setLocalStream(null);
    setRemoteStream(null);
    setIsMicMuted(false);
    setIsCameraOff(false);
    setIsSpeakerOn(true);
    setMediaNotice(null);
    setElapsedSec(0);
    setNetworkQuality('excellent');
  }, []);

  useEffect(() => {
    return () => {
      teardownMediaAndPeers();
    };
  }, [teardownMediaAndPeers]);

  const acquireCallMedia = useCallback(
    async (callType: CallType, mode: 'user' | 'environment'): Promise<MediaStream> => {
      setMediaNotice(null);

      if (
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices &&
        typeof navigator.mediaDevices.getUserMedia === 'function'
      ) {
        if (callType === 'video') {
          try {
            const stream = await requestCameraStreamWithFallback(mode, true);
            stream.getAudioTracks().forEach((t) => {
              t.enabled = true;
            });
            stream.getVideoTracks().forEach((t) => {
              t.enabled = true;
            });
            const hasVideo = stream.getVideoTracks().length > 0;
            localStreamRef.current = stream;
            isMicMutedRef.current = false;
            isCameraOffRef.current = !hasVideo;
            setLocalStream(stream);
            setIsMicMuted(false);
            setIsCameraOff(!hasVideo);
            return stream;
          } catch {
            // Try video-only in case microphone is missing or denied
            try {
              const videoOnly = await requestCameraStreamWithFallback(mode, false);
              videoOnly.getVideoTracks().forEach((t) => {
                t.enabled = true;
              });
              const silentAudio = createSilentAudioTrack();
              if (silentAudio) {
                videoOnly.addTrack(silentAudio);
              }
              localStreamRef.current = videoOnly;
              isMicMutedRef.current = true;
              isCameraOffRef.current = false;
              setLocalStream(videoOnly);
              setIsMicMuted(true);
              setIsCameraOff(false);
              setMediaNotice('Microphone unavailable — camera active.');
              return videoOnly;
            } catch {
              // Fall back to audio-only
              try {
                const audioOnly = await navigator.mediaDevices.getUserMedia({
                  audio: AUDIO_CONSTRAINTS,
                  video: false,
                });
                audioOnly.getAudioTracks().forEach((t) => {
                  t.enabled = true;
                });
                localStreamRef.current = audioOnly;
                isMicMutedRef.current = false;
                isCameraOffRef.current = true;
                setLocalStream(audioOnly);
                setIsMicMuted(false);
                setIsCameraOff(true);
                setMediaNotice('Camera unavailable — continuing with voice only.');
                return audioOnly;
              } catch {
                void 0;
              }
            }
          }
        } else {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: AUDIO_CONSTRAINTS,
              video: false,
            });
            audioOnly.getAudioTracks().forEach((t) => {
              t.enabled = true;
            });
            localStreamRef.current = audioOnly;
            isMicMutedRef.current = false;
            isCameraOffRef.current = true;
            setLocalStream(audioOnly);
            setIsMicMuted(false);
            setIsCameraOff(true);
            return audioOnly;
          } catch {
            void 0;
          }
        }
      }

      const fallbackStream = new MediaStream();
      const syntheticTrack = createSilentAudioTrack();
      if (syntheticTrack) {
        fallbackStream.addTrack(syntheticTrack);
      }
      localStreamRef.current = fallbackStream;
      isMicMutedRef.current = true;
      isCameraOffRef.current = true;
      setLocalStream(fallbackStream);
      setIsMicMuted(true);
      setIsCameraOff(true);
      setMediaNotice(
        callType === 'video'
          ? 'Camera and microphone unavailable — check permissions.'
          : 'Microphone unavailable — check permissions.'
      );
      return fallbackStream;
    },
    []
  );

  const flushBufferedIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = iceBufferRef.current.drain();
    for (const cand of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch {
        continue;
      }
    }
  }, []);

  const startConnectingTimeout = useCallback(() => {
    if (connectingTimeoutRef.current !== null) {
      window.clearTimeout(connectingTimeoutRef.current);
    }
    connectingTimeoutRef.current = window.setTimeout(() => {
      if (phaseRef.current === 'connecting') {
        void finishCallRef.current({
          statusOverride: 'cancelled',
          endReason: 'failed',
          keepEndedScreen: true,
        });
      }
    }, 25_000);
  }, []);

  const createPeerConnection = useCallback(
    (onIceCandidate: (cand: RTCIceCandidateInit) => void): RTCPeerConnection => {
      const config = buildRtcConfiguration({
        turnUrl: import.meta.env.VITE_TURN_URL,
        turnUsername: import.meta.env.VITE_TURN_USERNAME,
        turnCredential: import.meta.env.VITE_TURN_CREDENTIAL,
      });
      let pc: RTCPeerConnection;
      try {
        pc = new RTCPeerConnection(config);
      } catch {
        pc = new RTCPeerConnection(buildRtcConfiguration());
      }

      const remote = new MediaStream();
      remoteStreamRef.current = remote;
      setRemoteStream(remote);

      const syncRemoteStream = () => {
        setRemoteStream(new MediaStream(remote.getTracks()));
      };

      const evaluateConnectionState = () => {
        const iceState = pc.iceConnectionState;
        const connState = pc.connectionState;
        setNetworkQuality(deriveNetworkQuality({ iceState }));

        if (
          iceState === 'connected' ||
          iceState === 'completed' ||
          connState === 'connected'
        ) {
          if (connectingTimeoutRef.current !== null) {
            window.clearTimeout(connectingTimeoutRef.current);
            connectingTimeoutRef.current = null;
          }
          if (callTimeoutRef.current !== null) {
            window.clearTimeout(callTimeoutRef.current);
            callTimeoutRef.current = null;
          }
          setPhaseSync('connected');
          setActiveCallSync((prev) =>
            prev && !prev.connectedAt ? { ...prev, connectedAt: Date.now() } : prev
          );
          return;
        }

        if (iceState === 'failed' || connState === 'failed') {
          if (
            !iceRestartAttemptedRef.current &&
            activeCallRef.current?.direction === 'outgoing' &&
            !activeCallRef.current?.isTestPopup
          ) {
            iceRestartAttemptedRef.current = true;
            try {
              pc.restartIce();
              void renegotiateRef.current();
            } catch {
              void finishCallRef.current({
                statusOverride: 'cancelled',
                endReason: 'failed',
                keepEndedScreen: true,
              });
            }
          } else if (phaseRef.current !== 'idle' && phaseRef.current !== 'ended') {
            void finishCallRef.current({
              statusOverride: 'cancelled',
              endReason: 'failed',
              keepEndedScreen: true,
            });
          }
        }
      };

      pc.ontrack = (event) => {
        const incomingStream = event.streams?.[0];
        if (incomingStream) {
          incomingStream.getTracks().forEach((track) => {
            if (!remote.getTracks().some((t) => t.id === track.id)) {
              remote.addTrack(track);
            }
            track.onunmute = syncRemoteStream;
            track.onended = syncRemoteStream;
          });
        } else if (event.track) {
          if (!remote.getTracks().some((t) => t.id === event.track.id)) {
            remote.addTrack(event.track);
          }
          event.track.onunmute = syncRemoteStream;
          event.track.onended = syncRemoteStream;
        }
        if (event.track?.kind === 'video') {
          setActiveCallSync((prev) =>
            prev && prev.callType !== 'video' ? { ...prev, callType: 'video' } : prev
          );
        }
        syncRemoteStream();
      };

      pc.onicecandidate = (event) => {
        if (event.candidate && event.candidate.candidate) {
          onIceCandidate(event.candidate.toJSON());
        }
      };

      pc.oniceconnectionstatechange = evaluateConnectionState;
      pc.onconnectionstatechange = evaluateConnectionState;

      return pc;
    },
    [setActiveCallSync, setPhaseSync]
  );

  const renegotiateActiveCall = useCallback(
    async (callTypeOverride?: CallType) => {
      const pc = pcRef.current;
      const current = activeCallRef.current;
      if (!pc || !current || current.isTestPopup || !authUid || !profile) {
        return;
      }
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        await pc.setLocalDescription(offer);
        await sendCallSignal({
          callId: current.callId,
          fromUid: authUid,
          toUid: current.peerUid,
          fromBeamId: profile.beamId,
          toBeamId: current.peerBeamId,
          callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
          callerAvatarId: profile.avatarId,
          callType: callTypeOverride ?? current.callType,
          signalType: 'offer',
          sdp: offer.sdp ?? '',
        });
      } catch {
        setCallError('Unable to update media stream for this call.');
      }
    },
    [authUid, profile]
  );

  const finishCall = useCallback(
    async (
      arg?:
        | CallStatus
        | {
            statusOverride?: CallStatus;
            endReason?: CallEndReason;
            keepEndedScreen?: boolean;
            skipHangupSignal?: boolean;
          }
    ) => {
      const opts =
        typeof arg === 'string'
          ? { statusOverride: arg }
          : (arg ?? {});

      const current = activeCallRef.current;
      const currentPhase = phaseRef.current;

      if (
        current &&
        !current.isTestPopup &&
        authUid &&
        profile &&
        !opts.skipHangupSignal
      ) {
        void sendCallSignal({
          callId: current.callId,
          fromUid: authUid,
          toUid: current.peerUid,
          fromBeamId: profile.beamId,
          toBeamId: current.peerBeamId,
          callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
          callerAvatarId: profile.avatarId,
          callType: current.callType,
          signalType: 'hangup',
        }).catch(() => undefined);
        void cleanupSignalsForUser(authUid, current.callId);
      }

      const durationSec = current?.connectedAt
        ? Math.max(1, Math.round((Date.now() - current.connectedAt) / 1000))
        : 0;

      if (current && !current.isTestPopup) {
        const resolvedStatus: CallStatus =
          opts.statusOverride ??
          (currentPhase === 'connected' || Boolean(current.connectedAt)
            ? 'completed'
            : current.direction === 'outgoing'
              ? 'cancelled'
              : 'missed');
        await recordHistory({
          peerBeamId: current.peerBeamId,
          peerName: current.peerName,
          peerAvatarId: current.peerAvatarId,
          direction: current.direction,
          callType: current.callType,
          status: resolvedStatus,
          durationSec,
          startedAt: current.startedAt,
        });
      }

      const wasConnected = Boolean(current?.connectedAt) || currentPhase === 'connected';
      if (
        current &&
        !current.isTestPopup &&
        !wasConnected &&
        current.direction === 'outgoing' &&
        profile &&
        !opts.skipHangupSignal &&
        opts.endReason !== 'blocked' &&
        opts.endReason !== 'declined'
      ) {
        const callerName = profile.anonymousMode ? 'Anonymous' : profile.displayName;
        void auth.currentUser
          ?.getIdToken()
          .then((idToken) =>
            sendMissedCallPush({
              toUid: current.peerUid,
              fromBeamId: profile.beamId,
              callId: current.callId,
              callerName,
              callType: current.callType,
              idToken,
            })
          )
          .catch(() => undefined);
      }
      const shouldShowEndedScreen =
        Boolean(current) && (opts.keepEndedScreen ?? wasConnected);

      const resolvedEndReason: CallEndReason =
        opts.endReason ??
        (wasConnected
          ? 'completed'
          : opts.statusOverride === 'declined'
            ? 'declined'
            : 'cancelled');

      if (!silentModeRef.current) {
        playCallChime('end');
      }
      teardownMediaAndPeers();
      setActiveCallSync(null);
      setIncomingCallSync(null);

      if (shouldShowEndedScreen && current) {
        setEndedSummarySync({
          callId: current.callId,
          peerUid: current.peerUid,
          peerBeamId: current.peerBeamId,
          peerName: current.peerName,
          peerAvatarId: current.peerAvatarId,
          peerAvatarDataUrl: current.peerAvatarDataUrl,
          direction: current.direction,
          callType: current.callType,
          reason: resolvedEndReason,
          durationSec,
          isTestPopup: current.isTestPopup,
          endedAt: Date.now(),
        });
        setPhaseSync('ended');
      } else {
        setEndedSummarySync(null);
        setPhaseSync('idle');
      }
    },
    [
      authUid,
      profile,
      recordHistory,
      setActiveCallSync,
      setEndedSummarySync,
      setIncomingCallSync,
      setPhaseSync,
      teardownMediaAndPeers,
    ]
  );

  useEffect(() => {
    finishCallRef.current = finishCall;
  }, [finishCall]);

  useEffect(() => {
    renegotiateRef.current = renegotiateActiveCall;
  }, [renegotiateActiveCall]);

  useEffect(() => {
    if (phase !== 'connected' || !activeCall?.connectedAt) {
      return;
    }
    const timer = window.setInterval(async () => {
      if (activeCallRef.current?.connectedAt) {
        setElapsedSec(
          Math.max(0, Math.floor((Date.now() - activeCallRef.current.connectedAt) / 1000))
        );
      }
      const pc = pcRef.current;
      if (pc) {
        try {
          const stats = await pc.getStats();
          let rttMs: number | undefined;
          stats.forEach((report) => {
            if (
              report.type === 'candidate-pair' &&
              report.state === 'succeeded' &&
              typeof report.currentRoundTripTime === 'number'
            ) {
              rttMs = report.currentRoundTripTime * 1000;
            }
          });
          setNetworkQuality(
            deriveNetworkQuality({
              iceState: pc.iceConnectionState,
              rttMs,
            })
          );
        } catch {
          return;
        }
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [phase, activeCall?.connectedAt]);

  const startCall = useCallback(
    async (rawTargetBeamId: string, callType: CallType) => {
      setCallError(null);
      if (phaseRef.current !== 'idle' && phaseRef.current !== 'ended') return;
      if (phaseRef.current === 'ended') {
        setEndedSummarySync(null);
        setPhaseSync('idle');
      }
      if (!authUid || !profile) {
        setCallError('Sign in to place calls.');
        return;
      }

      const validation = validateOutgoingCallTarget(
        rawTargetBeamId,
        profile.beamId
      );
      if (!validation.valid) {
        setCallError(validation.error ?? 'Invalid BeamID.');
        return;
      }

      const targetBeamId = validation.normalizedBeamId;
      if (blockedSetRef.current.has(targetBeamId)) {
        setCallError('This BeamID is blocked. Unblock it in Profile or Contacts to call.');
        return;
      }

      const callId = `call_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      let targetEntry;
      try {
        targetEntry = await lookupBeamDirectory(targetBeamId);
      } catch {
        setCallError('Unable to reach the BeamID directory right now.');
        return;
      }

      if (!targetEntry) {
        setCallError(
          profile.streamerMode
            ? 'No active BeamCall user found for that BeamID.'
            : `No active BeamCall user found for ${formatBeamId(targetBeamId)}.`
        );
        return;
      }

      const matchedContact = resolvePeerContact(targetBeamId);
      const blockedByPeer = await checkIsBlockedByPeer(
        targetEntry.uid,
        profile.beamId
      );
      if (blockedByPeer) {
        const peerLabel = profile.streamerMode
          ? matchedContact?.name || 'This user'
          : matchedContact?.name ||
            (targetEntry.anonymousMode ? 'Anonymous' : targetEntry.displayName) ||
            formatBeamId(targetBeamId);
        setCallError(
          `${peerLabel} has blocked you. Calls to this BeamID are restricted.`
        );
        return;
      }

      const peerName = resolvePeerDisplayName(
        targetBeamId,
        targetEntry.anonymousMode ? 'Anonymous' : targetEntry.displayName
      );

      const callInfo: ActiveCallInfo = {
        callId,
        peerUid: targetEntry.uid,
        peerBeamId: targetBeamId,
        peerName,
        peerAvatarId: matchedContact?.avatarId ?? targetEntry.avatarId,
        peerAvatarDataUrl: matchedContact?.avatarDataUrl,
        direction: 'outgoing',
        callType,
        isTestPopup: false,
        startedAt: Date.now(),
        connectedAt: null,
      };
      iceBufferRef.current.reset();
      isSpeakerOnRef.current = callType === 'video';
      setIsSpeakerOn(callType === 'video');
      setActiveCallSync(callInfo);
      setPhaseSync('outgoing');

      void acquireCallWakeLock();
      const stream = await acquireCallMedia(callType, facingModeRef.current);

      if (activeCallRef.current?.callId !== callId || phaseRef.current === 'idle') {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      const pc = createPeerConnection((cand) => {
        void sendCallSignal({
          callId,
          fromUid: authUid,
          toUid: targetEntry.uid,
          fromBeamId: profile.beamId,
          toBeamId: targetBeamId,
          callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
          callerAvatarId: profile.avatarId,
          callType,
          signalType: 'ice',
          candidate: {
            candidate: cand.candidate ?? '',
            sdpMid: cand.sdpMid ?? null,
            sdpMLineIndex: cand.sdpMLineIndex ?? null,
          },
        }).catch(() => undefined);
      });
      pcRef.current = pc;
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));

      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: callType === 'video',
        });
        await pc.setLocalDescription(offer);

        await sendCallSignal({
          callId,
          fromUid: authUid,
          toUid: targetEntry.uid,
          fromBeamId: profile.beamId,
          toBeamId: targetBeamId,
          callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
          callerAvatarId: profile.avatarId,
          callType,
          signalType: 'offer',
          sdp: offer.sdp ?? '',
        });

        const callerNameForPush = profile.anonymousMode
          ? 'Anonymous'
          : profile.displayName;
        void auth.currentUser
          ?.getIdToken()
          .then((idToken) =>
            sendIncomingCallPush({
              toUid: targetEntry.uid,
              toBeamId: targetBeamId,
              callId,
              fromBeamId: profile.beamId,
              callerName: callerNameForPush,
              callType,
              idToken,
            })
          )
          .catch(() => undefined);
      } catch {
        setCallError('Could not send call invitation.');
        teardownMediaAndPeers();
        setActiveCallSync(null);
        setPhaseSync('idle');
        return;
      }

      callTimeoutRef.current = window.setTimeout(() => {
        if (phaseRef.current === 'outgoing') {
          void finishCall({
            statusOverride: 'cancelled',
            endReason: 'no_answer',
            keepEndedScreen: true,
          });
        }
      }, 45_000);
    },
    [
      acquireCallMedia,
      authUid,
      createPeerConnection,
      finishCall,
      profile,
      resolvePeerContact,
      resolvePeerDisplayName,
      setActiveCallSync,
      setEndedSummarySync,
      setPhaseSync,
      teardownMediaAndPeers,
    ]
  );

  const triggerTestIncomingPopup = useCallback(async () => {
    if ((phaseRef.current !== 'idle' && phaseRef.current !== 'ended') || !profile) {
      return;
    }
    setEndedSummarySync(null);
    setCallError(null);
    const callId = `test_in_${Date.now()}`;
    const prompt: IncomingCallPrompt = {
      callId,
      fromUid: profile.uid,
      fromBeamId: profile.beamId,
      callerName: 'Incoming Call Test',
      callerAvatarId: profile.avatarId,
      callType: 'video',
      isTestPopup: true,
    };
    setIncomingCallSync(prompt);
    setPhaseSync('incoming');
    startIncomingRingtone({ silent: silentModeRef.current });
    void acquireCallWakeLock();
    await showIncomingCallNotification({
      callId,
      callerName: profile.streamerMode ? 'Hidden Caller' : prompt.callerName,
      fromBeamId: profile.streamerMode ? '••••••••' : prompt.fromBeamId,
      callType: 'video',
      silent: silentModeRef.current,
    });
  }, [profile, setIncomingCallSync, setPhaseSync]);

  const acceptIncomingCall = useCallback(
    async (acceptType: CallType) => {
      const prompt = incomingCallRef.current;
      if (!prompt) return;
      setCallError(null);
      setEndedSummarySync(null);
      stopIncomingRingtone();
      void dismissIncomingCallNotification();
      setIncomingCallSync(null);

      isSpeakerOnRef.current = acceptType === 'video';
      setIsSpeakerOn(acceptType === 'video');

      if (prompt.isTestPopup) {
        void acquireCallWakeLock();
        await acquireCallMedia(acceptType, facingModeRef.current);
        const callInfo: ActiveCallInfo = {
          callId: prompt.callId,
          peerUid: prompt.fromUid,
          peerBeamId: prompt.fromBeamId,
          peerName: prompt.callerName,
          peerAvatarId: prompt.callerAvatarId,
          peerAvatarDataUrl: prompt.callerAvatarDataUrl,
          direction: 'incoming',
          callType: acceptType,
          isTestPopup: true,
          startedAt: Date.now(),
          connectedAt: Date.now(),
        };
        setActiveCallSync(callInfo);
        setPhaseSync('connected');
        return;
      }

      if (!authUid || !profile || !prompt.offerSdp) {
        teardownMediaAndPeers();
        setActiveCallSync(null);
        setPhaseSync('idle');
        return;
      }

      const callInfo: ActiveCallInfo = {
        callId: prompt.callId,
        peerUid: prompt.fromUid,
        peerBeamId: prompt.fromBeamId,
        peerName: prompt.callerName,
        peerAvatarId: prompt.callerAvatarId,
        peerAvatarDataUrl: prompt.callerAvatarDataUrl,
        direction: 'incoming',
        callType: acceptType,
        isTestPopup: false,
        startedAt: Date.now(),
        connectedAt: null,
      };
      setActiveCallSync(callInfo);
      setPhaseSync('connecting');
      startConnectingTimeout();

      try {
        void acquireCallWakeLock();
        const stream = await acquireCallMedia(acceptType, facingModeRef.current);

        if (
          activeCallRef.current?.callId !== prompt.callId ||
          phaseRef.current === 'idle'
        ) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const pc = createPeerConnection((cand) => {
          void sendCallSignal({
            callId: prompt.callId,
            fromUid: authUid,
            toUid: prompt.fromUid,
            fromBeamId: profile.beamId,
            toBeamId: prompt.fromBeamId,
            callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
            callerAvatarId: profile.avatarId,
            callType: acceptType,
            signalType: 'ice',
            candidate: {
              candidate: cand.candidate ?? '',
              sdpMid: cand.sdpMid ?? null,
              sdpMLineIndex: cand.sdpMLineIndex ?? null,
            },
          }).catch(() => undefined);
        });
        pcRef.current = pc;

        await pc.setRemoteDescription(
          new RTCSessionDescription({ type: 'offer', sdp: prompt.offerSdp })
        );

        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }

        for (const tr of pc.getTransceivers()) {
          if (
            tr.sender.track &&
            (tr.direction === 'recvonly' ||
              tr.direction === 'sendonly' ||
              tr.direction === 'inactive')
          ) {
            tr.direction = 'sendrecv';
          }
        }

        const preBuffered = pendingIceByCallIdRef.current.get(prompt.callId);
        if (preBuffered && preBuffered.length > 0) {
          preBuffered.forEach((c) => iceBufferRef.current.enqueueOrAccept(c));
          pendingIceByCallIdRef.current.delete(prompt.callId);
        }

        iceBufferRef.current.setRemoteDescriptionReady(true);
        await flushBufferedIce(pc);

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        await sendCallSignal({
          callId: prompt.callId,
          fromUid: authUid,
          toUid: prompt.fromUid,
          fromBeamId: profile.beamId,
          toBeamId: prompt.fromBeamId,
          callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
          callerAvatarId: profile.avatarId,
          callType: acceptType,
          signalType: 'answer',
          sdp: answer.sdp ?? '',
        });

        if (
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed' ||
          pc.connectionState === 'connected'
        ) {
          if (connectingTimeoutRef.current !== null) {
            window.clearTimeout(connectingTimeoutRef.current);
            connectingTimeoutRef.current = null;
          }
          setPhaseSync('connected');
          setActiveCallSync((prev) =>
            prev && !prev.connectedAt ? { ...prev, connectedAt: Date.now() } : prev
          );
        }
      } catch {
        await finishCall({
          statusOverride: 'missed',
          endReason: 'failed',
          keepEndedScreen: true,
        });
      }
    },
    [
      acquireCallMedia,
      authUid,
      createPeerConnection,
      finishCall,
      flushBufferedIce,
      profile,
      setActiveCallSync,
      setEndedSummarySync,
      setIncomingCallSync,
      setPhaseSync,
      startConnectingTimeout,
      teardownMediaAndPeers,
    ]
  );

  const declineIncomingCall = useCallback(async () => {
    const prompt = incomingCallRef.current;
    if (!prompt) return;
    stopIncomingRingtone();
    void dismissIncomingCallNotification();
    void releaseCallWakeLock();
    setIncomingCallSync(null);
    setPhaseSync('idle');

    if (!prompt.isTestPopup && authUid && profile) {
      pendingIceByCallIdRef.current.delete(prompt.callId);
      void sendCallSignal({
        callId: prompt.callId,
        fromUid: authUid,
        toUid: prompt.fromUid,
        fromBeamId: profile.beamId,
        toBeamId: prompt.fromBeamId,
        callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
        callerAvatarId: profile.avatarId,
        callType: prompt.callType,
        signalType: 'decline',
      }).catch(() => undefined);
      void cleanupSignalsForUser(authUid, prompt.callId);

      await recordHistory({
        peerBeamId: prompt.fromBeamId,
        peerName: prompt.callerName,
        peerAvatarId: prompt.callerAvatarId,
        direction: 'incoming',
        callType: prompt.callType,
        status: 'declined',
        durationSec: 0,
        startedAt: Date.now(),
      });
    }
  }, [authUid, profile, recordHistory, setIncomingCallSync, setPhaseSync]);

  useEffect(() => {
    acceptRef.current = acceptIncomingCall;
  }, [acceptIncomingCall]);

  useEffect(() => {
    declineRef.current = declineIncomingCall;
  }, [declineIncomingCall]);

  useEffect(() => {
    void initializeNotifications((action, _callId, callType) => {
      if (action === 'accept') {
        void acceptRef.current(
          callType ?? incomingCallRef.current?.callType ?? 'video'
        );
      } else if (action === 'decline') {
        void declineRef.current();
      }
    });
  }, []);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !isMicMutedRef.current;
    isMicMutedRef.current = nextMuted;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setIsMicMuted(nextMuted);
  }, []);

  const toggleSpeaker = useCallback(() => {
    const nextSpeaker = !isSpeakerOnRef.current;
    isSpeakerOnRef.current = nextSpeaker;
    setIsSpeakerOn(nextSpeaker);
  }, []);

  const toggleCamera = useCallback(async () => {
    const stream = localStreamRef.current;
    if (!stream) return;

    const liveVideoTracks = stream
      .getVideoTracks()
      .filter((track) => track.readyState === 'live');

    if (liveVideoTracks.length > 0) {
      const nextCameraOff = !isCameraOffRef.current;
      isCameraOffRef.current = nextCameraOff;
      liveVideoTracks.forEach((track) => {
        track.enabled = !nextCameraOff;
      });
      setIsCameraOff(nextCameraOff);
      setLocalStream(new MediaStream(stream.getTracks()));

      const pc = pcRef.current;
      if (pc && !nextCameraOff) {
        const videoTransceiver = pc
          .getTransceivers()
          .find(
            (tr) =>
              tr.sender.track?.kind === 'video' ||
              tr.receiver.track?.kind === 'video'
          );
        if (videoTransceiver && videoTransceiver.direction !== 'sendrecv') {
          videoTransceiver.direction = 'sendrecv';
          await renegotiateActiveCall('video');
        }
      }
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setMediaNotice('Camera is not supported on this device.');
      return;
    }

    try {
      const videoStream = await requestCameraStreamWithFallback(
        facingModeRef.current,
        false
      );
      const newVideoTrack = videoStream.getVideoTracks()[0];
      if (!newVideoTrack) {
        setMediaNotice('No camera video track available.');
        return;
      }

      newVideoTrack.enabled = true;
      stream.getVideoTracks().forEach((oldTrack) => {
        stream.removeTrack(oldTrack);
        oldTrack.stop();
      });
      stream.addTrack(newVideoTrack);

      isCameraOffRef.current = false;
      setIsCameraOff(false);
      setMediaNotice(null);
      setLocalStream(new MediaStream(stream.getTracks()));
      setActiveCallSync((prev) =>
        prev && prev.callType !== 'video' ? { ...prev, callType: 'video' } : prev
      );

      const pc = pcRef.current;
      if (pc) {
        const videoTransceiver = pc
          .getTransceivers()
          .find(
            (tr) =>
              tr.sender.track?.kind === 'video' ||
              tr.receiver.track?.kind === 'video'
          );
        if (videoTransceiver) {
          await videoTransceiver.sender.replaceTrack(newVideoTrack);
          if (videoTransceiver.direction !== 'sendrecv') {
            videoTransceiver.direction = 'sendrecv';
          }
          await renegotiateActiveCall('video');
        } else {
          pc.addTrack(newVideoTrack, stream);
          await renegotiateActiveCall('video');
        }
      }
    } catch {
      setMediaNotice('Unable to access camera. Check camera permissions.');
    }
  }, [renegotiateActiveCall, setActiveCallSync]);

  const switchCamera = useCallback(async () => {
    const nextFacing = facingModeRef.current === 'user' ? 'environment' : 'user';
    facingModeRef.current = nextFacing;
    setFacingMode(nextFacing);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      return;
    }
    try {
      const newStream = await requestCameraStreamWithFallback(nextFacing, false);
      const newTrack = newStream.getVideoTracks()[0];
      if (!newTrack) return;

      newTrack.enabled = true;
      const stream = localStreamRef.current;
      if (stream) {
        const oldTracks = stream.getVideoTracks();
        oldTracks.forEach((t) => {
          stream.removeTrack(t);
          t.stop();
        });
        stream.addTrack(newTrack);
        setLocalStream(new MediaStream(stream.getTracks()));
      }

      const pc = pcRef.current;
      if (pc && stream) {
        const videoTransceiver = pc
          .getTransceivers()
          .find(
            (tr) =>
              tr.sender.track?.kind === 'video' ||
              tr.receiver.track?.kind === 'video'
          );
        if (videoTransceiver) {
          await videoTransceiver.sender.replaceTrack(newTrack);
          if (videoTransceiver.direction !== 'sendrecv') {
            videoTransceiver.direction = 'sendrecv';
            await renegotiateActiveCall('video');
          }
        } else {
          pc.addTrack(newTrack, stream);
          await renegotiateActiveCall('video');
        }
      }
      isCameraOffRef.current = false;
      setIsCameraOff(false);
      setMediaNotice(null);
      setActiveCallSync((prev) =>
        prev && prev.callType !== 'video' ? { ...prev, callType: 'video' } : prev
      );
    } catch {
      return;
    }
  }, [renegotiateActiveCall, setActiveCallSync]);

  const processIncomingSignals = useCallback(
    (signals: CallSignal[]) => {
      if (!authUid || !profile || signals.length === 0) return Promise.resolve();

      signalQueueRef.current = signalQueueRef.current.then(async () => {
        const ordered = sortSignalsForProcessing(signals);
        const now = Date.now();

        for (const sig of ordered) {
          if (processedSignalIdsRef.current.has(sig.id)) continue;
          processedSignalIdsRef.current.add(sig.id);
          if (processedSignalIdsRef.current.size > 500) {
            const firstKey = processedSignalIdsRef.current.values().next().value;
            if (firstKey) processedSignalIdsRef.current.delete(firstKey);
          }

          const isStale =
            sig.createdAt > 0 &&
            now - sig.createdAt > 90_000 &&
            (sig.signalType === 'offer' ||
              sig.signalType === 'ringing' ||
              sig.signalType === 'ice');
          if (isStale) {
            void deleteCallSignal(sig.id);
            continue;
          }

          if (blockedSetRef.current.has(sig.fromBeamId)) {
            void ensureBlockedLookupEntry(authUid, sig.fromBeamId);
            if (sig.signalType === 'offer') {
              void sendCallSignal({
                callId: sig.callId,
                fromUid: authUid,
                toUid: sig.fromUid,
                fromBeamId: profile.beamId,
                toBeamId: sig.fromBeamId,
                callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
                callerAvatarId: profile.avatarId,
                callType: sig.callType,
                signalType: 'blocked',
              }).catch(() => undefined);
            }
            pendingIceByCallIdRef.current.delete(sig.callId);
            void deleteCallSignal(sig.id);
            continue;
          }

          if (sig.signalType === 'offer') {
            if (
              activeCallRef.current?.callId === sig.callId &&
              pcRef.current &&
              sig.sdp
            ) {
              try {
                await pcRef.current.setRemoteDescription(
                  new RTCSessionDescription({ type: 'offer', sdp: sig.sdp })
                );
                iceBufferRef.current.setRemoteDescriptionReady(true);
                await flushBufferedIce(pcRef.current);

                const answer = await pcRef.current.createAnswer();
                await pcRef.current.setLocalDescription(answer);
                await sendCallSignal({
                  callId: sig.callId,
                  fromUid: authUid,
                  toUid: sig.fromUid,
                  fromBeamId: profile.beamId,
                  toBeamId: sig.fromBeamId,
                  callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
                  callerAvatarId: profile.avatarId,
                  callType: sig.callType,
                  signalType: 'answer',
                  sdp: answer.sdp ?? '',
                });
                if (sig.callType === 'video') {
                  setActiveCallSync((prev) =>
                    prev && prev.callType !== 'video'
                      ? { ...prev, callType: 'video' }
                      : prev
                  );
                }
              } catch {
                void 0;
              }
            } else if (phaseRef.current !== 'idle' && phaseRef.current !== 'ended') {
              void sendCallSignal({
                callId: sig.callId,
                fromUid: authUid,
                toUid: sig.fromUid,
                fromBeamId: profile.beamId,
                toBeamId: sig.fromBeamId,
                callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
                callerAvatarId: profile.avatarId,
                callType: sig.callType,
                signalType: 'decline',
              }).catch(() => undefined);
            } else {
              setEndedSummarySync(null);
              iceBufferRef.current.reset();
              const preBuffered = pendingIceByCallIdRef.current.get(sig.callId);
              if (preBuffered && preBuffered.length > 0) {
                preBuffered.forEach((c) => iceBufferRef.current.enqueueOrAccept(c));
                pendingIceByCallIdRef.current.delete(sig.callId);
              }

              const matchedContact = resolvePeerContact(sig.fromBeamId);
              const callerDisplay = resolvePeerDisplayName(
                sig.fromBeamId,
                sig.callerName
              );
              const prompt: IncomingCallPrompt = {
                callId: sig.callId,
                fromUid: sig.fromUid,
                fromBeamId: sig.fromBeamId,
                callerName: callerDisplay,
                callerAvatarId: matchedContact?.avatarId ?? sig.callerAvatarId,
                callerAvatarDataUrl: matchedContact?.avatarDataUrl,
                callType: sig.callType,
                offerSdp: sig.sdp,
                isTestPopup: false,
              };
              setIncomingCallSync(prompt);
              setPhaseSync('incoming');
              startIncomingRingtone({ silent: silentModeRef.current });
              void acquireCallWakeLock();
              void showIncomingCallNotification({
                callId: sig.callId,
                callerName: profile.streamerMode ? 'Hidden Caller' : callerDisplay,
                fromBeamId: profile.streamerMode ? '••••••••' : sig.fromBeamId,
                callType: sig.callType,
                silent: silentModeRef.current,
              });

              void sendCallSignal({
                callId: sig.callId,
                fromUid: authUid,
                toUid: sig.fromUid,
                fromBeamId: profile.beamId,
                toBeamId: sig.fromBeamId,
                callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
                callerAvatarId: profile.avatarId,
                callType: sig.callType,
                signalType: 'ringing',
              }).catch(() => undefined);
            }
          } else if (
            sig.signalType === 'answer' &&
            sig.sdp &&
            activeCallRef.current?.callId === sig.callId &&
            pcRef.current
          ) {
            if (callTimeoutRef.current !== null) {
              window.clearTimeout(callTimeoutRef.current);
              callTimeoutRef.current = null;
            }
            try {
              await pcRef.current.setRemoteDescription(
                new RTCSessionDescription({ type: 'answer', sdp: sig.sdp })
              );
              iceBufferRef.current.setRemoteDescriptionReady(true);
              await flushBufferedIce(pcRef.current);
              if (
                pcRef.current.iceConnectionState === 'connected' ||
                pcRef.current.iceConnectionState === 'completed' ||
                pcRef.current.connectionState === 'connected'
              ) {
                if (connectingTimeoutRef.current !== null) {
                  window.clearTimeout(connectingTimeoutRef.current);
                  connectingTimeoutRef.current = null;
                }
                setPhaseSync('connected');
                setActiveCallSync((prev) =>
                  prev && !prev.connectedAt
                    ? { ...prev, connectedAt: Date.now() }
                    : prev
                );
              } else {
                setPhaseSync((prev) =>
                  prev === 'connected' ? 'connected' : 'connecting'
                );
                startConnectingTimeout();
              }
            } catch {
              await finishCall({
                statusOverride: 'cancelled',
                endReason: 'failed',
                keepEndedScreen: true,
              });
            }
          } else if (sig.signalType === 'ice' && sig.candidate) {
            const isCurrentCall =
              activeCallRef.current?.callId === sig.callId ||
              incomingCallRef.current?.callId === sig.callId;

            if (isCurrentCall) {
              const readyCand = iceBufferRef.current.enqueueOrAccept(sig.candidate);
              if (readyCand && pcRef.current) {
                await pcRef.current
                  .addIceCandidate(new RTCIceCandidate(readyCand))
                  .catch(() => undefined);
              }
            } else {
              const existingQueue = pendingIceByCallIdRef.current.get(sig.callId) ?? [];
              if (existingQueue.length < 40) {
                existingQueue.push(sig.candidate);
                pendingIceByCallIdRef.current.set(sig.callId, existingQueue);
              }
            }
          } else if (
            sig.signalType === 'blocked' &&
            activeCallRef.current?.callId === sig.callId
          ) {
            const blockedPeerLabel =
              profile.streamerMode &&
              isRawBeamIdLabel(
                activeCallRef.current.peerName,
                activeCallRef.current.peerBeamId
              )
                ? 'This user'
                : activeCallRef.current.peerName;
            setCallError(
              `${blockedPeerLabel} has blocked you. Calls to this BeamID are restricted.`
            );
            await finishCall({
              statusOverride: 'declined',
              endReason: 'blocked',
              keepEndedScreen: true,
              skipHangupSignal: true,
            });
          } else if (
            sig.signalType === 'decline' &&
            activeCallRef.current?.callId === sig.callId
          ) {
            await finishCall({
              statusOverride: 'declined',
              endReason: 'declined',
              keepEndedScreen: true,
              skipHangupSignal: true,
            });
          } else if (
            sig.signalType === 'hangup' &&
            (activeCallRef.current?.callId === sig.callId ||
              incomingCallRef.current?.callId === sig.callId)
          ) {
            pendingIceByCallIdRef.current.delete(sig.callId);
            const active = activeCallRef.current;
            if (active && active.callId === sig.callId) {
              if (active.connectedAt) {
                await finishCall({
                  statusOverride: 'completed',
                  endReason: 'completed',
                  keepEndedScreen: true,
                  skipHangupSignal: true,
                });
              } else if (active.direction === 'outgoing') {
                await finishCall({
                  statusOverride: 'declined',
                  endReason: 'declined',
                  keepEndedScreen: true,
                  skipHangupSignal: true,
                });
              } else {
                await finishCall({
                  statusOverride: 'missed',
                  endReason: 'cancelled',
                  keepEndedScreen: true,
                  skipHangupSignal: true,
                });
              }
            } else {
              await finishCall({ skipHangupSignal: true });
            }
          }

          void deleteCallSignal(sig.id);
        }
      });

      return signalQueueRef.current;
    },
    [
      authUid,
      finishCall,
      flushBufferedIce,
      profile,
      resolvePeerContact,
      resolvePeerDisplayName,
      setActiveCallSync,
      setEndedSummarySync,
      setIncomingCallSync,
      setPhaseSync,
      startConnectingTimeout,
    ]
  );

  useEffect(() => {
    if (!authUid || !profile) return;
    const unsub = subscribeIncomingSignals(authUid, (signals) => {
      void processIncomingSignals(signals);
    });

    const pollTimer = window.setInterval(() => {
      void pollIncomingSignals(authUid)
        .then((signals) => processIncomingSignals(signals))
        .catch(() => undefined);
    }, 2500);

    return () => {
      unsub();
      window.clearInterval(pollTimer);
    };
  }, [authUid, profile, processIncomingSignals]);

  useEffect(() => {
    const handleUnload = () => {
      const current = activeCallRef.current;
      if (authUid && current && !current.isTestPopup) {
        void cleanupSignalsForUser(authUid, current.callId);
      }
      teardownMediaAndPeers();
    };
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'hidden' &&
        authUid &&
        activeCallRef.current &&
        !activeCallRef.current.isTestPopup &&
        phaseRef.current === 'idle'
      ) {
        void cleanupSignalsForUser(authUid);
      }
      if (
        document.visibilityState === 'visible' &&
        phaseRef.current !== 'idle'
      ) {
        void acquireCallWakeLock();
      }
    };

    window.addEventListener('beforeunload', handleUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [authUid, teardownMediaAndPeers]);

  const dismissEndedCall = useCallback(() => {
    setEndedSummarySync(null);
    setCallError(null);
    if (phaseRef.current === 'ended') {
      setPhaseSync('idle');
    }
  }, [setEndedSummarySync, setPhaseSync]);

  const redialEndedCall = useCallback(async () => {
    const summary = endedSummaryRef.current;
    if (!summary) return;
    setEndedSummarySync(null);
    setCallError(null);
    setPhaseSync('idle');
    if (summary.isTestPopup) {
      await triggerTestIncomingPopup();
      return;
    }
    await startCall(summary.peerBeamId, summary.callType);
  }, [setEndedSummarySync, setPhaseSync, startCall, triggerTestIncomingPopup]);

  const refreshIncomingSignals = useCallback(() => {
    if (!authUid) return;
    void pollIncomingSignals(authUid)
      .then((signals) => processIncomingSignals(signals))
      .catch(() => undefined);
  }, [authUid, processIncomingSignals]);

  const emergencyResetCallState = useCallback(async () => {
    const current = activeCallRef.current;
    const incoming = incomingCallRef.current;
    if (authUid && profile) {
      if (current && !current.isTestPopup) {
        void sendCallSignal({
          callId: current.callId,
          fromUid: authUid,
          toUid: current.peerUid,
          fromBeamId: profile.beamId,
          toBeamId: current.peerBeamId,
          callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
          callerAvatarId: profile.avatarId,
          callType: current.callType,
          signalType: 'hangup',
        }).catch(() => undefined);
      } else if (incoming && !incoming.isTestPopup) {
        void sendCallSignal({
          callId: incoming.callId,
          fromUid: authUid,
          toUid: incoming.fromUid,
          fromBeamId: profile.beamId,
          toBeamId: incoming.fromBeamId,
          callerName: profile.anonymousMode ? 'Anonymous' : profile.displayName,
          callerAvatarId: profile.avatarId,
          callType: incoming.callType,
          signalType: 'decline',
        }).catch(() => undefined);
      }
      await cleanupSignalsForUser(authUid).catch(() => undefined);
    }

    pendingIceByCallIdRef.current.clear();
    processedSignalIdsRef.current.clear();
    teardownMediaAndPeers();
    setActiveCallSync(null);
    setIncomingCallSync(null);
    setEndedSummarySync(null);
    setCallError(null);
    setPhaseSync('idle');
  }, [
    authUid,
    profile,
    setActiveCallSync,
    setEndedSummarySync,
    setIncomingCallSync,
    setPhaseSync,
    teardownMediaAndPeers,
  ]);

  return {
    phase,
    activeCall,
    endedSummary,
    incomingCall,
    localStream,
    remoteStream,
    isMicMuted,
    isCameraOff,
    isSpeakerOn,
    facingMode,
    networkQuality,
    elapsedSec,
    callError,
    mediaNotice,
    clearCallError: () => setCallError(null),
    startCall,
    triggerTestIncomingPopup,
    acceptIncomingCall,
    declineIncomingCall,
    endCall: () => finishCall(),
    dismissEndedCall,
    redialEndedCall,
    refreshIncomingSignals,
    emergencyResetCallState,
    toggleMic,
    toggleCamera,
    toggleSpeaker,
    switchCamera,
  };
}
