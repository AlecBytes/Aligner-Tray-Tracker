describe('native release scope', () => {
  it.each(['production', 'development', 'preview', 'unknown', undefined])('%s includes only its intended native entry points', (variant) => {
    const previous = process.env.APP_VARIANT;
    if (variant === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = variant;
    try {
      jest.isolateModules(() => {
        // Reload the dynamic config after selecting this build variant.
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { default: configure } = require('../../app.config.js');
        const resolved = configure({ config: { version: '1.0.0', plugins: ['expo-notifications'], ios: {} } });
        const plugins = resolved.plugins.map((plugin: string | [string, unknown]) =>
          Array.isArray(plugin) ? plugin[0] : plugin,
        );
        expect(plugins.includes('@bacons/apple-targets')).toBe(variant !== 'production');
        expect(plugins.includes('./modules/aligner-tracker-intents/app.plugin.js')).toBe(variant !== 'production');
        expect(resolved.ios.infoPlist.AlignerTrackerCompanionFeaturesEnabled).toBe(variant !== 'production');
        const alarms = variant === 'development' || variant === 'preview';
        expect(resolved.ios.infoPlist.AlignerTrackerStrictModeEnabled).toBe(alarms);
        expect(Boolean(resolved.ios.infoPlist.NSAlarmKitUsageDescription)).toBe(alarms);
        expect(resolved.ios.runtimeVersion).toBe('1.0.0-db9');
        expect(resolved.ios.deploymentTarget).toBe('16.4');
        expect(plugins).toContain('expo-notifications');
      });
    } finally {
      if (previous === undefined) delete process.env.APP_VARIANT;
      else process.env.APP_VARIANT = previous;
    }
  });
});
