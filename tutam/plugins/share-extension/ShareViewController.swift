import UIKit
import UniformTypeIdentifiers

/// "Share" -> "Tutam".
///
/// Writes what the other app hands over into the folder that this extension and Tutam have in common, and only
/// then tries to bring Tutam to the front. Should iOS refuse that, nothing is lost: Tutam looks into the folder
/// whenever it is opened. Nothing is sent anywhere from here.
final class ShareViewController: UIViewController {
  // As in withShareExtension.js and src/share/files.ts.
  private static let appGroup = "group.com.canonur.tutam"
  // As in app/+native-intent.ts and src/share/ShareListener.tsx.
  private static let callback = "tutam://import"

  // Read by src/share/shared.ts.
  private struct SharedItem: Codable {
    var version = 1
    var url: String?
    var text: String?
    var title: String?
    /// The page as Safari had it open, see RecipePreprocessor.js.
    var html: String?
    var createdAt = Date().timeIntervalSince1970 * 1000
    var isEmpty: Bool { url == nil && text == nil }
  }

  private let label = UILabel()
  private var started = false
  private var finished = false

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    label.font = .preferredFont(forTextStyle: .headline)
    label.adjustsFontForContentSizeCategory = true
    label.textAlignment = .center
    label.numberOfLines = 0
    label.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(label)
    NSLayoutConstraint.activate([
      label.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      label.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
      label.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor),
    ])
  }

  // Not earlier: an extension that is done before its sheet is on screen can leave the other app frozen.
  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    guard !started else { return }
    started = true
    show(.saving)
    Task { @MainActor in
      let item = await collect()
      guard !item.isEmpty, save(item) else {
        show(item.isEmpty ? .empty : .failed)
        finish(after: 3)
        return
      }
      show(.saved)
      let asked = openApp { [weak self] opened in
        if !opened { self?.show(.openYourself) }
        self?.finish(after: opened ? 0 : 3)
      }
      if !asked { show(.openYourself) }
      finish(after: asked ? 6 : 3)
    }
  }

  // MARK: Reading

  private func collect() async -> SharedItem {
    var item = SharedItem()
    var texts: [String] = []
    for case let input as NSExtensionItem in extensionContext?.inputItems ?? [] {
      if item.title == nil { item.title = clean(input.attributedTitle?.string) }
      if let text = clean(input.attributedContentText?.string) { texts.append(text) }
      for provider in input.attachments ?? [] {
        // Safari: the page itself.
        if provider.hasItemConformingToTypeIdentifier(UTType.propertyList.identifier) {
          let loaded = await load(provider, UTType.propertyList.identifier) as? [String: Any]
          if let page = loaded?[NSExtensionJavaScriptPreprocessingResultsKey] as? [String: Any] {
            item.url = item.url ?? link(page["url"] as? String)
            item.title = item.title ?? clean(page["title"] as? String)
            item.html = item.html ?? clean(page["html"] as? String)
            if let selection = clean(page["selection"] as? String) { texts.append(selection) }
          }
        }
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
          let loaded = await load(provider, UTType.url.identifier)
          item.url = item.url ?? link((loaded as? URL)?.absoluteString ?? string(loaded))
        }
        // Not "else": an app may offer the link and the caption as one. Plain text is asked for first, because
        // HTML and RTF are "text" too.
        if let type = [UTType.plainText, .text].first(where: { provider.hasItemConformingToTypeIdentifier($0.identifier) }),
          let text = clean(string(await load(provider, type.identifier))), text != item.url {
          texts.append(text)
        }
      }
    }
    var seen = Set<String>()
    let joined = texts.filter { seen.insert($0).inserted }.joined(separator: "\n\n")
    item.text = joined.isEmpty ? nil : String(joined.prefix(200_000))
    return item
  }

  /// The other app may never answer. After `limit` seconds its value counts as missing.
  private func load(_ provider: NSItemProvider, _ type: String, limit: Double = 5) async -> NSSecureCoding? {
    await withCheckedContinuation { continuation in
      let once = Once(continuation)
      provider.loadItem(forTypeIdentifier: type, options: nil) { value, _ in once.resume(value) }
      DispatchQueue.main.asyncAfter(deadline: .now() + limit) { once.resume(nil) }
    }
  }

  private func link(_ value: String?) -> String? {
    guard let value = clean(value), let url = URL(string: value) else { return nil }
    return ["http", "https"].contains(url.scheme?.lowercased() ?? "") ? url.absoluteString : nil
  }

  private func string(_ value: NSSecureCoding?) -> String? {
    if let text = value as? String { return text }
    if let text = value as? NSAttributedString { return text.string }
    if let data = value as? Data { return String(data: data, encoding: .utf8) }
    if let url = value as? URL, url.isFileURL { return try? String(contentsOf: url, encoding: .utf8) }
    return nil
  }

  private func clean(_ value: String?) -> String? {
    guard let text = value?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
    return text
  }

  // MARK: Saving

  /// One file for each share: Tutam and the extension never write the same file, so neither has to wait.
  private func save(_ item: SharedItem) -> Bool {
    guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Self.appGroup)
    else { return false }
    let inbox = container.appendingPathComponent("inbox", isDirectory: true)
    do {
      try FileManager.default.createDirectory(at: inbox, withIntermediateDirectories: true)
      let name = "\(Int(item.createdAt))-\(UUID().uuidString).json"
      try JSONEncoder().encode(item).write(to: inbox.appendingPathComponent(name), options: .atomic)
      return true
    } catch {
      return false
    }
  }

  // MARK: Leaving

  /// Apple has no official way for a share extension to open its app. Looking for the application object among
  /// the responders is what other apps do; it may stop working one day, and then the message says what to do.
  private func openApp(_ completion: @escaping @MainActor @Sendable (Bool) -> Void) -> Bool {
    guard let url = URL(string: Self.callback) else { return false }
    var responder: UIResponder? = self
    while let current = responder {
      if let application = current as? UIApplication {
        application.open(url, options: [:], completionHandler: completion)
        return true
      }
      responder = current.next
    }
    return false
  }

  private func finish(after seconds: Double) {
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in
      guard let self, !self.finished else { return }
      self.finished = true
      self.extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
    }
  }

  // MARK: Words

  private enum Message { case saving, saved, openYourself, empty, failed }

  private func show(_ message: Message) {
    let texts: (en: String, tr: String, de: String)
    switch message {
    case .saving:
      texts = ("Saving…", "Kaydediliyor…", "Wird gespeichert …")
    case .saved:
      texts = ("Saved to Tutam", "Tutam’a kaydedildi", "In Tutam gespeichert")
    case .openYourself:
      texts = (
        "Saved. Open Tutam to finish the recipe.",
        "Kaydedildi. Tarifi tamamlamak için Tutam’ı açın.",
        "Gespeichert. Öffne Tutam, um das Rezept fertigzustellen."
      )
    case .empty:
      texts = ("There is no text or link here.", "Burada metin ya da bağlantı yok.", "Hier gibt es keinen Text und keinen Link.")
    case .failed:
      texts = (
        "Could not be saved. Copy the link and paste it in Tutam.",
        "Kaydedilemedi. Bağlantıyı kopyalayıp Tutam’a yapıştırın.",
        "Speichern nicht möglich. Kopiere den Link und füge ihn in Tutam ein."
      )
    }
    let language = Locale.preferredLanguages.first?.prefix(2).lowercased()
    label.text = language == "tr" ? texts.tr : language == "de" ? texts.de : texts.en
    UIAccessibility.post(notification: .announcement, argument: label.text)
  }
}

/// Resumes exactly once, with whatever comes first: the answer or the time limit.
private final class Once: @unchecked Sendable {
  private let lock = NSLock()
  private var continuation: CheckedContinuation<NSSecureCoding?, Never>?

  init(_ continuation: CheckedContinuation<NSSecureCoding?, Never>) {
    self.continuation = continuation
  }

  func resume(_ value: NSSecureCoding?) {
    lock.lock()
    let waiting = continuation
    continuation = nil
    lock.unlock()
    waiting?.resume(returning: value)
  }
}
