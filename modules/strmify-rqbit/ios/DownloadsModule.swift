import ExpoModulesCore
import UIKit

public final class DownloadsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("StrmifyDownloads")
    Events("onPreparationExpired", "onDownloadsChanged")
    AsyncFunction("setAppearance") { (style: String) in
      DownloadCoordinator.shared.setAppearance(style)
    }.runOnQueue(.main)
    OnCreate {
      DispatchQueue.main.async {
        DownloadCoordinator.shared.onPreparationExpired = { [weak self] id in
          self?.sendEvent("onPreparationExpired", ["id": id])
        }
        DownloadCoordinator.shared.onDownloadsChanged = { [weak self] in
          self?.sendEvent("onDownloadsChanged", [:])
        }
      }
    }
    AsyncFunction("list") { () throws -> String in
      try DownloadCoordinator.shared.snapshot()
    }.runOnQueue(.main)
    AsyncFunction("startDirect") { (payload: String) async throws in
      try await DownloadCoordinator.shared.startDirect(payload)
    }
    AsyncFunction("beginPreparation") { (id: String, title: String) in
      DownloadCoordinator.shared.beginPreparation(id: id, title: title)
    }.runOnQueue(.main)
    AsyncFunction("endPreparation") { (id: String) in
      DownloadCoordinator.shared.endPreparation(id: id)
    }.runOnQueue(.main)
    AsyncFunction("forgetTorrent") { (hash: String) in
      DownloadCoordinator.shared.forgetTorrent(hash)
    }.runOnQueue(.main)
    AsyncFunction("registerTorrent") { (payload: String) throws in
      try DownloadCoordinator.shared.registerTorrent(payload)
    }.runOnQueue(.main)
    AsyncFunction("action") { (id: String, action: String) async throws in
      try await DownloadActions.perform(id: id, action: action)
    }
    AsyncFunction("authorizeNotifications") { () async throws -> Bool in
      try await DownloadCoordinator.authorizeNotifications()
    }
    // Transfers belong to the application, not to a React/Expo runtime instance.
  }
}

public final class DownloadsAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func applicationDidBecomeActive(_ application: UIApplication) {
    DownloadCoordinator.shared.becameActive()
  }

  public func applicationDidEnterBackground(_ application: UIApplication) {
    DownloadCoordinator.shared.enteredBackground()
  }

  public func application(_ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    DownloadCoordinator.shared.restore()
    return false
  }

  public func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String,
    completionHandler: @escaping () -> Void
  ) {
    guard identifier == DownloadCoordinator.sessionIdentifier else { completionHandler(); return }
    DownloadCoordinator.shared.backgroundCompletion = completionHandler
    DownloadCoordinator.shared.restore()
  }
}

public enum DownloadActions {
  @MainActor public static func perform(id: String, action: String) async throws {
    try await DownloadCoordinator.shared.action(id: id, action: action)
  }
}
