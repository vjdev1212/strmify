framework_path = File.join(__dir__, 'Frameworks/StrmifyRqbitCore.xcframework')
unless File.file?(File.join(framework_path, 'Info.plist'))
  raise 'Missing rqbit XCFramework. Run bash scripts/build-rqbit.sh ios before Expo prebuild or pod install.'
end
required_slices = ENV['RQBIT_IOS_DEVICE_ONLY'] == '1' ? %w[ios-arm64] : %w[ios-arm64 ios-arm64_x86_64-simulator]
required_slices.each do |slice|
  %w[libstrmify_rqbit.a Headers/strmify_rqbit.h Headers/module.modulemap].each do |file|
    unless File.file?(File.join(framework_path, slice, file))
      raise "Incomplete rqbit XCFramework (#{slice}/#{file}). Re-run bash scripts/build-rqbit.sh ios."
    end
  end
end

Pod::Spec.new do |s|
  s.name = 'StrmifyRqbit'
  s.version = '1.0.0'
  s.summary = 'Embedded rqbit runtime for Strmify'
  s.description = s.summary
  s.license = { :type => 'GPL-3.0', :file => '../../../LICENSE' }
  # The bundled rqbit core retains Apache-2.0; ship its license and credits below.
  s.author = 'Strmify'
  s.homepage = 'https://github.com/vjdev1212/strmify'
  s.source = { :git => 'https://github.com/vjdev1212/strmify.git' }
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.0'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift', 'Shared/*.swift'
  s.vendored_frameworks = 'Frameworks/StrmifyRqbitCore.xcframework'
  s.resource_bundles = {
    'StrmifyRqbitNotices' => ['../LICENSE-rqbit', '../THIRD_PARTY_NOTICES.md']
  }
  s.frameworks = 'Security', 'SystemConfiguration', 'ActivityKit', 'BackgroundTasks', 'UserNotifications'
  s.libraries = 'c++', 'resolv'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
