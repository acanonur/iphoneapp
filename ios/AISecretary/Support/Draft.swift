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

    /// How much of it is sent.
    static let goalLimit = 2_000
    static let documentLimit = 20_000

    /// Nothing is written there — whatever has been chosen.
    var isEmpty: Bool {
        [goal, phone, documentText].allSatisfy {
            $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    func saysTheSame(as other: Draft) -> Bool {
        goal == other.goal && phone == other.phone && documentText == other.documentText
    }

    // MARK: What is sent of it

    var sentGoal: String {
        String(goal.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.goalLimit))
    }

    func sentNumber(as kind: TaskKind) -> String? {
        kind == .call ? PhoneNumber.international(phone) : nil
    }

    /// Only the kinds that work from a document take one along; a scan made
    /// before the type was changed stays behind.
    func sentDocument(as kind: TaskKind) -> String? {
        guard kind.takesDocument, !documentText.isEmpty else { return nil }
        return String(documentText.prefix(Self.documentLimit))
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
    /// The tasks there were before it was sent, and those another request is
    /// known to have made.
    var known: Set<String>
    /// When the newest of them was made, by the server's clock: the iPhone's
    /// may be wrong.
    private let newest: Date?
    var sentAt = Date()
    /// The call it made is among those the user is to be told about, or was.
    var isNoted = false
    /// It turned up in the list, so it did arrive, and its words are not kept
    /// any more. The form it came from may still be on screen.
    var hasArrived = false

    /// The rest is for as long as the app runs.
    private enum CodingKeys: CodingKey { case request, known, newest, sentAt }

    init(_ request: NewTaskRequest, after tasks: [SecretaryTask]) {
        self.request = request
        known = Set(tasks.map(\.id))
        newest = tasks.compactMap(\.createdDate).max()
    }

    /// Sent within the last day: it may still be on its way.
    var isRecent: Bool { Date().timeIntervalSince(sentAt) < 24 * 3600 }

    /// Whether sending this one as well could ring the same person twice, or
    /// ask for the same thing twice.
    func mayBeRepeated(by other: NewTaskRequest) -> Bool {
        other == request
            || (other.kind == .call && request.kind == .call && other.phoneNumber == request.phoneNumber)
    }

    /// Whether this is the task it made on the server: the same kind, language,
    /// wording, number and document, and newer than those before. The wording
    /// alone is not enough: for a photographed letter it is the app that
    /// writes it.
    func made(_ task: SecretaryTask) -> Bool {
        !known.contains(task.id)
            && task.kind == request.kind
            && (request.language == nil || task.language == request.language)
            && Self.trimmed(task.goal) == Self.trimmed(request.goal)
            && task.phoneNumber == request.phoneNumber
            && Self.trimmed(task.documentText) == Self.trimmed(request.documentText)
            && (task.createdDate ?? .distantPast) > (newest ?? .distantPast)
    }

    /// Whether the other one says the same — perhaps in another language, in
    /// another name or for another time.
    func saysTheSame(as other: NewTaskRequest) -> Bool {
        request.kind == other.kind && request.goal == other.goal
            && request.phoneNumber == other.phoneNumber
            && request.documentText == other.documentText
    }

    /// Whether it was sent from this draft, as it is now.
    func came(from draft: Draft) -> Bool {
        draft.sentGoal == request.goal
            && draft.sentNumber(as: request.kind) == request.phoneNumber
            && draft.sentDocument(as: request.kind) == request.documentText
    }

    /// The server cuts off what is empty at both ends — and an invisible mark
    /// that pasted text can bring along.
    private static func trimmed(_ words: String?) -> String {
        (words ?? "").trimmingCharacters(in: .whitespacesAndNewlines.union(["\u{FEFF}"]))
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

    static func load(_ kind: TaskKind) -> [Draft] { stored(kind) ?? [] }

    /// Nil if nobody can read them just now, which is not the same as none.
    private static func stored(_ kind: TaskKind) -> [Draft]? {
        guard let data = contents(of: file(kind)) else { return nil }
        let drafts = (try? JSONDecoder().decode([Draft].self, from: data)) ?? []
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

    /// What is in a file: nothing if there is none, and nil if it cannot be
    /// read just now, because the iPhone is locked.
    private static func contents(of file: URL) -> Data? {
        guard FileManager.default.fileExists(atPath: file.path) else { return Data() }
        return try? Data(contentsOf: file)
    }

    // MARK: - Sent, but not answered

    private static var openFile: URL { folder.appendingPathComponent("open.json") }

    /// The requests whose answer has not come. Nil if nobody can read them
    /// just now.
    static func openRequests() -> [OpenRequest]? {
        guard let data = contents(of: openFile) else { return nil }
        let open = (try? JSONDecoder().decode([OpenRequest].self, from: data)) ?? []
        if open.isEmpty { try? FileManager.default.removeItem(at: openFile) }
        return open
    }

    static func keep(_ open: [OpenRequest]) {
        guard !open.isEmpty else {
            try? FileManager.default.removeItem(at: openFile)
            return
        }
        // Without it everything works as well, as long as the app is not
        // ended just now.
        try? makeFolder()
        try? JSONEncoder().encode(open)
            .write(to: openFile, options: [.atomic, .completeFileProtection])
    }

    /// A request did arrive: its words are no draft any more. False if that
    /// cannot be written down just now.
    static func remove(whatCameOf open: OpenRequest) -> Bool {
        let kind = open.request.kind
        guard let drafts = stored(kind) else { return false }
        let others = drafts.filter { !open.came(from: $0) }
        return others == drafts || keep(others, for: kind)
    }

    private static func makeFolder() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var folder = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
    }
}
