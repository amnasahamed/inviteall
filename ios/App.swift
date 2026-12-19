import Contacts
import CryptoKit
import LocalAuthentication
import Security
import UIKit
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
  }
  func sceneWillResignActive(_ scene: UIScene) { screen.shield.isHidden = false }
  func sceneDidEnterBackground(_ scene: UIScene) {
    screen.backgrounded = true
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

final class InviteController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate {
  private var web: WKWebView!
  private let queue = DispatchQueue(label: "InviteAll.storage")
  private let start = Bundle.main.url(
    forResource: "index", withExtension: "html", subdirectory: "web")!
  var backgrounded = false
  let shield = UIView()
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
    view.backgroundColor = .systemBackground
    view.addSubview(web)
    let safe = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
      web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
      web.topAnchor.constraint(equalTo: safe.topAnchor),
      web.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
    ])
    shield.backgroundColor = .systemBackground
    shield.frame = view.bounds
    shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    shield.isHidden = true
    view.addSubview(shield)
    web.loadFileURL(start, allowingReadAccessTo: start.deletingLastPathComponent())
  }
  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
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
  func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
    guard m.frameInfo.isMainFrame, web.url == start, let raw = m.body as? String,
      let msg = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any]
    else { return }
    switch msg["action"] as? String {
    case "load":
      queue.async {
        do {
          let text = try Vault.load()
          DispatchQueue.main.async { self.emit("loaded", text) }
        } catch { DispatchQueue.main.async { self.emit("loadError") } }
      }
    case "save":
      guard let json = msg["json"] as? String else { return }
      queue.async {
        do { try Vault.save(json) } catch { DispatchQueue.main.async { self.emit("saveError") } }
      }
    case "auth":
      let reason = (msg["ar"] as? Bool == true) ? "فتح قائمة الضيوف" : "Unlock your guest list"
      LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { ok, _ in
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
