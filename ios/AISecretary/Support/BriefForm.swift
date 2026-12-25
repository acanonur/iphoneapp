import Foundation
import Observation

/// The words in the form for a new task: what is typed, what was typed
/// earlier, and what becomes of them when another kind of task is chosen, an
/// example is looked at, or the form is left.
@Observable
@MainActor
final class BriefForm {
    private(set) var kind: TaskKind
    var words: Draft

    private struct Page {
        let kind: TaskKind
        let words: Draft
    }

    /// What stood here before the example took its place.
    private var ownWords: Page?
    /// What the iPhone had kept from an earlier time, as it was.
    private var earlier: Draft?
    /// What the iPhone keeps for this kind of task at the moment.
    private var kept = Draft()
    private var isOpen = false
    private var isSent = false
    /// Not where the form was opened with something in it: that comes from a
    /// report and can be had again there.
    private let keepsWords: Bool

    init(kind: TaskKind, prefilled: Draft = Draft(), keepsWords: Bool = true) {
        self.kind = kind
        words = prefilled
        self.keepsWords = keepsWords && prefilled.isEmpty
    }

    /// The form is on screen: what was left in it earlier comes back.
    func open() {
        guard !isOpen else { return }
        isOpen = true
        guard keepsWords, let stored = Drafts.load(kind) else { return }
        show(stored)
    }

    private func show(_ stored: Draft) {
        words = stored
        kept = stored
        earlier = stored
    }

    // MARK: - Keeping

    /// The words stay on the iPhone when this form is left without sending.
    var staysUntilSent: Bool { keepsWords }

    /// What is on screen was written earlier, and not changed since.
    var isFromEarlier: Bool {
        guard let earlier, earlier == words else { return false }
        // Something may be kept along that this kind of task has no field for.
        let visible = Draft(
            goal: words.goal,
            phone: kind == .call ? words.phone : "",
            documentText: kind.takesDocument ? words.documentText : ""
        )
        return !visible.isEmpty
    }

    /// Writes down what has been typed so far. An example is not worth it —
    /// and must not take the place of what somebody wrote themselves.
    func keep() {
        guard keepsWords, isOpen, !isSent, ownWords == nil, !showsExample, words != kept else { return }
        if Drafts.keep(words, for: kind) { kept = words }
    }

    func empty() {
        words = Draft()
        earlier = nil
        keep()
    }

    /// The task is on its way: what was typed for it is not needed any more.
    func sent() {
        isSent = true
        guard keepsWords, ownWords == nil, !showsExample else { return }
        Drafts.remove(kind)
    }

    // MARK: - Another kind of task

    func change(to newKind: TaskKind) {
        if newKind != kind, showsExample {
            // An example is not worth taking along.
            backToOwnWords()
        }
        guard newKind != kind else { return }
        keep()
        let left = kind
        kind = newKind
        guard keepsWords, ownWords == nil else { return }
        if let stored = Drafts.load(newKind) {
            // Each kind has something written for it: neither is lost.
            show(stored)
        } else {
            // The words move along — also on the iPhone, so that they are not
            // there a second time.
            Drafts.remove(left)
            kept = Draft()
            keep()
        }
    }

    // MARK: - The example

    static var example: Draft {
        Draft(
            goal: L("Call my dentist and book a check-up appointment for next week, mornings preferred."),
            // A number nobody has: Berlin keeps some free for films.
            phone: "+49 30 23125042"
        )
    }

    var showsExample: Bool {
        kind == .call && words.goal == Self.example.goal
            && (words.phone.isEmpty || words.phone == Self.example.phone)
    }

    /// There is something to go back to.
    var hasOwnWords: Bool { ownWords != nil }

    /// Puts an example into the form. What stood there, or was kept for a
    /// call, can be had back.
    func showExample(withNumber: Bool) {
        if ownWords == nil, !showsExample {
            keep()
            if !words.isEmpty {
                ownWords = Page(kind: kind, words: words)
            } else if keepsWords, let stored = Drafts.load(.call) {
                ownWords = Page(kind: .call, words: stored)
                earlier = stored
            }
        }
        kind = .call
        words = Draft(goal: Self.example.goal, phone: withNumber ? Self.example.phone : "")
        kept = Draft()
    }

    func backToOwnWords() {
        if let ownWords {
            kind = ownWords.kind
            words = ownWords.words
        } else {
            words = Draft()
        }
        ownWords = nil
        kept = keepsWords ? Drafts.load(kind) ?? Draft() : Draft()
    }
}
