import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Ban,
  Check,
  Copy,
  Eye,
  EyeOff,
  Phone,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import {
  BeamDirectoryEntry,
  CallHistoryItem,
  CallType,
  Contact,
} from '../types/beamcall';
import { lookupBeamDirectory } from '../services/beamDataService';
import {
  formatBeamId,
  formatCallDuration,
  formatCallTimestamp,
  isRawBeamIdLabel,
  maskBeamId,
} from '../utils/beamId';
import { AvatarBadge } from './AvatarBadge';

interface PeerProfileModalProps {
  item: CallHistoryItem | null;
  history: CallHistoryItem[];
  matchedContact?: Contact;
  isBlocked: boolean;
  isSelf: boolean;
  streamerMode: boolean;
  onClose: () => void;
  onCallPeer: (beamId: string, callType: CallType) => void;
  onSaveAsContact: (input: {
    name: string;
    beamId: string;
    avatarId: string;
    avatarDataUrl?: string;
  }) => Promise<void>;
  onBlockBeamId: (beamId: string, label?: string) => Promise<void>;
  onUnblockBeamId: (beamId: string) => Promise<void>;
}

export const PeerProfileModal: React.FC<PeerProfileModalProps> = ({
  item,
  history,
  matchedContact,
  isBlocked,
  isSelf,
  streamerMode,
  onClose,
  onCallPeer,
  onSaveAsContact,
  onBlockBeamId,
  onUnblockBeamId,
}) => {
  const [directoryEntry, setDirectoryEntry] =
    useState<BeamDirectoryEntry | null>(null);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directoryChecked, setDirectoryChecked] = useState(false);
  const [revealBeamId, setRevealBeamId] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [contactName, setContactName] = useState('');
  const [savingContact, setSavingContact] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!item) return;
    let active = true;
    setDirectoryEntry(null);
    setDirectoryChecked(false);
    setLoadingDirectory(true);
    setRevealBeamId(false);
    setCopied(false);
    setShowSaveForm(false);
    setActionError(null);
    setContactName(
      !streamerMode &&
        !isRawBeamIdLabel(item.peerName, item.peerBeamId) &&
        item.peerName !== 'Anonymous'
        ? item.peerName
        : ''
    );

    void lookupBeamDirectory(item.peerBeamId)
      .then((entry) => {
        if (!active) return;
        setDirectoryEntry(entry);
        if (
          entry &&
          !entry.anonymousMode &&
          !matchedContact &&
          !streamerMode &&
          entry.displayName
        ) {
          setContactName((prev) => prev || entry.displayName);
        }
      })
      .catch(() => {
        if (active) setDirectoryEntry(null);
      })
      .finally(() => {
        if (active) {
          setLoadingDirectory(false);
          setDirectoryChecked(true);
        }
      });

    return () => {
      active = false;
    };
  }, [item, matchedContact, streamerMode]);

  useEffect(() => {
    if (!item) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [item, onClose]);

  const peerStats = useMemo(() => {
    if (!item) return { total: 0, completed: 0, totalDurationSec: 0 };
    const peerCalls = history.filter((h) => h.peerBeamId === item.peerBeamId);
    return {
      total: peerCalls.length,
      completed: peerCalls.filter((h) => h.status === 'completed').length,
      totalDurationSec: peerCalls.reduce((sum, h) => sum + (h.durationSec || 0), 0),
    };
  }, [history, item]);

  const unsavedStranger = !matchedContact;
  const resolvedAvatarId = item
    ? matchedContact?.avatarId ?? directoryEntry?.avatarId ?? item.peerAvatarId
    : 'sky';

  const displayName = !item
    ? ''
    : matchedContact
      ? matchedContact.name
      : streamerMode
        ? 'Hidden Caller'
        : directoryEntry
          ? directoryEntry.anonymousMode
            ? 'Anonymous'
            : directoryEntry.displayName
          : isRawBeamIdLabel(item.peerName, item.peerBeamId)
            ? formatBeamId(item.peerBeamId)
            : item.peerName;

  const shownBeamId = !item
    ? ''
    : streamerMode && !revealBeamId
      ? maskBeamId()
      : formatBeamId(item.peerBeamId);

  const handleCopy = async () => {
    if (!item) return;
    try {
      await navigator.clipboard.writeText(item.peerBeamId);
    } catch {
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleSaveContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item) return;
    const trimmed = contactName.trim();
    if (!trimmed) {
      setActionError('Please enter a contact name.');
      return;
    }
    setActionError(null);
    setSavingContact(true);
    try {
      await onSaveAsContact({
        name: trimmed,
        beamId: item.peerBeamId,
        avatarId: resolvedAvatarId,
      });
      setShowSaveForm(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to save contact.'
      );
    } finally {
      setSavingContact(false);
    }
  };

  const handleToggleBlock = async () => {
    if (!item || blockBusy) return;
    setActionError(null);
    setBlockBusy(true);
    try {
      if (isBlocked) {
        await onUnblockBeamId(item.peerBeamId);
      } else {
        await onBlockBeamId(
          item.peerBeamId,
          displayName !== 'Hidden Caller' &&
            displayName !== 'Anonymous' &&
            !isRawBeamIdLabel(displayName, item.peerBeamId)
            ? displayName
            : undefined
        );
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to update block status.'
      );
    } finally {
      setBlockBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {item && (
        <motion.div
          key={`peer-profile-${item.id}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="peer-profile-modal-title"
          onClick={onClose}
        >
      <motion.div
        initial={{ scale: 0.95, y: 10, opacity: 0 }}
        animate={{ scale: 1, y: 0, opacity: 1 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[380px] bg-white dark:bg-[#141D2E] rounded-3xl border border-[#DCE7F5] dark:border-[#263449] shadow-2xl p-5 space-y-4 transition-colors"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-[#5F6368] dark:text-[#9AA5B4]">
            Caller profile
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close caller profile"
            className="min-h-[38px] min-w-[38px] rounded-full hover:bg-[#F4F8FD] dark:hover:bg-[#1E293B] text-[#5F6368] dark:text-[#9AA5B4] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-col items-center text-center">
          <AvatarBadge
            name={displayName}
            avatarId={resolvedAvatarId}
            avatarDataUrl={matchedContact?.avatarDataUrl}
            blurred={streamerMode && unsavedStranger}
            size="xl"
            className="shadow-md"
          />

          <h2
            id="peer-profile-modal-title"
            className="mt-3 font-display text-xl font-semibold text-[#1A1D21] dark:text-[#F1F5F9] truncate max-w-full"
          >
            {displayName}
          </h2>

          {matchedContact &&
            !streamerMode &&
            directoryEntry &&
            !directoryEntry.anonymousMode &&
            directoryEntry.displayName !== matchedContact.name && (
              <p className="mt-0.5 text-xs text-[#5F6368] dark:text-[#9AA5B4]">
                Profile name: {directoryEntry.displayName}
              </p>
            )}

          <div className="mt-2 flex items-center justify-center gap-1.5 flex-wrap">
            <span className="font-mono-tabular text-sm font-semibold text-[#1A73E8] dark:text-[#8AB4F8] bg-[#F4F8FD] dark:bg-[#1B2638] border border-[#DCE7F5] dark:border-[#2A3A52] px-3 py-1 rounded-full">
              {shownBeamId}
            </span>
            {streamerMode && (
              <button
                type="button"
                onClick={() => setRevealBeamId((prev) => !prev)}
                aria-label={revealBeamId ? 'Hide BeamID' : 'Reveal BeamID'}
                className="min-h-[30px] min-w-[30px] rounded-full bg-[#F4F8FD] dark:bg-[#1B2638] border border-[#DCE7F5] dark:border-[#2A3A52] text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-white flex items-center justify-center cursor-pointer"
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
              aria-label="Copy BeamID"
              className="min-h-[30px] px-2.5 rounded-full bg-[#F4F8FD] dark:bg-[#1B2638] border border-[#DCE7F5] dark:border-[#2A3A52] text-[#1967D2] dark:text-[#8AB4F8] text-xs font-medium flex items-center gap-1 cursor-pointer"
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

          <div className="mt-2.5 flex items-center justify-center gap-1.5 flex-wrap">
            {isSelf && (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#E8F0FE] dark:bg-[#182E50] text-[11px] font-semibold text-[#1967D2] dark:text-[#8AB4F8]">
                Your BeamID
              </span>
            )}
            {matchedContact && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#E8F0FE] dark:bg-[#182E50] text-[11px] font-semibold text-[#1967D2] dark:text-[#8AB4F8]">
                <UserCheck className="w-3 h-3" aria-hidden="true" />
                <span>Saved contact</span>
              </span>
            )}
            {isBlocked && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#FCE8E6] dark:bg-[#491B1A] text-[11px] font-semibold text-[#C5221F] dark:text-[#F28B82]">
                <Ban className="w-3 h-3" aria-hidden="true" />
                <span>Blocked</span>
              </span>
            )}
            {loadingDirectory ? (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#F4F8FD] dark:bg-[#1B2638] text-[11px] font-medium text-[#5F6368] dark:text-[#9AA5B4]">
                Checking status...
              </span>
            ) : directoryChecked && directoryEntry ? (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#E6F4EA] dark:bg-[#143823] text-[11px] font-semibold text-[#137333] dark:text-[#81C995]">
                {directoryEntry.anonymousMode
                  ? 'Active · Anonymous'
                  : 'Active on BeamCall'}
              </span>
            ) : directoryChecked ? (
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#F1F3F4] dark:bg-[#1E293B] text-[11px] font-medium text-[#5F6368] dark:text-[#9AA5B4]">
                ID not in directory
              </span>
            ) : null}
          </div>
        </div>

        <div className="p-3 rounded-2xl bg-[#F4F8FD] dark:bg-[#162033] border border-[#DCE7F5] dark:border-[#263449] grid grid-cols-3 gap-2 text-center">
          <div>
            <p className="text-[11px] text-[#5F6368] dark:text-[#9AA5B4]">Calls</p>
            <p className="font-mono-tabular text-sm font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
              {peerStats.total}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#5F6368] dark:text-[#9AA5B4]">Last call</p>
            <p className="text-xs font-semibold text-[#1A1D21] dark:text-[#F1F5F9] truncate">
              {formatCallTimestamp(item.startedAt)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#5F6368] dark:text-[#9AA5B4]">Talk time</p>
            <p className="font-mono-tabular text-sm font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
              {peerStats.totalDurationSec > 0
                ? formatCallDuration(peerStats.totalDurationSec)
                : '0:00'}
            </p>
          </div>
        </div>

        {showSaveForm && !matchedContact && (
          <form onSubmit={(e) => void handleSaveContactSubmit(e)} className="space-y-2">
            <label htmlFor="peer-profile-save-name" className="sr-only">
              Contact name
            </label>
            <div className="flex items-center gap-2">
              <input
                id="peer-profile-save-name"
                type="text"
                maxLength={60}
                autoFocus
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Contact name"
                className="flex-1 min-w-0 h-10 px-3.5 rounded-full bg-[#F4F8FD] dark:bg-[#0E1523] border border-[#1A73E8] text-sm text-[#1A1D21] dark:text-[#F1F5F9] focus:outline-none"
              />
              <button
                type="submit"
                disabled={savingContact}
                className="min-h-[40px] px-4 rounded-full bg-[#1A73E8] text-white text-xs font-medium hover:bg-[#1765CC] disabled:opacity-60 cursor-pointer"
              >
                {savingContact ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        )}

        {actionError && (
          <p role="alert" className="text-xs font-medium text-[#C5221F] dark:text-[#F28B82] text-center">
            {actionError}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={isBlocked || isSelf}
            onClick={() => {
              onClose();
              onCallPeer(item.peerBeamId, 'audio');
            }}
            className="min-h-[44px] px-4 rounded-full bg-[#E6F4EA] dark:bg-[#143823] text-[#137333] dark:text-[#81C995] hover:bg-[#34A853] hover:text-white disabled:opacity-40 disabled:pointer-events-none text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Phone className="w-4 h-4" aria-hidden="true" />
            <span>Voice</span>
          </button>
          <button
            type="button"
            disabled={isBlocked || isSelf}
            onClick={() => {
              onClose();
              onCallPeer(item.peerBeamId, 'video');
            }}
            className="min-h-[44px] px-4 rounded-full bg-[#1A73E8] text-white hover:bg-[#1765CC] disabled:opacity-40 disabled:pointer-events-none text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Video className="w-4 h-4" aria-hidden="true" />
            <span>Video</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {!matchedContact && (
            <button
              type="button"
              onClick={() => setShowSaveForm((prev) => !prev)}
              className="flex-1 min-h-[42px] px-3 rounded-full bg-[#F4F8FD] dark:bg-[#1B2638] border border-[#DCE7F5] dark:border-[#2A3A52] hover:bg-[#E8F0FE] dark:hover:bg-[#23324A] text-[#1967D2] dark:text-[#8AB4F8] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{showSaveForm ? 'Cancel' : 'Add contact'}</span>
            </button>
          )}
          {!isSelf && (
            <button
              type="button"
              disabled={blockBusy}
              onClick={() => void handleToggleBlock()}
              className={`flex-1 min-h-[42px] px-3 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 ${
                isBlocked
                  ? 'bg-[#E8F0FE] dark:bg-[#1B2D48] hover:bg-[#D2E3FC] dark:hover:bg-[#23395B] text-[#1967D2] dark:text-[#8AB4F8]'
                  : 'bg-[#FCE8E6] dark:bg-[#491B1A] hover:bg-[#FAD2CF] dark:hover:bg-[#5E2322] text-[#C5221F] dark:text-[#F28B82]'
              }`}
            >
              {isBlocked ? (
                <>
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Unblock</span>
                </>
              ) : (
                <>
                  <Ban className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Block number</span>
                </>
              )}
            </button>
          )}
        </div>
      </motion.div>
    </motion.div>
      )}
    </AnimatePresence>
  );
};
