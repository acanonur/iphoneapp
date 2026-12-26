#if DEBUG
import Foundation

/// The app checking itself against a real server, with nobody touching it.
///
/// The build machine starts the server, launches the app in the simulator with
/// `-yaverSelfTest flow` (or `key`, or `shared`), and reads the verdicts the app writes to
/// `Documents/selftest.json` — see `ios/scripts/selftest.sh`. Nothing else
/// runs the app's own connecting, decoding and polling against the server
/// they were written for, so this is what stands between "it compiles" and
/// "it works". The screens are driven along, so the pictures taken meanwhile
/// show the real thing over real data.
@MainActor
final class SelfTest {
    struct Check: Codable {
        let name: String
        let ok: Bool
        let detail: String
    }

    private struct Report: Codable {
        let plan: String
        var done = false
        var checks: [Check] = []
    }

    /// The plan asked for on the command line, if any.
    static var requestedPlan: String? {
        UserDefaults.standard.string(forKey: "yaverSelfTest")
    }

    private let model: SecretaryViewModel
    private let show: (Route) -> Void
    private var report: Report

    init(plan: String, model: SecretaryViewModel, show: @escaping (Route) -> Void) {
        self.model = model
        self.show = show
        report = Report(plan: plan)
    }

    func run() async {
        save()
        switch report.plan {
        case "key": await keyPlan()
        case "shared": await sharedPlan()
        default: await flowPlan()
        }
        report.done = true
        save()
    }

    // MARK: - Everything a person would do, on a server that simulates calls

    private func flowPlan() async {
        let server = model.server

        // The app starts with no address worth having; the server is found on
        // the network. This is what failed on the owner's first try.
        let found = await server.connect()
        check(
            "finds the server by itself",
            found && server.isConnected,
            "status=\(server.status) address=\(server.baseURL.absoluteString) "
                + "detail=\(server.failureDetail ?? "-")"
        )
        if !server.isConnected {
            // Say what the search itself came back with, for whoever reads the log.
            let heard = await ServerDiscovery.search(timeout: 5)
            check(
                "note: what the network search returned",
                true,
                "addresses=\(heard.urls.map(\.absoluteString)) denied=\(heard.permissionDenied)"
            )
            if let address = UserDefaults.standard.string(forKey: "yaverSelfTestAddress") {
                // Carry on with the rest even where the network cannot be searched.
                await server.use(address: address, key: nil)
            }
        }
        guard server.isConnected else {
            check("connects to the server", false, "status=\(server.status)")
            return
        }
        check(
            "knows what the server can do",
            server.health?.isCurrent == true && server.isSimulated && server.session != nil,
            "version=\(server.health?.version ?? 0) simulated=\(server.isSimulated) "
                + "countries=\(server.session?.allowedCountryPrefixes ?? []) "
                + "answering=\(server.session?.canAnswerCalls ?? false)"
        )

        await model.refresh()
        check(
            "loads the task list",
            model.errorMessage == nil,
            model.errorMessage ?? "\(model.tasks.count) task(s)"
        )

        await model.syncProfile(name: "Deniz Kaya", language: .en, callLanguage: .de)
        check(
            "tells the server who it works for, and which language callers speak",
            server.session?.profile.name == "Deniz Kaya"
                && server.session?.profile.language == .en
                && server.session?.profile.callLanguage == .de,
            "name=\(server.session?.profile.name ?? "-") "
                + "callers=\(server.session?.profile.callLanguage?.rawValue ?? "-")"
        )

        await placeACall(thenDelete: true)
        await hangUpACall()
        await answerACall()
        await handlePaperwork()

        await refuseACountry()

        let problem = await model.saveAnswering(enabled: true, note: "Back at six.")
        check(
            "switches call answering on",
            problem == nil && server.session?.profile.answerCalls == true
                && server.session?.profile.answerNote == "Back at six.",
            problem ?? "answering=\(server.session?.profile.answerCalls ?? false)"
        )
        _ = await model.saveAnswering(enabled: false, note: "")

        show(.home)
        try? await Task.sleep(for: .seconds(3))
    }

