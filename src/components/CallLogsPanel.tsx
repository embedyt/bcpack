import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Phone,
  PhoneMissed,
  ShieldCheck,
  UserPlus,
  Video,
} from 'lucide-react';
import { CallHistoryItem, CallType, Contact } from '../types/beamcall';
import {
  formatBeamId,
  formatCallDuration,
  formatCallTimestamp,
  isRawBeamIdLabel,
  maskBeamId,
} from '../utils/beamId';
import { AvatarBadge } from './AvatarBadge';
import { PeerProfileModal } from './PeerProfileModal';

interface CallLogsPanelProps {
  history: CallHistoryItem[];
  contacts: Contact[];
  blockedBeamIds: Set<string>;
  ownBeamId: string;
  streamerMode: boolean;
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

export const CallLogsPanel: React.FC<CallLogsPanelProps> = ({
  history,
  contacts,
  blockedBeamIds,
  ownBeamId,
  streamerMode,
  onCallPeer,
  onSaveAsContact,
  onBlockBeamId,
  onUnblockBeamId,
}) => {
  const [savingCallId, setSavingCallId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [selectedProfileItem, setSelectedProfileItem] =
    useState<CallHistoryItem | null>(null);

  const contactByBeamId = new Map(contacts.map((c) => [c.beamId, c]));

  const handleSaveSubmit = async (item: CallHistoryItem) => {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    await onSaveAsContact({
      name: trimmed,
      beamId: item.peerBeamId,
      avatarId: item.peerAvatarId,
    });
    setSavingCallId(null);
    setDraftName('');
  };

  return (
    <div className="p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-[#1A1D21] dark:text-[#F1F5F9]">
          Recent calls
        </h2>
        <span className="text-xs text-[#5F6368] dark:text-[#9AA5B4]">
          Cached offline
        </span>
      </div>

      {history.length === 0 ? (
        <div className="py-12 text-center px-4">
          <p className="text-sm font-medium text-[#3C4043] dark:text-[#CBD5E1]">
            No recent calls
          </p>
          <p className="mt-1 text-xs text-[#5F6368] dark:text-[#9AA5B4]">
            Your audio and video call history will appear here.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#EEF3FA] dark:divide-[#1E293B]">
          {history.map((item) => {
            const matchedContact = contactByBeamId.get(item.peerBeamId);
            const unsavedRawOrStranger = !matchedContact;
            const displayName = matchedContact
              ? matchedContact.name
              : streamerMode
                ? 'Hidden Caller'
                : isRawBeamIdLabel(item.peerName, item.peerBeamId)
                  ? formatBeamId(item.peerBeamId)
                  : item.peerName;
            const isMissedOrDeclined =
              item.status === 'missed' || item.status === 'declined';
            const isSavingThis = savingCallId === item.id;
            const isBlocked = blockedBeamIds.has(item.peerBeamId);
            const isSelf = item.peerBeamId === ownBeamId;

            return (
              <div key={item.id} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => setSelectedProfileItem(item)}
                      aria-label={`View profile for ${displayName}`}
                      className="rounded-full shrink-0 transition-transform hover:scale-105 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A73E8] cursor-pointer"
                    >
                      <AvatarBadge
                        name={displayName}
                        avatarId={matchedContact?.avatarId ?? item.peerAvatarId}
                        avatarDataUrl={matchedContact?.avatarDataUrl}
                        blurred={streamerMode && unsavedRawOrStranger}
                        size="md"
                      />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p
                          className={`text-sm font-semibold truncate ${
                            isMissedOrDeclined
                              ? 'text-[#C5221F] dark:text-[#F28B82]'
                              : 'text-[#1A1D21] dark:text-[#F1F5F9]'
                          }`}
                        >
                          {displayName}
                        </p>
                        {isBlocked && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#FCE8E6] dark:bg-[#491B1A] text-[10px] font-semibold text-[#C5221F] dark:text-[#F28B82] shrink-0">
                            Blocked
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#5F6368] dark:text-[#9AA5B4]">
                        <span className="inline-flex items-center gap-1">
                          {isMissedOrDeclined ? (
                            <PhoneMissed
                              className="w-3.5 h-3.5 text-[#EA4335] dark:text-[#F28B82]"
                              aria-hidden="true"
                            />
                          ) : item.direction === 'incoming' ? (
                            <ArrowDownLeft
                              className="w-3.5 h-3.5 text-[#34A853] dark:text-[#81C995]"
                              aria-hidden="true"
                            />
                          ) : (
                            <ArrowUpRight
                              className="w-3.5 h-3.5 text-[#1A73E8] dark:text-[#8AB4F8]"
                              aria-hidden="true"
                            />
                          )}
                          <span className="capitalize">{item.status}</span>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{item.callType === 'video' ? 'Video' : 'Voice'}</span>
                        {streamerMode && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              {maskBeamId()}
                            </span>
                          </>
                        )}
                        {item.durationSec > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              {formatCallDuration(item.durationSec)}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{formatCallTimestamp(item.startedAt)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {!matchedContact && (
                      <button
                        type="button"
                        onClick={() => {
                          setSavingCallId(isSavingThis ? null : item.id);
                          setDraftName(
                            !streamerMode &&
                              item.peerName !== item.peerBeamId &&
                              item.peerName !== formatBeamId(item.peerBeamId) &&
                              item.peerName !== 'Anonymous'
                              ? item.peerName
                              : ''
                          );
                        }}
                        aria-label={
                          streamerMode
                            ? 'Save caller as contact'
                            : `Save ${formatBeamId(item.peerBeamId)} as contact`
                        }
                        className="min-h-[38px] min-w-[38px] rounded-full bg-[#F4F8FD] dark:bg-[#172234] hover:bg-[#E8F0FE] dark:hover:bg-[#213049] text-[#1967D2] dark:text-[#8AB4F8] flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <UserPlus className="w-4 h-4" aria-hidden="true" />
                      </button>
                    )}

                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() =>
                          void (isBlocked
                            ? onUnblockBeamId(item.peerBeamId)
                            : onBlockBeamId(
                                item.peerBeamId,
                                !isRawBeamIdLabel(item.peerName, item.peerBeamId) &&
                                  item.peerName !== 'Anonymous'
                                  ? item.peerName
                                  : undefined
                              ))
                        }
                        aria-label={
                          isBlocked
                            ? `Unblock ${displayName}`
                            : `Block ${displayName}`
                        }
                        title={isBlocked ? 'Unblock number' : 'Block number'}
                        className={`min-h-[38px] min-w-[38px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          isBlocked
                            ? 'bg-[#FCE8E6] text-[#C5221F] hover:bg-[#FAD2CF] dark:bg-[#491B1A] dark:text-[#F28B82] dark:hover:bg-[#5E2322]'
                            : 'bg-[#F4F8FD] dark:bg-[#172234] text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#C5221F] dark:hover:text-[#F28B82] hover:bg-[#FCE8E6] dark:hover:bg-[#491B1A]'
                        }`}
                      >
                        {isBlocked ? (
                          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Ban className="w-4 h-4" aria-hidden="true" />
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => onCallPeer(item.peerBeamId, 'audio')}
                      aria-label={`Voice call ${displayName}`}
                      className="min-h-[40px] min-w-[40px] rounded-full bg-[#E6F4EA] dark:bg-[#143823] text-[#137333] dark:text-[#81C995] hover:bg-[#34A853] hover:text-white disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Phone className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={isBlocked}
                      onClick={() => onCallPeer(item.peerBeamId, 'video')}
                      aria-label={`Video call ${displayName}`}
                      className="min-h-[40px] min-w-[40px] rounded-full bg-[#E8F0FE] dark:bg-[#182E50] text-[#1967D2] dark:text-[#8AB4F8] hover:bg-[#1A73E8] hover:text-white disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Video className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {isSavingThis && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <label htmlFor={`save-contact-${item.id}`} className="sr-only">
                      Contact name
                    </label>
                    <input
                      id={`save-contact-${item.id}`}
                      type="text"
                      maxLength={60}
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSaveSubmit(item);
                      }}
                      placeholder={
                        streamerMode
                          ? 'Contact name'
                          : `Name for ${formatBeamId(item.peerBeamId)}`
                      }
                      autoFocus
                      className="flex-1 min-w-0 h-10 px-3.5 rounded-full bg-[#F4F8FD] dark:bg-[#162033] border border-[#1A73E8] text-sm text-[#1A1D21] dark:text-[#F1F5F9] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveSubmit(item)}
                      className="min-h-[40px] px-4 rounded-full bg-[#1A73E8] text-white text-xs font-medium hover:bg-[#1765CC] cursor-pointer"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setSavingCallId(null)}
                      className="min-h-[40px] px-3 rounded-full bg-[#F1F3F4] dark:bg-[#1E293B] text-[#5F6368] dark:text-[#CBD5E1] text-xs font-medium cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <PeerProfileModal
        item={selectedProfileItem}
        history={history}
        matchedContact={
          selectedProfileItem
            ? contactByBeamId.get(selectedProfileItem.peerBeamId)
            : undefined
        }
        isBlocked={
          selectedProfileItem
            ? blockedBeamIds.has(selectedProfileItem.peerBeamId)
            : false
        }
        isSelf={
          selectedProfileItem
            ? selectedProfileItem.peerBeamId === ownBeamId
            : false
        }
        streamerMode={streamerMode}
        onClose={() => setSelectedProfileItem(null)}
        onCallPeer={onCallPeer}
        onSaveAsContact={onSaveAsContact}
        onBlockBeamId={onBlockBeamId}
        onUnblockBeamId={onUnblockBeamId}
      />
    </div>
  );
};
