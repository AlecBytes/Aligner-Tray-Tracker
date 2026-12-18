import {
  DatePicker,
  Form,
  Host,
  HStack,
  Section,
  Spacer,
  Text,
  TextField,
  Toggle,
  useNativeState,
} from '@expo/ui/swift-ui';
import {
  accessibilityLabel,
  autocorrectionDisabled,
  disabled,
  environment,
  foregroundStyle,
  keyboardType,
  scrollDismissesKeyboard,
  submitLabel,
  textInputAutocapitalization,
} from '@expo/ui/swift-ui/modifiers';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { AppState, Linking } from 'react-native';

import { AppLoadingScreen } from '@/components/app-loading-screen';
import {
  ActionButton,
  CenteredState,
  ValidationMessage,
} from '@/components/expo-ui-components';
import type { Settings } from '@/db/schema';
import {
  getLocalNotificationPermissionState,
  type LocalNotificationPermissionState,
  reconcileLocalNotifications,
} from '@/features/notifications/local-notifications';
import {
  formatReminderTime,
  type NotificationSettingsValidationErrors,
  validateNotificationSettings,
} from '@/features/notifications/notification-settings-model';
import {
  getNotificationSettings,
  updateNotificationSettings,
} from '@/features/notifications/notification-settings-repository';
import { alarmPermission } from '@/features/siri/aligner-tracker-intents.ios';
import { useAppTheme } from '@/theme/use-app-theme';

const alarmMessages = {
  disabled: '',
  unsupported: 'System alarms require iOS 26 or later. Standard reminders still apply.',
  denied: 'Alarms are blocked. Standard reminders apply if notifications are allowed.',
  unavailable: 'Alarm status is unavailable. Check device settings.',
  granted: 'System alarms are allowed.',
  undetermined: 'Save with Strict Mode on to request alarm access.',
};

function permissionMessage(permission: LocalNotificationPermissionState) {
  switch (permission) {
    case 'granted':
      return 'Notifications are allowed by your device.';
    case 'denied':
      return 'Notifications are blocked by your device. Your reminder preferences are still saved.';
    case 'undetermined':
      return 'Your device will ask for permission when you save an enabled reminder.';
    case 'unavailable':
      return 'Notification status is unavailable. Your reminder preferences are still saved.';
  }
}

function reminderDate(hour: number, minute: number) {
  const date = new Date();
  date.setHours(hour, minute, 0, 0);
  return date;
}

