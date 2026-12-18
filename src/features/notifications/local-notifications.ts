import { getRetainerSnapshot, getTrackingMode } from '@/features/retainer/retainer-repository';
import { buildRetainerReminders } from '@/features/retainer/retainer-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { loadExpoNotificationsModule } from '@/features/notifications/expo-notifications-module';
import {
  buildReminderRequests,
  planReminderReconciliation,
  REMINDER_FINGERPRINT_DATA_KEY,
  REMINDER_KIND_DATA_KEY,
  REMINDER_SOUND,
  type ScheduledReminder,
} from '@/features/notifications/notification-policy';
import { reconcileNotificationsForPlatform } from '@/features/notifications/notification-routing';
import { getNotificationSettings } from '@/features/notifications/notification-settings-repository';
import {
  isNativeWearStatusAvailable,
  reconcileNativeNotifications,
} from '@/features/siri/aligner-tracker-intents';
import { getTrackerSnapshot } from '@/features/tracker/tracker-repository';

const REMINDER_CHANNEL_ID = 'treatment-reminders';

const REMINDER_IDENTIFIERS = {
  'retainer-bedtime': 'retainer-bedtime',
  'retainer-morning': 'retainer-morning',
  'out-too-long': 'aligner-tracker-out-too-long',
  'tray-change': 'aligner-tracker-tray-change',
  'tray-change-overdue': 'aligner-tracker-tray-change-overdue',
} as const;

function reminderIdentifier(kind: keyof typeof REMINDER_IDENTIFIERS, fingerprint: string) {
  return kind === 'tray-change'
    ? REMINDER_IDENTIFIERS[kind]
    : `${REMINDER_IDENTIFIERS[kind]}-${fingerprint}`;
}

export type LocalNotificationPermissionState =
  | 'denied'
  | 'granted'
  | 'unavailable'
  | 'undetermined';

type NotificationsModule = typeof import('expo-notifications');

let notificationWork = Promise.resolve();
let notificationsModule: Promise<NotificationsModule> | null = null;

async function getNotificationsModule() {
  notificationsModule ??= loadExpoNotificationsModule().then((notifications) => {
    try {
      notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldPlaySound: true,
          shouldSetBadge: false,
          shouldShowBanner: true,
          shouldShowList: true,
        }),
      });
    } catch {
      // Scheduling can still degrade safely if foreground presentation is unavailable.
    }

    return notifications;
  });

  return notificationsModule;
}

function enqueueNotificationWork(task: () => Promise<void>) {
  const nextWork = notificationWork.then(task, task);
  notificationWork = nextWork.catch(() => undefined);
  return notificationWork;
}

function notificationsAreAllowed(
  notifications: NotificationsModule,
  permissions: import('expo-notifications').NotificationPermissionsStatus,
) {
  const iosStatus = permissions.ios?.status;

  return (
    permissions.granted ||
    iosStatus === notifications.IosAuthorizationStatus.AUTHORIZED ||
    iosStatus === notifications.IosAuthorizationStatus.PROVISIONAL ||
    iosStatus === notifications.IosAuthorizationStatus.EPHEMERAL
  );
}

async function prepareAndroidChannel(notifications: NotificationsModule) {
  if (Platform.OS !== 'android') {
    return;
  }

  await notifications.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    importance: notifications.AndroidImportance.DEFAULT,
    name: 'Treatment reminders',
    sound: REMINDER_SOUND,
  });
}

async function requestPermissionIfNeeded(notifications: NotificationsModule) {
  await prepareAndroidChannel(notifications);

  let permissions = await notifications.getPermissionsAsync();

  if (
    !notificationsAreAllowed(notifications, permissions) &&
    permissions.canAskAgain &&
    (permissions.status === notifications.PermissionStatus.UNDETERMINED ||
      permissions.ios?.status ===
        notifications.IosAuthorizationStatus.NOT_DETERMINED)
  ) {
    permissions = await notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowSound: true,
      },
    });
  }

  return notificationsAreAllowed(notifications, permissions);
}

function permissionState(
  notifications: NotificationsModule,
  permissions: import('expo-notifications').NotificationPermissionsStatus,
): LocalNotificationPermissionState {
  if (notificationsAreAllowed(notifications, permissions)) {
    return 'granted';
  }

  if (
    permissions.status === notifications.PermissionStatus.UNDETERMINED ||
    permissions.ios?.status === notifications.IosAuthorizationStatus.NOT_DETERMINED
  ) {
    return 'undetermined';
  }

  return 'denied';
}

