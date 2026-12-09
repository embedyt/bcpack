import React from 'react';
import { Clock, Grid, User, Users } from 'lucide-react';
import { ActiveTab } from '../types/beamcall';

interface MobileBottomNavProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
}

const TABS: Array<{
  id: ActiveTab;
  label: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  { id: 'keypad', label: 'Keypad', Icon: Grid },
  { id: 'contacts', label: 'Contacts', Icon: Users },
  { id: 'recents', label: 'Recents', Icon: Clock },
  { id: 'profile', label: 'Profile', Icon: User },
];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  onSelectTab,
}) => {
  return (
    <nav
      aria-label="Primary navigation"
      className="shrink-0 bg-white/95 dark:bg-[#111927]/95 backdrop-blur-md border-t border-[#E2EBF6] dark:border-[#1E293B] grid grid-cols-4 items-center px-2 pt-1.5 safe-bottom transition-colors"
    >
      {TABS.map(({ id, label, Icon }) => {
        const selected = activeTab === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onSelectTab(id)}
            aria-current={selected ? 'page' : undefined}
            className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 rounded-2xl transition-all duration-150 active:scale-95 cursor-pointer select-none ${
              selected
                ? 'text-[#1A73E8] dark:text-[#8AB4F8] bg-[#E8F0FE]/60 dark:bg-[#1B2D48]'
                : 'text-[#5F6368] dark:text-[#9AA5B4] hover:text-[#1A1D21] dark:hover:text-[#F1F5F9]'
            }`}
          >
            <Icon className="w-5 h-5" aria-hidden={true} />
            <span className="text-[11px] font-medium">{label}</span>
          </button>
        );
      })}
    </nav>
  );
};
