/**
 * Let ▶ in Xcode build the app the way it goes into the App Store.
 *
 * Expo's template sets it to Debug. Such a build has no JavaScript in it and
 * needs Metro running next to it (see withMetroCheck.js), which is right for
 * working on the code and a trap for whoever only wants to see the app. A
 * Release build carries everything it needs.
 *
 * The setting is in the scheme, where Xcode keeps it as well: Product → Scheme →
 * Edit Scheme… → Run → Build Configuration. Whoever chooses Debug there has it
 * until the next `expo prebuild`.
 */
const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod } = require('@expo/config-plugins');

function runRelease(scheme) {
  return scheme.replace(/(<LaunchAction\s[^>]*?buildConfiguration = )"Debug"/, '$1"Release"');
}

module.exports = function withReleaseRun(config) {
  return withDangerousMod(config, [
    'ios',
    (cfg) => {
      const { platformProjectRoot, projectName } = cfg.modRequest;
      const file = path.join(
        platformProjectRoot,
        `${projectName}.xcodeproj/xcshareddata/xcschemes/${projectName}.xcscheme`,
      );
      fs.writeFileSync(file, runRelease(fs.readFileSync(file, 'utf8')));
      return cfg;
    },
  ]);
};
