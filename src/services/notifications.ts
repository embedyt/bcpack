import { LocalNotifications } from '@capacitor/local-notifications';
import { CallType } from '../types/beamcall';

export type NotificationPermissionState =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export type IncomingCallAction = 'accept' | 'decline';

export interface IncomingCallNotificationPayload {
  callId: string;
  callerName: string;
  fromBeamId: string;
  callType: CallType;
  silent?: boolean;
}

const ANDROID_CHANNEL_ID = 'beamcall_incoming_calls_ring_v3';
const ANDROID_SILENT_CHANNEL_ID = 'beamcall_incoming_calls_silent';
const ANDROID_ACTION_TYPE_ID = 'BEAMCALL_INCOMING_CALL';
const INCOMING_NOTIFICATION_ID = 70747;
const WEB_NOTIFICATION_TAG = 'beamcall-incoming';

type ActionHandler = (
  action: IncomingCallAction,
  callId?: string,
  callType?: CallType
) => void;

let registeredActionHandler: ActionHandler | null = null;
let initialized = false;
let activeWebNotification: Notification | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;

export function isNativeCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  }).Capacitor;
  return Boolean(cap?.isNativePlatform?.());
}

export async function initializeNotifications(
  onAction: ActionHandler
): Promise<void> {
  registeredActionHandler = onAction;
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (isNativeCapacitor()) {
    try {
      await LocalNotifications.createChannel({
        id: ANDROID_CHANNEL_ID,
        name: 'Incoming Calls',
        description: 'Full-screen ringtone alerts for incoming BeamCall calls',
        importance: 5,
        visibility: 1,
        sound: 'beamcall_ringtone',
        vibration: true,
        lights: true,
      });

      await LocalNotifications.createChannel({
        id: ANDROID_SILENT_CHANNEL_ID,
        name: 'Incoming Calls (Silent)',
        description: 'Silent alerts for incoming BeamCall calls',
        importance: 3,
        visibility: 1,
        vibration: false,
        lights: true,
      });

      await LocalNotifications.registerActionTypes({
        types: [
          {
            id: ANDROID_ACTION_TYPE_ID,
            actions: [
              { id: 'ACCEPT', title: 'Answer' },
              { id: 'DECLINE', title: 'Decline', destructive: true },
            ],
          },
        ],
      });

      await LocalNotifications.addListener(
        'localNotificationActionPerformed',
        (event) => {
          const extra = event.notification.extra as
            | { callId?: string; callType?: CallType }
            | undefined;
          const actionId = event.actionId;
          if (actionId === 'ACCEPT') {
            registeredActionHandler?.('accept', extra?.callId, extra?.callType);
          } else if (actionId === 'DECLINE') {
            registeredActionHandler?.('decline', extra?.callId, extra?.callType);
          }
        }
      );
    } catch {
      return;
    }
    return;
  }

  if ('serviceWorker' in navigator) {
    try {
      swRegistration = await navigator.serviceWorker.register('/sw.js');
    } catch {
      swRegistration = null;
    }

    navigator.serviceWorker.addEventListener('message', (event) => {
      const payload = event.data as
        | {
            type?: string;
            action?: string;
            callId?: string;
            callType?: CallType;
          }
        | undefined;
      if (!payload || payload.type !== 'BEAMCALL_NOTIFICATION_ACTION') return;
      if (payload.action === 'accept' || payload.action === 'decline') {
        registeredActionHandler?.(
          payload.action,
          payload.callId,
          payload.callType
        );
      }
    });
  }
}

export async function getNotificationPermissionStatus(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined') return 'unsupported';

  if (isNativeCapacitor()) {
    try {
      const status = await LocalNotifications.checkPermissions();
      if (status.display === 'granted') return 'granted';
      if (status.display === 'denied') return 'denied';
      return 'default';
    } catch {
      return 'unsupported';
    }
  }

  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission as NotificationPermissionState;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined') return 'unsupported';

  if (isNativeCapacitor()) {
    try {
      const status = await LocalNotifications.requestPermissions();
      if (status.display === 'granted') return 'granted';
      if (status.display === 'denied') return 'denied';
      return 'default';
    } catch {
      return 'unsupported';
    }
  }

  if (!('Notification' in window)) return 'unsupported';
  try {
    const result = await Notification.requestPermission();
    return result as NotificationPermissionState;
  } catch {
    return Notification.permission as NotificationPermissionState;
  }
}

export async function showIncomingCallNotification(
  payload: IncomingCallNotificationPayload
): Promise<void> {
  const title = `Incoming ${payload.callType === 'video' ? 'video' : 'voice'} call`;
  const formattedId = `${payload.fromBeamId.slice(0, 4)} ${payload.fromBeamId.slice(4)}`;
  const body = `${payload.callerName} · BeamID ${formattedId}`;

  if (isNativeCapacitor()) {
    try {
      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') return;
      await LocalNotifications.schedule({
        notifications: [
          {
            id: INCOMING_NOTIFICATION_ID,
            title,
            body,
            channelId: payload.silent
              ? ANDROID_SILENT_CHANNEL_ID
              : ANDROID_CHANNEL_ID,
            actionTypeId: ANDROID_ACTION_TYPE_ID,
            sound: payload.silent ? undefined : 'beamcall_ringtone',
            ongoing: true,
            autoCancel: false,
            extra: {
              callId: payload.callId,
              callType: payload.callType,
            },
          },
        ],
      });
    } catch {
      return;
    }
    return;
  }

  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  const isSilent = Boolean(payload.silent);

  try {
    if (swRegistration && typeof swRegistration.showNotification === 'function') {
      const swOptions: NotificationOptions & {
        vibrate?: number[];
        actions?: Array<{ action: string; title: string }>;
      } = {
        body,
        tag: WEB_NOTIFICATION_TAG,
        requireInteraction: true,
        silent: isSilent,
        ...(isSilent ? {} : { vibrate: [500, 300, 500, 300, 500] }),
        data: {
          callId: payload.callId,
          callType: payload.callType,
        },
        actions: [
          { action: 'accept', title: 'Answer' },
          { action: 'decline', title: 'Decline' },
        ],
      };
      await swRegistration.showNotification(title, swOptions);
      return;
    }

    const webOptions: NotificationOptions & { vibrate?: number[] } = {
      body,
      tag: WEB_NOTIFICATION_TAG,
      requireInteraction: true,
      silent: isSilent,
      ...(isSilent ? {} : { vibrate: [500, 300, 500, 300, 500] }),
    };
    const notif = new Notification(title, webOptions);
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    activeWebNotification = notif;
  } catch {
    return;
  }
}

export async function dismissIncomingCallNotification(): Promise<void> {
  if (isNativeCapacitor()) {
    try {
      await LocalNotifications.cancel({
        notifications: [{ id: INCOMING_NOTIFICATION_ID }],
      });
    } catch {
      return;
    }
    return;
  }

  if (activeWebNotification) {
    activeWebNotification.close();
    activeWebNotification = null;
  }

  if (swRegistration && typeof swRegistration.getNotifications === 'function') {
    try {
      const existing = await swRegistration.getNotifications({
        tag: WEB_NOTIFICATION_TAG,
      });
      existing.forEach((n) => n.close());
    } catch {
      return;
    }
  }
}