export function NotificationSettingsScreen() {
  const db = useSQLiteContext();
  const theme = useAppTheme();
  const outReminderMinutes = useNativeState('');
  const outPersistentReminderIntervalMinutes = useNativeState('');
  const saveInProgress = useRef(false);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [trayChangeReminderTime, setTrayChangeReminderTime] = useState(() => reminderDate(9, 0));
  const [errors, setErrors] = useState<NotificationSettingsValidationErrors>({});
  const [permission, setPermission] = useState<LocalNotificationPermissionState>('unavailable');
  const [alarm, setAlarm] = useState<keyof typeof alarmMessages>('disabled');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const loadSettings = useCallback(async () => {
    const [persistedSettings, permissionState, alarmState] = await Promise.all([
      getNotificationSettings(db),
      getLocalNotificationPermissionState(),
      alarmPermission(),
    ]);
    return { permissionState, persistedSettings, alarmState };
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setIsLoading(true);

      void loadSettings()
        .then(({ permissionState, persistedSettings, alarmState }) => {
          if (!active) {
            return;
          }
          outReminderMinutes.set(String(persistedSettings.outReminderMinutes));
          outPersistentReminderIntervalMinutes.set(
            String(persistedSettings.outPersistentReminderIntervalMinutes),
          );
          setTrayChangeReminderTime(
            reminderDate(
              persistedSettings.trayChangeReminderHour,
              persistedSettings.trayChangeReminderMinute,
            ),
          );
          setSettings(persistedSettings);
          setPermission(permissionState);
          setAlarm(alarmState);
          setLoadError(null);
        })
        .catch(() => {
          if (active) {
            setLoadError('Notification settings could not be loaded.');
          }
        })
        .finally(() => {
          if (active) {
            setIsLoading(false);
          }
        });

      const subscription = AppState.addEventListener('change', (state) => {
        if (state !== 'active') return;
        void alarmPermission().then((value) => { if (active) setAlarm(value); });
        void getLocalNotificationPermissionState().then((value) => { if (active) setPermission(value); });
      });

      return () => {
        subscription.remove();
        active = false;
      };
    }, [loadSettings, outPersistentReminderIntervalMinutes, outReminderMinutes]),
  );

  function clearFeedback() {
    setSaveError(null);
    setSaveMessage(null);
  }

  function updateSwitch(
    field: 'strictModeEnabled' | 'strictModeRepeatAlarmsEnabled' | 'outReminderEnabled'
      | 'trayChangeReminderEnabled' | 'trayChangeOverdueReminderEnabled',
    value: boolean,
  ) {
    setSettings((current) => (current === null ? current : { ...current, [field]: value }));
    clearFeedback();
  }

  async function saveSettings() {
    if (saveInProgress.current || settings === null) {
      return;
    }

    const validation = validateNotificationSettings({
      outReminderMinutes: outReminderMinutes.get(),
      outPersistentReminderIntervalMinutes:
        outPersistentReminderIntervalMinutes.get(),
      trayChangeReminderTime: formatReminderTime(
        trayChangeReminderTime.getHours(),
        trayChangeReminderTime.getMinutes(),
      ),
    });

    if (!validation.success) {
      setErrors(validation.errors);
      return;
    }

    const nextSettings: Settings = { ...settings, ...validation.data };
    saveInProgress.current = true;
    setIsSaving(true);
    setErrors({});
    clearFeedback();

    try {
      await updateNotificationSettings(db, nextSettings);
      setSettings(nextSettings);
      outReminderMinutes.set(String(nextSettings.outReminderMinutes));
      outPersistentReminderIntervalMinutes.set(
        String(nextSettings.outPersistentReminderIntervalMinutes),
      );
      setTrayChangeReminderTime(
        reminderDate(
          nextSettings.trayChangeReminderHour,
          nextSettings.trayChangeReminderMinute,
        ),
      );
      setSaveMessage('Notification settings saved.');

      if (nextSettings.outReminderEnabled && nextSettings.strictModeEnabled && alarm === 'undetermined') {
        setAlarm(await alarmPermission(true));
      }
      await reconcileLocalNotifications(db, {
        onFailure: () => {
          setSaveMessage(null);
          setSaveError('Settings saved, but reminders could not be refreshed.');
        },
        requestPermission:
          nextSettings.outReminderEnabled || nextSettings.trayChangeReminderEnabled,
      });
      setPermission(await getLocalNotificationPermissionState());
    } catch {
      setSaveError('Notification settings could not be saved. Please try again.');
    } finally {
      saveInProgress.current = false;
      setIsSaving(false);
    }
  }

  async function openDeviceSettings() {
    setSaveError(null);
    try {
      await Linking.openSettings();
    } catch {
      setSaveError('Device notification settings could not be opened.');
    }
  }

  if (settings === null) {
    if (isLoading) {
      return <AppLoadingScreen message="Loading notification settings…" />;
    }

    return (
      <Host seedColor={theme.primary} style={{ flex: 1 }}>
        <CenteredState
          message={loadError ?? 'Notification settings could not be loaded.'}
          title="Notifications unavailable"
        />
      </Host>
    );
  }

  const canOpenDeviceSettings = permission !== 'granted' || alarm === 'denied' || alarm === 'unavailable';
  const disableStrict = isSaving || !settings.outReminderEnabled || alarm === 'unsupported';

  return (
    <Host seedColor={theme.primary} style={{ flex: 1 }}>
      <Form modifiers={[scrollDismissesKeyboard('interactively')]}>
        <Section
          footer={
            <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
              {permissionMessage(permission)}
            </Text>
          }
          title="Device permission">
          {canOpenDeviceSettings ? (
            <ActionButton
              label="Open device settings"
              onPress={() => void openDeviceSettings()}
              prominent={false}
            />
          ) : (
            <Text>Notifications allowed</Text>
          )}
        </Section>

        <Section
          footer={<ValidationMessage message={errors.outReminderMinutes} />}
          title="OUT Reminder">
          <Toggle
            isOn={settings.outReminderEnabled}
            label="Remind me when trays have been out too long"
            modifiers={[disabled(isSaving)]}
            onIsOnChange={(value) => updateSwitch('outReminderEnabled', value)}
          />
          <HStack spacing={12}>
            <Text>Remind me after</Text>
            <Spacer />
            <TextField
              onTextChange={() => {
                setErrors((current) => ({ ...current, outReminderMinutes: undefined }));
                clearFeedback();
              }}
              placeholder="45"
              text={outReminderMinutes}
              modifiers={[
                accessibilityLabel('OUT reminder minutes'),
                autocorrectionDisabled(),
                keyboardType('numeric'),
                textInputAutocapitalization('never'),
                submitLabel('done'),
                disabled(isSaving),
              ]}
            />
            <Text>minutes</Text>
          </HStack>
          <HStack spacing={12}>
            <Text>Repeat every</Text>
            <Spacer />
            <TextField
              onTextChange={() => {
                setErrors((current) => ({
                  ...current,
                  outPersistentReminderIntervalMinutes: undefined,
                }));
                clearFeedback();
              }}
              placeholder="5"
              text={outPersistentReminderIntervalMinutes}
              modifiers={[
                accessibilityLabel('Persistent OUT reminder interval minutes'),
                autocorrectionDisabled(),
                keyboardType('numeric'),
                textInputAutocapitalization('never'),
                submitLabel('done'),
                disabled(isSaving),
              ]}
            />
            <Text>minutes</Text>
          </HStack>
          <ValidationMessage
            message={errors.outPersistentReminderIntervalMinutes}
          />
          {alarm !== 'disabled' ? (
            <>
              <Toggle
                isOn={settings.strictModeEnabled}
                label="Strict Mode"
                modifiers={[disabled(disableStrict)]}
                onIsOnChange={(value) => updateSwitch('strictModeEnabled', value)}
              />
              <Toggle
                isOn={settings.strictModeRepeatAlarmsEnabled}
                label="Repeat alarms"
                modifiers={[disabled(disableStrict || !settings.strictModeEnabled)]}
                onIsOnChange={(value) => updateSwitch('strictModeRepeatAlarmsEnabled', value)}
              />
              <Text>{alarmMessages[alarm]}</Text>
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                Strict Mode uses an alarm for the first OUT reminder. It may sound in Silent Mode or Focus. Stop it with iOS controls without marking trays IN.
              </Text>
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                With Repeat alarms on, the app sets up to three alarms at each refresh. Later reminders use standard notifications.
              </Text>
            </>
          ) : null}
        </Section>

        <Section title="Tray Change Reminder">
          <Toggle
            isOn={settings.trayChangeReminderEnabled}
            label="Remind me when it is time to change trays"
            modifiers={[disabled(isSaving)]}
            onIsOnChange={(value) => updateSwitch('trayChangeReminderEnabled', value)}
          />
          <DatePicker
            displayedComponents={['hourAndMinute']}
            modifiers={[environment('locale', 'en_US'), disabled(isSaving)]}
            onDateChange={(date) => {
              setTrayChangeReminderTime(date);
              setErrors((current) => ({ ...current, trayChangeReminderTime: undefined }));
              clearFeedback();
            }}
            selection={trayChangeReminderTime}
            title="Reminder time"
          />
          <Toggle
            isOn={settings.trayChangeOverdueReminderEnabled}
            label="Remind me daily when overdue"
            modifiers={[disabled(isSaving || !settings.trayChangeReminderEnabled)]}
            onIsOnChange={(value) => updateSwitch('trayChangeOverdueReminderEnabled', value)}
          />
        </Section>

        {saveError || saveMessage ? (
          <Section>
            {saveError ? <ValidationMessage message={saveError} /> : null}
            {saveMessage ? (
              <Text modifiers={[foregroundStyle({ type: 'hierarchical', style: 'secondary' })]}>
                {saveMessage}
              </Text>
            ) : null}
          </Section>
        ) : null}

        <Section>
          <ActionButton
            label={isSaving ? 'Saving…' : 'Save changes'}
            onPress={() => void saveSettings()}
            pending={isSaving}
          />
        </Section>
      </Form>
    </Host>
  );
}
