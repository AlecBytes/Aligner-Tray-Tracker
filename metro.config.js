const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// expo-sqlite uses its WASM build on web.
config.resolver.assetExts.push('wasm');

if (process.env.WEB_DEMO === '1') {
  config.resolver.resolveRequest = (context, name, platform) => {
    if (platform === 'web' && name === '@/features/notifications/local-notifications') {
      return { type: 'sourceFile', filePath: require.resolve('./demo/notifications.ts') };
    }
    return context.resolveRequest(context, name, platform);
  };
}

module.exports = config;
