import React from 'react';
import { Video } from 'lucide-react';
import { Contact } from '../types/beamcall';
import { formatBeamId } from '../utils/beamId';
import { AvatarBadge } from './AvatarBadge';

interface QuickDialStripProps {
  contacts: Contact[];
  streamerMode: boolean;
  onQuickCall: (beamId: string) => void;
}

export const QuickDialStrip: React.FC<QuickDialStripProps> = ({
  contacts,
  streamerMode,
  onQuickCall,
}) => {
  if (contacts.length === 0) return null;

  return (
    <div className="px-4 pt-3 pb-2 border-b border-[#E8EFF8] dark:border-[#1E293B] transition-colors">
      <div className="flex items-start gap-2.5 overflow-x-auto no-scrollbar pb-1">
        {contacts.map((contact) => (
          <button
            key={contact.id}
            type="button"
            onClick={() => onQuickCall(contact.beamId)}
            aria-label={
              streamerMode
                ? `Video call ${contact.name}`
                : `Video call ${contact.name} (${formatBeamId(contact.beamId)})`
            }
            className="group flex flex-col items-center gap-1 min-w-[60px] shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1A73E8] rounded-2xl p-1 cursor-pointer select-none"
          >
            <div className="relative">
              <AvatarBadge
                name={contact.name}
                avatarId={contact.avatarId}
                avatarDataUrl={contact.avatarDataUrl}
                size="md"
                className="transition-transform duration-150 group-hover:scale-105 group-active:scale-95"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#1A73E8] text-white flex items-center justify-center shadow-xs ring-2 ring-white dark:ring-[#111927]"
              >
                <Video className="w-2.5 h-2.5" />
              </span>
            </div>
            <span className="text-[11px] font-medium text-[#1A1D21] dark:text-[#E2E8F0] max-w-[62px] truncate">
              {contact.name.split(' ')[0]}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
