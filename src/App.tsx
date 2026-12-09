import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signOut,
  User,
} from 'firebase/auth';
import {
  AlertCircle,
  Bell,
  BellOff,
  Check,
  Copy,
  Eye,
  EyeOff,
  Moon,
  Radio,
  Sun,
  Video,
  X,
} from 'lucide-react';
import {
  ActiveTab,
  BlockedNumber,
  CallHistoryItem,
  Contact,
  OtaManifest,
  PhoneChangeSession,
  ServiceModalKind,
  UserProfile,
  UssdVerificationSession,
} from './types/beamcall';
import { auth } from './services/firebase';
import {
  blockCloudBeamId,
  changeCloudBeamId,
  createCloudContact,
  deleteCloudContact,
  ensureCloudProfile,
  removeUserFcmToken,
  saveUserFcmToken,
  subscribeBlockedNumbers,
  subscribeCallHistory,
  subscribeContacts,
  unblockCloudBeamId,
  updateCloudContact,
  updateCloudProfileSettings,
} from './services/beamDataService';
import {
  getCachedFcmToken,
  initializePushNotifications,
  scheduleDeferredPushRegistration,
} from './services/notifications';
import {
  getApiBaseUrl,
  registerFcmTokenWithServer,
  unregisterFcmTokenWithServer,
} from './services/pushApi';
import {
  clearSafeLocalCache,
  deleteLocalContact,
  getLocalBlockedNumbers,
  getLocalCallHistory,
  getLocalContacts,
  getLocalProfile,
} from './services/indexedDb';
import {
  playRingtoneTestPreview,
  stopIncomingRingtone,
} from './services/callAudio';
import {
  APP_WEB_VERSION,
  checkForOtaUpdate,
  notifyOtaAppReady,
} from './services/otaUpdater';
import { formatBeamId, maskBeamId } from './utils/beamId';
import {
  consumePhoneChangeRequest,
  parseUssdCommand,
  pollPhoneChangeStatus,
  requestPhoneChangeConfirmation,
} from './utils/ussd';
import { useWebRTCCall } from './hooks/useWebRTCCall';
import { mapFirebaseAuthError } from './utils/authErrors';
import { AuthGateScreen, AuthMode } from './components/AuthGateScreen';
import { VerifyEmailScreen } from './components/VerifyEmailScreen';
import { QuickDialStrip } from './components/QuickDialStrip';
import { DialpadPanel } from './components/DialpadPanel';
import { ContactsPanel } from './components/ContactsPanel';
import { CallLogsPanel } from './components/CallLogsPanel';
import { ProfilePanel } from './components/ProfilePanel';
import { CustomBeamIdModal } from './components/CustomBeamIdModal';
import { IncomingCallModal } from './components/IncomingCallModal';
import { ActiveCallScreen } from './components/ActiveCallScreen';
import { MobileBottomNav } from './components/MobileBottomNav';
import { PermissionsModal } from './components/PermissionsModal';
import { ServiceCodeModals } from './components/ServiceCodeModals';
import { PhoneChangeModal } from './components/PhoneChangeModal';
import { OtaUpdateModal } from './components/OtaUpdateModal';

const USSD_SESSION_STORAGE_KEY = 'beamcall_ussd_session';
const THEME_STORAGE_KEY = 'beamcall_theme';
const PERMISSIONS_ONBOARDED_KEY = 'beamcall_permissions_onboarded_v1';

type ThemeMode = 'light' | 'dark';

function readStoredTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    return 'light';
  }
  return 'light';
}

function readPermissionsOnboarded(): boolean {
  try {
    return localStorage.getItem(PERMISSIONS_ONBOARDED_KEY) === '1';
  } catch {
    return true;
  }
}

