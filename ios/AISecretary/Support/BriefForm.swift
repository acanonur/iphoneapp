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

    /// What the form held at one moment.
    private struct Page {
        let kind: TaskKind
        let words: Draft
        let waiting: [Draft]
    }

    /// What the form held before the example came into it. Set as long as the
    /// example is there, or what somebody has made of it.
    private var origin: Page?
    /// Other words for this kind of task that were not sent either, the newest
    /// first. There are some once an example has become a request of its own
    /// while another one was still in the form.
    private var waiting: [Draft] = []
    /// What the iPhone had kept from an earlier time, as it was.
    private var earlier: [Draft] = []
    /// What the iPhone kept for this kind of task when this form last looked,
    /// or wrote something down.
    private var kept: [Draft] = []
    private var isOpen = false
    private var isSent = false
    /// Who sends the requests, and hears whether they arrived.
    @ObservationIgnored private weak var sender: SecretaryViewModel?
    /// Not where the form was opened with something in it: that comes from a
    /// report and can be had again there.
    private let keepsWords: Bool

    init(kind: TaskKind, prefilled: Draft = Draft()) {
        self.kind = kind
        words = prefilled
        keepsWords = prefilled.isEmpty
    }

    /// The form is on screen: what was left in it earlier comes back.
    func open(sending model: SecretaryViewModel? = nil) {
        guard !isOpen else { return }
        isOpen = true
        sender = model
        model?.formOpens()
        if keepsWords { show(Drafts.load(kind)) }
    }

    /// These words were sent, the answer got lost, and then they turned up in
    /// the list. They can still stand in the form; they are no draft any more.
    private func hasArrived(_ draft: Draft, as other: TaskKind? = nil) -> Bool {
        sender?.hasArrived(draft, as: other ?? kind) ?? false
    }

    /// Puts into the form what the iPhone keeps for this kind of task.
    private func show(_ stored: [Draft]) {
        kept = stored
        earlier += stored
        words = stored.first ?? Draft()
        waiting = Array(stored.dropFirst())
    }

    // MARK: - Keeping

    /// The words stay on the iPhone when this form is left without sending.
    var staysUntilSent: Bool { keepsWords }

    /// What is on screen was written earlier, has not been changed since, and
    /// is still to be sent as far as anybody knows.
    var isFromEarlier: Bool {
        words.isVisible(for: kind) && earlier.contains { $0.saysTheSame(as: words) } && !hasArrived(words)
    }

    /// Writes down what has been typed so far. An example is not worth it.
    func keep() {
        guard keepsWords, isOpen, !isSent, !showsExample else { return }
        write([words] + waiting)
    }

    /// A photo was still being read when the form was left: what it says is
    /// written down now, unless something else has been written there since.
    func keepLate() {
        guard keepsWords, Drafts.load(kind) == kept.filter({ !hasArrived($0) }) else { return }
        keep()
    }

    private func write(_ drafts: [Draft]) {
        waiting.removeAll { hasArrived($0) }
        let drafts = drafts.filter { !$0.isEmpty && !hasArrived($0) }
        guard drafts != kept else { return }
        if Drafts.keep(drafts, for: kind) { kept = drafts }
    }

    func empty() {
        earlier.removeAll { $0.saysTheSame(as: words) }
        words = Draft()
        keep()
    }

    /// The task is on its way: what was typed for it is not needed any more.
    func sent() {
        defer { isSent = true }
        guard keepsWords, !showsExample else { return }
        write(waiting)
    }

    // MARK: - Another kind of task

    func change(to newKind: TaskKind) {
        guard newKind != kind else { return }
        // An example is not worth taking along.
        if showsExample { restore(origin ?? Page(kind: kind, words: Draft(), waiting: waiting)) }
        guard newKind != kind else { return }
        guard keepsWords else {
            kind = newKind
            return
        }
        keep()
        origin = nil
        let stored = Drafts.load(newKind)
        if stored.isEmpty, words.isVisible(for: newKind) {
            // The words move along — also on the iPhone, so that they are not
            // there a second time.
            write(waiting)
            kind = newKind
            kept = []
            waiting = []
            keep()
        } else {
            // Each kind has something written for it, or this one has no field
            // for what is there (a scan, a number): it stays where it is.
            let language = words.language
            kind = newKind
            show(stored)
            if stored.isEmpty { words.language = language }
        }
    }

    private func restore(_ page: Page) {
        origin = nil
        kind = page.kind
        words = page.words
        waiting = page.waiting
        kept = keepsWords ? Drafts.load(kind) : []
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

    /// There are words of one's own that are not on the screen, and can be had
    /// back.
    var hasOwnWords: Bool { comesFromElsewhere || waiting.contains { canComeBack($0) } }

    /// Before the example, the form was about something else than a call — or
    /// it belongs to a report, and nothing of it is kept.
    private var comesFromElsewhere: Bool {
        guard let origin, !origin.words.isEmpty, origin.kind != .call || !keepsWords else { return false }
        return showsExample || !hasArrived(origin.words, as: origin.kind)
    }

    /// Words that arrived are not worth showing again — except where the
    /// example has taken their place, and goes.
    private func canComeBack(_ draft: Draft) -> Bool {
        !hasArrived(draft) || (showsExample && draft == origin?.words)
    }

    /// Puts an example into the form. What stood there, or was kept for a
    /// call, can be had back.
    func showExample(withNumber: Bool) {
        if !showsExample {
            keep()
            origin = Page(kind: kind, words: words, waiting: waiting)
            if kind == .call {
                if !words.isEmpty { waiting.insert(words, at: 0) }
            } else {
                waiting = keepsWords ? Drafts.load(.call) : []
                earlier += waiting
                kept = waiting
            }
        }
        kind = .call
        words.goal = Self.example.goal
        words.phone = withNumber ? Self.example.phone : ""
        words.documentText = ""
    }

    /// From the example back to one's own words — or, where it has become a
    /// request of its own by now, to the other ones; that one then waits.
    func backToOwnWords() {
        if let origin, comesFromElsewhere {
            keep()
            // Where nothing is kept, what has been written instead of the
            // example can be had back in the same way.
            let here = keepsWords || showsExample ? nil : Page(kind: kind, words: words, waiting: waiting)
            restore(origin)
            self.origin = here
            return
        }
        waiting.removeAll { !canComeBack($0) }
        origin = nil
        let own = showsExample || words.isEmpty ? [] : [words]
        guard !waiting.isEmpty || own.isEmpty else { return }
        words = waiting.isEmpty ? Draft() : waiting.removeFirst()
        waiting += own
        keep()
    }
}