    private func refuseACountry() async {
        do {
            _ = try await model.create(
                NewTaskRequest(
                    kind: .call, goal: "Ask about opening hours.", phoneNumber: "+74951234567",
                    language: .en, summaryLanguage: .en
                )
            )
            check("refuses a country the server may not call", false, "the call was accepted")
        } catch {
            check(
                "refuses a country the server may not call",
                error.localizedDescription == L("Yaver is not set up to call this country."),
                error.localizedDescription
            )
        }
    }

    private func placeACall(thenDelete: Bool = false) async {
        do {
            let call = try await model.create(
                NewTaskRequest(
                    kind: .call,
                    goal: "Book a check-up for next week, mornings preferred.",
                    phoneNumber: "+49301234567",
                    language: .de,
                    summaryLanguage: .en,
                    userName: "Deniz Kaya"
                )
            )
            show(.call(call.id))
            check(
                "places a call",
                call.kind == .call && call.status.isActive && !call.isInbound,
                describe(call)
            )

            let live = await wait(for: call.id, upTo: 45) {
                $0.status == .inProgress && $0.lines.count >= 2
            }
            let ended = await wait(for: call.id, upTo: 120) {
                !$0.status.isActive && !$0.isAwaitingReport
            }
            check(
                "shows the conversation line by line while the call is going on",
                live?.status == .inProgress && (live?.lines.count ?? 0) >= 2
                    && (ended?.lines.count ?? 0) > (live?.lines.count ?? 0),
                "during: \(describe(live)) | after: \(describe(ended))"
            )
            check(
                "ends the call with a report",
                ended?.status == .completed && !(ended?.summary ?? "").isEmpty
                    && (ended?.transcriptLines.count ?? 0) >= 4
                    && (ended?.durationSeconds ?? 0) > 0,
                "\(describe(ended)) todo=\(ended?.todo ?? "-") duration=\(ended?.durationSeconds ?? 0)"
            )
            show(.report(call.id))
            try? await Task.sleep(for: .seconds(4))

            guard thenDelete, let ended else { return }
            let problem = await model.delete(ended)
            await model.refresh()
            check(
                "deletes a task for good",
                problem == nil && model.errorMessage == nil && model.task(withID: call.id) == nil,
                problem ?? "\(model.tasks.count) task(s) left"
            )
            show(.home)
        } catch {
            check("places a call", false, error.localizedDescription)
        }
    }

    /// A call to the number nobody has: acted out, and none of the month's.
    private func practise() async {
        let name = "acts out a practice call, and does not count it"
        guard let number = model.server.session?.practiceNumber else {
            check(name, false, "the server offers none")
            return
        }
        let used = model.server.session?.usage?.calls.used
        do {
            let call = try await model.create(
                NewTaskRequest(
                    kind: .call, goal: "Book a check-up for next week.", phoneNumber: number,
                    language: .de, summaryLanguage: .en
                )
            )
            let ended = await wait(for: call.id, upTo: 60) {
                !$0.status.isActive && !$0.isAwaitingReport
            }
            await model.server.refreshSession()
            let after = model.server.session?.usage?.calls.used
            check(
                name,
                ended?.simulated == true && ended?.status == .completed && after == used,
                "\(describe(ended)) used before=\(used ?? -1) after=\(after ?? -1)"
            )
        } catch {
            check(name, false, error.localizedDescription)
        }
    }

    private func hangUpACall() async {
        do {
            let call = try await model.create(
                NewTaskRequest(
                    kind: .call,
                    goal: "Ask whether the office is open on Saturday.",
                    phoneNumber: "+49301234567",
                    language: .de,
                    summaryLanguage: .en,
                    userName: "Deniz Kaya"
                )
            )
            show(.call(call.id))
            let live = await wait(for: call.id, upTo: 45) {
                $0.status == .inProgress && !$0.lines.isEmpty
            }
            if let live { await model.endCall(live) }
            let ended = await wait(for: call.id, upTo: 20) { !$0.status.isActive }
            check(
                "hangs up when asked, and keeps what was said",
                ended?.status.isActive == false && ended?.problem == .cancelled
                    && !(ended?.lines.isEmpty ?? true),
                describe(ended)
            )
        } catch {
            check("hangs up when asked, and keeps what was said", false, error.localizedDescription)
        }
    }

