import SwiftUI

/// One of the AI services outside the app that a Yaver server hands personal
/// data to — as one question to the user.
///
/// The app itself sends everything only to its server. But the server passes a
/// call on to a phone service and a report to Anthropic's Claude, and the
/// person whose words, numbers and letters go there should say yes to it first
/// — Apple asks for exactly that (App Review Guideline 5.1.2(i): disclose where
/// personal data is shared with third-party AI, and get explicit permission
/// before doing so).
struct AIService: Hashable, Identifiable {
    enum Work: String {
        /// Real phone calls, placed and answered.
        case phoneCalls
        /// Reports, letters, messages, forms — by Anthropic's Claude.
        case writing
        /// No AI service at all: a reminder or a practice call goes no further
        /// than the server. But where that is the server for everybody,
        /// somebody else keeps what the user wrote — and as it may say
        /// something about their health, that takes a yes, too (GDPR Art. 9).
        case keeping
    }

    let work: Work
    /// The phone service behind the calls, by the server's own word for it:
    /// "retell", "telnyx", "twilio". Empty for `writing`.
    var phoneService = ""
    /// The server is one that is there for everybody, not the user's own.
    var isForEverybody = false

    /// What the answer is remembered under. Another phone service, or somebody
    /// else's server, is another question: the answer to one is not an answer
    /// to the other.
    var id: String {
        var parts = ["yaver.consent"]
        if isForEverybody { parts.append("shared") }
        parts.append(work.rawValue)
        // The first version of the app knew only Retell, and wrote no name down.
        if work == .phoneCalls, phoneService != "retell" { parts.append(phoneService) }
        return parts.joined(separator: ".")
    }

    private var phoneServiceName: String {
        switch phoneService {
        case "retell": return "Retell AI"
        case "telnyx": return "Telnyx"
        case "twilio": return "Twilio"
        default: return phoneService.capitalized
        }
    }

    /// Where the data goes, and what happens there.
    var disclosure: String {
        switch (work, isForEverybody) {
        case (.keeping, _):
            return L("Yaver’s server keeps what you write, so that it stays in your list. It goes to no AI service.")
        case (.phoneCalls, false) where phoneService == "retell":
            return L("Phone calls: your server gives Retell AI (USA) the number, your request and your name. Retell’s AI holds the conversation and records it, so the voices and everything said are processed there. Yaver’s server has the call deleted there right after it ends.")
        case (.phoneCalls, true) where phoneService == "retell":
            return L("Phone calls: Yaver’s server gives Retell AI (USA) the number, your request and your name. Retell’s AI holds the conversation and records it, so the voices and everything said are processed there. Yaver has the call deleted there right after it ends.")
        case (.phoneCalls, _):
            // Any other phone service only lends its ears and its voice: what
            // is said is decided by Claude.
            return Lf("Phone calls: %@ (USA) connects the call, turns what is said into text and gives Yaver its voice. It gets the number and hears the conversation. The text of the conversation, your request and your name go to Claude, the AI of Anthropic (USA), which decides what Yaver says.", phoneServiceName)
        case (.writing, false):
            return L("Reports, letters and messages: your server sends your request, your name, the conversation and the document’s text to Claude, the AI of Anthropic (USA), which writes them.")
        case (.writing, true):
            return L("Reports, letters and messages: Yaver’s server sends your request, your name, the conversation and the document’s text to Claude, the AI of Anthropic (USA), which checks the request and writes the text.")
        }
    }

    /// The service's name, for the line in Settings.
    var label: String {
        switch work {
        case .phoneCalls: return Lf("%@ (phone calls)", phoneServiceName)
        case .writing: return L("Anthropic Claude (reports)")
        case .keeping: return "Yaver"
        }
    }
}

enum AIConsent {
    static func isGranted(_ service: AIService) -> Bool {
        let defaults = UserDefaults.standard
        // Whoever lets the server pass on what they write lets it keep that.
        if service.work == .keeping {
            return defaults.dictionaryRepresentation().keys.contains {
                $0.hasPrefix("yaver.consent.shared.") && defaults.bool(forKey: $0)
            }
        }
        return defaults.bool(forKey: service.id)
    }

    static func grant(_ services: [AIService]) {
        for service in services { UserDefaults.standard.set(true, forKey: service.id) }
    }

    /// Takes back every permission there is, whichever server it was for.
    static func withdrawAll() {
        let defaults = UserDefaults.standard
        for key in defaults.dictionaryRepresentation().keys where key.hasPrefix("yaver.consent.") {
            defaults.removeObject(forKey: key)
        }
    }

