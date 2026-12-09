const INCOMING_RINGTONE_URL = '/assets/aistudio/beamcallringtone_19734fc2.wav';

let sharedAudioCtx: AudioContext | null = null;
let ringtoneAudio: HTMLAudioElement | null = null;
let isRingingActive = false;
let ringIntervalId: number | null = null;
let vibrateIntervalId: number | null = null;
let ringbackIntervalId: number | null = null;
let reconnectingIntervalId: number | null = null;
let previewTimeoutId: number | null = null;
let isVibrating = false;
let wakeLockSentinel: WakeLockSentinel | null = null;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    try {
      sharedAudioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => undefined);
  }
  return sharedAudioCtx;
}

function canVibrateSafely(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  const navWithActivation = navigator as Navigator & {
    userActivation?: { hasBeenActive?: boolean };
  };
  if (navWithActivation.userActivation && !navWithActivation.userActivation.hasBeenActive) {
    return false;
  }
  return true;
}

function playSingleRingBurst(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    // Warm marimba-inspired fallback chime matching the BeamCall ringtone cadence
    const sequence: Array<{ offset: number; freq: number; harmonic: number; dur: number }> = [
      { offset: 0.0, freq: 523.25, harmonic: 1046.5, dur: 0.22 },
      { offset: 0.14, freq: 659.25, harmonic: 1318.51, dur: 0.22 },
      { offset: 0.28, freq: 783.99, harmonic: 1567.98, dur: 0.24 },
      { offset: 0.42, freq: 1046.5, harmonic: 2093.0, dur: 0.34 },
      { offset: 0.84, freq: 783.99, harmonic: 1567.98, dur: 0.22 },
      { offset: 0.98, freq: 880.0, harmonic: 1760.0, dur: 0.22 },
      { offset: 1.12, freq: 659.25, harmonic: 1318.51, dur: 0.24 },
      { offset: 1.26, freq: 523.25, harmonic: 1046.5, dur: 0.38 },
    ];

    sequence.forEach(({ offset, freq, harmonic, dur }) => {
      const start = now + offset;
      const mainGain = ctx.createGain();
      mainGain.gain.setValueAtTime(0.0006, start);
      mainGain.gain.linearRampToValueAtTime(0.08, start + 0.01);
      mainGain.gain.exponentialRampToValueAtTime(0.0006, start + dur);
      mainGain.connect(ctx.destination);

      const mainOsc = ctx.createOscillator();
      mainOsc.type = 'sine';
      mainOsc.frequency.setValueAtTime(freq, start);
      mainOsc.connect(mainGain);
      mainOsc.start(start);
      mainOsc.stop(start + dur + 0.02);

      const overtoneGain = ctx.createGain();
      overtoneGain.gain.setValueAtTime(0.0004, start);
      overtoneGain.gain.linearRampToValueAtTime(0.022, start + 0.008);
      overtoneGain.gain.exponentialRampToValueAtTime(0.0004, start + dur * 0.6);
      overtoneGain.connect(ctx.destination);

      const overtoneOsc = ctx.createOscillator();
      overtoneOsc.type = 'triangle';
      overtoneOsc.frequency.setValueAtTime(harmonic, start);
      overtoneOsc.connect(overtoneGain);
      overtoneOsc.start(start);
      overtoneOsc.stop(start + dur);
    });
  } catch {
    return;
  }
}

function startFallbackRingLoop(): void {
  if (!isRingingActive) return;
  playSingleRingBurst();
  if (typeof window !== 'undefined' && ringIntervalId === null) {
    ringIntervalId = window.setInterval(() => {
      if (isRingingActive) {
        playSingleRingBurst();
      }
    }, 2400);
  }
}

function playSingleRingbackBurst(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const duration = 0.95;
    // Soft classic dual-tone ringback ("гудок") blended smoothly without clicks
    [425, 445].forEach((freq) => {
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0005, now);
      gain.gain.linearRampToValueAtTime(0.032, now + 0.045);
      gain.gain.setValueAtTime(0.032, now + duration - 0.06);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + duration);
      gain.connect(ctx.destination);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(gain);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    });
  } catch {
    return;
  }
}

function playSingleReconnectingChime(): void {
  const ctx = ensureAudioContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const tones = [
      { offset: 0.0, freq: 523.25, dur: 0.16 },
      { offset: 0.19, freq: 392.0, dur: 0.2 },
      { offset: 0.42, freq: 440.0, dur: 0.24 },
    ];
    tones.forEach(({ offset, freq, dur }) => {
      const start = now + offset;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0005, start);
      gain.gain.linearRampToValueAtTime(0.045, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0005, start + dur);
      gain.connect(ctx.destination);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      osc.connect(gain);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    });
  } catch {
    return;
  }
}

export interface RingtoneOptions {
  silent?: boolean;
}