    private func answerACall() async {
        guard let incoming = await model.simulateIncomingCall(callerLanguage: .de) else {
            check("answers a call", false, model.errorMessage ?? "no task came back")
            return
        }
        show(.call(incoming.id))
        let ended = await wait(for: incoming.id, upTo: 120) {
            !$0.status.isActive && !$0.isAwaitingReport
        }
        check(
            "answers a call and writes down who rang and why",
            ended?.isInbound == true && ended?.status == .completed
                && !(ended?.summary ?? "").isEmpty && (ended?.lines.count ?? 0) >= 2,
            "\(describe(ended)) title=\(ended?.title ?? "-")"
        )
        check(
            "marks the message as waiting for the owner",
            ended.map { model.isWaiting($0) } == true,
            "waiting=\(model.waitingCount)"
        )
        show(.report(incoming.id))
        try? await Task.sleep(for: .seconds(4))
        check(
            "stops marking it once it has been opened",
            model.task(withID: incoming.id).map { model.isWaiting($0) } == false,
            "waiting=\(model.waitingCount)"
        )
    }

    private func handlePaperwork() async {
        do {
            let letter = try await model.create(
                NewTaskRequest(
                    kind: .letter,
                    goal: "Explain this letter and tell me what I have to do.",
                    language: .de,
                    summaryLanguage: .en,
                    documentText: "Sehr geehrte Frau Kaya, bitte überweisen Sie 45 Euro bis zum 1. Dezember."
                )
            )
            let read = await wait(for: letter.id, upTo: 30) { !$0.status.isActive }
            // This server has no AI key: the honest answer is "not set up yet",
            // not "completed".
            check(
                "takes in a letter, and says that nobody can read it yet",
                read?.status == .failed && read?.problem == .reportsOff,
                describe(read)
            )

            let reminder = try await model.create(
                NewTaskRequest(
                    kind: .followup,
                    goal: "Call the landlord back about the heating.",
                    summaryLanguage: .en,
                    todoWhen: DateFormatting.due(Date().addingTimeInterval(86_400))
                )
            )
            let scheduled = await wait(for: reminder.id, upTo: 30) { $0.status == .scheduled }
            check(
                "schedules a reminder",
                scheduled?.status == .scheduled && scheduled?.todoWhen != nil,
                describe(scheduled)
            )
        } catch {
            check("handles paperwork", false, error.localizedDescription)
        }
    }

    // MARK: - The server that is there for everybody

