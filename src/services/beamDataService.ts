import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  Unsubscribe,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import {
  BeamDirectoryEntry,
  BlockedNumber,
  CallHistoryItem,
  CallSignal,
  Contact,
  DOC_ID_REGEX,
  MAX_AVATAR_ID_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
  PushPlatform,
  UserProfile,
} from '../types/beamcall';
import {
  generateBeamId,
  isValidBeamId,
  sanitizeDisplayName,
} from '../utils/beamId';
import { isValidAvatarDataUrl } from '../utils/avatarImage';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  deleteLocalBlockedNumber,
  replaceLocalBlockedNumbers,
  replaceLocalCallHistory,
  replaceLocalContacts,
  saveLocalBlockedNumber,
  saveLocalCallHistoryItem,
  saveLocalContact,
  saveLocalProfile,
} from './indexedDb';

function toEpochMs(value: unknown, fallback: number = Date.now()): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  return fallback;
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function ensureCloudProfile(user: User): Promise<UserProfile> {
  const profilePath = `profiles/${user.uid}`;
  const profileRef = doc(db, 'profiles', user.uid);
  const resolvedEmail = (user.email || `${user.uid}@beamcall.app`).slice(0, 160);
  const resolvedPhotoUrl =
    user.photoURL && user.photoURL.length <= 512 ? user.photoURL : undefined;

  let snap;
  try {
    snap = await getDoc(profileRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, profilePath);
  }

  if (snap.exists()) {
    const data = snap.data();
    const profile: UserProfile = {
      uid: user.uid,
      email: String(data.email ?? resolvedEmail),
      beamId: String(data.beamId),
      displayName: String(data.displayName),
      avatarId: String(data.avatarId ?? 'sky'),
      photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : resolvedPhotoUrl,
      anonymousMode: Boolean(data.anonymousMode),
      streamerMode: Boolean(data.streamerMode ?? false),
      silentMode: Boolean(data.silentMode ?? false),
      createdAt: toEpochMs(data.createdAt),
      updatedAt: toEpochMs(data.updatedAt),
    };

    const dirPath = `beam_directory/${profile.beamId}`;
    try {
      const dirSnap = await getDoc(doc(db, 'beam_directory', profile.beamId));
      if (!dirSnap.exists()) {
        await setDoc(doc(db, 'beam_directory', profile.beamId), {
          uid: user.uid,
          beamId: profile.beamId,
          displayName: profile.displayName,
          avatarId: profile.avatarId,
          anonymousMode: profile.anonymousMode,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, dirPath);
    }

    await saveLocalProfile(profile);
    return profile;
  }

  let chosenBeamId = generateBeamId();
  for (let i = 0; i < 8; i++) {
    try {
      const checkSnap = await getDoc(doc(db, 'beam_directory', chosenBeamId));
      if (!checkSnap.exists()) break;
      chosenBeamId = generateBeamId();
    } catch {
      break;
    }
  }

  const emailHandle = resolvedEmail.includes('@')
    ? resolvedEmail.split('@')[0]
    : '';
  const displayName =
    sanitizeDisplayName(user.displayName || emailHandle || 'BeamCall User') ||
    'BeamCall User';
  const avatarId = 'sky';
  const anonymousMode = false;
  const streamerMode = false;
  const silentMode = false;

  const profileDocPayload: Record<string, unknown> = {
    uid: user.uid,
    email: resolvedEmail,
    beamId: chosenBeamId,
    displayName,
    avatarId,
    anonymousMode,
    streamerMode,
    silentMode,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (resolvedPhotoUrl) {
    profileDocPayload.photoUrl = resolvedPhotoUrl;
  }

  try {
    const batch = writeBatch(db);
    batch.set(profileRef, profileDocPayload);
    batch.set(doc(db, 'beam_directory', chosenBeamId), {
      uid: user.uid,
      beamId: chosenBeamId,
      displayName,
      avatarId,
      anonymousMode,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, profilePath);
  }

  const now = Date.now();
  const created: UserProfile = {
    uid: user.uid,
    email: resolvedEmail,
    beamId: chosenBeamId,
    displayName,
    avatarId,
    photoUrl: resolvedPhotoUrl,
    anonymousMode,
    streamerMode,
    silentMode,
    createdAt: now,
    updatedAt: now,
  };
  await saveLocalProfile(created);
  return created;
}

export async function updateCloudProfileSettings(
  uid: string,
  current: UserProfile,
  patch: {
    displayName?: string;
    avatarId?: string;
    anonymousMode?: boolean;
    streamerMode?: boolean;
    silentMode?: boolean;
  }
): Promise<UserProfile> {
  const displayName =
    sanitizeDisplayName(patch.displayName ?? current.displayName).slice(
      0,
      MAX_DISPLAY_NAME_LENGTH
    ) || 'BeamCall User';
  const avatarId =
    (patch.avatarId ?? current.avatarId).slice(0, MAX_AVATAR_ID_LENGTH) || 'sky';
  const anonymousMode =
    patch.anonymousMode !== undefined
      ? Boolean(patch.anonymousMode)
      : current.anonymousMode;
  const streamerMode =
    patch.streamerMode !== undefined
      ? Boolean(patch.streamerMode)
      : current.streamerMode;
  const silentMode =
    patch.silentMode !== undefined
      ? Boolean(patch.silentMode)
      : Boolean(current.silentMode);

  const profilePath = `profiles/${uid}`;
  try {
    await updateDoc(doc(db, 'profiles', uid), {
      displayName,
      avatarId,
      anonymousMode,
      streamerMode,
      silentMode,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, profilePath);
  }

  const dirPath = `beam_directory/${current.beamId}`;
  try {
    const dirRef = doc(db, 'beam_directory', current.beamId);
    const dirSnap = await getDoc(dirRef);
    if (!dirSnap.exists()) {
      await setDoc(dirRef, {
        uid,
        beamId: current.beamId,
        displayName,
        avatarId,
        anonymousMode,
        updatedAt: serverTimestamp(),
      });
    } else if (dirSnap.data()?.uid === uid) {
      await updateDoc(dirRef, {
        displayName,
        avatarId,
        anonymousMode,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, dirPath);
  }

  const updated: UserProfile = {
    ...current,
    displayName,
    avatarId,
    anonymousMode,
    streamerMode,
    silentMode,
    updatedAt: Date.now(),
  };
  await saveLocalProfile(updated);
  return updated;
}

export async function checkBeamIdAvailability(
  beamId: string,
  currentUid: string
): Promise<boolean> {
  if (!isValidBeamId(beamId)) return false;
  const path = `beam_directory/${beamId}`;
  try {
    const snap = await getDoc(doc(db, 'beam_directory', beamId));
    if (!snap.exists()) return true;
    return snap.data()?.uid === currentUid;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function changeCloudBeamId(
  uid: string,
  current: UserProfile,
  requestedBeamId: string
): Promise<UserProfile> {
  if (!isValidBeamId(requestedBeamId)) {
    throw new Error('BeamID must be exactly 8 numeric digits.');
  }
  if (requestedBeamId === current.beamId) {
    return current;
  }

  const available = await checkBeamIdAvailability(requestedBeamId, uid);
  if (!available) {
    throw new Error('That 8-digit BeamID is already claimed.');
  }

  let canDeleteOldDir = false;
  try {
    const oldDirSnap = await getDoc(doc(db, 'beam_directory', current.beamId));
    canDeleteOldDir = oldDirSnap.exists() && oldDirSnap.data()?.uid === uid;
  } catch {
    canDeleteOldDir = false;
  }

  const profilePath = `profiles/${uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'profiles', uid), {
      beamId: requestedBeamId,
      updatedAt: serverTimestamp(),
    });
    if (canDeleteOldDir) {
      batch.delete(doc(db, 'beam_directory', current.beamId));
    }
    batch.set(doc(db, 'beam_directory', requestedBeamId), {
      uid,
      beamId: requestedBeamId,
      displayName: current.displayName,
      avatarId: current.avatarId,
      anonymousMode: current.anonymousMode,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, profilePath);
  }

  const updated: UserProfile = {
    ...current,
    beamId: requestedBeamId,
    updatedAt: Date.now(),
  };
  await saveLocalProfile(updated);
  return updated;
}

export function subscribeContacts(
  uid: string,
  onUpdate: (contacts: Contact[]) => void
): Unsubscribe {
  const path = 'contacts';
  const q = query(collection(db, path), where('ownerUid', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: Contact[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            ownerUid: String(data.ownerUid),
            name: String(data.name),
            beamId: String(data.beamId),
            avatarId: String(data.avatarId ?? 'sky'),
            avatarDataUrl: isValidAvatarDataUrl(data.avatarDataUrl)
              ? data.avatarDataUrl
              : undefined,
            createdAt: toEpochMs(data.createdAt),
            updatedAt: toEpochMs(data.updatedAt),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      void replaceLocalContacts(list);
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createCloudContact(
  uid: string,
  input: {
    name: string;
    beamId: string;
    avatarId: string;
    avatarDataUrl?: string;
  }
): Promise<Contact> {
  const id = makeDocId('contact');
  const name = sanitizeDisplayName(input.name) || 'Contact';
  const avatarId = input.avatarId.slice(0, MAX_AVATAR_ID_LENGTH) || 'sky';
  const avatarDataUrl = isValidAvatarDataUrl(input.avatarDataUrl)
    ? input.avatarDataUrl
    : undefined;
  const path = `contacts/${id}`;

  const docPayload: Record<string, unknown> = {
    id,
    ownerUid: uid,
    name,
    beamId: input.beamId,
    avatarId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (avatarDataUrl) {
    docPayload.avatarDataUrl = avatarDataUrl;
  }

  try {
    await setDoc(doc(db, 'contacts', id), docPayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  const now = Date.now();
  const contact: Contact = {
    id,
    ownerUid: uid,
    name,
    beamId: input.beamId,
    avatarId,
    avatarDataUrl,
    createdAt: now,
    updatedAt: now,
  };
  await saveLocalContact(contact);
  return contact;
}

export async function updateCloudContact(
  contact: Contact,
  patch: {
    name?: string;
    beamId?: string;
    avatarId?: string;
    avatarDataUrl?: string;
  }
): Promise<Contact> {
  const name = sanitizeDisplayName(patch.name ?? contact.name) || contact.name;
  const beamId =
    patch.beamId && isValidBeamId(patch.beamId) ? patch.beamId : contact.beamId;
  const avatarId = (patch.avatarId || contact.avatarId).slice(
    0,
    MAX_AVATAR_ID_LENGTH
  );

  const hasExplicitAvatarDataUrl = patch.avatarDataUrl !== undefined;
  const nextAvatarDataUrl = hasExplicitAvatarDataUrl
    ? isValidAvatarDataUrl(patch.avatarDataUrl)
      ? patch.avatarDataUrl
      : undefined
    : contact.avatarDataUrl;

  const updatePayload: Record<string, unknown> = {
    name,
    beamId,
    avatarId,
    updatedAt: serverTimestamp(),
  };
  if (hasExplicitAvatarDataUrl) {
    updatePayload.avatarDataUrl = nextAvatarDataUrl ?? '';
  }

  const path = `contacts/${contact.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'contacts', contact.id), updatePayload);
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  const updated: Contact = {
    ...contact,
    name,
    beamId,
    avatarId,
    avatarDataUrl: nextAvatarDataUrl,
    updatedAt: Date.now(),
  };
  await saveLocalContact(updated);
  return updated;
}

export async function deleteCloudContact(contactId: string): Promise<void> {
  const path = `contacts/${contactId}`;
  try {
    await deleteDoc(doc(db, 'contacts', contactId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

const syncedLookupKeys = new Set<string>();

function makeBlockedLookupId(ownerUid: string, beamId: string): string | null {
  if (!ownerUid || !isValidBeamId(beamId)) return null;
  const candidate = `${ownerUid}_${beamId}`;
  if (
    !DOC_ID_REGEX.test(candidate) ||
    candidate.length < 10 ||
    candidate.length > 140
  ) {
    return null;
  }
  return candidate;
}

export async function ensureBlockedLookupEntry(
  ownerUid: string,
  beamId: string
): Promise<void> {
  const lookupId = makeBlockedLookupId(ownerUid, beamId);
  if (!lookupId || syncedLookupKeys.has(lookupId)) return;
  try {
    const lookupRef = doc(db, 'blocked_lookup', lookupId);
    const snap = await getDoc(lookupRef);
    if (!snap.exists()) {
      await setDoc(lookupRef, {
        id: lookupId,
        ownerUid,
        blockedBeamId: beamId,
        createdAt: serverTimestamp(),
      });
    }
    syncedLookupKeys.add(lookupId);
  } catch {
    return;
  }
}

export async function checkIsBlockedByPeer(
  targetUid: string,
  callerBeamId: string
): Promise<boolean> {
  const lookupId = makeBlockedLookupId(targetUid, callerBeamId);
  if (!lookupId) return false;
  const lookupRef = doc(db, 'blocked_lookup', lookupId);
  try {
    const serverSnap = await getDocFromServer(lookupRef);
    return serverSnap.exists();
  } catch {
    try {
      const cachedSnap = await getDoc(lookupRef);
      return cachedSnap.exists();
    } catch {
      return false;
    }
  }
}

export function subscribeBlockedNumbers(
  uid: string,
  onUpdate: (items: BlockedNumber[]) => void
): Unsubscribe {
  const path = 'blocked_numbers';
  const q = query(collection(db, path), where('ownerUid', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: BlockedNumber[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            ownerUid: String(data.ownerUid),
            beamId: String(data.beamId),
            label:
              typeof data.label === 'string' && data.label.trim().length > 0
                ? data.label
                : undefined,
            createdAt: toEpochMs(data.createdAt),
          };
        })
        .sort((a, b) => b.createdAt - a.createdAt);
      void Promise.all(list.map((item) => ensureBlockedLookupEntry(uid, item.beamId)));
      void replaceLocalBlockedNumbers(list);
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function blockCloudBeamId(
  uid: string,
  input: { beamId: string; label?: string }
): Promise<BlockedNumber> {
  if (!isValidBeamId(input.beamId)) {
    throw new Error('BeamID must be exactly 8 numeric digits.');
  }
  const candidateId = `block_${uid}_${input.beamId}`;
  const id =
    DOC_ID_REGEX.test(candidateId) && candidateId.length <= 128
      ? candidateId
      : makeDocId('block');
  const cleanLabel = input.label
    ? sanitizeDisplayName(input.label).slice(0, MAX_DISPLAY_NAME_LENGTH)
    : undefined;
  const path = `blocked_numbers/${id}`;
  const blockRef = doc(db, 'blocked_numbers', id);
  const lookupId = makeBlockedLookupId(uid, input.beamId);
  const lookupRef = lookupId ? doc(db, 'blocked_lookup', lookupId) : null;

  try {
    const [existingBlock, existingLookup] = await Promise.all([
      getDoc(blockRef),
      lookupRef ? getDoc(lookupRef) : Promise.resolve(null),
    ]);

    const batch = writeBatch(db);
    let hasWrites = false;

    if (!existingBlock.exists()) {
      const payload: Record<string, unknown> = {
        id,
        ownerUid: uid,
        beamId: input.beamId,
        createdAt: serverTimestamp(),
      };
      if (cleanLabel) {
        payload.label = cleanLabel;
      }
      batch.set(blockRef, payload);
      hasWrites = true;
    }

    if (lookupRef && lookupId && (!existingLookup || !existingLookup.exists())) {
      batch.set(lookupRef, {
        id: lookupId,
        ownerUid: uid,
        blockedBeamId: input.beamId,
        createdAt: serverTimestamp(),
      });
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }
    if (lookupId) {
      syncedLookupKeys.add(lookupId);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  const record: BlockedNumber = {
    id,
    ownerUid: uid,
    beamId: input.beamId,
    label: cleanLabel,
    createdAt: Date.now(),
  };
  await saveLocalBlockedNumber(record);
  return record;
}

export async function unblockCloudBeamId(
  blockId: string,
  ownerUid?: string,
  beamId?: string
): Promise<void> {
  const path = `blocked_numbers/${blockId}`;
  const blockRef = doc(db, 'blocked_numbers', blockId);

  try {
    const blockSnap = await getDoc(blockRef);
    const resolvedOwner =
      ownerUid ?? (blockSnap.exists() ? String(blockSnap.data()?.ownerUid ?? '') : '');
    const resolvedBeamId =
      beamId ?? (blockSnap.exists() ? String(blockSnap.data()?.beamId ?? '') : '');
    const lookupId =
      resolvedOwner && resolvedBeamId
        ? makeBlockedLookupId(resolvedOwner, resolvedBeamId)
        : null;
    const lookupRef = lookupId ? doc(db, 'blocked_lookup', lookupId) : null;
    const lookupSnap = lookupRef ? await getDoc(lookupRef) : null;

    const batch = writeBatch(db);
    let hasDeletes = false;

    if (blockSnap.exists()) {
      batch.delete(blockRef);
      hasDeletes = true;
    }
    if (lookupRef && lookupSnap?.exists()) {
      batch.delete(lookupRef);
      hasDeletes = true;
    }
    if (hasDeletes) {
      await batch.commit();
    }
    if (lookupId) {
      syncedLookupKeys.delete(lookupId);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
  await deleteLocalBlockedNumber(blockId);
}

export function subscribeCallHistory(
  uid: string,
  onUpdate: (items: CallHistoryItem[]) => void
): Unsubscribe {
  const path = 'call_history';
  const q = query(collection(db, path), where('ownerUid', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: CallHistoryItem[] = snapshot.docs
        .map((d) => {
          const data = d.data();
          return {
            id: String(data.id ?? d.id),
            ownerUid: String(data.ownerUid),
            peerBeamId: String(data.peerBeamId),
            peerName: String(data.peerName),
            peerAvatarId: String(data.peerAvatarId ?? 'sky'),
            direction: data.direction as CallHistoryItem['direction'],
            callType: data.callType as CallHistoryItem['callType'],
            status: data.status as CallHistoryItem['status'],
            durationSec: Number(data.durationSec ?? 0),
            startedAt: Number(data.startedAt ?? Date.now()),
            createdAt: toEpochMs(data.createdAt),
          };
        })
        .sort((a, b) => b.startedAt - a.startedAt)
        .slice(0, 60);
      void replaceLocalCallHistory(list);
      onUpdate(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function createCloudCallHistory(
  uid: string,
  input: Omit<CallHistoryItem, 'id' | 'ownerUid' | 'createdAt'>
): Promise<CallHistoryItem> {
  const id = makeDocId('call');
  const peerName = sanitizeDisplayName(input.peerName) || input.peerBeamId;
  const peerAvatarId = input.peerAvatarId.slice(0, MAX_AVATAR_ID_LENGTH) || 'sky';
  const durationSec = Math.max(0, Math.min(86400, Math.round(input.durationSec)));
  const path = `call_history/${id}`;

  try {
    await setDoc(doc(db, 'call_history', id), {
      id,
      ownerUid: uid,
      peerBeamId: input.peerBeamId,
      peerName,
      peerAvatarId,
      direction: input.direction,
      callType: input.callType,
      status: input.status,
      durationSec,
      startedAt: input.startedAt,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  const record: CallHistoryItem = {
    id,
    ownerUid: uid,
    peerBeamId: input.peerBeamId,
    peerName,
    peerAvatarId,
    direction: input.direction,
    callType: input.callType,
    status: input.status,
    durationSec,
    startedAt: input.startedAt,
    createdAt: Date.now(),
  };
  await saveLocalCallHistoryItem(record);
  return record;
}

export async function lookupBeamDirectory(
  beamId: string
): Promise<BeamDirectoryEntry | null> {
  if (!isValidBeamId(beamId)) return null;
  const path = `beam_directory/${beamId}`;
  try {
    const snap = await getDoc(doc(db, 'beam_directory', beamId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      uid: String(data.uid),
      beamId: String(data.beamId),
      displayName: String(data.displayName),
      avatarId: String(data.avatarId ?? 'sky'),
      anonymousMode: Boolean(data.anonymousMode),
      updatedAt: toEpochMs(data.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function sendCallSignal(
  signal: Omit<CallSignal, 'id' | 'createdAt'>
): Promise<string> {
  const id = makeDocId('sig');
  const path = `call_signals/${id}`;
  const payload: Record<string, unknown> = {
    id,
    callId: signal.callId,
    fromUid: signal.fromUid,
    toUid: signal.toUid,
    fromBeamId: signal.fromBeamId,
    toBeamId: signal.toBeamId,
    callerName: sanitizeDisplayName(signal.callerName) || 'Anonymous',
    callerAvatarId: signal.callerAvatarId.slice(0, MAX_AVATAR_ID_LENGTH) || 'sky',
    callType: signal.callType,
    signalType: signal.signalType,
    createdAt: serverTimestamp(),
  };

  if (signal.sdp !== undefined) {
    payload.sdp = signal.sdp.slice(0, 30000);
  }
  if (signal.candidate !== undefined) {
    payload.candidate = {
      candidate: signal.candidate.candidate.slice(0, 2048),
      sdpMid: signal.candidate.sdpMid ?? null,
      sdpMLineIndex: signal.candidate.sdpMLineIndex ?? null,
    };
  }

  try {
    await setDoc(doc(db, 'call_signals', id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
  return id;
}

function mapSignalDoc(id: string, data: Record<string, unknown>): CallSignal {
  const cand = data.candidate as
    | { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null }
    | undefined;
  return {
    id: String(data.id ?? id),
    callId: String(data.callId),
    fromUid: String(data.fromUid),
    toUid: String(data.toUid),
    fromBeamId: String(data.fromBeamId),
    toBeamId: String(data.toBeamId),
    callerName: String(data.callerName),
    callerAvatarId: String(data.callerAvatarId ?? 'sky'),
    callType: data.callType as CallSignal['callType'],
    signalType: data.signalType as CallSignal['signalType'],
    sdp: typeof data.sdp === 'string' ? data.sdp : undefined,
    candidate:
      cand && typeof cand.candidate === 'string'
        ? {
            candidate: cand.candidate,
            sdpMid: cand.sdpMid ?? null,
            sdpMLineIndex:
              typeof cand.sdpMLineIndex === 'number' ? cand.sdpMLineIndex : null,
          }
        : undefined,
    createdAt: toEpochMs(data.createdAt),
  };
}

export function subscribeIncomingSignals(
  uid: string,
  onSignals: (signals: CallSignal[]) => void
): Unsubscribe {
  const path = 'call_signals';
  const q = query(collection(db, path), where('toUid', '==', uid));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs
        .map((d) => mapSignalDoc(d.id, d.data()))
        .sort((a, b) => a.createdAt - b.createdAt);
      onSignals(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function pollIncomingSignals(uid: string): Promise<CallSignal[]> {
  const path = 'call_signals';
  try {
    const q = query(collection(db, path), where('toUid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => mapSignalDoc(d.id, d.data()))
      .sort((a, b) => a.createdAt - b.createdAt);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteCallSignal(signalId: string): Promise<void> {
  const path = `call_signals/${signalId}`;
  try {
    await deleteDoc(doc(db, 'call_signals', signalId));
  } catch {
    return;
  }
  void path;
}

export async function cleanupSignalsForUser(
  uid: string,
  callId?: string
): Promise<void> {
  try {
    const [sentSnap, recvSnap] = await Promise.all([
      getDocs(query(collection(db, 'call_signals'), where('fromUid', '==', uid))),
      getDocs(query(collection(db, 'call_signals'), where('toUid', '==', uid))),
    ]);

    const batch = writeBatch(db);
    let count = 0;

    for (const d of [...sentSnap.docs, ...recvSnap.docs]) {
      const data = d.data();
      if (!callId || data.callId === callId) {
        batch.delete(d.ref);
        count++;
      }
    }

    if (count > 0) {
      await batch.commit();
    }
  } catch {
    return;
  }
}

function isValidFcmTokenValue(token: string): boolean {
  const trimmed = token.trim();
  return trimmed.length >= 20 && trimmed.length <= 4096 && !/\s/.test(trimmed);
}

export async function saveUserFcmToken(
  uid: string,
  token: string,
  platform: PushPlatform,
  beamId?: string
): Promise<void> {
  const cleanToken = token.trim();
  if (!uid || !isValidFcmTokenValue(cleanToken)) return;

  const ref = doc(db, 'fcm_tokens', uid);
  try {
    const snap = await getDoc(ref);
    const existingTokens =
      snap.exists() && Array.isArray(snap.data()?.tokens)
        ? (snap.data().tokens as unknown[]).filter(
            (item): item is string =>
              typeof item === 'string' && isValidFcmTokenValue(item)
          )
        : [];
    const merged = existingTokens.filter((t) => t !== cleanToken);
    merged.push(cleanToken);
    const bounded = merged.slice(-5);

    const payload: Record<string, unknown> = {
      uid,
      tokens: bounded,
      platform,
      updatedAt: serverTimestamp(),
    };
    if (beamId && isValidBeamId(beamId)) {
      payload.beamId = beamId;
    }

    await setDoc(ref, payload);
  } catch {
    return;
  }
}

export async function removeUserFcmToken(
  uid: string,
  token: string
): Promise<void> {
  const cleanToken = token.trim();
  if (!uid || !cleanToken) return;

  const ref = doc(db, 'fcm_tokens', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return;
    const existingTokens = Array.isArray(snap.data()?.tokens)
      ? (snap.data().tokens as unknown[]).filter(
          (item): item is string =>
            typeof item === 'string' && isValidFcmTokenValue(item)
        )
      : [];
    const remaining = existingTokens.filter((t) => t !== cleanToken);

    if (remaining.length === 0) {
      await deleteDoc(ref);
      return;
    }

    const payload: Record<string, unknown> = {
      uid,
      tokens: remaining,
      platform:
        snap.data()?.platform === 'ios' || snap.data()?.platform === 'web'
          ? snap.data().platform
          : 'android',
      updatedAt: serverTimestamp(),
    };
    const existingBeamId = snap.data()?.beamId;
    if (typeof existingBeamId === 'string' && isValidBeamId(existingBeamId)) {
      payload.beamId = existingBeamId;
    }
    await setDoc(ref, payload);
  } catch {
    return;
  }
}
