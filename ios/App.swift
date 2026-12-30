import AuthenticationServices
import Contacts
import CryptoKit
import LocalAuthentication
import Network
import Security
import StoreKit
import UIKit
import ImageIO
import WebKit

@main
class AppDelegate: UIResponder, UIApplicationDelegate {}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  let screen = InviteController()
  func scene(
    _ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions
  ) {
    guard let s = scene as? UIWindowScene else { return }
    let w = UIWindow(windowScene: s)
    w.rootViewController = screen
    window = w
    w.makeKeyAndVisible()
    screen.receiveLink(options.urlContexts.first?.url)
  }
  func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
    screen.receiveLink(contexts.first?.url)
  }
  func sceneWillResignActive(_ scene: UIScene) { screen.shield.isHidden = false }
  func sceneDidEnterBackground(_ scene: UIScene) {
    screen.backgrounded = true
    screen.finishInBackground()
    screen.emit("background")
  }
  func sceneDidBecomeActive(_ scene: UIScene) {
    if screen.backgrounded {
      screen.backgrounded = false
      screen.emit("foreground")
    }
    screen.shield.isHidden = true
  }
}

enum Vault {
  enum Failure: Error { case unavailable }
  static let file = FileManager.default.urls(
    for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("invites.bin")
  static func key(create: Bool) throws -> SymmetricKey {
    let item: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: Bundle.main.bundleIdentifier!,
      kSecAttrAccount as String: "local-v1",
    ]
    var query = item
    query[kSecReturnData as String] = true
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecSuccess, let data = result as? Data { return SymmetricKey(data: data) }
    guard status == errSecItemNotFound, create else { throw Failure.unavailable }
    let k = SymmetricKey(size: .bits256)
    var add = item
    add[kSecValueData as String] = k.withUnsafeBytes { Data($0) }
    add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
    guard SecItemAdd(add as CFDictionary, nil) == errSecSuccess else { throw Failure.unavailable }
    return k
  }
  static func load() throws -> String? {
    let data: Data
    do { data = try Data(contentsOf: file) } catch CocoaError.fileReadNoSuchFile { return nil }
    let clear = try AES.GCM.open(AES.GCM.SealedBox(combined: data), using: key(create: false))
    return String(decoding: clear, as: UTF8.self)
  }
  static func save(_ json: String) throws {
    var dir = file.deletingLastPathComponent()
    try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    var values = URLResourceValues()
    values.isExcludedFromBackup = true
    try dir.setResourceValues(values)
    let box = try AES.GCM.seal(Data(json.utf8), using: key(create: true))
    guard let encrypted = box.combined else { throw Failure.unavailable }
    try encrypted.write(to: file, options: [.atomic, .completeFileProtection])
  }
}

