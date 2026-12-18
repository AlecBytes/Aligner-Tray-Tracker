import React from 'react';

import { NotificationSettingsScreen } from './notification-settings-screen.ios';

const mockAlarm = jest.fn();
const mockSave = jest.fn();
const mockReconcile = jest.fn();

jest.mock('expo-router', () => ({
  useFocusEffect: (effect: () => () => void) => jest.requireActual('react').useEffect(effect, [effect]),
}));
jest.mock('expo-sqlite', () => {
  const db = {};
  return { useSQLiteContext: () => db };
});
jest.mock('@/components/app-loading-screen', () => ({ AppLoadingScreen: 'Loading' }));
jest.mock('@/components/expo-ui-components', () => ({
  ActionButton: 'Button', ValidationMessage: 'Validation', CenteredState: 'CenteredState',
}));
jest.mock('@/theme/use-app-theme', () => ({ useAppTheme: () => ({ primary: 'blue' }) }));
jest.mock('@expo/ui/swift-ui', () => ({
  DatePicker: 'DatePicker', Form: 'Form', Host: 'Host', HStack: 'HStack', Section: 'Section',
  Spacer: 'Spacer', Text: 'Text', TextField: 'TextField', Toggle: 'Toggle',
  useNativeState: (initial: string) => jest.requireActual('react').useMemo(() => {
    let value = initial;
    return { get: () => value, set: (next: string) => { value = next; } };
  }, []),
}));
jest.mock('@expo/ui/swift-ui/modifiers', () => Object.fromEntries([
  'accessibilityLabel', 'autocorrectionDisabled', 'disabled', 'environment', 'foregroundStyle',
  'keyboardType', 'scrollDismissesKeyboard', 'submitLabel', 'textInputAutocapitalization',
].map((key) => [key, (value: unknown) => ({ [key]: value })])));
jest.mock('@/features/siri/aligner-tracker-intents.ios', () => ({
  alarmPermission: (request?: boolean) => mockAlarm(request),
}));
jest.mock('./notification-settings-repository', () => ({
  getNotificationSettings: async () => jest.requireActual('./notification-settings-model').DEFAULT_NOTIFICATION_SETTINGS,
  updateNotificationSettings: (...args: unknown[]) => mockSave(...args),
}));
jest.mock('./local-notifications', () => ({
  getLocalNotificationPermissionState: async () => 'granted',
  reconcileLocalNotifications: (...args: unknown[]) => mockReconcile(...args),
}));

type Control = {
  isOn: boolean;
  modifiers: unknown[];
  onIsOnChange: (value: boolean) => void;
  onPress: () => void;
};
const { act, create } = jest.requireActual('react-test-renderer') as {
  act: (action: () => Promise<void>) => Promise<void>;
  create: (element: React.ReactElement) => {
    root: { findByProps: (props: { label: string }) => { props: Control } };
    unmount: () => void;
  };
};

it('retains disabled switches and only asks on explicit save before denial', async () => {
  mockAlarm.mockResolvedValueOnce('undetermined').mockResolvedValue('denied');
  let tree!: ReturnType<typeof create>;
  await act(async () => { tree = create(<NotificationSettingsScreen />); });
  const control = (label: string) => tree.root.findByProps({ label }).props;
  const toggle = (label: string, value: boolean) => act(async () => {
    control(label).onIsOnChange(value);
  });
  const save = () => act(async () => { control('Save changes').onPress(); });
  const out = 'Remind me when trays have been out too long';
  expect(control('Strict Mode').isOn).toBe(false);
  expect(control('Repeat alarms').modifiers).toContainEqual({ disabled: true });
  await toggle('Strict Mode', true);
  await toggle('Repeat alarms', true);
  await toggle('Strict Mode', false);
  expect(control('Repeat alarms').isOn).toBe(true);
  await toggle('Strict Mode', true);
  await toggle(out, false);
  expect(control('Strict Mode').modifiers).toContainEqual({ disabled: true });
  expect(control('Repeat alarms').modifiers).toContainEqual({ disabled: true });
  await save();
  expect(mockSave).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    outReminderEnabled: false, strictModeEnabled: true, strictModeRepeatAlarmsEnabled: true,
  }));
  expect(mockAlarm.mock.calls).toEqual([[undefined]]);
  await toggle(out, true);
  await save();
  expect(control('Open device settings')).toBeDefined();
  await save();
  expect(mockAlarm.mock.calls).toEqual([[undefined], [true]]);
  expect(mockReconcile).toHaveBeenCalledTimes(3);
  await act(async () => tree.unmount());
});