    /// What somebody does who has just installed the app and knows nothing of
    /// a server: they use it. The address comes with the app (here: with the
    /// launch argument `-yaverHostedServer`); nobody types, scans or searches.
    private func sharedPlan() async {
        let server = model.server
        check(
            "starts out with the server the app was built for",
            server.isForEverybody && !server.hasLeftSharedServer,
            "place=\(server.place)"
        )

        await model.refresh()
        let firstKey = server.endpoint.accessKey
        check(
            "connects by itself and is given a key of its own",
            server.isConnected && !firstKey.isEmpty && model.errorMessage == nil && model.tasks.isEmpty,
            "status=\(server.status) key=\(firstKey.isEmpty ? "none" : "received") "
                + "detail=\(server.failureDetail ?? "-")"
        )
        guard server.isConnected else { return }
        check(
            "finds its key again the next time it is opened",
            ServerStore().endpoint.accessKey == firstKey,
            "without it, every start would make a new user of the same person"
        )
        check(
            "knows what may be used this month",
            server.session?.usage?.calls == ServerUsage.Count(used: 0, limit: 10)
                && server.session?.usage?.resetDate != nil && server.session?.canDelete == true
                && server.session?.canAnswerCalls == false,
            "usage=\(String(describing: server.session?.usage)) keepDays=\(server.session?.keepDays ?? 0)"
        )

        await model.syncProfile(name: "Deniz Kaya", language: .en, callLanguage: .de)
        check(
            "tells the server who it works for",
            server.session?.profile.name == "Deniz Kaya",
            "name=\(server.session?.profile.name ?? "-")"
        )

        await askForPermission()
        await placeACall()
        await server.refreshSession()
        check(
            "counts the call",
            server.session?.usage?.calls.used == 1,
            "used=\(server.session?.usage?.calls.used ?? -1)"
        )
        await practise()
        await hangUpACall()
        await refuseACountry()

        // Somebody else, on another phone: a stranger to this one.
        let other = SecretaryViewModel(server: ServerStore(persists: false, builtFor: server.baseURL))
        await other.refresh()
        check(
            "shows nobody else's tasks",
            other.server.isConnected && other.tasks.isEmpty && !model.tasks.isEmpty
                && other.server.endpoint.accessKey != firstKey,
            "mine=\(model.tasks.count) theirs=\(other.tasks.count) status=\(other.server.status)"
        )

        await visitAServerAtHome(firstKey: firstKey)

        show(.settings)
        try? await Task.sleep(for: .seconds(3))
        await server.refreshSession()
        let used = server.session?.usage?.calls.used ?? -1
        check(
            "knows the number the user is found by",
            server.session?.userNumber?.isEmpty == false,
            "number=\(server.session?.userNumber ?? "none")"
        )
        let draft = Draft(goal: "Write to the landlord about the heating")
        let isKept = Drafts.keep([draft], for: .message) && Drafts.load(.message) == [draft]
        let problem = await model.deleteEverything()
        check(
            "deletes everything about the user",
            problem == nil && model.tasks.isEmpty && server.session == nil,
            problem ?? "\(model.tasks.count) task(s) left"
        )
        check(
            "keeps what is typed until it is sent — or everything is deleted",
            isKept && Drafts.load(.message).isEmpty,
            "kept=\(isKept) left=\(Drafts.load(.message).count)"
        )
        await model.refresh()
        check(
            "goes on after that with an empty list — and no new free calls",
            server.isConnected && model.tasks.isEmpty && model.errorMessage == nil
                && used > 0 && server.session?.usage?.calls.used == used,
            "status=\(server.status) \(model.tasks.count) task(s) "
                + "used before=\(used) after=\(server.session?.usage?.calls.used ?? -1)"
        )
        show(.home)
        try? await Task.sleep(for: .seconds(3))
    }

    /// Before anything a user writes is kept by somebody else's server, they
    /// are asked: also for a reminder and a practice call, which go to no AI
    /// service. (This server is a simulation, so its calls go to none either.)
    private func askForPermission() async {
        let server = model.server
        AIConsent.withdrawAll()
        do {
            let reminder = try await model.consentMissing(for: .followup)
            let practice = try await model.consentMissing(for: .call, to: server.session?.practiceNumber)
            check(
                "asks before it keeps the first reminder or practice call",
                reminder.map(\.work) == [.keeping] && practice == reminder && AIConsent.granted(on: server).isEmpty,
                "reminder=\(reminder.map(\.id)) practice=\(practice.map(\.id))"
            )
            AIConsent.grant(reminder)
            let more = try await model.consentMissing(for: .followup)
            check(
                "does not ask twice, and lists the permission in Settings",
                more.isEmpty && AIConsent.granted(on: server) == reminder,
                "missing=\(more.map(\.id)) granted=\(AIConsent.granted(on: server).map(\.id))"
            )
        } catch {
            check("asks before it keeps the first reminder or practice call", false, error.localizedDescription)
        }
    }