final class InviteController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate,
  ASWebAuthenticationPresentationContextProviding, UIDocumentPickerDelegate
{
  private var web: WKWebView!
  private let queue = DispatchQueue(label: "InviteAll.storage")
  private let start = Bundle.main.url(
    forResource: "index", withExtension: "html", subdirectory: "web")!
  var backgrounded = false
  private var loaded = false
  private var returnedCode: String?
  private var signIn: ASWebAuthenticationSession?
  private var planNetwork: NWPathMonitor?
  private var wasOnline: Bool?
  private var purchases: Task<Void, Never>?
  private var backupFile: URL?
  let shield = UIView()
  private var saving = UIBackgroundTaskIdentifier.invalid
  override func viewDidLoad() {
    super.viewDidLoad()
    let config = WKWebViewConfiguration()
    config.websiteDataStore = .nonPersistent()
    config.dataDetectorTypes = []
    config.userContentController.add(self, name: "invite")
    web = WKWebView(frame: .zero, configuration: config)
    web.navigationDelegate = self
    web.scrollView.contentInsetAdjustmentBehavior = .never
    web.scrollView.bounces = false
    web.translatesAutoresizingMaskIntoConstraints = false
    web.allowsLinkPreview = false
    // Match the bundled interface when the device appearance changes.
    view.backgroundColor = UIColor(named: "Canvas")
    view.addSubview(web)
    for edge in [UIRectEdge.left, .right] {
      let swipe = UIScreenEdgePanGestureRecognizer(target: self, action: #selector(edgeSwipe))
      swipe.edges = edge
      view.addGestureRecognizer(swipe)
      web.scrollView.panGestureRecognizer.require(toFail: swipe)
    }
    let safe = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
      web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
      web.topAnchor.constraint(equalTo: safe.topAnchor),
      web.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
    ])
    shield.backgroundColor = UIColor(named: "Canvas")
    let mark = UILabel()
    mark.text = "InviteAll"
    mark.font = .preferredFont(forTextStyle: .title2)
    mark.textColor = UIColor(named: "AccentColor")
    mark.translatesAutoresizingMaskIntoConstraints = false
    shield.addSubview(mark)
    NSLayoutConstraint.activate([
      mark.centerXAnchor.constraint(equalTo: shield.centerXAnchor),
      mark.centerYAnchor.constraint(equalTo: shield.centerYAnchor),
    ])
    shield.frame = view.bounds
    shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    shield.isHidden = true
    view.addSubview(shield)
    web.loadFileURL(start, allowingReadAccessTo: start.deletingLastPathComponent())
    NotificationCenter.default.addObserver(
      self, selector: #selector(sendTextSize), name: UIContentSizeCategory.didChangeNotification,
      object: nil)
    // Purchases approved later, refunded, or made on another device.
    purchases = Task { [weak self] in
      for await update in Transaction.updates {
        if case .verified(let transaction) = update { await transaction.finish() }
        await self?.reportStore()
      }
    }
  }
  // iPhone users expect a swipe from the edge to go back.
  @objc private func edgeSwipe(_ swipe: UIScreenEdgePanGestureRecognizer) {
    guard swipe.state == .ended else { return }
    let right = swipe.edges == .right
    let distance = swipe.translation(in: view).x * (right ? -1 : 1)
    let speed = swipe.velocity(in: view).x * (right ? -1 : 1)
    if distance > 60 || (distance > 20 && speed > 500) { emit("edge", right ? "right" : "left") }
  }
  // The web view ignores the phone's text size, so pass it on within what the layout fits.
  @objc private func sendTextSize() {
    let size = UIFontMetrics(forTextStyle: .body).scaledValue(for: 100)
    emit("textSize", Int(min(160, max(90, size))))
  }
  // Gives the last save time to finish, and hides the guest list before the app is shown again.
  func finishInBackground() {
    endBackgroundTask()
    saving = UIApplication.shared.beginBackgroundTask { [weak self] in self?.endBackgroundTask() }
    let current = saving
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in
      if self?.saving == current { self?.endBackgroundTask() }
    }
  }
  private func endBackgroundTask() {
    guard saving != .invalid else { return }
    UIApplication.shared.endBackgroundTask(saving)
    saving = .invalid
  }
  // Any app or page can open this link. The interface accepts only a code signed for this phone.
  func receiveLink(_ url: URL?) {
    guard let url, url.scheme == "app.inviteall.mobile" else { return }
    switch url.host {
    case "signin": returnedCode = "signin"
    case "activate":
      let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems
      guard let code = items?.first(where: { $0.name == "code" })?.value, code.count <= 300
      else { return }
      returnedCode = code
    default: return
    }
    deliverCode()
  }
  private func deliverCode() {
    guard loaded, let code = returnedCode else { return }
    returnedCode = nil
    emit("activation", code)
  }
  private static let productIDs = ["app.inviteall.mobile.pass", "app.inviteall.mobile.lifetime"]
  @discardableResult private func reportStore() async -> Bool {
    let products = (try? await Product.products(for: Self.productIDs)) ?? []
    var owned: [[String: Any]] = []
    for await entry in Transaction.currentEntitlements {
      if case .verified(let t) = entry, t.revocationDate == nil {
        owned.append(["id": t.productID, "time": t.purchaseDate.timeIntervalSince1970 * 1000])
      }
    }
    emit(
      "store",
      ["offers": products.map { ["id": $0.id, "price": $0.displayPrice] }, "owned": owned])
    return !owned.isEmpty
  }
  private func buy(_ id: String) async {
    guard Self.productIDs.contains(id),
      let product = try? await Product.products(for: [id]).first
    else {
      emit("purchase", "failed")
      return
    }
    do {
      switch try await product.purchase() {
      case .success(.verified(let transaction)):
        await transaction.finish()
        emit("purchase", "done")
      case .userCancelled: emit("purchase", "cancelled")
      case .pending: emit("purchase", "pending")
      default: emit("purchase", "failed")
      }
    } catch { emit("purchase", "failed") }
    await reportStore()
  }
  private func openSignIn(_ text: String?) {
    guard let text, let url = URL(string: text), url.scheme == "https",
      url.host == "pay.inviteall.app", url.port == nil, url.user == nil, url.password == nil,
      ["/connect", "/account"].contains(url.path)
    else {
      emit("signinFailed")
      return
    }
    let session = ASWebAuthenticationSession(url: url, callbackURLScheme: "app.inviteall.mobile") {
      [weak self] result, _ in
      DispatchQueue.main.async {
        self?.signIn = nil
        self?.receiveLink(result)
      }
    }
    session.presentationContextProvider = self
    signIn = session
    if !session.start() { emit("signinFailed") }
  }
  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
    view.window ?? ASPresentationAnchor()
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    loaded = false
    webView.loadFileURL(start, allowingReadAccessTo: start.deletingLastPathComponent())
  }
  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    decisionHandler(
      action.request.url == start && action.targetFrame?.isMainFrame == true ? .allow : .cancel)
  }
  func emit(_ event: String, _ data: Any? = nil) {
    guard web?.url == start else { return }
    web.callAsyncJavaScript(
      "receive(eventName,value)", arguments: ["eventName": event, "value": data ?? NSNull()],
      in: nil, in: .page, completionHandler: nil)
  }
  deinit { planNetwork?.cancel() }
  private func checkPlan(_ msg: [String: Any]) {
    guard let device = msg["device"] as? String, device.count == 24,
          let code = msg["code"] as? String, code.utf8.count <= 128,
          let nonce = msg["nonce"] as? String, nonce.count == 32 else { return }
    if planNetwork == nil {
      let monitor = NWPathMonitor()
      monitor.pathUpdateHandler = { [weak self] path in
        let online = path.status == .satisfied
        DispatchQueue.main.async {
          if self?.wasOnline == false && online { self?.emit("planOnline") }
          self?.wasOnline = online
        }
      }
      monitor.start(queue: .main)
      planNetwork = monitor
    }
    var request = URLRequest(url: URL(string: "https://pay.inviteall.app/plan/status")!)
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: ["code":code, "device":device, "nonce":nonce])
    let config = URLSessionConfiguration.ephemeral
    config.httpCookieStorage = nil
    config.urlCredentialStorage = nil
    config.urlCache = nil
    config.timeoutIntervalForResource = 13
    let session = URLSession(configuration: config, delegate: PlanNoRedirect(), delegateQueue: nil)
    session.dataTask(with: request) { [weak self] data, response, _ in
      var result = ["nonce":nonce]
      if (response as? HTTPURLResponse)?.statusCode == 200, let data, data.count <= 2048,
         let json = (try? JSONSerialization.jsonObject(with:data)) as? [String:String] {
        for field in ["status", "proof", "replacement"] { result[field] = json[field] }
      }
      DispatchQueue.main.async { [result] in self?.emit("planStatus", result) }
    }.resume()
    session.finishTasksAndInvalidate()
  }
  func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
    guard m.frameInfo.isMainFrame, web.url == start, let raw = m.body as? String,
      let msg = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any]
    else { return }
    switch msg["action"] as? String {
    case "linkCover":
      guard let id = msg["id"] as? String, let text = msg["url"] as? String,
            let url = URL(string: text), url.scheme == "https", url.port == nil,
            url.user == nil, url.password == nil, let host = url.host,
            host.range(of: #"^[a-z0-9.-]+\.[a-z][a-z0-9-]*$"#, options: .regularExpression) != nil
      else { return }
      CoverRequest(id: id, image: msg["image"] as? Bool == true) { [weak self] result in
        DispatchQueue.main.async { self?.emit("linkCover", result) }
      }.start(url)
    case "load":
      queue.async {
        do {
          let text = try Vault.load()
          DispatchQueue.main.async {
            self.sendTextSize()
            self.emit("loaded", text)
            // A link can start the app, so hold its code until the saved data is in place.
            self.loaded = true
            self.deliverCode()
          }
        } catch { DispatchQueue.main.async { self.emit("loadError") } }
      }
    case "save":
      guard let json = msg["json"] as? String else { return }
      queue.async {
        do {
          try Vault.save(json)
          DispatchQueue.main.async { self.emit("saved") }
        } catch { DispatchQueue.main.async { self.emit("saveError") } }
      }
    case "backup": saveBackup(msg)
    case "auth":
      let reason = (msg["ar"] as? Bool == true) ? "فتح قائمة الضيوف" : "Unlock your guest list"
      let context = LAContext()
      var problem: NSError?
      if !context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &problem),
        problem?.code == LAError.passcodeNotSet.rawValue
      {
        emit("auth", "none")
        return
      }
      context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in
        DispatchQueue.main.async { self.emit("auth", ok) }
      }
    case "feedback":
      switch msg["kind"] as? String {
      case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
      case "warning": UINotificationFeedbackGenerator().notificationOccurred(.warning)
      case "soft": UIImpactFeedbackGenerator(style: .soft).impactOccurred()
      default: UISelectionFeedbackGenerator().selectionChanged()
      }
    case "settings":
      if let settings = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(settings) }
    case "copy":
      if let text = msg["text"] as? String {
        UIPasteboard.general.setItems([["public.utf8-plain-text":text]], options:[.localOnly:true])
        emit("copied")
      }
    case "checkPlan": checkPlan(msg)
    case "store": Task { await reportStore() }
    case "buy":
      let id = msg["id"] as? String ?? ""
      Task { await buy(id) }
    case "restore":
      Task {
        do {
          try await AppStore.sync()
          let restored = await reportStore()
          emit("purchase", restored ? "restored" : "nothing")
        } catch StoreKitError.userCancelled {
          emit("purchase", "cancelled")
        } catch {
          emit("purchase", "restoreFailed")
        }
      }
    case "signin": openSignIn(msg["url"] as? String)
    case "contacts": importContacts()
    case "open":
      guard let n = msg["number"] as? String,
        n.range(of: "^[1-9][0-9]{6,14}$", options: .regularExpression) != nil,
        let text = msg["text"] as? String
      else {
        emit("failed")
        return
      }
      var url = URLComponents()
      url.scheme = (msg["business"] as? Bool == true) ? "whatsapp-smb" : "whatsapp"
      url.host = "send"
      url.queryItems = [
        URLQueryItem(name: "phone", value: n), URLQueryItem(name: "text", value: text),
      ]
      url.percentEncodedQuery = url.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
      guard let dest = url.url, UIApplication.shared.canOpenURL(dest) else {
        emit("failed")
        return
      }
      UIApplication.shared.open(dest, options: [:]) { ok in if !ok { self.emit("failed") } }
    default: break
    }
  }
  // A backup arrives encrypted. A guest status file does not. The user picks where it goes.
  private func saveBackup(_ msg: [String: Any]) {
    guard let text = msg["text"] as? String, let name = msg["name"] as? String,
      name.range(of: "^[A-Za-z0-9-]+\\.(json|csv)$", options: .regularExpression) != nil
    else { return }
    let file = FileManager.default.temporaryDirectory.appendingPathComponent(name)
    let kind = name.hasSuffix(".csv") ? "export" : "backup"
    do { try Data(text.utf8).write(to: file, options: [.atomic, .completeFileProtection]) } catch {
      emit(kind, "failed")
      return
    }
    backupFile = file
    let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
    picker.delegate = self
    present(picker, animated: true)
  }
  private func finishBackup(_ result: String) {
    guard let file = backupFile else { return }
    try? FileManager.default.removeItem(at: file)
    backupFile = nil
    emit(file.pathExtension == "csv" ? "export" : "backup", result)
  }
  func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
    finishBackup("saved")
  }
  func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
    finishBackup("cancelled")
  }
  private func importContacts() {
    let store = CNContactStore()
    store.requestAccess(for: .contacts) { allowed, _ in
      guard allowed else {
        DispatchQueue.main.async { self.emit("denied") }
        return
      }
      DispatchQueue.global(qos: .userInitiated).async {
        let keys: [CNKeyDescriptor] = [
          CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
          CNContactPhoneNumbersKey as CNKeyDescriptor,
        ]
        let request = CNContactFetchRequest(keysToFetch: keys)
        var rows: [[String: Any]] = []
        do {
          try store.enumerateContacts(with: request) { c, _ in
            if !c.phoneNumbers.isEmpty {
              rows.append([
                "name": CNContactFormatter.string(from: c, style: .fullName) ?? "",
                "phones": c.phoneNumbers.map { $0.value.stringValue },
              ])
            }
          }
          DispatchQueue.main.async { self.emit("contacts", rows) }
        } catch { DispatchQueue.main.async { self.emit("denied") } }
      }
    }
  }
}

