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

    private static func makeFolder() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var folder = folder
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
    }
}
