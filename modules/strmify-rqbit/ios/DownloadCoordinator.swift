import ActivityKit
import BackgroundTasks
import Foundation
import UIKit
import UserNotifications

// Mutable state is confined to the main queue, including URLSession delegates.
final class DownloadCoordinator: NSObject, URLSessionDownloadDelegate, UNUserNotificationCenterDelegate {
  static let shared = DownloadCoordinator()
  static let sessionIdentifier = "com.vijayyuvi.strmify.downloads"
  private var records: [String: DownloadRecord] = [:]
  private var tasks: [String: URLSessionDownloadTask] = [:]
  private var changing = Set<String>()
  private var lastProgress: [String: (Date, Int64)] = [:]
  private var restored = false
  private var reconciled = false
  private var readyWaiters: [CheckedContinuation<Void, Never>] = []
  private var restoreFailure: Error?
  private var timer: Timer?
  private var directProgressTimer: Timer?
  private var polling = false
  private var notificationStates: [String: String] = [:]
  func setAppearance(_ style: String) {
    guard ["automatic", "light", "dark"].contains(style) else { return }
    UserDefaults.standard.set(style, forKey: "downloadActivityAppearance")
    publish()
  }
  private var base: URL?
  private var continuedTask: BGTask?
  private var continuedDownloadIDs = Set<String>()
  private var continuedIdentifier: String?
  private var attemptedContinuedProcessing = false
  private var finiteTask: UIBackgroundTaskIdentifier = .invalid
  private weak var previousNotificationDelegate: UNUserNotificationCenterDelegate?
  var backgroundCompletion: (() -> Void)?
  var onPreparationExpired: ((String) -> Void)?
  var onDownloadsChanged: (() -> Void)?
  private lazy var session: URLSession = {
    let configuration = URLSessionConfiguration.background(withIdentifier: Self.sessionIdentifier)
    configuration.isDiscretionary = false
    configuration.sessionSendsLaunchEvents = true
    configuration.waitsForConnectivity = true
    configuration.httpMaximumConnectionsPerHost = 3
    return URLSession(configuration: configuration, delegate: self, delegateQueue: .main)
  }()
  private var store: URL {
    get throws {
      let root = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask,
        appropriateFor: nil, create: true).appendingPathComponent("StrmifyDownloads", isDirectory: true)
      try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
      var directory = root
      var values = URLResourceValues(); values.isExcludedFromBackup = true
      try directory.setResourceValues(values)
      return root.appendingPathComponent("downloads.json")
    }
  }

  func restore() {
    guard !restored else { return }
    restored = true
    do {
      let location = try store
      if FileManager.default.fileExists(atPath: location.path) {
        let saved = try JSONDecoder().decode([DownloadRecord].self, from: Data(contentsOf: location))
        for var record in saved {
          if !record.isDirect && record.hash == nil { continue }
          if !record.isDirect && record.state == "downloading" {
            record.state = "paused"; record.speed = 0; record.detail = "Open Strmify to resume"
          }
          records[record.id] = record
          if record.state == "completed" || record.state == "cancelled" {
            notificationStates[record.id] = notificationState(for: record)
          }
        }
      }
    } catch { restoreFailure = error }
    let center = UNUserNotificationCenter.current()
    previousNotificationDelegate = center.delegate
    center.delegate = self
    center.getNotificationCategories { categories in
      center.setNotificationCategories(Set(categories.filter { $0.identifier != "STRMIFY_DOWNLOAD" }).union([
        UNNotificationCategory(identifier: "STRMIFY_DOWNLOAD", actions: [], intentIdentifiers: [])
      ]))
    }
    session.getAllTasks { allTasks in
      DispatchQueue.main.async {
        for task in allTasks {
          guard let task = task as? URLSessionDownloadTask, let id = task.taskDescription,
            self.records[id]?.isDirect == true, task.state == .running || task.state == .suspended else { continue }
          self.tasks[id] = task
        }
        for (id, record) in self.records where record.isDirect && record.state == "downloading" && self.tasks[id] == nil {
          self.records[id]?.state = "paused"
          self.records[id]?.speed = 0
        }
        self.reconciled = true
        self.readyWaiters.forEach { $0.resume() }; self.readyWaiters.removeAll()
        self.publish()
      }
    }
  }

  static func authorizeNotifications() async throws -> Bool {
    try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
  }

  func snapshot() throws -> String {
    restore()
    if restoreFailure != nil { throw DownloadFailure.unavailable }
    // Never send credentials or resume blobs across the progress bridge.
    let rows: [[String: Any]] = records.values.map {
      ["id": $0.id, "state": $0.state, "bytes": $0.bytes, "total": $0.total,
       "speed": $0.speed, "detail": $0.detail]
    }
    return String(decoding: try JSONSerialization.data(withJSONObject: rows), as: UTF8.self)
  }

  @MainActor private func ready() async {
    restore()
    if !reconciled { await withCheckedContinuation { readyWaiters.append($0) } }
  }

  @MainActor func startDirect(_ payload: String) async throws {
    await ready()
    restore()
    guard restoreFailure == nil else { throw DownloadFailure.unavailable }
    var input = try JSONDecoder().decode(DownloadRecord.self, from: Data(payload.utf8))
    guard input.id.hasPrefix("direct:"), let rawURL = input.url, let url = URL(string: rawURL),
      ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
      let host = url.host, !host.isEmpty,
      let filename = input.filename, filename.range(of: "^direct-[0-9]+\\.[a-z0-9]+$", options: .regularExpression) != nil
    else { throw DownloadFailure.invalid }
    if tasks[input.id] != nil { return }
    guard !changing.contains(input.id) else { throw DownloadFailure.busy }
    guard tasks.count < 3 else { throw DownloadFailure.busy }
    if let old = records[input.id], old.state != "cancelled" { input = old }
    if input.state == "completed" { return }
    guard input.headers?.allSatisfy({ name, value in
      name.range(of: "^[!#$%&'*+.^_`|~0-9A-Za-z-]+$", options: .regularExpression) != nil &&
        value.rangeOfCharacter(from: CharacterSet(charactersIn: "\r\n\0")) == nil
    }) ?? true else { throw DownloadFailure.invalid }
    let task: URLSessionDownloadTask
    // Resume blobs are opaque system property lists. Reject damaged/legacy blobs
    // before handing them to Foundation's native resume-data deserializer.
    if let data = input.resumeData,
      let resume = (try? PropertyListSerialization.propertyList(from: data, options: [], format: nil)) as? [String: Any],
      resume["NSURLSessionResumeInfoVersion"] is NSNumber {
      task = session.downloadTask(withResumeData: data)
    } else {
      var request = URLRequest(url: url)
      request.allHTTPHeaderFields = input.headers
      task = session.downloadTask(with: request)
      input.bytes = 0; input.total = 0
      input.resumeData = nil
    }
    task.taskDescription = input.id
    input.state = "downloading"; input.detail = "Downloading"; input.speed = 0
    records[input.id] = input
    tasks[input.id] = task
    do { try persist() }
    catch {
      tasks.removeValue(forKey: input.id); task.cancel()
      records[input.id]?.state = "error"
      throw DownloadFailure.unavailable
    }
    task.resume()
    observeDirectProgress()
    beginContinuedProcessing()
    publish()
  }

  private func observeDirectProgress() {
    guard directProgressTimer == nil else { return }
    directProgressTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { [weak self] _ in
      guard let self else { return }
      guard !self.tasks.isEmpty else {
        self.directProgressTimer?.invalidate(); self.directProgressTimer = nil
        return
      }
      for (id, task) in self.tasks where !self.changing.contains(id) {
        guard self.records[id]?.state == "downloading" else { continue }
        let received = max(self.records[id]?.bytes ?? 0, task.countOfBytesReceived)
        self.records[id]?.bytes = received
        if task.countOfBytesExpectedToReceive > 0 {
          self.records[id]?.total = task.countOfBytesExpectedToReceive
        }
      }
      self.publish()
    }
  }

  func registerTorrent(_ payload: String) throws {
    restore()
    guard restoreFailure == nil else { throw DownloadFailure.unavailable }
    var input = try JSONDecoder().decode(DownloadRecord.self, from: Data(payload.utf8))
    guard let hash = input.hash, hash.range(of: "^[a-fA-F0-9]{40}$", options: .regularExpression) != nil,
      let index = input.fileIdx, index >= 0, input.id == "torrent:\(hash):\(index)",
      let rawURL = input.url, let url = URL(string: rawURL), url.scheme == "http", url.host == "127.0.0.1"
    else { throw DownloadFailure.invalid }
    base = url
    input.url = nil
    if let old = records[input.id], old.state != "cancelled" {
      if input.state != "downloading" { input.state = old.state }
      input.bytes = old.bytes
    }
    records[input.id] = input
    if input.state == "downloading" { attemptedContinuedProcessing = false }
    try persist()
    startPolling()
    beginContinuedProcessing()
  }

  @MainActor func action(id: String, action: String) async throws {
    await ready()
    guard let record = records[id] else { throw DownloadFailure.missing }
    guard !changing.contains(id) else { throw DownloadFailure.busy }
    if action == "resume" {
      if record.isDirect {
        try await startDirect(String(decoding: JSONEncoder().encode(record), as: UTF8.self))
      } else {
        // Wait for engine registration without requiring foreground presentation.
        for _ in 0..<100 where base == nil {
          try await Task.sleep(nanoseconds: 100_000_000)
        }
        try await torrentAction(record, verb: "start")
        updateHash(record.hash, state: "downloading", detail: "Downloading")
        attemptedContinuedProcessing = false
        beginContinuedProcessing(); startPolling(); publish()
      }
      return
    }
    guard action == "pause" || action == "cancel" else { throw DownloadFailure.invalid }
    changing.insert(id)
    defer { changing.remove(id) }
    if let task = tasks[id] {
      let data: Data? = await withCheckedContinuation { continuation in
        task.cancel { data in continuation.resume(returning: data) }
      }
      tasks.removeValue(forKey: id)
      records[id]?.resumeData = data
      records[id]?.state = "paused"; records[id]?.speed = 0
    } else if !record.isDirect {
      // Multiple selected episodes share one rqbit torrent; pausing affects the torrent.
      try await torrentAction(record, verb: "pause")
      updateHash(record.hash, state: "paused", detail: "Paused")
    }
    if action == "cancel" {
      // Cancel keeps torrent data; permanent deletion is available in the app.
      records[id]?.state = "cancelled"
      records[id]?.resumeData = nil
      if record.isDirect { try? FileManager.default.removeItem(at: destination(record)) }
    }
    records[id]?.detail = action == "cancel" ? "Cancelled" : "Paused"
    publish()
    finishContinuedIfIdle()
  }

  private func torrentAction(_ record: DownloadRecord, verb: String) async throws {
    guard let base = base, let hash = record.hash else { throw DownloadFailure.missing }
    var request = URLRequest(url: base.appendingPathComponent("torrents/\(hash)/\(verb)"))
    request.httpMethod = "POST"; request.timeoutInterval = 15
    let (_, response) = try await URLSession.shared.data(for: request)
    guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else { throw DownloadFailure.invalid }
  }

  private func updateHash(_ hash: String?, state: String, detail: String) {
    for id in records.keys where records[id]?.hash == hash && records[id]?.isDirect == false && records[id]?.state != "completed" {
      records[id]?.state = state; records[id]?.detail = detail; records[id]?.speed = 0
    }
  }

  private func destination(_ record: DownloadRecord) throws -> URL {
    guard let filename = record.filename, filename.range(of: "^direct-[0-9]+\\.[a-z0-9]+$", options: .regularExpression) != nil else { throw DownloadFailure.invalid }
    let root = try FileManager.default.url(for: .documentDirectory, in: .userDomainMask,
      appropriateFor: nil, create: true).appendingPathComponent("downloads", isDirectory: true)
    try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    var directory = root
    var values = URLResourceValues(); values.isExcludedFromBackup = true
    try directory.setResourceValues(values)
    return root.appendingPathComponent(filename)
  }

  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask,
    didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64
  ) {
    guard let id = downloadTask.taskDescription, !changing.contains(id), records[id] != nil else { return }
    let now = Date()
    let previous = lastProgress[id] ?? (now, totalBytesWritten)
    records[id]?.bytes = totalBytesWritten
    if totalBytesExpectedToWrite > 0 { records[id]?.total = totalBytesExpectedToWrite }
    if now.timeIntervalSince(previous.0) >= 1 {
      records[id]?.speed = Double(max(0, totalBytesWritten - previous.1)) / now.timeIntervalSince(previous.0)
      lastProgress[id] = (now, totalBytesWritten); publish()
    } else if lastProgress[id] == nil { lastProgress[id] = previous }
  }

  func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
    guard let id = downloadTask.taskDescription, let record = records[id], !changing.contains(id),
      record.state == "downloading" else { return }
    do {
      guard let response = downloadTask.response as? HTTPURLResponse, (200..<300).contains(response.statusCode),
        !(response.mimeType.map { $0.contains("text/html") || $0.contains("json") || $0.contains("mpegurl") || $0.contains("dash+xml") } ?? false)
      else { throw DownloadFailure.invalid }
      let size = (try FileManager.default.attributesOfItem(atPath: location.path)[.size] as? NSNumber)?.int64Value ?? 0
      guard size > 0 else { throw DownloadFailure.invalid }
      let target = try destination(record)
      if FileManager.default.fileExists(atPath: target.path) { try FileManager.default.removeItem(at: target) }
      try FileManager.default.moveItem(at: location, to: target)
      records[id]?.state = "completed"; records[id]?.bytes = size; records[id]?.total = size
      records[id]?.speed = 0; records[id]?.resumeData = nil; records[id]?.detail = "Download complete"
    } catch {
      records[id]?.state = "error"; records[id]?.detail = "Download failed. Resume to retry."
    }
    tasks.removeValue(forKey: id); publish()
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    guard let id = task.taskDescription, tasks[id] === task || !reconciled,
      !changing.contains(id), let error = error as NSError?, records[id] != nil else { return }
    tasks.removeValue(forKey: id)
    records[id]?.resumeData = error.userInfo["NSURLSessionDownloadTaskResumeData"] as? Data
    records[id]?.state = "error"; records[id]?.speed = 0; records[id]?.detail = "Download interrupted. Resume to retry."
    publish()
  }

  func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
    let completion = backgroundCompletion; backgroundCompletion = nil; completion?()
  }

  private func persist() throws {
    try JSONEncoder().encode(Array(records.values)).write(to: store, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
  }

  private func publish() {
    guard restoreFailure == nil else { return }
    do { try persist() } catch { restoreFailure = error }
    onDownloadsChanged?()
    for record in records.values { updateActivity(record) }
    updateContinuedProgress()
    finishContinuedIfIdle()
  }

  private func updateActivity(_ record: DownloadRecord) {
    guard record.hash != nil || record.isDirect else { return }
    let state = DownloadActivityAttributes.ContentState(title: String(record.title.prefix(120)), state: record.state,
      bytes: record.bytes, total: record.total, detail: String(record.detail.prefix(180)),
      downloadSpeed: record.state == "downloading" ? record.speed : 0,
      uploadSpeed: record.isDirect ? nil : (record.state == "downloading" ? record.uploadSpeed : 0),
      displayName: record.displayName.map { String($0.prefix(180)) },
      appearance: UserDefaults.standard.string(forKey: "downloadActivityAppearance"))
    let content = ActivityContent(state: state, staleDate: record.state == "downloading" ? Date().addingTimeInterval(60) : nil)
    let existing = Activity<DownloadActivityAttributes>.activities.first { $0.attributes.id == record.id }
    let ended = record.state == "completed" || record.state == "cancelled"
    if let existing = existing {
      Task {
        if ended { await existing.end(content, dismissalPolicy: .after(Date().addingTimeInterval(60))) }
        else { await existing.update(content) }
      }
    } else if !ended && record.state == "downloading" && UIApplication.shared.applicationState == .active &&
      Bundle.main.object(forInfoDictionaryKey: "NSSupportsLiveActivities") as? Bool == true &&
      ActivityAuthorizationInfo().areActivitiesEnabled {
      _ = try? Activity.request(attributes: DownloadActivityAttributes(id: record.id), content: content, pushType: nil)
    }
    // A normal notification is a fallback for people who disable Live Activities.
    let progressPercent = record.total > 0 ? Int(min(100, max(0, Double(record.bytes) / Double(record.total) * 100))) : nil
    let notificationFingerprint = notificationState(for: record)
    if (record.state != "downloading" || existing == nil) && notificationStates[record.id] != notificationFingerprint {
      notificationStates[record.id] = notificationFingerprint
      let notification = UNMutableNotificationContent()
      notification.title = record.title
      notification.subtitle = String((record.displayName ?? "").prefix(180))
      notification.body = progressPercent.map { "\(record.detail) · \($0)%" } ?? record.detail
      notification.categoryIdentifier = "STRMIFY_DOWNLOAD"
      notification.userInfo = ["downloadId": record.id]
      UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: record.id, content: notification, trigger: nil))
    }
  }

  private func notificationState(for record: DownloadRecord) -> String {
    let progressPercent = record.total > 0 ? Int(min(100, max(0, Double(record.bytes) / Double(record.total) * 100))) : nil
    return "\(record.state):\(record.detail):\(progressPercent ?? -1)"
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    if response.notification.request.content.categoryIdentifier == "STRMIFY_DOWNLOAD",
      response.actionIdentifier == UNNotificationDefaultActionIdentifier {
      Task { @MainActor in
        if let url = URL(string: "strmify://library?section=downloads") { await UIApplication.shared.open(url) }
        completionHandler()
      }
      return
    }
    guard let id = response.notification.request.content.userInfo["downloadId"] as? String,
      ["pause", "resume", "cancel"].contains(response.actionIdentifier) else {
      if let delegate = previousNotificationDelegate,
        delegate.responds(to: #selector(userNotificationCenter(_:didReceive:withCompletionHandler:))) {
        delegate.userNotificationCenter?(center, didReceive: response, withCompletionHandler: completionHandler)
      } else { completionHandler() }
      return
    }
    Task { @MainActor in
      if response.actionIdentifier == "cancel" {
        var url = URLComponents()
        url.scheme = "strmify"; url.host = "stream"; url.path = "/download-action"
        url.queryItems = [URLQueryItem(name: "id", value: id), URLQueryItem(name: "action", value: "cancel")]
        if let destination = url.url { await UIApplication.shared.open(destination) }
        completionHandler()
        return
      }
      do { try await action(id: id, action: response.actionIdentifier) }
      catch { records[id]?.detail = "Action failed. Open Strmify to retry."; publish() }
      completionHandler()
    }
  }

  func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    if notification.request.content.categoryIdentifier == "STRMIFY_DOWNLOAD" { completionHandler([]) }
    else if let delegate = previousNotificationDelegate,
      delegate.responds(to: #selector(userNotificationCenter(_:willPresent:withCompletionHandler:))) {
      delegate.userNotificationCenter?(center, willPresent: notification, withCompletionHandler: completionHandler)
    } else { completionHandler([]) }
  }
}

