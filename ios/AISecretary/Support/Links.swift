import Foundation

/// Pages about Yaver on the web: the privacy policy and the help page, in the
/// language the app is shown in. They live in the project's public repository,
/// next to the code they describe — except for what a server that is there for
/// everybody has to say about itself: that it says itself.
enum Links {
    private static let pages =
        "https://github.com/acanonur/iphoneapp/blob/claude/ai-secretary-design-uyvh5i/docs"

    /// Whoever runs a server for everybody answers for what happens to the data
    /// there, so its privacy policy names them, and the services it works with.
    @MainActor
    static func privacyPolicy(for server: ServerStore) -> URL {
        let language = L10n.language.rawValue
        return server.isForEverybody
            ? server.baseURL.appending(path: "privacy/\(language)")
            : URL(string: "\(pages)/privacy/\(language).md")!
    }

    /// Who runs the server for everybody, with their address: German law wants
    /// that to be found from wherever the service is used. (A user's own
    /// server is run by the user.)
    @MainActor
    static func imprint(for server: ServerStore) -> URL? {
        guard server.isForEverybody else { return nil }
        return server.baseURL.appending(path: "imprint/\(L10n.language.rawValue)")
    }

    /// Somebody who runs the server too needs help with that, above all.
    @MainActor
    static func help(for server: ServerStore) -> URL {
        URL(string: "\(pages)/\(server.isForEverybody ? "support" : "support-own-server").md")!
    }

    /// The part of the help page that says how to report a wrong or harmful
    /// result, under its heading in the app's language.
    static var reportProblem: URL {
        let heading: String
        switch L10n.language {
        case .de: heading = "ein-problem-melden"
        case .tr: heading = "bir-sorun-bildirin"
        case .en: heading = "report-a-problem"
        }
        return URL(string: "\(pages)/support.md#\(heading)")!
    }
}