function readStoredUssdSession(): UssdVerificationSession | null {
  try {
    const raw = sessionStorage.getItem(USSD_SESSION_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as UssdVerificationSession;
  } catch {
    return null;
  }
}

function writeStoredUssdSession(session: UssdVerificationSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(USSD_SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(USSD_SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    return;
  }
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => readStoredTheme());
  const [permissionsModalOpen, setPermissionsModalOpen] = useState(false);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [emailVerified, setEmailVerified] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [verifyChecking, setVerifyChecking] = useState(false);
  const [verifyResending, setVerifyResending] = useState(false);
  const [verifyStatus, setVerifyStatus] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [verifyInitialCooldown, setVerifyInitialCooldown] = useState(0);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [history, setHistory] = useState<CallHistoryItem[]>([]);
  const [blockedNumbers, setBlockedNumbers] = useState<BlockedNumber[]>([]);
  const [profileReady, setProfileReady] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('keypad');
  const [dialInput, setDialInput] = useState('');
  const [showAddContact, setShowAddContact] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [revealHeaderId, setRevealHeaderId] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [ussdSession, setUssdSession] =
    useState<UssdVerificationSession | null>(() => readStoredUssdSession());
  const [customBeamModalOpen, setCustomBeamModalOpen] = useState(false);
  const [serviceModalKind, setServiceModalKind] =
    useState<ServiceModalKind | null>(null);
  const [phoneChangeSession, setPhoneChangeSession] =
    useState<PhoneChangeSession | null>(null);
  const [checkingOta, setCheckingOta] = useState(false);
  const [otaModalState, setOtaModalState] = useState<{
    open: boolean;
    currentVersion: string;
    manifest: OtaManifest | null;
    statusMessage: string | null;
  }>({
    open: false,
    currentVersion: APP_WEB_VERSION,
    manifest: null,
    statusMessage: null,
  });

  const toastTimerRef = useRef<number | null>(null);
  const otaCheckedOnceRef = useRef(false);
  const permissionsOnboardedRef = useRef(readPermissionsOnboarded());

  useEffect(() => {
    void notifyOtaAppReady();
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      return;
    }
  }, [theme]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const showToast = useCallback((message: string, durationMs: number = 3600) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastMessage(null);
    }, durationMs);
  }, []);

  useEffect(() => {
    setRevealHeaderId(false);
  }, [profile?.streamerMode]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setEmailVerified(Boolean(user?.emailVerified));
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setContacts([]);
        setHistory([]);
        setBlockedNumbers([]);
        setProfileReady(false);
        setPermissionsModalOpen(false);
        setVerifyStatus(null);
        setVerifyError(null);
        setVerifyInitialCooldown(0);
      } else if (!user.emailVerified) {
        setProfile(null);
        setContacts([]);
        setHistory([]);
        setBlockedNumbers([]);
        setProfileReady(false);
        setPermissionsModalOpen(false);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !authUser || !emailVerified) return;
    let active = true;
    let unsubContacts: (() => void) | undefined;
    let unsubHistory: (() => void) | undefined;
    let unsubBlocked: (() => void) | undefined;

    async function loadUserWorkspace(user: User) {
      const [cachedProfile, cachedContacts, cachedHistory, cachedBlocked] =
        await Promise.all([
          getLocalProfile(user.uid),
          getLocalContacts(user.uid),
          getLocalCallHistory(user.uid),
          getLocalBlockedNumbers(user.uid),
        ]);
      if (!active) return;

      if (cachedProfile) {
        setProfile({
          ...cachedProfile,
          streamerMode: Boolean(cachedProfile.streamerMode),
          silentMode: Boolean(cachedProfile.silentMode),
        });
      }
      setContacts(cachedContacts);
      setHistory(cachedHistory);
      setBlockedNumbers(cachedBlocked);

      try {
        const cloudProfile = await ensureCloudProfile(user);
        if (!active) return;
        setProfile(cloudProfile);
        setProfileReady(true);
      } catch {
        if (!active) return;
        if (cachedProfile) {
          setProfileReady(true);
          showToast('Using offline profile cache.');
        } else {
          setAuthError('Unable to load your BeamCall profile. Please try signing in again.');
          setProfileReady(true);
          return;
        }
      }

      if (!permissionsOnboardedRef.current && !readPermissionsOnboarded()) {
        setPermissionsModalOpen(true);
      }

      unsubContacts = subscribeContacts(user.uid, (cloudContacts) => {
        if (active) setContacts(cloudContacts);
      });
      unsubHistory = subscribeCallHistory(user.uid, (cloudHistory) => {
        if (active) setHistory(cloudHistory);
      });
      unsubBlocked = subscribeBlockedNumbers(user.uid, (cloudBlocked) => {
        if (active) setBlockedNumbers(cloudBlocked);
      });
    }

    void loadUserWorkspace(authUser);

    return () => {
      active = false;
      unsubContacts?.();
      unsubHistory?.();
      unsubBlocked?.();
    };
  }, [authReady, authUser, emailVerified, showToast]);

  const handleCompletePermissionsOnboarding = useCallback(() => {
    permissionsOnboardedRef.current = true;
    try {
      localStorage.setItem(PERMISSIONS_ONBOARDED_KEY, '1');
    } catch {
      void 0;
    }
    setPermissionsModalOpen(false);
    scheduleDeferredPushRegistration(1500);
  }, []);

  const handleManualOtaCheck = useCallback(async () => {
    if (checkingOta) return;
    setCheckingOta(true);
    try {
      const res = await checkForOtaUpdate();
      if (res.status === 'update_available' && res.manifest) {
        setOtaModalState({
          open: true,
          currentVersion: res.currentVersion,
          manifest: res.manifest,
          statusMessage: null,
        });
      } else if (res.status === 'native_update_required') {
        setOtaModalState({
          open: true,
          currentVersion: res.currentVersion,
          manifest: null,
          statusMessage:
            res.error ?? 'Потрібно оновити APK для отримання нових OTA-бандлів.',
        });
      } else if (res.status === 'up_to_date') {
        setOtaModalState({
          open: true,
          currentVersion: res.currentVersion,
          manifest: null,
          statusMessage: `Встановлено останню версію v${res.currentVersion}.`,
        });
      } else {
        showToast(res.error ?? 'Не вдалося перевірити OTA-оновлення.');
      }
    } finally {
      setCheckingOta(false);
    }
  }, [checkingOta, showToast]);

  useEffect(() => {
    if (!profileReady || !authUser || !emailVerified || otaCheckedOnceRef.current) {
      return;
    }
    otaCheckedOnceRef.current = true;
    let active = true;
    void checkForOtaUpdate().then((res) => {
      if (!active) return;
      if (res.status === 'update_available' && res.manifest) {
        setOtaModalState({
          open: true,
          currentVersion: res.currentVersion,
          manifest: res.manifest,
          statusMessage: null,
        });
      }
    });
    return () => {
      active = false;
    };
  }, [profileReady, authUser, emailVerified]);

  useEffect(() => {
    if (
      !phoneChangeSession ||
      !authUser ||
      (phoneChangeSession.status !== 'pending_step1' &&
        phoneChangeSession.status !== 'pending_step2')
    ) {
      return;
    }

    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      if (Date.now() > phoneChangeSession.expiresAt) {
        setPhoneChangeSession((prev) =>
          prev && prev.requestId === phoneChangeSession.requestId
            ? { ...prev, status: 'expired' }
            : prev
        );
        return;
      }

      let idToken = '';
      try {
        idToken = await authUser.getIdToken();
      } catch {
        return;
      }

      const res = await pollPhoneChangeStatus({
        requestId: phoneChangeSession.requestId,
        idToken,
      });
      if (cancelled || !res.ok || !res.status) return;

      if (res.status === 'confirmed') {
        const consumed = await consumePhoneChangeRequest({
          requestId: phoneChangeSession.requestId,
          idToken,
        });
        if (cancelled) return;
        if (consumed.ok) {
          setPhoneChangeSession(null);
          setCustomBeamModalOpen(true);
          showToast('Підтверджено в Telegram! Введіть новий BeamID.');
        } else {
          setPhoneChangeSession(null);
          showToast(consumed.error ?? 'Токен підтвердження вже використано.');
        }
        return;
      }

      setPhoneChangeSession((prev) =>
        prev && prev.requestId === phoneChangeSession.requestId
          ? {
              ...prev,
              status: res.status ?? prev.status,
              expiresAt: res.expiresAt ?? prev.expiresAt,
            }
          : prev
      );
    };

    const intervalId = window.setInterval(() => {
      void poll();
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [phoneChangeSession, authUser, showToast]);

  const handleHistoryRecorded = useCallback((item: CallHistoryItem) => {
    setHistory((prev) => {
      const filtered = prev.filter((h) => h.id !== item.id);
      return [item, ...filtered].sort((a, b) => b.startedAt - a.startedAt);
    });
  }, []);

  const blockedBeamIds = useMemo(
    () => new Set(blockedNumbers.map((b) => b.beamId)),
    [blockedNumbers]
  );

  const webrtc = useWebRTCCall({
    profile,
    authUid: authUser && emailVerified ? authUser.uid : null,
    contacts,
    blockedNumbers,
    onHistoryRecorded: handleHistoryRecorded,
  });

  const syncFcmToken = useCallback(
    async (token: string, user: User, beamId?: string) => {
      if (!token) return;
      await saveUserFcmToken(user.uid, token, 'android', beamId);
      try {
        const idToken = await user.getIdToken();
        await registerFcmTokenWithServer({
          token,
          beamId,
          platform: 'android',
          idToken,
        });
      } catch {
        return;
      }
    },
    []
  );

  useEffect(() => {
    if (!authReady || !authUser || !emailVerified || !profile?.beamId) return;
    let active = true;

    void initializePushNotifications({
      onToken: (token) => {
        if (!active) return;
        void syncFcmToken(token, authUser, profile.beamId);
      },
      onCallWake: (wake) => {
        if (!active) return;
        if (wake.type === 'incoming_call') {
          webrtc.refreshIncomingSignals();
        }
      },
    }).then((existingToken) => {
      if (active && existingToken) {
        void syncFcmToken(existingToken, authUser, profile.beamId);
      }
    });

    return () => {
      active = false;
    };
  }, [
    authReady,
    authUser,
    emailVerified,
    profile?.beamId,
    syncFcmToken,
    webrtc.refreshIncomingSignals,
  ]);

  const handleEmailPasswordAuth = async (
    mode: AuthMode,
    email: string,
    password: string
  ) => {
    if (authBusy) return;
    setAuthError(null);
    setVerifyStatus(null);
    setVerifyError(null);
    setAuthBusy(true);
    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        try {
          await sendEmailVerification(cred.user);
          setVerifyInitialCooldown(45);
          setVerifyStatus('Verification email sent. Check your inbox and spam folder.');
        } catch (verifyErr) {
          setVerifyInitialCooldown(0);
          setVerifyError(mapFirebaseAuthError(verifyErr));
        }
      } else {
        const cred = await signInWithEmailAndPassword(auth, email, password);
        if (!cred.user.emailVerified) {
          setVerifyInitialCooldown(0);
        }
      }
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCheckEmailVerified = async () => {
    const current = auth.currentUser;
    if (!current || verifyChecking) return;
    setVerifyChecking(true);
    setVerifyError(null);
    setVerifyStatus(null);
    try {
      await current.reload();
      const reloadedUser = auth.currentUser;
      if (reloadedUser?.emailVerified) {
        await reloadedUser.getIdToken(true);
        setAuthUser(reloadedUser);
        setEmailVerified(true);
      } else {
        setVerifyError(
          'Your email is not verified yet. Please click the verification link in your inbox and try again.'
        );
      }
    } catch (err) {
      setVerifyError(mapFirebaseAuthError(err));
    } finally {
      setVerifyChecking(false);
    }
  };

  const handleResendVerificationEmail = async (): Promise<boolean> => {
    const current = auth.currentUser;
    if (!current || verifyResending) return false;
    setVerifyResending(true);
    setVerifyError(null);
    setVerifyStatus(null);
    try {
      await sendEmailVerification(current);
      setVerifyStatus('Verification email resent. Check your inbox and spam folder.');
      return true;
    } catch (err) {
      setVerifyError(mapFirebaseAuthError(err));
      return false;
    } finally {
      setVerifyResending(false);
    }
  };

  const handleSignOut = async () => {
    setAuthError(null);
    setVerifyError(null);
    setVerifyStatus(null);
    setAuthBusy(true);
    try {
      const fcmToken = getCachedFcmToken();
      if (fcmToken && authUser) {
        await removeUserFcmToken(authUser.uid, fcmToken);
        try {
          const idToken = await authUser.getIdToken();
          await unregisterFcmTokenWithServer({ token: fcmToken, idToken });
        } catch {
          void 0;
        }
      }
      await signOut(auth);
      setDialInput('');
      setActiveTab('keypad');
      setCustomBeamModalOpen(false);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-out failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveSettings = async (patch: {
    displayName: string;
    avatarId: string;
    anonymousMode: boolean;
    streamerMode: boolean;
    silentMode: boolean;
  }) => {
    if (!authUser || !profile) return;
    const updated = await updateCloudProfileSettings(
      authUser.uid,
      profile,
      patch
    );
    setProfile(updated);
  };

  const handleToggleStreamerMode = async (enabled: boolean) => {
    if (!authUser || !profile) return;
    const updated = await updateCloudProfileSettings(authUser.uid, profile, {
      streamerMode: enabled,
    });
    setProfile(updated);
    showToast(enabled ? 'Streamer Mode enabled' : 'Streamer Mode disabled');
  };

  const handleToggleSilentMode = async (enabled: boolean) => {
    if (!authUser || !profile) return;
    const updated = await updateCloudProfileSettings(authUser.uid, profile, {
      silentMode: enabled,
    });
    setProfile(updated);
    showToast(enabled ? 'Silent Mode enabled' : 'Silent Mode disabled');
  };

  const handleBlockBeamId = async (beamId: string, label?: string) => {
    if (!authUser || !profile) return;
    if (beamId === profile.beamId) {
      showToast('You cannot block your own BeamID.');
      return;
    }
    const matched = contacts.find((c) => c.beamId === beamId);
    const created = await blockCloudBeamId(authUser.uid, {
      beamId,
      label: label ?? matched?.name,
    });
    setBlockedNumbers((prev) => [
      created,
      ...prev.filter((b) => b.beamId !== created.beamId && b.id !== created.id),
    ]);
    showToast(
      profile.streamerMode
        ? 'BeamID blocked'
        : `Blocked ${formatBeamId(beamId)}`
    );
  };

  const handleUnblockBeamId = async (beamId: string) => {
    if (!authUser || !profile) return;
    const target = blockedNumbers.find((b) => b.beamId === beamId);
    if (!target) return;
    await unblockCloudBeamId(target.id, authUser.uid, target.beamId);
    setBlockedNumbers((prev) => prev.filter((b) => b.id !== target.id));
    showToast(
      profile.streamerMode
        ? 'BeamID unblocked'
        : `Unblocked ${formatBeamId(beamId)}`
    );
  };

  const handleSaveCustomBeamId = async (newBeamId: string) => {
    if (!authUser || !profile) return;
    const updated = await changeCloudBeamId(authUser.uid, profile, newBeamId);
    setProfile(updated);
    showToast(
      updated.streamerMode
        ? 'BeamID updated'
        : `BeamID updated to ${formatBeamId(updated.beamId)}`
    );
  };

  const handleSubmitUssd = async (rawCode: string) => {
    if (!profile || !authUser) return;
    const parsed = parseUssdCommand(rawCode);

    if (parsed.type === 'SERVICE_CANCEL') {
      stopIncomingRingtone();
      setServiceModalKind(null);
      setPhoneChangeSession(null);
      setCustomBeamModalOpen(false);
      setPermissionsModalOpen(false);
      setOtaModalState((prev) =>
        prev.manifest?.forceUpdate ? prev : { ...prev, open: false }
      );
      setDialInput('');
      webrtc.clearCallError();
      setActiveTab('keypad');
      showToast('Дію скасовано');
      return;
    }

    if (parsed.type === 'SERVICE_INFO') {
      setDialInput('');
      setServiceModalKind('info');
      return;
    }

    if (parsed.type === 'SERVICE_TUTOR') {
      setDialInput('');
      setServiceModalKind('tutor');
      return;
    }

    if (parsed.type === 'SERVICE_DIAGNOSTICS') {
      setDialInput('');
      setServiceModalKind('diagnostics');
      return;
    }

    if (parsed.type === 'SERVICE_REDIAL_LAST') {
      setDialInput('');
      const lastItem =
        history[0] ?? (await getLocalCallHistory(authUser.uid))[0] ?? null;
      if (!lastItem) {
        showToast('Історія викликів порожня.');
        return;
      }
      setDialInput(lastItem.peerBeamId);
      void webrtc.startCall(lastItem.peerBeamId, lastItem.callType);
      return;
    }

    if (parsed.type === 'SERVICE_TEST_LINK') {
      setDialInput('');
      const apiBase = getApiBaseUrl();
      const healthUrl = apiBase ? `${apiBase}/api/health` : '/api/health';
      const started = performance.now();
      let pingText = 'Сервер недоступний';
      try {
        const res = await fetch(healthUrl, { cache: 'no-store' });
        const ms = Math.max(1, Math.round(performance.now() - started));
        pingText = res.ok ? `Пінг ${ms} мс` : `HTTP ${res.status} (${ms} мс)`;
      } catch {
        pingText = 'Офлайн / немає зв’язку з API';
      }

      const isSilent = Boolean(profile.silentMode);
      playRingtoneTestPreview(3500, { silent: isSilent });
      if (
        !isSilent &&
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function'
      ) {
        try {
          navigator.vibrate([220, 110, 220]);
        } catch {
          void 0;
        }
      }
      showToast(
        isSilent
          ? `Тест зв’язку: ${pingText} (Беззвучний режим активний)`
          : `Тест зв’язку: ${pingText} · Рингтон і вібрація`,
        4200
      );
      return;
    }

    if (parsed.type === 'SERVICE_EMERGENCY_RESET') {
      setDialInput('');
      await webrtc.emergencyResetCallState();
      await clearSafeLocalCache();
      setPhoneChangeSession(null);
      setUssdSession(null);
      writeStoredUssdSession(null);
      setServiceModalKind(null);
      setCustomBeamModalOpen(false);
      setActiveTab('keypad');
      showToast('Аварійне скидання виконано. Прив’язку акаунта збережено.', 4200);
      return;
    }

    if (
      parsed.type === 'PHONE_CHANGE_CODE' ||
      parsed.type === 'PHONE_CHANGE_UNLOCK'
    ) {
      let idToken = '';
      try {
        idToken = await authUser.getIdToken();
      } catch {
        showToast('Не вдалося отримати токен авторизації.');
        return;
      }

      showToast('Надсилання запиту в Telegram-бот...', 2000);
      const requestedCode =
        parsed.type === 'PHONE_CHANGE_CODE' ? parsed.code : null;
      const result = await requestPhoneChangeConfirmation({
        command: parsed.command,
        requestedCode,
        email: profile.email,
        currentBeamId: profile.beamId,
        idToken,
      });

      if (!result.ok || !result.requestId) {
        showToast(
          result.error ?? 'Не вдалося надіслати запит підтвердження в Telegram.',
          5000
        );
        return;
      }

      setDialInput('');
      setPhoneChangeSession({
        requestId: result.requestId,
        command: parsed.command,
        requestedCode,
        currentBeamId: profile.beamId,
        status: result.status ?? 'pending_step1',
        expiresAt: result.expiresAt ?? Date.now() + 90_000,
      });
      return;
    }

    showToast('Невідомий сервісний код. Наберіть *2# для тутора.');
  };

  const handleCopyHeaderId = async () => {
    if (!profile) return;
    try {
      await navigator.clipboard.writeText(profile.beamId);
    } catch {
      return;
    }
    setCopiedId(true);
    window.setTimeout(() => setCopiedId(false), 1800);
  };

  const handleAddContact = async (input: {
    name: string;
    beamId: string;
    avatarId: string;
    avatarDataUrl?: string;
  }) => {
    if (!authUser) return;
    const created = await createCloudContact(authUser.uid, input);
    setContacts((prev) =>
      [...prev.filter((c) => c.id !== created.id), created].sort((a, b) =>
        a.name.localeCompare(b.name)
      )
    );
  };

  const handleUpdateContact = async (
    contact: Contact,
    patch: { name?: string; avatarId?: string; avatarDataUrl?: string }
  ) => {
    if (!authUser) return;
    const updated = await updateCloudContact(contact, patch);
    setContacts((prev) =>
      prev
        .map((c) => (c.id === contact.id ? updated : c))
        .sort((a, b) => a.name.localeCompare(b.name))
    );
  };

  const handleDeleteContact = async (contactId: string) => {
    if (!authUser) return;
    await deleteCloudContact(contactId);
    await deleteLocalContact(contactId);
    setContacts((prev) => prev.filter((c) => c.id !== contactId));
  };

  const isLoading =
    !authReady || (Boolean(authUser) && emailVerified && !profileReady);
  const streamerMode = Boolean(profile?.streamerMode);
  const silentMode = Boolean(profile?.silentMode);

  return (
    <div className="min-h-dvh w-full bg-[#E9EFF8] dark:bg-[#0B111B] flex items-center justify-center overflow-x-hidden transition-colors duration-200">
      <div className="relative w-full max-w-[430px] h-dvh sm:h-[min(860px,calc(100dvh-2rem))] sm:rounded-[34px] sm:border sm:border-[#DCE7F5] dark:sm:border-[#1E293B] sm:shadow-2xl bg-white dark:bg-[#111927] flex flex-col overflow-hidden transition-colors duration-200">
        {isLoading ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-[#F4F8FD] dark:bg-[#0E1523]">
            <div className="w-12 h-12 rounded-2xl bg-[#1A73E8] text-white flex items-center justify-center shadow-md animate-pulse">
              <Video className="w-6 h-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-[#5F6368] dark:text-[#9AA5B4]">
              Loading BeamCall...
            </p>
          </div>
        ) : !authUser ? (
          <AuthGateScreen
            busy={authBusy}
            error={authError}
            theme={theme}
            onToggleTheme={toggleTheme}
            onClearError={() => setAuthError(null)}
            onSubmitAuth={handleEmailPasswordAuth}
          />
        ) : !emailVerified ? (
          <VerifyEmailScreen
            email={authUser.email ?? 'your email'}
            initialCooldownSec={verifyInitialCooldown}
            checking={verifyChecking}
            resending={verifyResending}
            signingOut={authBusy}
            statusMessage={verifyStatus}
            errorMessage={verifyError}
            onCheckVerified={handleCheckEmailVerified}
            onResendEmail={handleResendVerificationEmail}
            onSignOut={handleSignOut}
          />
        ) : !profile ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 bg-[#F4F8FD] dark:bg-[#0E1523]">
            <div className="w-12 h-12 rounded-2xl bg-[#1A73E8] text-white flex items-center justify-center shadow-md animate-pulse">
              <Video className="w-6 h-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-medium text-[#5F6368] dark:text-[#9AA5B4]">
              Loading BeamCall...
            </p>
          </div>
        ) : (
          <>
            <header className="shrink-0 bg-white/95 dark:bg-[#111927]/95 backdrop-blur-md border-b border-[#E6EEF8] dark:border-[#1E293B] px-4 py-3 safe-top flex items-center justify-between gap-2 transition-colors">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-[#1A73E8] text-white flex items-center justify-center shadow-xs shrink-0">
                  <Video className="w-4 h-4" aria-hidden="true" />
                </div>
                <span className="font-display text-lg font-bold tracking-tight text-[#1A1D21] dark:text-[#F1F5F9] truncate">
                  BeamCall
                </span>
                {streamerMode && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF7E0] dark:bg-[#3A2E11] border border-[#F9AB00]/40 text-[10px] font-semibold text-[#B06000] dark:text-[#FDD663] shrink-0"
                    data-testid="header-streamer-badge"
                  >
                    <Radio className="w-2.5 h-2.5" aria-hidden="true" />
                    <span>Streamer Mode</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={
                    theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'
                  }
                  title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
                  className="min-h-[36px] min-w-[36px] rounded-full bg-[#F4F8FD] dark:bg-[#182234] border border-[#DCE7F5] dark:border-[#263449] hover:bg-[#E8F0FE] dark:hover:bg-[#213049] text-[#5F6368] dark:text-[#CBD5E1] flex items-center justify-center transition-colors cursor-pointer select-none"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Moon className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleToggleSilentMode(!silentMode)}
                  aria-label={
                    silentMode ? 'Disable Silent Mode' : 'Enable Silent Mode'
                  }
                  aria-pressed={silentMode}
                  title={silentMode ? 'Silent Mode on' : 'Silent Mode off'}
                  className={`min-h-[36px] min-w-[36px] rounded-full border flex items-center justify-center transition-colors cursor-pointer select-none ${
                    silentMode
                      ? 'bg-[#FCE8E6] border-[#FAD2CF] text-[#C5221F] dark:bg-[#491B1A] dark:border-[#6A2B2A] dark:text-[#F28B82]'
                      : 'bg-[#F4F8FD] dark:bg-[#182234] border-[#DCE7F5] dark:border-[#263449] hover:bg-[#E8F0FE] dark:hover:bg-[#213049] text-[#5F6368] dark:text-[#CBD5E1]'
                  }`}
                >
                  {silentMode ? (
                    <BellOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Bell className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>

                {streamerMode && (
                  <button
                    type="button"
                    onClick={() => setRevealHeaderId((prev) => !prev)}
                    aria-label={revealHeaderId ? 'Hide your BeamID' : 'Reveal your BeamID'}
                    className="min-h-[36px] min-w-[32px] rounded-full bg-[#F4F8FD] dark:bg-[#182234] border border-[#DCE7F5] dark:border-[#263449] hover:bg-[#E8F0FE] dark:hover:bg-[#213049] text-[#5F6368] dark:text-[#CBD5E1] flex items-center justify-center transition-colors cursor-pointer select-none"
                  >
                    {revealHeaderId ? (
                      <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopyHeaderId()}
                  aria-label={
                    streamerMode && !revealHeaderId
                      ? 'Copy your hidden BeamID'
                      : `Copy your BeamID ${formatBeamId(profile.beamId)}`
                  }
                  className="min-h-[36px] px-3 rounded-full bg-[#F4F8FD] dark:bg-[#182234] border border-[#DCE7F5] dark:border-[#263449] hover:bg-[#E8F0FE] dark:hover:bg-[#213049] text-xs font-medium text-[#1A1D21] dark:text-[#F1F5F9] flex items-center gap-1.5 transition-colors cursor-pointer select-none"
                >
                  <span className="text-[#5F6368] dark:text-[#9AA5B4]">ID</span>
                  <span className="font-mono-tabular font-semibold text-[#1A73E8] dark:text-[#8AB4F8]">
                    {streamerMode && !revealHeaderId
                      ? maskBeamId()
                      : formatBeamId(profile.beamId)}
                  </span>
                  {copiedId ? (
                    <Check className="w-3.5 h-3.5 text-[#34A853] dark:text-[#81C995]" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-[#5F6368] dark:text-[#9AA5B4]" aria-hidden="true" />
                  )}
                </button>
              </div>
            </header>

            <main className="flex-1 overflow-y-auto flex flex-col">
              <AnimatePresence>
                {webrtc.callError && activeTab !== 'keypad' && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.16 }}
                    role="alert"
                    className="mx-4 mt-3 px-3.5 py-2.5 rounded-2xl bg-[#FCE8E6] dark:bg-[#491B1A] border border-[#FAD2CF] dark:border-[#6A2B2A] flex items-center justify-between gap-2.5 text-xs font-medium text-[#C5221F] dark:text-[#F28B82]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="leading-snug">{webrtc.callError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={webrtc.clearCallError}
                      aria-label="Dismiss call alert"
                      className="min-h-[28px] min-w-[28px] rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              <AnimatePresence mode="wait">
                {activeTab === 'keypad' && (
                  <motion.div
                    key="keypad"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="flex-1 flex flex-col"
                  >
                    <QuickDialStrip
                      contacts={contacts.filter((c) => !blockedBeamIds.has(c.beamId))}
                      streamerMode={streamerMode}
                      onQuickCall={(beamId) => {
                        setDialInput(beamId);
                        void webrtc.startCall(beamId, 'video');
                      }}
                    />
                    <div className="flex-1">
                      <DialpadPanel
                        dialInput={dialInput}
                        streamerMode={streamerMode}
                        onDialInputChange={setDialInput}
                        onStartCall={(beamId, type) =>
                          void webrtc.startCall(beamId, type)
                        }
                        onSubmitUssd={(code) => void handleSubmitUssd(code)}
                        callError={webrtc.callError}
                        onClearError={webrtc.clearCallError}
                        isBusy={webrtc.phase !== 'idle' && webrtc.phase !== 'ended'}
                      />
                    </div>
                  </motion.div>
                )}

                {activeTab === 'contacts' && (
                  <motion.div
                    key="contacts"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <ContactsPanel
                      contacts={contacts}
                      blockedBeamIds={blockedBeamIds}
                      streamerMode={streamerMode}
                      showAddForm={showAddContact}
                      onToggleAddForm={setShowAddContact}
                      onAddContact={handleAddContact}
                      onUpdateContact={handleUpdateContact}
                      onDeleteContact={handleDeleteContact}
                      onBlockBeamId={handleBlockBeamId}
                      onUnblockBeamId={handleUnblockBeamId}
                      onCallContact={(beamId, type) => {
                        setDialInput(beamId);
                        void webrtc.startCall(beamId, type);
                      }}
                    />
                  </motion.div>
                )}

                {activeTab === 'recents' && (
                  <motion.div
                    key="recents"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <CallLogsPanel
                      history={history}
                      contacts={contacts}
                      blockedBeamIds={blockedBeamIds}
                      ownBeamId={profile.beamId}
                      streamerMode={streamerMode}
                      onCallPeer={(beamId, type) => {
                        setDialInput(beamId);
                        void webrtc.startCall(beamId, type);
                      }}
                      onSaveAsContact={handleAddContact}
                      onBlockBeamId={handleBlockBeamId}
                      onUnblockBeamId={handleUnblockBeamId}
                    />
                  </motion.div>
                )}

                {activeTab === 'profile' && (
                  <motion.div
                    key="profile"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <ProfilePanel
                      profile={profile}
                      blockedNumbers={blockedNumbers}
                      theme={theme}
                      authBusy={authBusy}
                      onToggleTheme={toggleTheme}
                      onSignOut={handleSignOut}
                      onSaveSettings={handleSaveSettings}
                      onToggleStreamerMode={handleToggleStreamerMode}
                      onToggleSilentMode={handleToggleSilentMode}
                      onBlockBeamId={handleBlockBeamId}
                      onUnblockBeamId={handleUnblockBeamId}
                      onTestIncomingPopup={webrtc.triggerTestIncomingPopup}
                      onCheckOtaUpdate={() => void handleManualOtaCheck()}
                      checkingOta={checkingOta}
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </main>

            <MobileBottomNav
              activeTab={activeTab}
              onSelectTab={setActiveTab}
            />

            <PermissionsModal
              open={permissionsModalOpen}
              onComplete={handleCompletePermissionsOnboarding}
            />

            <CustomBeamIdModal
              open={customBeamModalOpen}
              currentBeamId={profile.beamId}
              onClose={() => setCustomBeamModalOpen(false)}
              onSaveCustomBeamId={handleSaveCustomBeamId}
            />

            <ServiceCodeModals
              kind={serviceModalKind}
              profile={profile}
              onClose={() => setServiceModalKind(null)}
              onOpenOtaCheck={() => void handleManualOtaCheck()}
            />

            <PhoneChangeModal
              session={phoneChangeSession}
              onCancel={() => {
                setPhoneChangeSession(null);
                showToast('Очікування зміни номера скасовано.');
              }}
            />

            <OtaUpdateModal
              open={otaModalState.open}
              currentVersion={otaModalState.currentVersion}
              manifest={otaModalState.manifest}
              statusMessage={otaModalState.statusMessage}
              onClose={() =>
                setOtaModalState((prev) => ({ ...prev, open: false }))
              }
            />

            <IncomingCallModal
              incoming={webrtc.incomingCall}
              streamerMode={streamerMode}
              silentMode={silentMode}
              onAccept={(type) => void webrtc.acceptIncomingCall(type)}
              onDecline={() => void webrtc.declineIncomingCall()}
            />

            <ActiveCallScreen
              phase={webrtc.phase}
              activeCall={webrtc.activeCall}
              endedSummary={webrtc.endedSummary}
              streamerMode={streamerMode}
              localStream={webrtc.localStream}
              remoteStream={webrtc.remoteStream}
              isMicMuted={webrtc.isMicMuted}
              isCameraOff={webrtc.isCameraOff}
              isSpeakerOn={webrtc.isSpeakerOn}
              facingMode={webrtc.facingMode}
              networkQuality={webrtc.networkQuality}
              elapsedSec={webrtc.elapsedSec}
              mediaNotice={webrtc.mediaNotice}
              onToggleMic={webrtc.toggleMic}
              onToggleCamera={webrtc.toggleCamera}
              onToggleSpeaker={webrtc.toggleSpeaker}
              onSwitchCamera={webrtc.switchCamera}
              onEndCall={webrtc.endCall}
              onRedial={webrtc.redialEndedCall}
              onDismissEnded={webrtc.dismissEndedCall}
            />
          </>
        )}

        <AnimatePresence>
          {toastMessage && (
            <motion.div
              initial={{ opacity: 0, y: -8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              role="status"
              aria-live="polite"
              className="pointer-events-none absolute top-16 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100%-2rem)] px-4 py-2.5 rounded-2xl bg-[#1A1D21]/94 dark:bg-[#1E293B]/95 border border-transparent dark:border-[#334155] text-white text-xs font-medium shadow-lg text-center leading-snug"
            >
              {toastMessage}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