    /// The services this server works with that the user has said yes to.
    @MainActor
    static func granted(on server: ServerStore) -> [AIService] {
        let services = [phoneCalls(server), writing(server)].filter(isGranted)
        guard services.isEmpty, server.isForEverybody, isGranted(keeping) else { return services }
        return [keeping]
    }

    /// The services this server would send a task of this kind to, and that
    /// the user has not allowed yet.
    @MainActor
    static func missing(for kind: TaskKind, server: ServerStore) -> [AIService] {
        needed(for: kind, server: server).filter { !isGranted($0) }
    }

    /// The same for a practice call, which goes to no service whatever the
    /// server is set up for.
    @MainActor
    static func missingForPractice(server: ServerStore) -> [AIService] {
        server.isForEverybody && !isGranted(keeping) ? [keeping] : []
    }

    /// The services this server would send a task of this kind to. A simulated
    /// call goes nowhere; a report goes to Claude only where the server has it
    /// set up.
    @MainActor
    static func needed(for kind: TaskKind, server: ServerStore) -> [AIService] {
        var needed: [AIService] = []
        switch kind {
        case .call:
            if placesRealCalls(server) { needed.append(phoneCalls(server)) }
            if writesWithClaude(server) { needed.append(writing(server)) }
        case .letter, .message, .form:
            if writesWithClaude(server) { needed.append(writing(server)) }
        case .followup, .reminder:
            break
        }
        // Whatever is not passed on is kept, at least.
        return needed.isEmpty && server.isForEverybody ? [keeping] : needed
    }

    private static let keeping = AIService(work: .keeping, isForEverybody: true)

    /// The same for answering the owner's calls: the phone service picks up,
    /// and the note about the call is written by Claude where it is set up.
    @MainActor
    static func missingForAnswering(server: ServerStore) -> [AIService] {
        missing(for: .call, server: server)
    }

    /// The phone service this server's calls go through. Servers that do not
    /// name one are from the time when there was only Retell.
    @MainActor
    private static func phoneCalls(_ server: ServerStore) -> AIService {
        let said = server.session?.provider ?? server.health?.provider ?? "retell"
        return AIService(
            work: .phoneCalls, phoneService: said == "mock" ? "retell" : said,
            isForEverybody: server.isForEverybody
        )
    }

    @MainActor
    private static func writing(_ server: ServerStore) -> AIService {
        AIService(work: .writing, isForEverybody: server.isForEverybody)
    }

    /// Whether the server may hand a call to the phone service. A server the
    /// app has not heard from yet might, so it is asked about as one that does.
    @MainActor
    private static func placesRealCalls(_ server: ServerStore) -> Bool {
        guard let simulated = server.session?.simulated ?? server.health?.simulated else { return true }
        return !simulated
    }

    /// The same for Claude: the session says, or else the server's health.
    @MainActor
    private static func writesWithClaude(_ server: ServerStore) -> Bool {
        guard let reports = server.session?.reports ?? server.health?.reports else { return true }
        return reports == "claude"
    }

    /// The text of the question: one paragraph per service, then what it means.
    static func message(for services: [AIService]) -> String {
        if services == [keeping] {
            return keeping.disclosure + "\n\n"
                + L("If it says something about your health, your permission covers that too. You can withdraw it in Settings.")
        }
        let isForEverybody = services.contains(where: \.isForEverybody)
        let meaning = isForEverybody
            ? L("Yaver passes this on only to do what you ask for. If your request says something about your health, your permission covers that too. You can withdraw it in Settings.")
            : L("This happens only with the services set up on your server. You can withdraw your permission in Settings.")
        return (services.map(\.disclosure) + [meaning]).joined(separator: "\n\n")
    }
}

extension View {
    /// Asks for permission to send data to the AI services in `services`,
    /// whenever that is set. "Allow" remembers the answer and carries on.
    func aiConsentQuestion(
        _ services: Binding<[AIService]?>,
        onAllow: @escaping () -> Void,
        onDecline: @escaping () -> Void = {}
    ) -> some View {
        alert(
            L("Your data and AI services"),
            isPresented: Binding(
                get: { services.wrappedValue != nil },
                set: { if !$0 { services.wrappedValue = nil } }
            ),
            presenting: services.wrappedValue
        ) { asked in
            Button(L("Allow")) {
                AIConsent.grant(asked)
                services.wrappedValue = nil
                onAllow()
            }
            Button(L("Not now"), role: .cancel) {
                services.wrappedValue = nil
                onDecline()
            }
        } message: { asked in
            Text(AIConsent.message(for: asked))
        }
    }
}
