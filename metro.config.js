const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.watchFolders = [
  ...config.watchFolders,
  path.resolve(__dirname, '../media-ui-kit'),
];
config.resolver.nodeModulesPaths = [
  path.resolve(__dirname, 'node_modules'),
];

// Rust intermediates and native libraries are not JS assets. Keep Metro from
// crawling gigabytes of compiler output after a local or CI native build.
const defaultBlockList = config.resolver.blockList;
config.resolver.blockList = [
  ...(Array.isArray(defaultBlockList) ? defaultBlockList : defaultBlockList ? [defaultBlockList] : []),
  /[\\/]modules[\\/]strmify-rqbit[\\/](?:rust[\\/]target|ios[\\/]Frameworks|android[\\/](?:build|\.gradle|src[\\/]main[\\/]jniLibs))(?:[\\/]|$)/,
];

module.exports = config;
