// Expo detects the pnpm workspace and watches the monorepo root on its own. Sentry's config adds
// debug ids to the bundles so crash reports map back to the source.
const { getSentryExpoConfig } = require("@sentry/react-native/metro");

module.exports = getSentryExpoConfig(__dirname);
