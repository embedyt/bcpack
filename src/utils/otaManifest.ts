import { OtaManifest } from '../types/beamcall';

export const OTA_MANIFEST_URL =
  'https://raw.githubusercontent.com/embedyt/bc/main/ota-manifest.json';

export const APP_NATIVE_VERSION = '1.2';
export const APP_WEB_VERSION = '1.2.0';

function parseSemverParts(raw: string): [number, number, number] | null {
  const cleaned = raw.trim().replace(/^v/i, '').split('-')[0];
  if (!/^[0-9]+(\.[0-9]+){0,2}$/.test(cleaned)) {
    return null;
  }
  const segments = cleaned.split('.').map((n) => Number.parseInt(n, 10));
  return [segments[0] ?? 0, segments[1] ?? 0, segments[2] ?? 0];
}

/**
 * Returns > 0 if a > b, < 0 if a < b, 0 if equal (comparing major.minor.patch).
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemverParts(a);
  const pb = parseSemverParts(b);
  if (!pa || !pb) {
    return a.localeCompare(b);
  }
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] !== pb[i]) {
      return pa[i] - pb[i];
    }
  }
  return 0;
}

export function parseOtaManifest(raw: unknown): OtaManifest | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.version === 'string' ? obj.version.trim() : '';
  const minNativeVersion =
    typeof obj.minNativeVersion === 'string'
      ? obj.minNativeVersion.trim()
      : '1.0';
  const url = typeof obj.url === 'string' ? obj.url.trim() : '';
  const forceUpdate = Boolean(obj.forceUpdate);
  const patchNotes =
    typeof obj.patchNotes === 'string' ? obj.patchNotes.trim() : '';

  if (!version || !parseSemverParts(version)) {
    return null;
  }
  if (!parseSemverParts(minNativeVersion)) {
    return null;
  }
  if (!url) {
    return null;
  }
  try {
    const parsedUrl = new URL(url);
    if (parsedUrl.protocol !== 'https:') {
      return null;
    }
  } catch {
    return null;
  }

  return {
    version,
    minNativeVersion,
    url,
    forceUpdate,
    patchNotes: patchNotes || 'Покращення стабільності та виправлення помилок.',
  };
}
