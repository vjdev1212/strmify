const { withInfoPlist, withXcodeProject } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const targetName = 'StrmifyDownloadActivity';

module.exports = function withDownloadActivity(config) {
  const bundleId = config.ios.bundleIdentifier;
  config = withInfoPlist(config, mod => {
    mod.modResults.NSSupportsLiveActivities = true;
    mod.modResults.UIBackgroundModes = [...new Set([...(mod.modResults.UIBackgroundModes || []), 'processing'])];
    mod.modResults.BGTaskSchedulerPermittedIdentifiers = [...new Set([
      ...(mod.modResults.BGTaskSchedulerPermittedIdentifiers || []), `${bundleId}.torrent-downloads.*`,
    ])];
    return mod;
  });
  // EAS must know about the extension before prebuild to provision its identifier.
  config.extra = config.extra || {};
  config.extra.eas = config.extra.eas || {};
  const eas = config.extra.eas;
  eas.build = eas.build || {};
  eas.build.experimental = eas.build.experimental || {};
  const extensions = eas.build.experimental.ios?.appExtensions || [];
  eas.build.experimental.ios = {
    ...eas.build.experimental.ios,
    appExtensions: [...extensions.filter(item => item.targetName !== targetName), {
      targetName, bundleIdentifier: `${bundleId}.download-activity`, entitlements: {},
    }],
  };
  return withXcodeProject(config, mod => {
    const project = mod.modResults;
    const iosRoot = mod.modRequest.platformProjectRoot;
    const destination = path.join(iosRoot, targetName);
    fs.mkdirSync(destination, { recursive: true });
    for (const file of ['DownloadIntents.swift', 'DownloadActivityWidget.swift']) {
      fs.copyFileSync(path.join(__dirname, 'download-activity', file), path.join(destination, file));
    }
    fs.copyFileSync(path.join(mod.modRequest.projectRoot, 'modules/strmify-rqbit/ios/Shared/DownloadActivityAttributes.swift'),
      path.join(destination, 'DownloadActivityAttributes.swift'));
    fs.writeFileSync(path.join(destination, `${targetName}-Info.plist`), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleDisplayName</key><string>Downloads</string>
<key>CFBundleIdentifier</key><string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
<key>CFBundleName</key><string>$(PRODUCT_NAME)</string>
<key>CFBundleExecutable</key><string>$(EXECUTABLE_NAME)</string>
<key>CFBundlePackageType</key><string>XPC!</string>
<key>CFBundleShortVersionString</key><string>$(MARKETING_VERSION)</string>
<key>CFBundleVersion</key><string>$(CURRENT_PROJECT_VERSION)</string>
<key>NSExtension</key><dict><key>NSExtensionPointIdentifier</key><string>com.apple.widgetkit-extension</string></dict>
</dict></plist>`);
    const targets = project.pbxNativeTargetSection();
    const existing = Object.entries(targets).find(([key, value]) => !key.endsWith('_comment') &&
      value.name?.replace(/"/g, '') === targetName);
    const main = project.getFirstTarget();
    let targetId = existing?.[0];
    if (!targetId) {
      targetId = project.addTarget(targetName, 'app_extension', targetName, `${bundleId}.download-activity`).uuid;
      project.addBuildPhase([], 'PBXSourcesBuildPhase', 'Sources', targetId);
      project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', targetId);
      project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', targetId);
      // Sources already include the extension directory; keep the group at the iOS root.
      const group = project.addPbxGroup([], targetName, '.');
      project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);
      for (const file of ['DownloadIntents.swift', 'DownloadActivityWidget.swift', 'DownloadActivityAttributes.swift']) {
        const source = project.addSourceFile(`${targetName}/${file}`, { target: targetId }, group.uuid);
        if (file === 'DownloadIntents.swift') {
          const appSource = { ...source, uuid: project.generateUuid(), target: main.uuid };
          project.addToPbxBuildFileSection(appSource);
          project.addToPbxSourcesBuildPhase(appSource);
        }
      }
      // Compile the intents in the app as well: LiveActivityIntent executes there.
    }
    const configurations = project.pbxXCBuildConfigurationSection();
    const target = targets[targetId];
    const list = project.pbxXCConfigurationList()[target.buildConfigurationList];
    const mainList = project.pbxXCConfigurationList()[main.firstTarget.buildConfigurationList];
    for (const entry of list.buildConfigurations) {
      const configuration = configurations[entry.value];
      const parentEntry = mainList.buildConfigurations.find(item => configurations[item.value].name === configuration.name);
      const parent = configurations[parentEntry.value].buildSettings;
      Object.assign(configuration.buildSettings, {
        SWIFT_VERSION: '5.0', IPHONEOS_DEPLOYMENT_TARGET: '16.4',
        SWIFT_ACTIVE_COMPILATION_CONDITIONS: '"$(inherited) STRMIFY_WIDGET"',
        TARGETED_DEVICE_FAMILY: '"1,2"', APPLICATION_EXTENSION_API_ONLY: 'YES',
        CODE_SIGN_STYLE: 'Automatic', GENERATE_INFOPLIST_FILE: 'NO',
        INFOPLIST_FILE: `"${targetName}/${targetName}-Info.plist"`,
        MARKETING_VERSION: parent.MARKETING_VERSION || config.version,
        CURRENT_PROJECT_VERSION: parent.CURRENT_PROJECT_VERSION || '1',
      });
      if (parent.DEVELOPMENT_TEAM) configuration.buildSettings.DEVELOPMENT_TEAM = parent.DEVELOPMENT_TEAM;
    }
    return mod;
  });
};
