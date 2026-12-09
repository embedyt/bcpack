import React from 'react';
import { getAvatarPreset, getInitials } from '../utils/avatars';

interface AvatarBadgeProps {
  name: string;
  avatarId?: string;
  photoUrl?: string;
  avatarDataUrl?: string;
  blurred?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarBadgeProps['size']>, string> = {
  sm: 'w-9 h-9 text-xs',
  md: 'w-12 h-12 text-sm',
  lg: 'w-16 h-16 text-lg',
  xl: 'w-24 h-24 text-2xl',
};

export const AvatarBadge: React.FC<AvatarBadgeProps> = ({
  name,
  avatarId,
  photoUrl,
  avatarDataUrl,
  blurred = false,
  size = 'md',
  className = '',
}) => {
  const preset = getAvatarPreset(avatarId);
  const initials = getInitials(name);
  const imageSrc = avatarDataUrl || photoUrl;

  if (imageSrc) {
    return (
      <div
        className={`relative rounded-full overflow-hidden select-none ring-2 ${preset.ringClass} ${SIZE_CLASSES[size]} ${className}`}
      >
        <img
          src={imageSrc}
          alt=""
          referrerPolicy="no-referrer"
          className={`w-full h-full object-cover transition-all duration-200 ${
            blurred ? 'blur-md scale-110' : ''
          }`}
        />
      </div>
    );
  }

  return (
    <div
      className={`rounded-full overflow-hidden flex items-center justify-center font-display font-semibold select-none ring-2 ${preset.bgClass} ${preset.ringClass} ${preset.textClass} ${SIZE_CLASSES[size]} ${className}`}
      aria-hidden="true"
    >
      <span className={blurred ? 'blur-sm select-none' : ''}>{initials}</span>
    </div>
  );
};
