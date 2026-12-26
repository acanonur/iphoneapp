import Foundation

/// What somebody has typed into the form for a new task and not sent yet.
///
/// It is kept, so that a request written in the evening can be sent in the
/// morning: calls are placed by day only, and iOS may end the app meanwhile.
struct Draft: Codable, Equatable {
    var goal = ""
    var phone = ""
    var documentText = ""

    var isEmpty: Bool {
        [goal, phone, documentText].allSatisfy {
            $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }
}

/// A request that went out without anybody knowing whether it arrived.
///
/// It is written down before it is sent: should iOS end the app before the
/// answer comes, the words are still in the form — and sending them again must
/// not ring somebody twice.
struct OpenRequest: Codable {
    let request: NewTaskRequest
    /// The tasks there were before it was sent for the first time.
    var known: Set<String>
    var sentAt = Date()

    /// The same words a day later are a new request.
    var isRecent: Bool { Date().timeIntervalSince(sentAt) < 24 * 3600 }

    /// Whether this is the task it made on the server: the same kind, wording
    /// and number, and new since then. (The two clocks may differ.)
    func made(_ task: SecretaryTask) -> Bool {
        !known.contains(task.id)
            && task.kind == request.kind
            && Self.trimmed(task.goal) == Self.trimmed(request.goal)
            && task.phoneNumber == request.phoneNumber
            && (task.createdDate.map { $0 > sentAt.addingTimeInterval(-300) } ?? false)
    }

    /// Whether it was sent from this draft.
    func came(from draft: Draft) -> Bool {
        Self.trimmed(draft.goal) == Self.trimmed(request.goal)
    }

    private static func trimmed(_ words: String) -> String {
        words.trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

/// Where drafts are kept: on the iPhone and nowhere else, one file for each
/// kind of task. They can say as much about somebody as a letter does — so
/// they can be read only while the iPhone is unlocked, go into no backup, and
/// are deleted as soon as the task is sent, or with "Delete all my data".
enum Drafts {
    private static let folder = FileManager.default
        .urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Drafts", isDirectory: true)

    private static func file(_ kind: TaskKind) -> URL {
        folder.appendingPathComponent("\(kind.rawValue).json")
    }

    static func load(_ kind: TaskKind) -> Draft? {
        guard let data = try? Data(contentsOf: file(kind)),
              let draft = try? JSONDecoder().decode(Draft.self, from: data), !draft.isEmpty
        else { return nil }
        return draft
    }

    /// Keeps what has been typed; an empty form leaves nothing behind. False
    /// if it could not be written down: then it is in the form and nowhere
    /// else, and worth another try.
    static func keep(_ draft: Draft, for kind: TaskKind) -> Bool {
        guard !draft.isEmpty else {
            remove(kind)
            return true
        }
        do {
            try makeFolder()
            try JSONEncoder().encode(draft)
                .write(to: file(kind), options: [.atomic, .completeFileProtection])
            return true
        } catch {
            return false
        }
    }

    static func remove(_ kind: TaskKind) {
        try? FileManager.default.removeItem(at: file(kind))
    }

    static func removeAll() {
        try? FileManager.default.removeItem(at: folder)
    }

    // MARK: - Sent, but not answered

    private static var openFile: URL { folder.appendingPathComponent("open.json") }

    /// The last request whose answer has not come, for a day at most.
    static var openRequest: OpenRequest? {
        get {
            guard let data = try? Data(contentsOf: openFile) else { return nil }
            guard let open = try? JSONDecoder().decode(OpenRequest.self, from: data), open.isRecent
            else {
                try? FileManager.default.removeItem(at: openFile)
                return nil
            }
            return open
        }
        set {
            guard let newValue else {
                try? FileManager.default.removeItem(at: openFile)
                return
            }
            // Without it everything works as well, as long as the app is
            // not ended just now.
            try? makeFolder()
            try? JSONEncoder().encode(newValue)
                .write(to: openFile, options: [.atomic, .completeFileProtection])
        }
    }

    private static func makeFolder() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var folder = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
    }
}
