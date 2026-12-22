/**
 * "Share" -> "Tutam" on iOS.
 *
 * iOS shows an app in its share menu only if the app brings a small second
 * program along, a share extension. This plugin adds it to the generated Xcode
 * project: it copies plugins/share-extension to ios/TutamShare and makes a
 * target of it, with the version and the minimum iOS of the app.
 *
 * The two programs share nothing but a folder, their App Group container. The
 * extension writes what was shared into it (ShareViewController.swift), and
 * the app reads it with expo-file-system (src/share/files.ts).
 *
 * It is a config plugin because `ios/` is generated, and it needs no library:
 * the project writer it uses comes with Expo.
 */
const fs = require('node:fs');
const path = require('node:path');
const { withEntitlementsPlist, withXcodeProject } = require('@expo/config-plugins');
const plist = require('@expo/plist').default;

const TARGET = 'TutamShare';
const SOURCE = path.join(__dirname, 'share-extension');
const APP_GROUPS = 'com.apple.security.application-groups';

const SOURCES = ['ShareViewController.swift'];
// No privacy manifest: the extension uses nothing that needs one, and React Native's pod script would take
// an empty one for the app's own and ship that instead.
const RESOURCES = ['RecipePreprocessor.js'];
// Not "Info.plist": the project writer would reuse the reference to the app's file, and Xcode 27 refuses a
// project in which one file sits in two groups.
const INFO_PLIST = `${TARGET}-Info.plist`;
const ENTITLEMENTS = `${TARGET}.entitlements`;

/** EAS Build has to know the extension before there is a project, to register it with Apple and to sign it. */
function declareToEas(config, extension) {
  const extra = (config.extra ??= {});
  const eas = (extra.eas ??= {});
  const build = (eas.build ??= {});
  const experimental = (build.experimental ??= {});
  const ios = (experimental.ios ??= {});
  const others = (ios.appExtensions ?? []).filter((other) => other.targetName !== extension.targetName);
  ios.appExtensions = [...others, extension];
}

function writeFiles(folder, config, entitlements) {
  fs.mkdirSync(folder, { recursive: true });
  for (const file of [...SOURCES, ...RESOURCES]) fs.copyFileSync(path.join(SOURCE, file), path.join(folder, file));
  fs.writeFileSync(path.join(folder, ENTITLEMENTS), plist.build(entitlements));
  // The version belongs in this file: EAS Build writes its build number here, into the app's file and into this
  // one. Apple wants the two to be the same.
  const info = {
    ...plist.parse(fs.readFileSync(path.join(SOURCE, 'Info.plist'), 'utf8')),
    CFBundleDisplayName: config.name,
    CFBundleShortVersionString: config.version ?? '1.0.0',
    CFBundleVersion: config.ios?.buildNumber ?? '1',
  };
  fs.writeFileSync(path.join(folder, INFO_PLIST), plist.build(info));
}

function addTarget(project, config, appId, extensionId) {
  // The project writer expects these two tables; a project with a single target has none.
  const objects = project.hash.project.objects;
  objects.PBXTargetDependency ??= {};
  objects.PBXContainerItemProxy ??= {};

  const group = project.addPbxGroup([...SOURCES, ...RESOURCES, INFO_PLIST, ENTITLEMENTS], TARGET, TARGET);
  project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);

  const target = project.addTarget(TARGET, 'app_extension', TARGET, extensionId);
  project.addBuildPhase(SOURCES, 'PBXSourcesBuildPhase', 'Sources', target.uuid);
  project.addBuildPhase(RESOURCES, 'PBXResourcesBuildPhase', 'Resources', target.uuid);
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid);

  const configurations = project.pbxXCBuildConfigurationSection();
  const app = Object.values(configurations).find(
    (one) => one.buildSettings?.PRODUCT_BUNDLE_IDENTIFIER?.replaceAll('"', '') === appId,
  )?.buildSettings;
  const own = project.pbxXCConfigurationList()[target.pbxNativeTarget.buildConfigurationList].buildConfigurations;
  for (const { value } of own) {
    Object.assign(configurations[value].buildSettings, {
      CODE_SIGN_ENTITLEMENTS: `"${TARGET}/${ENTITLEMENTS}"`,
      CODE_SIGN_STYLE: 'Automatic',
      CURRENT_PROJECT_VERSION: app?.CURRENT_PROJECT_VERSION ?? config.ios?.buildNumber ?? 1,
      // With YES, CURRENT_PROJECT_VERSION would win over the build number that EAS writes into the file.
      GENERATE_INFOPLIST_FILE: 'NO',
      INFOPLIST_FILE: `"${TARGET}/${INFO_PLIST}"`,
      IPHONEOS_DEPLOYMENT_TARGET: app?.IPHONEOS_DEPLOYMENT_TARGET ?? '15.1',
      MARKETING_VERSION: `"${config.version ?? '1.0.0'}"`,
      PRODUCT_BUNDLE_IDENTIFIER: `"${extensionId}"`,
      SWIFT_VERSION: '5.0',
      TARGETED_DEVICE_FAMILY: '"1,2"',
      ...(app?.DEVELOPMENT_TEAM ? { DEVELOPMENT_TEAM: app.DEVELOPMENT_TEAM } : {}),
    });
  }
}

module.exports = function withShareExtension(config) {
  const appId = config.ios?.bundleIdentifier;
  if (!appId) throw new Error('[withShareExtension] ios.bundleIdentifier is missing in app.json');
  const extensionId = `${appId}.share`;
  // The same name stands in ShareViewController.swift and in src/share/files.ts.
  const appGroup = `group.${appId}`;
  const entitlements = { [APP_GROUPS]: [appGroup] };

  declareToEas(config, { targetName: TARGET, bundleIdentifier: extensionId, entitlements });

  config = withEntitlementsPlist(config, (cfg) => {
    cfg.modResults[APP_GROUPS] = [...new Set([...(cfg.modResults[APP_GROUPS] ?? []), appGroup])];
    return cfg;
  });

  return withXcodeProject(config, (cfg) => {
    writeFiles(path.join(cfg.modRequest.platformProjectRoot, TARGET), cfg, entitlements);
    // There already after an earlier prebuild without --clean. The project writer keeps the quotes of names it read.
    const isThere = [TARGET, `"${TARGET}"`].some((name) => cfg.modResults.pbxTargetByName(name));
    if (!isThere) addTarget(cfg.modResults, cfg, appId, extensionId);
    return cfg;
  });
};