    /// Somebody who has a server at home, too, points the app at it — and
    /// comes back later.
    private func visitAServerAtHome(firstKey: String) async {
        let server = model.server
        guard let address = UserDefaults.standard.string(forKey: "yaverSelfTestAddress"),
              let key = UserDefaults.standard.string(forKey: "yaverSelfTestKey")
        else { return }
        let tasks = Set(model.tasks.map(\.id))

        await server.use(address: address, key: key)
        await model.refresh()
        check(
            "can be pointed at a server at home instead",
            server.isConnected && !server.isForEverybody && server.hasLeftSharedServer
                && server.endpoint.accessKey == key && model.tasks.isEmpty,
            "status=\(server.status) place=\(server.place) \(model.tasks.count) task(s)"
        )

        await server.returnToSharedServer()
        await model.refresh()
        check(
            "comes back as the user it was before",
            server.isConnected && server.isForEverybody && server.endpoint.accessKey == firstKey
                && Set(model.tasks.map(\.id)) == tasks,
            "status=\(server.status) place=\(server.place) \(model.tasks.count) of \(tasks.count) task(s)"
        )
    }

    // MARK: - A server that asks for its access key

    private func keyPlan() async {
        let server = model.server
        let defaults = UserDefaults.standard
        guard let address = defaults.string(forKey: "yaverSelfTestAddress"),
              let key = defaults.string(forKey: "yaverSelfTestKey")
        else {
            check("has an address and a key to test with", false, "launch arguments missing")
            return
        }

        await server.use(address: address, key: "")
        check(
            "says so when the server wants a key",
            server.status == .needsKey,
            "status=\(server.status)"
        )

        await server.use(address: address, key: "not-the-key")
        check(
            "does not hand a wrong key over",
            server.status == .wrongKey && !server.keyTrusted,
            "status=\(server.status) trusted=\(server.keyTrusted)"
        )

        await server.use(address: address, key: key)
        check(
            "connects with the right key",
            server.isConnected && server.keyTrusted,
            "status=\(server.status) trusted=\(server.keyTrusted)"
        )

        await model.refresh()
        check(
            "loads the tasks with the key",
            server.isConnected && model.errorMessage == nil,
            model.errorMessage ?? "\(model.tasks.count) task(s)"
        )

        // What the server's pairing page opens when its button is tapped.
        var link = URLComponents()
        link.scheme = "yaver"
        link.host = "pair"
        link.queryItems = [
            URLQueryItem(name: "url", value: address),
            URLQueryItem(name: "key", value: key),
        ]
        if let url = link.url, let pairing = ServerStore.Pairing(link: url) {
            let paired = await server.pair(pairing)
            check(
                "connects through a pairing link",
                paired && server.isConnected && server.keyTrusted,
                "status=\(server.status) host=\(pairing.host)"
            )
        } else {
            check("connects through a pairing link", false, "the link was not understood")
        }

        show(.settings)
        try? await Task.sleep(for: .seconds(3))
    }

    // MARK: - Plumbing

    private func check(_ name: String, _ ok: Bool, _ detail: String = "") {
        report.checks.append(Check(name: name, ok: ok, detail: detail))
        save()
    }

    private func save() {
        guard let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
              let data = try? JSONEncoder().encode(report)
        else { return }
        try? data.write(to: folder.appending(path: "selftest.json"), options: .atomic)
    }

    /// Waits, as a person watching the screen would, until the task looks a
    /// certain way. What comes back is the task as the screens see it.
    private func wait(
        for id: String, upTo seconds: Double, until condition: (SecretaryTask) -> Bool
    ) async -> SecretaryTask? {
        let deadline = Date().addingTimeInterval(seconds)
        while Date() < deadline {
            if let task = model.task(withID: id), condition(task) { return task }
            try? await Task.sleep(for: .milliseconds(150))
        }
        return model.task(withID: id)
    }

    private func describe(_ task: SecretaryTask?) -> String {
        guard let task else { return "no task" }
        return "status=\(task.status.rawValue) lines=\(task.lines.count) "
            + "source=\(task.summarySource ?? "-") error=\(task.errorCode ?? "-") "
            + "summary=\((task.summary ?? "").prefix(70))"
    }
}
#endif
