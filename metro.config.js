const {getDefaultConfig, mergeConfig} = require('@react-native/metro-config');

/**
 * Metro configuration
 * https://reactnative.dev/docs/metro
 *
 * @type {import('metro-config').MetroConfig}
 */
// No project overrides: the asset registry path is owned by
// getDefaultConfig() (RN 0.88 exposes it as transformer.assetRegistryPath);
// re-pinning an RN-internal deep path here would silently break on upgrades.
const config = {};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