export function startIncomingRingtone(options?: RingtoneOptions): void {
  stopIncomingRingtone();
  if (options?.silent) {
    return;
  }

  isRingingActive = true;

  if (typeof window !== 'undefined' && typeof Audio !== 'undefined') {
    try {
      if (!ringtoneAudio) {
        ringtoneAudio = new Audio(INCOMING_RINGTONE_URL);
        ringtoneAudio.loop = true;
        ringtoneAudio.preload = 'auto';
      }
      ringtoneAudio.currentTime = 0;
      ringtoneAudio.volume = 1;
      const playPromise = ringtoneAudio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (!isRingingActive && ringtoneAudio) {
              ringtoneAudio.pause();
              ringtoneAudio.currentTime = 0;
            }
          })
          .catch(() => {
            if (isRingingActive) {
              startFallbackRingLoop();
            }
          });
      }
    } catch {
      startFallbackRingLoop();
    }
  } else {
    startFallbackRingLoop();
  }

  if (typeof window !== 'undefined') {
    if (canVibrateSafely()) {
      try {
        navigator.vibrate([240, 120, 240, 260, 240, 120, 320]);
        isVibrating = true;
      } catch {
        isVibrating = false;
      }
      vibrateIntervalId = window.setInterval(() => {
        if (!isRingingActive || !canVibrateSafely()) return;
        try {
          navigator.vibrate([240, 120, 240, 260, 240, 120, 320]);
          isVibrating = true;
        } catch {
          isVibrating = false;
        }
      }, 2800);
    }
  }
}

export function startOutgoingRingback(options?: RingtoneOptions): void {
  stopOutgoingRingback();
  if (options?.silent) {
    return;
  }
  playSingleRingbackBurst();
  if (typeof window !== 'undefined') {
    ringbackIntervalId = window.setInterval(() => {
      playSingleRingbackBurst();
    }, 3200);
  }
}

export function stopOutgoingRingback(): void {
  if (typeof window !== 'undefined' && ringbackIntervalId !== null) {
    window.clearInterval(ringbackIntervalId);
    ringbackIntervalId = null;
  }
}

export function startReconnectingTone(options?: RingtoneOptions): void {
  if (options?.silent) {
    stopReconnectingTone();
    return;
  }
  if (reconnectingIntervalId !== null) {
    return;
  }
  playSingleReconnectingChime();
  if (typeof window !== 'undefined') {
    reconnectingIntervalId = window.setInterval(() => {
      playSingleReconnectingChime();
    }, 4200);
  }
}

export function stopReconnectingTone(): void {
  if (typeof window !== 'undefined' && reconnectingIntervalId !== null) {
    window.clearInterval(reconnectingIntervalId);
    reconnectingIntervalId = null;
  }
}

export async function applyAudioOutputMode(
  audioEl: HTMLMediaElement | null,
  speakerOn: boolean
): Promise<void> {
  if (!audioEl) return;
  audioEl.muted = false;
  audioEl.volume = speakerOn ? 1 : 0.45;

  const sinkable = audioEl as HTMLMediaElement & {
    setSinkId?: (sinkId: string) => Promise<void>;
  };
  if (
    typeof sinkable.setSinkId !== 'function' ||
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.enumerateDevices !== 'function'
  ) {
    return;
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter((d) => d.kind === 'audiooutput');
    if (outputs.length === 0) return;

    const target = speakerOn
      ? outputs.find((d) => /speaker|loudspeaker/i.test(d.label))
      : outputs.find(
          (d) =>
            /earpiece|handset|receiver|headphone|communication/i.test(d.label) &&
            !/speaker/i.test(d.label)
        );

    const nextSinkId = target?.deviceId || 'default';
    await sinkable.setSinkId(nextSinkId);
  } catch {
    return;
  }
}

export function stopIncomingRingtone(): void {
  isRingingActive = false;
  if (typeof window !== 'undefined' && previewTimeoutId !== null) {
    window.clearTimeout(previewTimeoutId);
    previewTimeoutId = null;
  }
  if (ringtoneAudio) {
    try {
      ringtoneAudio.pause();
      ringtoneAudio.currentTime = 0;
    } catch {
      void 0;
    }
  }
  if (typeof window !== 'undefined') {
    if (ringIntervalId !== null) {
      window.clearInterval(ringIntervalId);
      ringIntervalId = null;
    }
    if (vibrateIntervalId !== null) {
      window.clearInterval(vibrateIntervalId);
      vibrateIntervalId = null;
    }
  }
  if (isVibrating && canVibrateSafely()) {
    try {
      navigator.vibrate(0);
    } catch {
      isVibrating = false;
      return;
    }
  }
  isVibrating = false;
}

export function playRingtoneTestPreview(
  durationMs: number = 3500,
  options?: RingtoneOptions
): void {
  if (options?.silent) {
    return;
  }
  startIncomingRingtone({ silent: false });
  if (typeof window !== 'undefined') {
    const safeDuration = Math.min(Math.max(durationMs, 800), 10_000);
    previewTimeoutId = window.setTimeout(() => {
      previewTimeoutId = null;
      stopIncomingRingtone();
    }, safeDuration);
  }
}

export function stopAllCallTones(): void {
  stopIncomingRingtone();
  stopOutgoingRingback();
  stopReconnectingTone();
}

export async function acquireCallWakeLock(): Promise<void> {
  if (typeof navigator === 'undefined') return;
  const nav = navigator as Navigator & {
    wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> };
  };
  if (!nav.wakeLock || wakeLockSentinel) return;
  try {
    wakeLockSentinel = await nav.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => {
      wakeLockSentinel = null;
    });
  } catch {
    wakeLockSentinel = null;
  }
}

export async function releaseCallWakeLock(): Promise<void> {
  if (!wakeLockSentinel) return;
  try {
    await wakeLockSentinel.release();
  } catch {
    return;
  } finally {
    wakeLockSentinel = null;
  }
}
