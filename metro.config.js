const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// expo-sqlite uses its WASM build on web.
config.resolver.assetExts.push('wasm');

if (process.env.WEB_DEMO === '1') {
  config.resolver.resolveRequest = (context, name, platform) => {
    if (platform === 'web' && name === './wa-sqlite/AccessHandlePoolVFS' &&
        context.originModulePath.replaceAll('\\', '/').endsWith('/expo-sqlite/web/worker.ts')) {
      return { type: 'sourceFile', filePath: require.resolve('./demo/memory-storage.js') };
    }
    if (platform === 'web' && name === '@/features/edit-times/date-time-fields') {
      return { type: 'sourceFile', filePath: require.resolve('./demo/date-time-fields.tsx') };
    }
    if (platform === 'web' && name === '@/features/notifications/local-notifications') {
      return { type: 'sourceFile', filePath: require.resolve('./demo/notifications.ts') };
    }
    if (platform === 'web' && (name === '@/features/tracker/tracker-presentation' ||
        (name === './tracker-presentation' && context.originModulePath.endsWith('tracker-screen.tsx')))) {
      return { type: 'sourceFile', filePath: require.resolve('./demo/tracker.tsx') };
    }
    return context.resolveRequest(context, name, platform);
  };
}

module.exports = config;
