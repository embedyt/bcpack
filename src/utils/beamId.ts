import {
  BEAM_ID_REGEX,
  MAX_DISPLAY_NAME_LENGTH,
} from '../types/beamcall';

export function generateBeamId(randomFn: () => number = Math.random): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    const num = Math.floor(10000000 + randomFn() * 90000000);
    const str = String(num);
    if (str !== '00000000' && BEAM_ID_REGEX.test(str)) {
      return str;
    }
  }
  return '56894696';
}

export function sanitizeBeamIdDigits(raw: string): string {
  return raw.replace(/\D/g, '').slice(0, 8);
}

export function formatBeamId(raw: string): string {
  const digits = sanitizeBeamIdDigits(raw);
  if (digits.length <= 4) {
    return digits;
  }
  return `${digits.slice(0, 4)} ${digits.slice(4)}`;
}

export function maskBeamId(): string {
  return '•••• ••••';
}

export function maskDialDisplay(raw: string): string {
  if (!raw) return '';
  if (raw.startsWith('*') || raw.includes('#')) {
    return '•'.repeat(raw.length);
  }
  const dots = '•'.repeat(Math.min(8, raw.length));
  if (dots.length <= 4) return dots;
  return `${dots.slice(0, 4)} ${dots.slice(4)}`;
}

export function maskEmail(email: string): string {
  if (!email) return '••••••@••••';
  return '••••••@••••';
}

export function isRawBeamIdLabel(name: string, beamId: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  if (trimmed === beamId || trimmed === formatBeamId(beamId)) return true;
  return /^[0-9\s-]+$/.test(trimmed);
}

export function isValidBeamId(id: string): boolean {
  return BEAM_ID_REGEX.test(id);
}

export function sanitizeDisplayName(name: string): string {
  return name.trim().slice(0, MAX_DISPLAY_NAME_LENGTH);
}

export function formatCallDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatCallTimestamp(
  timestampMs: number,
  nowMs: number = Date.now()
): string {
  const diffMs = Math.max(0, nowMs - timestampMs);
  if (diffMs < 60_000) {
    return 'Just now';
  }
  if (diffMs < 3_600_000) {
    return `${Math.floor(diffMs / 60_000)}m ago`;
  }
  const date = new Date(timestampMs);
  const now = new Date(nowMs);
  const isSameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  const timeStr = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (isSameDay) {
    return `Today, ${timeStr}`;
  }

  const yesterday = new Date(nowMs - 86_400_000);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) {
    return `Yesterday, ${timeStr}`;
  }

  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