extension DownloadCoordinator {
  func forgetTorrent(_ hash: String) {
    for id in records.keys where records[id]?.hash == hash { records[id]?.state = "cancelled" }
    publish(); finishContinuedIfIdle()
  }

  func beginPreparation(id: String, title: String) {
    restore()
    records[id] = DownloadRecord(id: id, title: title, state: "downloading", detail: "Finding torrent peers")
    attemptedContinuedProcessing = false
    beginContinuedProcessing(); publish()
  }

  func endPreparation(id: String) {
    records[id]?.state = "cancelled"
    publish(); records.removeValue(forKey: id); finishContinuedIfIdle()
  }
  func becameActive() {
    restore()
    observeDirectProgress()
    // Other notification integrations can replace the delegate after launch.
    let center = UNUserNotificationCenter.current()
    if center.delegate !== self {
      previousNotificationDelegate = center.delegate
      center.delegate = self
    }
    attemptedContinuedProcessing = false
    startPolling()
    beginContinuedProcessing()
    publish()
  }

  func enteredBackground() {
    guard hasActiveTorrents, continuedIdentifier == nil, finiteTask == .invalid else { return }
    // Older iOS versions only grant a short, system-controlled finishing window.
    finiteTask = UIApplication.shared.beginBackgroundTask(withName: "Finish torrent transfer") {
      Task { @MainActor in await self.pauseForExpiration() }
    }
  }

