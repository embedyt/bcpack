import React, { useEffect, useState } from 'react';
import {
  Ban,
  Bell,
  BellOff,
  BellRing,
  Check,
  Copy,
  DownloadCloud,
  Eye,
  EyeOff,
  LogOut,
  Moon,
  Radio,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { BlockedNumber, UserProfile } from '../types/beamcall';
import { AVATAR_PRESETS } from '../utils/avatars';
import {
  formatBeamId,
  isValidBeamId,
  maskBeamId,
  maskEmail,
  sanitizeBeamIdDigits,
} from '../utils/beamId';
import {
  getNotificationPermissionStatus,
  NotificationPermissionState,
  requestNotificationPermission,
} from '../services/notifications';
import { AvatarBadge } from './AvatarBadge';

interface ProfilePanelProps {
  profile: UserProfile;
  blockedNumbers: BlockedNumber[];
  theme: 'light' | 'dark';
  authBusy: boolean;
  onToggleTheme: () => void;
  onSignOut: () => Promise<void>;
  onSaveSettings: (patch: {
    displayName: string;
    avatarId: string;
    anonymousMode: boolean;
    streamerMode: boolean;
    silentMode: boolean;
  }) => Promise<void>;
  onToggleStreamerMode: (enabled: boolean) => Promise<void>;
  onToggleSilentMode: (enabled: boolean) => Promise<void>;
  onBlockBeamId: (beamId: string, label?: string) => Promise<void>;
  onUnblockBeamId: (beamId: string) => Promise<void>;
  onTestIncomingPopup: () => Promise<void>;
  onCheckOtaUpdate: () => void;
  checkingOta?: boolean;
}

export const ProfilePanel: React.FC<ProfilePanelProps> = ({
  profile,
  blockedNumbers,
  theme,
  authBusy,
  onToggleTheme,
  onSignOut,
  onSaveSettings,
  onToggleStreamerMode,
  onToggleSilentMode,
  onBlockBeamId,
  onUnblockBeamId,
  onTestIncomingPopup,
  onCheckOtaUpdate,
  checkingOta = false,
}) => {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [avatarId, setAvatarId] = useState(profile.avatarId);
  const [anonymousMode, setAnonymousMode] = useState(profile.anonymousMode);
  const [streamerMode, setStreamerMode] = useState(profile.streamerMode);
  const [silentMode, setSilentMode] = useState(Boolean(profile.silentMode));
  const [revealBeamId, setRevealBeamId] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingStreamer, setTogglingStreamer] = useState(false);
  const [togglingSilent, setTogglingSilent] = useState(false);
  const [copied, setCopied] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [blockInput, setBlockInput] = useState('');
  const [blockLabel, setBlockLabel] = useState('');
  const [blockError, setBlockError] = useState<string | null>(null);
  const [blockingBusy, setBlockingBusy] = useState(false);
  const [notifPermission, setNotifPermission] =
    useState<NotificationPermissionState>('default');

  useEffect(() => {
    setDisplayName(profile.displayName);
    setAvatarId(profile.avatarId);
    setAnonymousMode(profile.anonymousMode);
    setStreamerMode(profile.streamerMode);
    setSilentMode(Boolean(profile.silentMode));
    setRevealBeamId(false);
  }, [profile]);

  useEffect(() => {
    void getNotificationPermissionStatus().then(setNotifPermission);
  }, []);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(profile.beamId);
    } catch {
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleStreamerSwitch = async () => {
    if (togglingStreamer) return;
    const next = !streamerMode;
    setStreamerMode(next);
    setTogglingStreamer(true);
    setErrorMessage(null);
    try {
      await onToggleStreamerMode(next);
    } catch (err) {
      setStreamerMode(!next);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to update Streamer Mode.'
      );
    } finally {
      setTogglingStreamer(false);
    }
  };

  const handleSilentSwitch = async () => {
    if (togglingSilent) return;
    const next = !silentMode;
    setSilentMode(next);
    setTogglingSilent(true);
    setErrorMessage(null);
    try {
      await onToggleSilentMode(next);
    } catch (err) {
      setSilentMode(!next);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to update Silent Mode.'
      );
    } finally {
      setTogglingSilent(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      setErrorMessage('Display name cannot be empty.');
      return;
    }
    setErrorMessage(null);
    setStatusMessage(null);
    setSaving(true);
    try {
      await onSaveSettings({
        displayName: trimmed,
        avatarId,
        anonymousMode,
        streamerMode,
        silentMode,
      });
      setStatusMessage('Profile saved.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save profile.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleBlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = sanitizeBeamIdDigits(blockInput);
    if (!isValidBeamId(digits)) {
      setBlockError('Enter a valid 8-digit BeamID.');
      return;
    }
    if (digits === profile.beamId) {
      setBlockError('You cannot block your own BeamID.');
      return;
    }
    if (blockedNumbers.some((b) => b.beamId === digits)) {
      setBlockError('This BeamID is already blocked.');
      return;
    }

    setBlockError(null);
    setBlockingBusy(true);
    try {
      await onBlockBeamId(digits, blockLabel.trim() || undefined);
      setBlockInput('');
      setBlockLabel('');
    } catch (err) {
      setBlockError(
        err instanceof Error ? err.message : 'Unable to block BeamID.'
      );
    } finally {
      setBlockingBusy(false);
    }
  };

  const [requestingNotif, setRequestingNotif] = useState(false);

  const handleRequestNotifications = async () => {
    if (requestingNotif) return;
    setRequestingNotif(true);
    try {
      const next = await requestNotificationPermission();
      setNotifPermission(next);
    } catch {
      void 0;
    } finally {
      setRequestingNotif(false);
    }
  };

  const shownEmail = streamerMode ? maskEmail(profile.email) : profile.email;
  const shownBeamId =
    streamerMode && !revealBeamId ? maskBeamId() : formatBeamId(profile.beamId);

  return (
    <div className="p-4 space-y-4">
      <div className="p-4 rounded-3xl bg-[#F4F8FD] dark:bg-[#162033] border border-[#DCE7F5] dark:border-[#263449] flex items-center gap-3.5 transition-colors">
        <AvatarBadge
          name={anonymousMode ? 'Anonymous' : displayName}
          avatarId={avatarId}
          photoUrl={profile.photoUrl}
          size="lg"
          className="shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-display text-base font-semibold text-[#1A1D21] dark:text-[#F1F5F9] truncate">
              {profile.displayName}
            </p>
            {streamerMode && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF7E0] dark:bg-[#3A2E11] border border-[#F9AB00]/40 text-[10px] font-semibold text-[#B06000] dark:text-[#FDD663]">
                <Radio className="w-2.5 h-2.5" aria-hidden="true" />
                <span>Streamer Mode</span>
              </span>
            )}
            {silentMode && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FCE8E6] dark:bg-[#491B1A] border border-[#EA4335]/30 text-[10px] font-semibold text-[#C5221F] dark:text-[#F28B82]">
                <BellOff className="w-2.5 h-2.5" aria-hidden="true" />
                <span>Silent</span>
              </span>
            )}
          </div>
          <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4] truncate">
            {shownEmail}
          </p>
          <div className="mt-2 flex items-center gap-1.5 flex-wrap">
            <span className="font-mono-tabular text-sm font-semibold text-[#1A73E8] dark:text-[#8AB4F8] tracking-wide">
              {shownBeamId}
            </span>
            {streamerMode && (
              <button
                type="button"
                onClick={() => setRevealBeamId((prev) => !prev)}
                aria-label={revealBeamId ? 'Hide your BeamID' : 'Reveal your BeamID'}
                className="min-h-[30px] min-w-[30px] rounded-full bg-white dark:bg-[#1E293B] border border-[#DCE7F5] dark:border-[#2E3E56] text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-white flex items-center justify-center cursor-pointer select-none"
              >
                {revealBeamId ? (
                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopy()}
              aria-label="Copy your 8-digit BeamID"
              className="min-h-[30px] px-2.5 rounded-full bg-white dark:bg-[#1E293B] border border-[#DCE7F5] dark:border-[#2E3E56] text-[#1967D2] dark:text-[#8AB4F8] text-xs font-medium flex items-center gap-1 cursor-pointer select-none"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="p-4 rounded-3xl bg-white dark:bg-[#141D2E] border border-[#E4ECF7] dark:border-[#263449] space-y-3 transition-colors">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Moon
              className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8] mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <label
                htmlFor="dark-theme-toggle"
                className="text-sm font-medium text-[#1A1D21] dark:text-[#F1F5F9] cursor-pointer"
              >
                Dark theme
              </label>
              <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4]">
                Switch interface between light and dark appearance
              </p>
            </div>
          </div>
          <button
            id="dark-theme-toggle"
            type="button"
            role="switch"
            aria-checked={theme === 'dark'}
            onClick={onToggleTheme}
            className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
              theme === 'dark' ? 'bg-[#1A73E8]' : 'bg-[#CFD8E3] dark:bg-[#334155]'
            }`}
          >
            <span
              className={`block w-6 h-6 rounded-full bg-white shadow-xs transition-transform ${
                theme === 'dark' ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="border-t border-[#EEF3FA] dark:border-[#1E293B] pt-3 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <BellOff
              className="w-4 h-4 text-[#C5221F] dark:text-[#F28B82] mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <label
                htmlFor="silent-mode-toggle"
                className="text-sm font-medium text-[#1A1D21] dark:text-[#F1F5F9] cursor-pointer"
              >
                Silent Mode
              </label>
              <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4]">
                Mute incoming call ringtone, chimes, and vibration
              </p>
            </div>
          </div>
          <button
            id="silent-mode-toggle"
            type="button"
            role="switch"
            disabled={togglingSilent}
            aria-checked={silentMode}
            onClick={() => void handleSilentSwitch()}
            className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
              silentMode ? 'bg-[#EA4335]' : 'bg-[#CFD8E3] dark:bg-[#334155]'
            }`}
          >
            <span
              className={`block w-6 h-6 rounded-full bg-white shadow-xs transition-transform ${
                silentMode ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="border-t border-[#EEF3FA] dark:border-[#1E293B] pt-3 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Radio
              className="w-4 h-4 text-[#B06000] dark:text-[#FDD663] mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <label
                htmlFor="streamer-mode-toggle"
                className="text-sm font-medium text-[#1A1D21] dark:text-[#F1F5F9] cursor-pointer"
              >
                Streamer Mode
              </label>
              <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4]">
                Mask BeamIDs, email, recent logs, and incoming caller info
              </p>
            </div>
          </div>
          <button
            id="streamer-mode-toggle"
            type="button"
            role="switch"
            disabled={togglingStreamer}
            aria-checked={streamerMode}
            onClick={() => void handleStreamerSwitch()}
            className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
              streamerMode ? 'bg-[#F9AB00]' : 'bg-[#CFD8E3] dark:bg-[#334155]'
            }`}
          >
            <span
              className={`block w-6 h-6 rounded-full bg-white shadow-xs transition-transform ${
                streamerMode ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="border-t border-[#EEF3FA] dark:border-[#1E293B] pt-3 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Bell
              className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8] mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#1A1D21] dark:text-[#F1F5F9]">
                Notification permissions
              </p>
              <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4]">
                {notifPermission === 'granted'
                  ? 'Full-screen incoming call alerts enabled'
                  : notifPermission === 'denied'
                    ? 'Blocked in system or browser settings'
                    : notifPermission === 'unsupported'
                      ? 'Notifications unavailable on this browser'
                      : 'Allow alerts for incoming calls'}
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={notifPermission === 'granted'}
            onClick={() => void handleRequestNotifications()}
            className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
              notifPermission === 'granted'
                ? 'bg-[#34A853]'
                : 'bg-[#CFD8E3] dark:bg-[#334155]'
            }`}
          >
            <span
              className={`block w-6 h-6 rounded-full bg-white shadow-xs transition-transform ${
                notifPermission === 'granted' ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <button
          type="button"
          onClick={() => void onTestIncomingPopup()}
          className="w-full min-h-[44px] px-4 rounded-full bg-[#E8F0FE] dark:bg-[#1B2D48] hover:bg-[#D2E3FC] dark:hover:bg-[#23395B] text-[#1967D2] dark:text-[#8AB4F8] text-sm font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer select-none"
        >
          <BellRing className="w-4 h-4" aria-hidden="true" />
          <span>Test Incoming Call Pop-up</span>
        </button>

        <button
          type="button"
          disabled={checkingOta}
          onClick={onCheckOtaUpdate}
          className="w-full min-h-[44px] px-4 rounded-full bg-[#F4F8FD] dark:bg-[#1A2538] hover:bg-[#E8F0FE] dark:hover:bg-[#23334C] border border-[#DCE7F5] dark:border-[#263449] text-[#1A1D21] dark:text-[#F1F5F9] text-sm font-medium flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer select-none"
        >
          <DownloadCloud className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8]" aria-hidden="true" />
          <span>{checkingOta ? 'Перевірка оновлень...' : 'Перевірити оновлення (OTA)'}</span>
        </button>
      </div>

      <div className="p-4 rounded-3xl bg-white dark:bg-[#141D2E] border border-[#E4ECF7] dark:border-[#263449] space-y-3 transition-colors">
        <div className="flex items-center gap-2">
          <Ban className="w-4 h-4 text-[#C5221F] dark:text-[#F28B82] shrink-0" aria-hidden="true" />
          <div>
            <h3 className="text-sm font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
              Blocked numbers
            </h3>
            <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4]">
              Blocked BeamIDs are automatically rejected without ringing
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleBlockSubmit(e)} className="space-y-2">
          <div className="flex items-center gap-2">
            <label htmlFor="block-beamid-input" className="sr-only">
              8-digit BeamID to block
            </label>
            <input
              id="block-beamid-input"
              type="text"
              inputMode="numeric"
              value={formatBeamId(blockInput)}
              onChange={(e) => setBlockInput(sanitizeBeamIdDigits(e.target.value))}
              placeholder="0000 0000"
              className="flex-1 min-w-0 h-10 px-3.5 rounded-full bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#2A3A52] font-mono-tabular text-sm text-[#1A1D21] dark:text-[#F1F5F9] focus:bg-white dark:focus:bg-[#182234] focus:border-[#1A73E8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={blockingBusy}
              className="min-h-[40px] px-4 rounded-full bg-[#FCE8E6] dark:bg-[#491B1A] hover:bg-[#FAD2CF] dark:hover:bg-[#5E2322] text-[#C5221F] dark:text-[#F28B82] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60 transition-colors cursor-pointer shrink-0"
            >
              <Ban className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{blockingBusy ? 'Blocking...' : 'Block'}</span>
            </button>
          </div>
          <label htmlFor="block-label-input" className="sr-only">
            Optional note for blocked BeamID
          </label>
          <input
            id="block-label-input"
            type="text"
            maxLength={60}
            value={blockLabel}
            onChange={(e) => setBlockLabel(e.target.value)}
            placeholder="Optional label (e.g. Spam)"
            className="w-full h-9 px-3.5 rounded-full bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#2A3A52] text-xs text-[#1A1D21] dark:text-[#F1F5F9] focus:bg-white dark:focus:bg-[#182234] focus:border-[#1A73E8] focus:outline-none"
          />
          {blockError && (
            <p role="alert" className="text-xs font-medium text-[#C5221F] dark:text-[#F28B82]">
              {blockError}
            </p>
          )}
        </form>

        {blockedNumbers.length === 0 ? (
          <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4] pt-1">
            No blocked BeamIDs.
          </p>
        ) : (
          <div className="divide-y divide-[#EEF3FA] dark:divide-[#1E293B] pt-1">
            {blockedNumbers.map((entry) => (
              <div
                key={entry.id}
                className="py-2 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="font-mono-tabular text-sm font-medium text-[#1A1D21] dark:text-[#F1F5F9]">
                    {streamerMode ? maskBeamId() : formatBeamId(entry.beamId)}
                  </p>
                  {entry.label && (
                    <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4] truncate">
                      {entry.label}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void onUnblockBeamId(entry.beamId)}
                  aria-label={`Unblock ${formatBeamId(entry.beamId)}`}
                  className="min-h-[34px] px-3 rounded-full bg-[#E8F0FE] dark:bg-[#1B2D48] hover:bg-[#D2E3FC] dark:hover:bg-[#23395B] text-[#1967D2] dark:text-[#8AB4F8] text-xs font-medium flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Unblock</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <form
        onSubmit={(e) => void handleSaveProfile(e)}
        className="p-4 rounded-3xl bg-white dark:bg-[#141D2E] border border-[#E4ECF7] dark:border-[#263449] space-y-4 transition-colors"
      >
        <div>
          <label
            htmlFor="profile-display-name"
            className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA5B4] mb-1.5"
          >
            Display name
          </label>
          <input
            id="profile-display-name"
            type="text"
            maxLength={60}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your name"
            className="w-full h-11 px-4 rounded-full bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#DCE7F5] dark:border-[#2A3A52] text-sm text-[#1A1D21] dark:text-[#F1F5F9] focus:bg-white dark:focus:bg-[#182234] focus:border-[#1A73E8] focus:outline-none"
          />
        </div>

        <div>
          <span className="block text-xs font-medium text-[#5F6368] dark:text-[#9AA5B4] mb-2">
            Avatar tint
          </span>
          <div
            className="flex items-center gap-2.5"
            role="radiogroup"
            aria-label="Profile avatar color"
          >
            {AVATAR_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={avatarId === preset.id}
                aria-label={preset.label}
                onClick={() => setAvatarId(preset.id)}
                className={`w-9 h-9 rounded-full ${preset.bgClass} border-2 transition-transform cursor-pointer ${
                  avatarId === preset.id
                    ? 'border-[#1A73E8] dark:border-[#8AB4F8] scale-110'
                    : 'border-transparent'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <div className="flex items-start gap-2.5 min-w-0">
            <Shield
              className="w-4 h-4 text-[#1A73E8] dark:text-[#8AB4F8] mt-0.5 shrink-0"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <label
                htmlFor="anonymous-mode-toggle"
                className="text-sm font-medium text-[#1A1D21] dark:text-[#F1F5F9] cursor-pointer"
              >
                Anonymous mode
              </label>
              <p className="text-xs text-[#5F6368] dark:text-[#9AA5B4]">
                Hide your display name on outgoing calls
              </p>
            </div>
          </div>
          <button
            id="anonymous-mode-toggle"
            type="button"
            role="switch"
            aria-checked={anonymousMode}
            onClick={() => setAnonymousMode((prev) => !prev)}
            className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer ${
              anonymousMode ? 'bg-[#1A73E8]' : 'bg-[#CFD8E3] dark:bg-[#334155]'
            }`}
          >
            <span
              className={`block w-6 h-6 rounded-full bg-white shadow-xs transition-transform ${
                anonymousMode ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {errorMessage && (
          <p role="alert" className="text-xs font-medium text-[#C5221F] dark:text-[#F28B82]">
            {errorMessage}
          </p>
        )}
        {statusMessage && (
          <p role="status" className="text-xs font-medium text-[#137333] dark:text-[#81C995]">
            {statusMessage}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="w-full min-h-[44px] px-6 rounded-full bg-[#1A73E8] text-white text-sm font-medium hover:bg-[#1765CC] disabled:opacity-60 transition-colors cursor-pointer select-none"
        >
          {saving ? 'Saving...' : 'Save profile'}
        </button>
      </form>

      <button
        type="button"
        disabled={authBusy}
        onClick={() => void onSignOut()}
        className="w-full min-h-[48px] px-5 rounded-full bg-[#FCE8E6] dark:bg-[#491B1A] hover:bg-[#FAD2CF] dark:hover:bg-[#5E2322] text-[#C5221F] dark:text-[#F28B82] text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer select-none"
      >
        <LogOut className="w-4 h-4" aria-hidden="true" />
        <span>{authBusy ? 'Signing out...' : 'Sign out'}</span>
      </button>

      <p className="text-center text-[11px] text-[#80868B] dark:text-[#6B7788] pb-1">
        BeamCall v1.2
      </p>
    </div>
  );
};
