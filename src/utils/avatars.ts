export interface AvatarPreset {
  id: string;
  label: string;
  bgClass: string;
  ringClass: string;
  textClass: string;
  accentHex: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  {
    id: 'sky',
    label: 'Sky Blue',
    bgClass: 'bg-[#E8F0FE]',
    ringClass: 'ring-[#1A73E8]/25',
    textClass: 'text-[#1967D2]',
    accentHex: '#1A73E8',
  },
  {
    id: 'mint',
    label: 'Sage Mint',
    bgClass: 'bg-[#E6F4EA]',
    ringClass: 'ring-[#34A853]/25',
    textClass: 'text-[#137333]',
    accentHex: '#34A853',
  },
  {
    id: 'apricot',
    label: 'Soft Coral',
    bgClass: 'bg-[#FCE8E6]',
    ringClass: 'ring-[#EA4335]/20',
    textClass: 'text-[#C5221F]',
    accentHex: '#EA4335',
  },
  {
    id: 'amber',
    label: 'Warm Sun',
    bgClass: 'bg-[#FEF7E0]',
    ringClass: 'ring-[#FBBC04]/30',
    textClass: 'text-[#B06000]',
    accentHex: '#F9AB00',
  },
  {
    id: 'indigo',
    label: 'Cloud Indigo',
    bgClass: 'bg-[#EDE7F6]',
    ringClass: 'ring-[#673AB7]/20',
    textClass: 'text-[#512DA8]',
    accentHex: '#673AB7',
  },
  {
    id: 'teal',
    label: 'Ocean Mist',
    bgClass: 'bg-[#E0F2F1]',
    ringClass: 'ring-[#00897B]/25',
    textClass: 'text-[#00695C]',
    accentHex: '#00897B',
  },
];

export function getAvatarPreset(avatarId?: string): AvatarPreset {
  return (
    AVATAR_PRESETS.find((preset) => preset.id === avatarId) ?? AVATAR_PRESETS[0]
  );
}

export function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}