  private var hasActiveTorrents: Bool {
    records.values.contains { !$0.isDirect && $0.state == "downloading" }
  }

  private var hasActiveDownloads: Bool {
    records.values.contains { $0.state == "downloading" }
  }

  private func beginContinuedProcessing() {
    guard hasActiveDownloads, continuedIdentifier == nil, !attemptedContinuedProcessing,
      UIApplication.shared.applicationState == .active else { return }
    attemptedContinuedProcessing = true
    continuedDownloadIDs = Set(records.values.filter { $0.state == "downloading" }.map(\.id))
    #if compiler(>=6.2)
    if #available(iOS 26.0, *) {
      let identifier = "\(Bundle.main.bundleIdentifier ?? "com.vijayyuvi.strmify").torrent-downloads.\(UUID().uuidString)"
      let registered = BGTaskScheduler.shared.register(forTaskWithIdentifier: identifier, using: .main) { task in
        guard let task = task as? BGContinuedProcessingTask else { task.setTaskCompleted(success: false); return }
        self.continuedTask = task
        task.progress.totalUnitCount = 1000
        task.expirationHandler = { Task { @MainActor in await self.pauseForExpiration() } }
        self.startPolling()
        self.updateContinuedProgress()
      }
      guard registered else { markForegroundOnly(); return }
      let request = BGContinuedProcessingTaskRequest(identifier: identifier, title: "Downloads", subtitle: "Downloading selected files")
      request.strategy = .fail
      do { continuedIdentifier = identifier; try BGTaskScheduler.shared.submit(request) }
      catch { continuedIdentifier = nil; markForegroundOnly() }
      return
    }
    #endif
    markForegroundOnly()
  }

  private func markForegroundOnly() {
    for id in records.keys where records[id]?.isDirect == false && records[id]?.state == "downloading" {
      records[id]?.detail = "Background time limited. Open Strmify to continue."
    }
    publish()
  }

  @MainActor private func pauseForExpiration() async {
    // Capture the task before awaiting network I/O; always finish the OS callback.
    let task = continuedTask
    continuedTask = nil; continuedIdentifier = nil
    let active = records.values.filter { !$0.isDirect && $0.state == "downloading" }
    var paused = Set<String>()
    for record in active {
      guard let hash = record.hash else {
        records[record.id]?.state = "paused"; records[record.id]?.detail = "Open Strmify to finish finding peers"
        onPreparationExpired?(record.id)
        continue
      }
      guard paused.insert(hash).inserted else { continue }
      do {
        try await torrentAction(record, verb: "pause")
        updateHash(hash, state: "paused", detail: "iOS stopped background processing. Resume to continue.")
      } catch { updateHash(hash, state: "error", detail: "Background time expired. Open Strmify to retry.") }
    }
    publish()
    task?.setTaskCompleted(success: false)
    if finiteTask != .invalid { UIApplication.shared.endBackgroundTask(finiteTask); finiteTask = .invalid }
  }

  private func finishContinuedIfIdle() {
    guard !hasActiveDownloads else { return }
    continuedTask?.setTaskCompleted(success: true); continuedTask = nil
    if let identifier = continuedIdentifier { BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: identifier) }
    continuedIdentifier = nil
    continuedDownloadIDs.removeAll()
    if finiteTask != .invalid { UIApplication.shared.endBackgroundTask(finiteTask); finiteTask = .invalid }
    timer?.invalidate(); timer = nil
  }

  private func updateContinuedProgress() {
    #if compiler(>=6.2)
    if #available(iOS 26.0, *), let task = continuedTask as? BGContinuedProcessingTask {
      continuedDownloadIDs.formUnion(records.values.filter { $0.state == "downloading" }.map(\.id))
      let downloads = records.values.filter { continuedDownloadIDs.contains($0.id) && ($0.state == "downloading" || $0.state == "completed") }
      let total = downloads.reduce(0.0) { $0 + Double(max(0, $1.total)) }
      let bytes = downloads.reduce(0.0) { $0 + Double(min(max(0, $1.bytes), max(0, $1.total))) }
      task.progress.completedUnitCount = total > 0 ? min(1000, Int64(bytes / total * 1000)) : 0
      task.updateTitle("Downloads", subtitle: total > 0
        ? "\(Int(task.progress.fractionCompleted * 100))% downloaded" : "Downloading selected files")
    }
    #endif
  }

  private func startPolling() {
    guard base != nil, timer == nil else { return }
    timer = Timer.scheduledTimer(withTimeInterval: 3, repeats: true) { _ in
      Task { @MainActor in await self.pollTorrents() }
    }
    Task { @MainActor in await pollTorrents() }
  }

  @MainActor private func pollTorrents() async {
    guard !polling, let base = base else { return }
    polling = true
    defer { polling = false }
    let hashes = Set(records.values.filter { !$0.isDirect && $0.state != "cancelled" }.compactMap(\.hash))
    for hash in hashes {
      do {
        var request = URLRequest(url: base.appendingPathComponent("torrents/\(hash)/stats/v1"))
        request.timeoutInterval = 8
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let response = response as? HTTPURLResponse, response.statusCode == 200 else { continue }
        let stats = try JSONDecoder().decode(TorrentDownloadStats.self, from: data)
        for id in records.keys where records[id]?.hash == hash {
          guard let record = records[id], record.state != "cancelled", !changing.contains(id) else { continue }
          let bytes = record.fileIdx.flatMap { index in stats.file_progress.flatMap { $0.indices.contains(index) ? $0[index] : nil } } ?? (stats.finished ? record.total : 0)
          records[id]?.bytes = min(bytes, record.total > 0 ? record.total : bytes)
          let complete = record.total > 0 && bytes >= record.total
          records[id]?.state = complete ? "completed" : stats.state == "live" ? "downloading" : stats.state == "initializing" ? "downloading" : stats.state
          records[id]?.speed = complete || stats.state != "live" ? 0 : (stats.live?.download_speed.mbps ?? 0) * 1024 * 1024
          records[id]?.uploadSpeed = stats.state == "live" ? (stats.live?.upload_speed?.mbps ?? 0) * 1024 * 1024 : 0
          if complete { records[id]?.detail = "Download complete" }
          else if stats.state == "paused" && record.state != "paused" { records[id]?.detail = "Paused" }
          else if stats.state == "error" { records[id]?.detail = "Torrent error. Open Strmify to retry." }
          else if continuedIdentifier != nil { records[id]?.detail = "Downloading" }
        }
      } catch {
        // Do not fabricate completion or discard resumable torrent data on a transient error.
        for id in records.keys where records[id]?.hash == hash {
          records[id]?.detail = "Waiting for torrent engine"
        }
      }
    }

    publish()
    beginContinuedProcessing()
    finishContinuedIfIdle()
  }
}

private struct TorrentDownloadStats: Decodable {
  struct Speed: Decodable { var mbps: Double }
  struct Live: Decodable { var download_speed: Speed; var upload_speed: Speed? }
  var state: String
  var progress_bytes: Int64
  var finished: Bool
  var file_progress: [Int64]?
  var live: Live?
}
