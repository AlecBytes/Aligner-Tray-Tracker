const isDevelopment = process.env.APP_VARIANT === 'development';
const strictModeEnabled = isDevelopment || process.env.APP_VARIANT === 'preview';
const companionFeaturesEnabled = process.env.APP_VARIANT !== 'production';
const appleTeamId = process.env.APPLE_TEAM_ID;
const paidAccessMode = process.env.EXPO_PUBLIC_PAID_ACCESS_MODE;
const cloudBackupEnabled = process.env.EXPO_PUBLIC_CLOUD_BACKUP_MODE !== 'disabled';

if (!isDevelopment && process.env.APP_VARIANT === 'production' && paidAccessMode && paidAccessMode !== 'apple' && paidAccessMode !== 'disabled') {
  throw new Error('Production Apple premium builds must use EXPO_PUBLIC_PAID_ACCESS_MODE=apple; free-first production builds should leave the mode unset or set it to disabled.');
}

export default ({ config }) => ({
  ...config,
  ...(process.env.WEB_DEMO === '1' && {
    web: { ...config.web, output: 'single' },
    experiments: { ...config.experiments, baseUrl: '/Aligner-Tray-Tracker' },
  }),
  name: isDevelopment ? 'Aligner Tracker (Dev)' : 'Aligner Tracker',
  plugins: [
    ...(config.plugins ?? []).filter((plugin) => {
      const pluginName = Array.isArray(plugin) ? plugin[0] : plugin;
      return cloudBackupEnabled || pluginName !== 'expo-apple-authentication';
    }).map((plugin) =>
      process.env.WEB_DEMO === '1' && Array.isArray(plugin) && plugin[0] === 'expo-router'
        ? ['expo-router', { root: './demo/routes' }]
        : plugin
    ),
    [
      'expo-audio',
      {
        microphonePermission: false,
        recordAudioAndroid: false,
        enableBackgroundPlayback: false,
        enableBackgroundRecording: false,
      },
    ],
    ...(companionFeaturesEnabled ? ['./modules/aligner-tracker-intents/app.plugin.js', [
      '@bacons/apple-targets',
      {
        ...(appleTeamId ? { appleTeamId } : {}),
      },
    ]] : []),
  ],
  ios: {
    ...config.ios,
    ...(appleTeamId ? { appleTeamId } : {}),
    bundleIdentifier: isDevelopment
      ? 'com.alecsbytes.alignertraytracker.dev'
      : 'com.alecsbytes.alignertraytracker',
    // Older native stores reject schema 9. Keep these updates off schema 8 binaries.
    runtimeVersion: `${config.version}-db9`,
    deploymentTarget: '16.4',
    usesAppleSignIn: cloudBackupEnabled,
    infoPlist: {
      ...config.ios?.infoPlist,
      AlignerTrackerStrictModeEnabled: strictModeEnabled,
      ...(strictModeEnabled && {
        NSAlarmKitUsageDescription: 'Strict Mode uses alarms to remind you when your aligners have been out too long.',
      }),
      AlignerTrackerCompanionFeaturesEnabled: companionFeaturesEnabled,
    },
  },
});
