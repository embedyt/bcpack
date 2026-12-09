import {
  CallSignal,
  IceCandidatePayload,
  NetworkQuality,
  SignalType,
} from '../types/beamcall';
import { isValidBeamId, sanitizeBeamIdDigits } from './beamId';

const VALID_ICE_URL_REGEX =
  /^(stun|stuns|turn|turns):[a-zA-Z0-9.-]+(:[0-9]{1,5})?(\?[^\s]*)?$/i;

const SIGNAL_PRIORITY: Record<SignalType, number> = {
  offer: 0,
  answer: 0,
  ringing: 1,
  ice: 2,
  decline: 3,
  blocked: 3,
  hangup: 3,
};

export function sortSignalsForProcessing(signals: CallSignal[]): CallSignal[] {
  return [...signals].sort((a, b) => {
    const prioDiff = SIGNAL_PRIORITY[a.signalType] - SIGNAL_PRIORITY[b.signalType];
    if (prioDiff !== 0) return prioDiff;
    return a.createdAt - b.createdAt;
  });
}

export function normalizeIceServerUrl(raw: string): string | null {
  const cleaned = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!cleaned) return null;
  const withScheme = /^(stun|stuns|turn|turns):/i.test(cleaned)
    ? cleaned
    : `turn:${cleaned}`;
  if (!VALID_ICE_URL_REGEX.test(withScheme)) {
    return null;
  }
  return withScheme;
}

export function buildRtcConfiguration(env?: {
  turnUrl?: string;
  turnUsername?: string;
  turnCredential?: string;
}): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];

  if (env?.turnUrl) {
    const normalizedUrls = env.turnUrl
      .split(',')
      .map((part) => normalizeIceServerUrl(part))
      .filter((u): u is string => u !== null);

    if (normalizedUrls.length > 0) {
      iceServers.push({
        urls: normalizedUrls.length === 1 ? normalizedUrls[0] : normalizedUrls,
        username: env.turnUsername,
        credential: env.turnCredential,
      });
    }
  }

  return {
    iceServers,
    iceCandidatePoolSize: 4,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  };
}

export class IceCandidateBuffer {
  private queue: IceCandidatePayload[] = [];
  private seen = new Set<string>();
  private remoteDescriptionReady = false;

  public setRemoteDescriptionReady(ready: boolean): void {
    this.remoteDescriptionReady = ready;
  }

  public isReady(): boolean {
    return this.remoteDescriptionReady;
  }

  public pendingCount(): number {
    return this.queue.length;
  }

  public enqueueOrAccept(candidate: IceCandidatePayload): IceCandidatePayload | null {
    const key = `${candidate.candidate}|${candidate.sdpMid ?? ''}|${candidate.sdpMLineIndex ?? ''}`;
    if (this.seen.has(key)) {
      return null;
    }
    this.seen.add(key);

    if (this.remoteDescriptionReady) {
      return candidate;
    }

    this.queue.push(candidate);
    return null;
  }

  public drain(): IceCandidatePayload[] {
    if (!this.remoteDescriptionReady || this.queue.length === 0) {
      return [];
    }
    const items = [...this.queue];
    this.queue = [];
    return items;
  }

  public reset(): void {
    this.queue = [];
    this.seen.clear();
    this.remoteDescriptionReady = false;
  }
}

export interface TargetValidationResult {
  valid: boolean;
  normalizedBeamId: string;
  error?: string;
}

export function validateOutgoingCallTarget(
  rawTarget: string,
  ownBeamId: string
): TargetValidationResult {
  const digits = sanitizeBeamIdDigits(rawTarget);
  if (!isValidBeamId(digits)) {
    return {
      valid: false,
      normalizedBeamId: digits,
      error: 'Enter a valid 8-digit BeamID.',
    };
  }
  if (digits === ownBeamId) {
    return {
      valid: false,
      normalizedBeamId: digits,
      error: 'You cannot call your own BeamID.',
    };
  }
  return {
    valid: true,
    normalizedBeamId: digits,
  };
}

export function deriveNetworkQuality(params: {
  iceState: RTCIceConnectionState;
  rttMs?: number;
  packetLossPct?: number;
}): NetworkQuality {
  if (
    params.iceState === 'disconnected' ||
    params.iceState === 'checking' ||
    params.iceState === 'new'
  ) {
    return 'reconnecting';
  }
  if (params.iceState === 'failed' || params.iceState === 'closed') {
    return 'disconnected';
  }
  if (
    (params.rttMs !== undefined && params.rttMs > 280) ||
    (params.packetLossPct !== undefined && params.packetLossPct > 4)
  ) {
    return 'good';
  }
  return 'excellent';
}
