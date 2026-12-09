export type CallType = 'audio' | 'video';
export type CallDirection = 'incoming' | 'outgoing';
export type CallStatus = 'completed' | 'missed' | 'declined' | 'cancelled';
export type NetworkQuality = 'excellent' | 'good' | 'reconnecting' | 'disconnected';
export type ActiveTab = 'keypad' | 'contacts' | 'recents' | 'profile';

export type CallSessionPhase =
  | 'idle'
  | 'outgoing'
  | 'incoming'
  | 'connecting'
  | 'connected'
  | 'ended';

export type CallEndReason =
  | 'completed'
  | 'declined'
  | 'no_answer'
  | 'cancelled'
  | 'failed'
  | 'blocked';

export const BEAM_ID_REGEX = /^[0-9]{8}$/;
export const DOC_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const MAX_DISPLAY_NAME_LENGTH = 60;
export const MAX_AVATAR_ID_LENGTH = 40;
export const MAX_AVATAR_DATA_URL_LENGTH = 32768;
export const USSD_CODE_TTL_MS = 5 * 60 * 1000;

export interface UserProfile {
  uid: string;
  email: string;
  beamId: string;
  displayName: string;
  avatarId: string;
  photoUrl?: string;
  anonymousMode: boolean;
  streamerMode: boolean;
  silentMode?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface BeamDirectoryEntry {
  uid: string;
  beamId: string;
  displayName: string;
  avatarId: string;
  anonymousMode: boolean;
  updatedAt: number;
}

export interface Contact {
  id: string;
  ownerUid: string;
  name: string;
  beamId: string;
  avatarId: string;
  avatarDataUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface BlockedNumber {
  id: string;
  ownerUid: string;
  beamId: string;
  label?: string;
  createdAt: number;
}

export interface CallHistoryItem {
  id: string;
  ownerUid: string;
  peerBeamId: string;
  peerName: string;
  peerAvatarId: string;
  direction: CallDirection;
  callType: CallType;
  status: CallStatus;
  durationSec: number;
  startedAt: number;
  createdAt: number;
}

export type SignalType =
  | 'offer'
  | 'answer'
  | 'ice'
  | 'ringing'
  | 'decline'
  | 'hangup'
  | 'blocked';

export interface IceCandidatePayload {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
}

export interface CallSignal {
  id: string;
  callId: string;
  fromUid: string;
  toUid: string;
  fromBeamId: string;
  toBeamId: string;
  callerName: string;
  callerAvatarId: string;
  callType: CallType;
  signalType: SignalType;
  sdp?: string;
  candidate?: IceCandidatePayload;
  createdAt: number;
}

export interface ActiveCallInfo {
  callId: string;
  peerUid: string;
  peerBeamId: string;
  peerName: string;
  peerAvatarId: string;
  peerAvatarDataUrl?: string;
  direction: CallDirection;
  callType: CallType;
  isTestPopup: boolean;
  startedAt: number;
  connectedAt: number | null;
}

export interface CallEndedSummary {
  callId: string;
  peerUid: string;
  peerBeamId: string;
  peerName: string;
  peerAvatarId: string;
  peerAvatarDataUrl?: string;
  direction: CallDirection;
  callType: CallType;
  reason: CallEndReason;
  durationSec: number;
  isTestPopup: boolean;
  endedAt: number;
}

export interface UssdVerificationSession {
  code: string;
  expiresAt: number;
}

export type PushPlatform = 'android' | 'ios' | 'web';

export interface FcmTokenRecord {
  uid: string;
  beamId?: string;
  tokens: string[];
  platform: PushPlatform;
  updatedAt: number;
}

export type ServiceModalKind = 'info' | 'tutor' | 'diagnostics';

export type PhoneChangeStepStatus =
  | 'pending_step1'
  | 'pending_step2'
  | 'confirmed'
  | 'cancelled'
  | 'expired'
  | 'consumed';

export interface PhoneChangeSession {
  requestId: string;
  command: string;
  requestedCode?: string | null;
  currentBeamId: string;
  status: PhoneChangeStepStatus;
  expiresAt: number;
}

export interface OtaManifest {
  version: string;
  minNativeVersion: string;
  url: string;
  forceUpdate: boolean;
  patchNotes: string;
}