private final class PlanNoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask,
                  willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}

// A separate ephemeral session keeps invitation hosts outside the WebView.
// Return redirects to the shared URL validator before making another request.
private final class CoverRequest: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private let image: Bool
  private let completion: ([String: String]) -> Void
  private let limit: Int
  private var body = Data()
  private var result: [String: String]
  private var accepted = false

  init(id: String, image: Bool, completion: @escaping ([String: String]) -> Void) {
    self.image = image
    self.completion = completion
    limit = image ? 5 * 1024 * 1024 : 256 * 1024
    result = ["id": id]
  }

  func start(_ url: URL) {
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 6
    config.timeoutIntervalForResource = 12
    config.httpCookieStorage = nil
    config.urlCredentialStorage = nil
    config.urlCache = nil
    config.httpAdditionalHeaders = ["Accept": image ? "image/*" : "text/html,application/xhtml+xml"]
    URLSession(configuration: config, delegate: self, delegateQueue: nil).dataTask(with: url).resume()
  }

  func urlSession(_ session: URLSession, task: URLSessionTask,
                  willPerformHTTPRedirection response: HTTPURLResponse,
                  newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    result["redirect"] = request.url?.absoluteString
    completionHandler(nil)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask,
                  didReceive response: URLResponse,
                  completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    accepted = (response as? HTTPURLResponse)?.statusCode == 200 &&
      (!image || response.expectedContentLength <= Int64(limit))
    completionHandler(accepted ? .allow : .cancel)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard accepted else { return }
    let remaining = limit - body.count
    body.append(data.prefix(remaining))
    if data.count > remaining || (!image && body.count == limit) {
      if image { accepted = false }
      dataTask.cancel()
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    defer { session.finishTasksAndInvalidate(); completion(result) }
    guard accepted, !body.isEmpty else { return }
    if !image {
      result["data"] = String(decoding: body, as: UTF8.self)
      return
    }
    let options = [
      kCGImageSourceCreateThumbnailFromImageAlways: true,
      kCGImageSourceCreateThumbnailWithTransform: true,
      kCGImageSourceThumbnailMaxPixelSize: 1000
    ] as CFDictionary
    guard error == nil, let source = CGImageSourceCreateWithData(body as CFData, nil),
          let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, options)
    else { return }
    result["data"] = UIImage(cgImage: thumbnail).jpegData(compressionQuality: 0.8)?.base64EncodedString()
  }
}
