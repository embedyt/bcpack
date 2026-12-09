import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { OtaManifest } from '../types/beamcall';
import { isNativeCapacitor } from './notifications';
import {
  APP_NATIVE_VERSION,
  APP_WEB_VERSION,
  compareSemver,
  OTA_MANIFEST_URL,
  parseOtaManifest,
} from '../utils/otaManifest';

export {
  APP_NATIVE_VERSION,
  APP_WEB_VERSION,
  compareSemver,
  OTA_MANIFEST_URL,
  parseOtaManifest,
};

export interface OtaCheckResult {
  status: 'up_to_date' | 'update_available' | 'native_update_required' | 'unavailable';
  currentVersion: string;
  manifest?: OtaManifest;
  error?: string;
}

export async function notifyOtaAppReady(): Promise<void> {
  if (!isNativeCapacitor()) return;
  try {
    await CapacitorUpdater.notifyAppReady();
  } catch {
    return;
  }
}

export async function getCurrentAppVersion(): Promise<string> {
  if (!isNativeCapacitor()) {
    return APP_WEB_VERSION;
  }
  try {
    const res = await CapacitorUpdater.current();
    const version = res?.bundle?.version?.trim();
    if (!version || version === 'builtin') {
      return APP_WEB_VERSION;
    }
    return version;
  } catch {
    return APP_WEB_VERSION;
  }
}

export async function checkForOtaUpdate(): Promise<OtaCheckResult> {
  const currentVersion = await getCurrentAppVersion();
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller !== null
      ? globalThis.setTimeout(() => controller.abort(), 8000)
      : null;

  try {
    const res = await fetch(`${OTA_MANIFEST_URL}?t=${Date.now()}`, {
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) {
      return {
        status: 'unavailable',
        currentVersion,
        error: `Маніфест оновлень недоступний (HTTP ${res.status}).`,
      };
    }
    const raw = (await res.json().catch(() => null)) as unknown;
    const manifest = parseOtaManifest(raw);
    if (!manifest) {
      return {
        status: 'unavailable',
        currentVersion,
        error: 'Некоректний формат ota-manifest.json.',
      };
    }

    if (compareSemver(manifest.minNativeVersion, APP_NATIVE_VERSION) > 0) {
      return {
        status: 'native_update_required',
        currentVersion,
        manifest,
        error: `Потрібне оновлення APK до версії ${manifest.minNativeVersion}.`,
      };
    }

    if (compareSemver(manifest.version, currentVersion) > 0) {
      return {
        status: 'update_available',
        currentVersion,
        manifest,
      };
    }

    return {
      status: 'up_to_date',
      currentVersion,
      manifest,
    };
  } catch {
    return {
      status: 'unavailable',
      currentVersion,
      error: 'Не вдалося перевірити оновлення OTA.',
    };
  } finally {
    if (timer !== null) {
      globalThis.clearTimeout(timer);
    }
  }
}

export async function downloadAndApplyOtaUpdate(
  manifest: OtaManifest,
  onProgress: (percent: number) => void
): Promise<{ ok: boolean; error?: string; webPreviewOnly?: boolean }> {
  if (!isNativeCapacitor()) {
    return {
      ok: false,
      webPreviewOnly: true,
      error:
        'OTA-прошивка ZIP-бандлу доступна лише у встановленому Android APK. Веб-версія оновлюється автоматично при відкритті.',
    };
  }

  let listenerHandle: { remove: () => Promise<void> } | null = null;
  let failedVersionError: string | null = null;

  try {
    listenerHandle = await CapacitorUpdater.addListener('updaterEvent', (event) => {
      if (event.type === 'download') {
        const pct = Math.max(0, Math.min(100, Math.round(event.data.percent)));
        onProgress(pct);
      } else if (event.type === 'downloadFailed') {
        failedVersionError = `Не вдалося завантажити бандл версії ${event.data.version}.`;
      }
    });

    onProgress(5);
    const bundle = await CapacitorUpdater.download({
      url: manifest.url,
      version: manifest.version,
    });

    if (failedVersionError || !bundle?.id) {
      return {
        ok: false,
        error: failedVersionError ?? 'Завантаження OTA-бандлу завершилось з помилкою.',
      };
    }

    onProgress(100);
    await CapacitorUpdater.set({ id: bundle.id });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : 'Помилка завантаження або застосування OTA-оновлення.',
    };
  } finally {
    if (listenerHandle) {
      await listenerHandle.remove().catch(() => undefined);
    }
  }
}
