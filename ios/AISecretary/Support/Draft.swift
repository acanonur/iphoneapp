import Foundation

/// What somebody has typed into the form for a new task and not sent yet.
///
/// It is kept, so that a request written in the evening can be sent in the
/// morning: calls are placed by day only, and iOS may end the app meanwhile.
struct Draft: Codable, Equatable {
    var goal = ""
    var phone = ""
    var documentText = ""
    /// The language of this one task, if it was chosen in the form. Otherwise
    /// it is the one from Settings.
    var language: Language?
    /// When to be reminded, if a time was chosen.
    var dueAt: Date?

    /// Nothing is written there — whatever has been chosen.
    var isEmpty: Bool {
        [goal, phone, documentText].allSatisfy {
            $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    func saysTheSame(as other: Draft) -> Bool {
        goal == other.goal && phone == other.phone && documentText == other.documentText
    }

    /// Whether the form for this kind of task has a field for any of it.
    func isVisible(for kind: TaskKind) -> Bool {
        !Draft(
            goal: goal,
            phone: kind == .call ? phone : "",
            documentText: kind.takesDocument ? documentText : ""
        ).isEmpty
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

    /// Whether sending this one as well could ring the same person twice, or
    /// ask for the same thing twice.
    func mayBeRepeated(by other: NewTaskRequest) -> Bool {
        other == request
            || (other.kind == .call && request.kind == .call && other.phoneNumber == request.phoneNumber)
    }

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
/// kind of task, with the newest first. They can say as much about somebody as
/// a letter does — so they can be read only while the iPhone is unlocked, go
/// into no backup, and are deleted as soon as the task is sent, or with
/// "Delete all my data".
enum Drafts {
    private static let folder = FileManager.default
        .urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Drafts", isDirectory: true)

    private static func file(_ kind: TaskKind) -> URL {
        folder.appendingPathComponent("\(kind.rawValue).json")
    }

    static func load(_ kind: TaskKind) -> [Draft] {
        guard let data = try? Data(contentsOf: file(kind)),
              let drafts = try? JSONDecoder().decode([Draft].self, from: data)
        else { return [] }
        return drafts.filter { !$0.isEmpty }.map { draft in
            var draft = draft
            // A time that has passed meanwhile is chosen anew.
            if let dueAt = draft.dueAt, dueAt <= Date() { draft.dueAt = nil }
            return draft
        }
    }

    /// Keeps what has been typed; an empty form leaves nothing behind. False
    /// if it could not be written down: then it is in the form and nowhere
    /// else, and worth another try.
    static func keep(_ drafts: [Draft], for kind: TaskKind) -> Bool {
        let drafts = drafts.filter { !$0.isEmpty }
        guard !drafts.isEmpty else {
            try? FileManager.default.removeItem(at: file(kind))
            return true
        }
        do {
            try makeFolder()
            try JSONEncoder().encode(drafts)
                .write(to: file(kind), options: [.atomic, .completeFileProtection])
            return true
        } catch {
            return false
        }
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