async function reconcileWithExpoNotifications(
  db: SQLiteDatabase,
  notifications: NotificationsModule,
  canSchedule: boolean,
) {
  const now = Date.now();
  const mode = await getTrackingMode(db);
  const retainer = mode.kind === 'retainer' ? await getRetainerSnapshot(db) : null;
  const [snapshot, settings] = await Promise.all([
    getTrackerSnapshot(db, now),
    getNotificationSettings(db),
  ]);
  const scheduled = await notifications.getAllScheduledNotificationsAsync();
  const scheduledReminders: ScheduledReminder[] = scheduled.map((request) => ({
    fingerprint: request.content.data?.[REMINDER_FINGERPRINT_DATA_KEY],
    identifier: request.identifier,
    kind: request.content.data?.[REMINDER_KIND_DATA_KEY],
  }));
  const reconciliation = planReminderReconciliation(
    canSchedule ? (mode.kind === 'retainer' ? buildRetainerReminders(retainer, now) : buildReminderRequests(snapshot, settings, now)) : [],
    scheduledReminders,
  );

  await Promise.all(
    reconciliation.cancelIdentifiers.map((identifier) =>
      notifications.cancelScheduledNotificationAsync(identifier),
    ),
  );

  await Promise.all(
    reconciliation.schedule.map((reminder) =>
      notifications.scheduleNotificationAsync({
        content: {
          body: reminder.body,
          data: {
            [REMINDER_FINGERPRINT_DATA_KEY]: reminder.fingerprint,
            [REMINDER_KIND_DATA_KEY]: reminder.kind,
          },
          sound: reminder.sound,
          title: 'Aligner Tracker',
        },
        identifier: reminderIdentifier(reminder.kind, reminder.fingerprint),
        trigger: {
          channelId: Platform.OS === 'android' ? REMINDER_CHANNEL_ID : undefined,
          date: reminder.scheduledAt,
          type: notifications.SchedulableTriggerInputTypes.DATE,
        },
      }),
    ),
  );
}

export function initializeLocalNotifications(db: SQLiteDatabase) {
  if (Platform.OS === 'web') return Promise.resolve();
  return enqueueNotificationWork(async () => {
    const settings = await getNotificationSettings(db);
    await refreshReminders(db, settings.outReminderEnabled || settings.trayChangeReminderEnabled);
  });
}

async function refreshReminders(db: SQLiteDatabase, requestPermission: boolean) {
  async function prepareNotifications(native: boolean) {
    const notifications = await getNotificationsModule();
    if (!requestPermission) await prepareAndroidChannel(notifications);
    const allowed = requestPermission
      ? await requestPermissionIfNeeded(notifications)
      : notificationsAreAllowed(notifications, await notifications.getPermissionsAsync());

    const mode = await getTrackingMode(db);
    if (mode.kind === 'retainer' || mode.kind === 'setup') {
      await reconcileWithExpoNotifications(db, notifications, allowed);
    } else {
      const pending = await notifications.getAllScheduledNotificationsAsync();
      await Promise.all(pending
        .filter((request) => String(request.content.data?.[REMINDER_KIND_DATA_KEY] ?? '').startsWith('retainer-'))
        .map((request) => notifications.cancelScheduledNotificationAsync(request.identifier)));
      if (!native) await reconcileWithExpoNotifications(db, notifications, allowed);
    }
  }

  await reconcileNotificationsForPlatform(
    Platform.OS,
    isNativeWearStatusAvailable(),
    async () => {
      let succeeded: boolean;
      try {
        await prepareNotifications(true);
      } finally {
        // Re-read committed state even on treatment exit or Expo permission failure.
        succeeded = await reconcileNativeNotifications();
      }
      if (!succeeded) throw new Error('Reminders could not be refreshed.');
    },
    () => prepareNotifications(false),
  );
}

export function reconcileLocalNotifications(
  db: SQLiteDatabase,
  options: { requestPermission?: boolean; onFailure?: () => void } = {},
) {
  if (Platform.OS === 'web') return Promise.resolve();
  return enqueueNotificationWork(async () => {
    try {
      await refreshReminders(db, options.requestPermission === true);
    } catch {
      options.onFailure?.();
    }
  });
}

export async function getLocalNotificationPermissionState(): Promise<LocalNotificationPermissionState> {
  if (Platform.OS === 'web') {
    return 'unavailable';
  }

  try {
    const notifications = await getNotificationsModule();
    const permissions = await notifications.getPermissionsAsync();
    return permissionState(notifications, permissions);
  } catch {
    return 'unavailable';
  }
}
