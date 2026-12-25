import Foundation

/// The server this copy of the app was built for, if there is one.
///
/// Yaver can be built in two ways. Without an address, the app looks for a
/// server its user runs at home. With one, it belongs to a server that is
/// there for everybody who installs it: the app connects by itself, and nobody
/// ever has to know that there is a server at all.
///
/// The address is the build setting `YAVER_SERVER` (see
/// `ios/Config/Base.xcconfig`). "Connect App to Server.command" asks for it,
/// checks it and writes it down.
enum HostedServer {
    static let url: URL? = {
        #if DEBUG
        // The build machine's self-test runs such a server on the same Mac.
        if let asked = UserDefaults.standard.string(forKey: "yaverHostedServer") {
            return address(from: asked)
        }
        #endif
        return address(from: Bundle.main.object(forInfoDictionaryKey: "YaverServer") as? String)
    }()

    /// "yaver.example.com" → https://yaver.example.com. Nothing for an empty
    /// setting, and nothing for an address on the internet that is not
    /// encrypted: what people ask Yaver to do must not travel in the clear.
    static func address(from text: String?) -> URL? {
        guard let text, let url = ServerStore.url(from: text) else { return nil }
        return url.scheme == "https" || ServerStore.isLocal(url) ? url : nil
    }
}
