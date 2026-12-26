import Foundation
import Observation

/// There is no server to send anything to. Says why in the words every screen
/// has for it.
struct NotConnected: LocalizedError {
    let trouble: ServerStore.Trouble?

    var errorDescription: String? {
        guard let trouble else { return ConnectionProblem.notRunning.title }
        return "\(trouble.title) \(trouble.advice)"
    }
}

/// The call that seemed to have got lost did arrive — and what was to be sent
/// now is not quite the same. So this is said once, and sending it is for the
/// user to decide.
struct ArrivedAfterAll: LocalizedError {
    var errorDescription: String? {
        L("An earlier request for this number did arrive: the call is on your list. Look there before you send this one.")
    }
}

@Observable
@MainActor
final class SecretaryViewModel {
    private(set) var tasks: [SecretaryTask] = []
    var isLoading = false
    /// The server has said which tasks there are. Until then an empty list
    /// means that nobody knows yet, not that there is nothing.
    private(set) var hasLoaded: Bool
    /// The last thing that went wrong, in words for the user. Cleared by the
    /// next thing that works.
    var errorMessage: String?

    let server: ServerStore
    private var pollTask: Task<Void, Never>?
    /// When the whole list was last asked for.
    private var listedAt = Date.distantPast
    /// How many tasks were sent from here since the app was opened.
    private var sentCount = 0
    /// Set when the screens are fed from fixtures and nothing may touch the network.
    private let isStaged: Bool
    /// Handed-back tasks whose report the user has opened. Kept on the phone:
    /// what has been read is a fact about this reader, not about the task.
    private var seenTaskIDs: Set<String>
    /// Tasks the user has just deleted. A list that was asked for before that
    /// can still arrive afterwards, and must not bring them back.
    private var deletedTaskIDs: Set<String> = []

    /// Requests that went out without an answer. Each is remembered until it is
    /// known what became of it — and one that did arrive for as long as the
    /// form it came from may be on screen.
    private var openRequests: [OpenRequest] = []
    /// Those from before iOS ended the app are among them.
    private var hasRecalled = false
    /// Calls that were made although their answer got lost, and that the user
    /// may not know of. Kept on the phone, like the reports that were opened.
    private var untoldTaskIDs: Set<String>

    private static let seenKey = "yaver.seenTasks"
    private static let untoldKey = "yaver.untoldTasks"

    /// What the server should know about the owner, as the app last had it.
    private struct WantedProfile: Equatable {
        var name: String
        var language: Language
        var callLanguage: Language
    }

    private var wantedProfile: WantedProfile?
    /// The save that is under way, if one is. There is never a second: whoever
    /// wants something saved waits for this one, which sends the newest
    /// values before it ends.
    private var profilePush: Task<Void, Never>?

    init(server: ServerStore? = nil, staged tasks: [SecretaryTask]? = nil) {
        self.server = server ?? .shared
        isStaged = tasks != nil
        hasLoaded = tasks != nil
        self.tasks = tasks ?? []
        seenTaskIDs = tasks == nil
            ? Set(UserDefaults.standard.stringArray(forKey: Self.seenKey) ?? [])
            : []
        untoldTaskIDs = tasks == nil
            ? Set(UserDefaults.standard.stringArray(forKey: Self.untoldKey) ?? [])
            : []
    }

    // MARK: - Derived state the screens read

    var activeTasks: [SecretaryTask] { tasks.filter { $0.status.isActive } }
    var hasActiveTasks: Bool { !activeTasks.isEmpty }
    var hasActiveCall: Bool { tasks.contains { $0.kind == .call && $0.status.isActive } }

    var completedCount: Int { tasks.filter { $0.status == .completed }.count }

    /// Tasks the secretary has handed back and the user has not looked at yet.
    var waitingCount: Int { tasks.filter(isWaiting).count }

    /// Something for the user to read: a draft to check, a question to answer,
    /// a message a caller left. It stops waiting once its report is opened.
    func isWaiting(_ task: SecretaryTask) -> Bool {
        guard !seenTaskIDs.contains(task.id) else { return false }
        switch task.status {
        case .needsInput, .draft: return true
        case .completed: return task.isInbound
        default: return false
        }
    }

    /// The user has the report of this task in front of them.
    func markSeen(_ task: SecretaryTask) {
        markKnown(task)
        guard !isStaged, isWaiting(task) else { return }
        seenTaskIDs.insert(task.id)
        // Remember only tasks that still exist, so the list cannot grow for ever.
        let current = Set(tasks.map(\.id))
        seenTaskIDs.formIntersection(current)
        UserDefaults.standard.set(Array(seenTaskIDs), forKey: Self.seenKey)
    }

    /// The user has this task in front of them: they know that it was sent.
    func markKnown(_ task: SecretaryTask) {
        openRequests.removeAll { $0.hasArrived && $0.made(task) }
        setUntold(untoldTaskIDs.subtracting([task.id]))
    }

    private func setUntold(_ ids: Set<String>) {
        guard !isStaged, ids != untoldTaskIDs else { return }
        untoldTaskIDs = ids
        UserDefaults.standard.set(Array(ids), forKey: Self.untoldKey)
    }

    func task(withID id: String) -> SecretaryTask? {
        tasks.first { $0.id == id }
    }

    private var api: APIClient { APIClient(server.endpoint) }

    /// Asks for the list and shows it. No list gets on screen in another way.
    private func loadList() async throws {
        var list: [SecretaryTask]
        var count: Int
        // Something was sent while the answer was on its way: that list may be
        // too old to have it. A call that has just begun must not vanish.
        repeat {
            count = sentCount
            list = try await api.listTasks()
        } while count != sentCount
        let fresh = list.filter { !deletedTaskIDs.contains($0.id) }
        settle(with: fresh)
        tasks = fresh
        hasLoaded = true
        listedAt = Date()
    }

    // MARK: - Requests whose answer never came

    /// The connection was gone, or iOS had ended the app. Where the request did
    /// arrive, its words are not kept any more as something still to be sent.
    private func settle(with fresh: [SecretaryTask]) {
        recall()
        var hasChanged = false
        for (index, open) in openRequests.enumerated() where !open.hasArrived {
            guard let task = fresh.first(where: open.made) else { continue }
            if task.kind == .call, !open.isNoted {
                openRequests[index].isNoted = true
                setUntold(untoldTaskIDs.union([task.id]))
            }
            // While the iPhone is locked, or full, nothing can be written down:
            // then it is for the next list.
            guard Drafts.remove(whatCameOf: open) else { continue }
            openRequests[index].hasArrived = true
            hasChanged = true
        }
        // A day is over, and it is not on the list: it never arrived.
        let isOver = { (open: OpenRequest) in
            !open.hasArrived && !open.isRecent && !fresh.contains(where: open.made)
        }
        if openRequests.contains(where: isOver) {
            openRequests.removeAll(where: isOver)
            hasChanged = true
        }
        if hasChanged { writeDown() }
    }

    private func recall() {
        guard !hasRecalled, let written = Drafts.openRequests() else { return }
        hasRecalled = true
        openRequests += written
    }

    /// On the iPhone as well: iOS may end the app before the answer comes.
    private func writeDown() {
        // What is there and has not been read yet must not go.
        guard hasRecalled else { return }
        Drafts.keep(openRequests.filter { !$0.hasArrived })
    }

    private func forget(_ request: NewTaskRequest) {
        openRequests.removeAll { $0.request == request }
        writeDown()
    }

    /// Whether these words of the form on screen were sent, and turned up in
    /// the list later on.
    func hasArrived(_ draft: Draft, as kind: TaskKind) -> Bool {
        openRequests.contains { $0.hasArrived && $0.request.kind == kind && $0.came(from: draft) }
    }

    /// A new form: the one before is gone, and the same words, typed once
    /// more, are a new request.
    func formOpens() {
        openRequests.removeAll(where: \.hasArrived)
    }

    // MARK: - Loading

    /// Connects if need be, then loads the ledger. Safe to call often.
    func refresh() async {
        guard !isStaged else { return }
        isLoading = tasks.isEmpty
        defer { isLoading = false }

        if !server.isConnected {
            guard await server.connect() else { return }
        }
        do {
            try await loadList()
            errorMessage = nil
            managePolling()
            let tasks = tasks
            Task { await Reminders.setMissing(for: tasks) }
        } catch {
            await handle(error)
        }
        // A profile the server could not take earlier gets another chance —
        // without holding up whoever asked for the refresh.
        _ = startProfilePush()
    }

    /// A request failed. If the server has gone quiet, look for it again — the
    /// computer may simply have a new address — and say what is wrong if it
    /// cannot be found.
    private func handle(_ error: Error) async {
        // The screen that asked was left meanwhile. Nothing is wrong.
        if error is CancellationError { return }
        guard let apiError = error as? APIError else {
            errorMessage = error.localizedDescription
            return
        }
        switch apiError {
        case .unreachable, .keyRequired, .keyInvalid:
            if await server.connect(), (try? await loadList()) != nil {
                errorMessage = nil
                managePolling()
            }
        default:
            errorMessage = apiError.localizedDescription
        }
    }

    /// The AI services a task of this kind would go to, and that the user has
    /// not allowed yet. What the server is set up for decides that, and it can
    /// change behind the app's back: a server that has begun to place real
    /// calls must not pass for a simulation. So it is asked first — and a task
    /// nobody can say this about is not sent.
    func consentMissing(for kind: TaskKind, to number: String? = nil) async throws -> [AIService] {
        if !(await server.refreshSession()) {
            guard await server.connect() else { throw NotConnected(trouble: server.trouble) }
        }
        // A practice call is acted out by the server itself.
        if server.isPractice(number) { return AIConsent.missingForPractice(server: server) }
        return AIConsent.missing(for: kind, server: server)
    }

    /// Whether the list has to be looked at before this request may be sent.
    private func hasToLook(before request: NewTaskRequest) -> Bool {
        // Nobody knows yet what there is: the new task could not be told from
        // an old one.
        guard hasLoaded else { return true }
        // It went out before, or another one to the same number did, and
        // nobody knows what became of it. Or there is a call the user does not
        // know of, and the list at hand is too old to have it.
        return openRequests.contains { !$0.hasArrived && $0.mayBeRepeated(by: request) }
            || (request.kind == .call && untoldTaskIDs.contains { task(withID: $0) == nil })
    }

    /// Sends a task to the server — once, also when the answer gets lost.
    ///
    /// - Parameter earlier: the task this one repeats, if the user asked for
    ///   exactly that. It is then not taken for the new one.
    @discardableResult
    func create(
        _ request: NewTaskRequest, repeating earlier: SecretaryTask? = nil
    ) async throws -> SecretaryTask {
        if !server.isConnected { _ = await server.connect() }
        recall()
        if hasToLook(before: request) {
            // Ringing somebody twice is worse than a moment's wait. Where
            // nobody can look, nothing is sent.
            try await loadList()
            setUntold(untoldTaskIDs.intersection(tasks.map(\.id)))
        }
        if let earlier { markKnown(earlier) }
        let before = openRequests.first { $0.request == request }
        if let before, let task = tasks.first(where: before.made),
           !before.hasArrived || request.kind != .call || untoldTaskIDs.contains(task.id) {
            return added(task, by: request)
        }
        // Where the same words did arrive before, they are now to be sent anew.
        openRequests.removeAll { $0.hasArrived && $0.saysTheSame(as: request) }
        let news = tasks.filter {
            untoldTaskIDs.contains($0.id) && $0.phoneNumber == request.phoneNumber
        }
        guard news.isEmpty else {
            // Once. Whoever then sends it all the same means it.
            setUntold(untoldTaskIDs.subtracting(news.map(\.id)))
            throw ArrivedAfterAll()
        }
        let isRetry = before?.hasArrived == false
        let open = OpenRequest(request, after: tasks)
        openRequests.removeAll { $0.request == request }
        openRequests.append(open)
        writeDown()
        do {
            return added(try await api.createTask(request), by: request)
        } catch where error is CancellationError || (error as? APIError)?.leavesOpen == true {
            // The answer got lost — which does not mean the request did. A
            // call may be ringing by now, and "could not reach the server"
            // would invite a second one. Look before saying so.
            try? await loadList()
            guard let task = tasks.first(where: open.made) else { throw error }
            return added(task, by: request)
        } catch {
            // A clear no. It says nothing about an earlier try, though: that
            // one may still be on its way.
            if !isRetry { forget(request) }
            throw error
        }
    }

    private func added(_ task: SecretaryTask, by request: NewTaskRequest) -> SecretaryTask {
        // It was this request that made it, and no other one in doubt.
        for index in openRequests.indices { openRequests[index].known.insert(task.id) }
        forget(request)
        setUntold(untoldTaskIDs.subtracting([task.id]))
        sentCount += 1
        tasks.removeAll { $0.id == task.id }
        tasks.insert(task, at: 0)
        managePolling()
        return task
    }

    /// Does something on the server — and once more, connected afresh, should
    /// it turn out not to know this phone any more: it may have been set up
    /// anew. Every further tap would only get the same refusal.
    private func reconnecting<Answer>(
        _ work: @MainActor () async throws -> Answer
    ) async throws -> Answer {
        do {
            return try await work()
        } catch let error as APIError where error.isAboutTheKey {
            guard await server.connect() else { throw NotConnected(trouble: server.trouble) }
            return try await work()
        }
    }

    /// Hangs up a call that is under way. Returns nil when it is done, or the
    /// reason it could not be — for the screen the button was on to show.
    @discardableResult
    func endCall(_ task: SecretaryTask) async -> String? {
        do {
            let ended = try await reconnecting { try await api.cancelTask(id: task.id) }
            replace(ended)
            return nil
        } catch {
            return error.localizedDescription
        }
    }

    /// Simulator only: plays a call that the secretary answers, so the user can
    /// see what "answer my calls" looks like before buying a number.
    func simulateIncomingCall(callerLanguage: Language) async -> SecretaryTask? {
        do {
            let task = try await api.simulateIncomingCall(callerLanguage: callerLanguage)
            replace(task)
            managePolling()
            return task
        } catch {
            errorMessage = error.localizedDescription
            return nil
        }
    }

    private func replace(_ task: SecretaryTask) {
        if let index = tasks.firstIndex(where: { $0.id == task.id }) {
            tasks[index] = task
        } else {
            tasks.insert(task, at: 0)
        }
    }

    /// Puts a report's "still to do" line on the list, as an entry of its own.
    /// It has no time and does not ring; for that there is the follow-up.
    /// Returns nil when it is done, or the reason it could not be.
    @discardableResult
    func addReminder(for task: SecretaryTask) async -> String? {
        guard let todo = task.todo, !todo.isEmpty else { return nil }
        do {
            _ = try await reconnecting {
                try await create(
                    NewTaskRequest(
                        kind: .reminder,
                        goal: todo,
                        summaryLanguage: task.summaryLanguage,
                        todoWhen: task.todoWhen
                    )
                )
            }
            return nil
        } catch {
            return error.localizedDescription
        }
    }

    /// True once this task's outstanding item is on the list.
    func hasReminder(for task: SecretaryTask) -> Bool {
        guard let todo = task.todo else { return false }
        return tasks.contains { $0.kind == .reminder && $0.goal == todo }
    }

    // MARK: - Deleting

    /// Deletes a task for good: on the server, from the list, and with the
    /// notification that was set for it.
    /// Returns nil when it is done, or the reason it could not be.
    func delete(_ task: SecretaryTask) async -> String? {
        do {
            try await reconnecting { try await api.deleteTask(id: task.id) }
        } catch let APIError.server(404, code, _, _) where code == "not_found" || !server.isForEverybody {
            // Already gone. That is what was wanted. (Only Yaver itself can
            // say so: a company that hosts a server has a "not found", too.)
        } catch {
            return error.localizedDescription
        }
        deletedTaskIDs.insert(task.id)
        tasks.removeAll { $0.id == task.id }
        setUntold(untoldTaskIDs.subtracting([task.id]))
        Reminders.cancel(id: task.id)
        return nil
    }

    /// Deletes everything there is about this user: on the server, and what
    /// the app has kept on the phone. Afterwards the app is as if it had just
    /// been installed.
    /// Returns nil when it is done, or the reason it could not be.
    func deleteEverything() async -> String? {
        if !server.isConnected { await server.connect() }
        guard server.isConnected || server.isTurnedAwayAsUser else {
            return NotConnected(trouble: server.trouble).localizedDescription
        }
        do {
            try await api.deleteEverything()
        } catch APIError.keyInvalid where server.isForEverybody {
            // The server does not know this user any more: nothing is left.
        } catch {
            return error.localizedDescription
        }
        stopPolling()
        Reminders.cancelAll()
        AIConsent.withdrawAll()
        Drafts.removeAll()
        deletedTaskIDs.formUnion(tasks.map(\.id))
        tasks = []
        openRequests = []
        seenTaskIDs = []
        untoldTaskIDs = []
        UserDefaults.standard.removeObject(forKey: Self.seenKey)
        UserDefaults.standard.removeObject(forKey: Self.untoldKey)
        errorMessage = nil
        wantedProfile = nil
        server.forgetSession()
        return nil
    }

    // MARK: - Profile

    /// Tells the server who the secretary works for. It needs the name and the
    /// two languages to answer calls and write notes when the app is not open:
    /// callers are greeted in the language calls are usually in, and the note
    /// is written in the language the owner reads.
    func syncProfile(name: String, language: Language, callLanguage: Language) async {
        wantedProfile = WantedProfile(name: name, language: language, callLanguage: callLanguage)
        // Waited for — but in a task of its own: whoever asks may be
        // cancelled (typing a name cancels the asking task with every key),
        // and a save that is under way must still finish, or the server is
        // left with half a name.
        await startProfilePush().value
    }

    /// The save of the owner's details that is running, or a new one.
    private func startProfilePush() -> Task<Void, Never> {
        if let running = profilePush { return running }
        let push = Task<Void, Never> { [weak self] in
            guard let self else { return }
            await self.pushProfile()
        }
        profilePush = push
        return push
    }

    /// Sends the owner's name and languages if the server does not have them.
    /// Nothing is shown when it fails — the server may just be busy with its
    /// phone service — but it is not forgotten either: every refresh tries
    /// again until the server has what the app shows.
    private func pushProfile() async {
        // Given up in the same breath as the last look at what is wanted, so
        // that whoever asks after that starts a save of their own instead of
        // waiting for one that is already leaving.
        defer { profilePush = nil }
        // One save at a time; again for as long as something else was asked
        // for while the last one was under way.
        while let wanted = wantedProfile,
              !isStaged, server.isConnected, server.health?.isCurrent == true {
            let known = server.session?.profile ?? ServerProfile()
            let trimmed = wanted.name.trimmingCharacters(in: .whitespacesAndNewlines)
            let name: String? = trimmed.isEmpty ? nil : trimmed
            guard known.name != name || known.language != wanted.language
                || known.callLanguage != wanted.callLanguage
            else {
                if wantedProfile == wanted { wantedProfile = nil }
                return
            }
            do {
                let saved = try await api.saveOwner(
                    APIClient.OwnerDetails(
                        name: name, language: wanted.language, callLanguage: wanted.callLanguage
                    )
                )
                server.setSession(profile: saved)
            } catch let APIError.server(status, _, _, _) where (400 ..< 500).contains(status) {
                // The server will not take these values, however often it is
                // asked: leave it until they change.
                if wantedProfile == wanted { wantedProfile = nil }
                return
            } catch {
                // Not now — the next refresh asks again.
                return
            }
            // Done, unless something else was asked for meanwhile.
            if wantedProfile == wanted {
                wantedProfile = nil
                return
            }
        }
    }

    /// Switches call answering on or off, or changes the note for callers.
    /// Returns nil on success, or the reason it could not be done.
    func saveAnswering(enabled: Bool, note: String) async -> String? {
        var profile = server.session?.profile ?? ServerProfile()
        profile.answerCalls = enabled
        let trimmed = note.trimmingCharacters(in: .whitespacesAndNewlines)
        profile.answerNote = trimmed.isEmpty ? nil : trimmed
        do {
            let saved = try await api.saveProfile(profile)
            server.setSession(profile: saved)
            managePolling()
            return nil
        } catch {
            return error.localizedDescription
        }
    }

    // MARK: - Polling
    //
    // The app has no push channel, so anything that changes on the server is
    // seen by asking: often while a call is live (the transcript should feel
    // live), slowly while only paperwork is in flight, and now and then when
    // the secretary is answering calls and one could come in at any time.

    /// The one task there is something to hear about, if it is just one.
    private var onlyOneToFollow: SecretaryTask? {
        let followed = tasks.filter(Self.isFollowed)
        return followed.count == 1 ? followed[0] : nil
    }

    /// It is being worked on, or its report is still being written.
    private static func isFollowed(_ task: SecretaryTask) -> Bool {
        task.status.isActive || task.isAwaitingReport
    }

    /// Asks what is new. While a single call goes on, only that call is asked
    /// about: the list holds every letter and every conversation there is, far
    /// too much for every second. It comes every twenty seconds all the same —
    /// another call may have been answered meanwhile — and once when the call
    /// and its report are done.
    private func look() async throws {
        guard let task = onlyOneToFollow, Date().timeIntervalSince(listedAt) < 20 else {
            return try await loadList()
        }
        let fresh: SecretaryTask
        do {
            fresh = try await api.getTask(id: task.id)
        } catch APIError.server(404, _, _, _) {
            return try await loadList()
        }
        // Deleted while the question was on its way: then it stays deleted.
        guard let index = tasks.firstIndex(where: { $0.id == fresh.id }) else { return }
        if tasks[index] != fresh { tasks[index] = fresh }
        if !Self.isFollowed(fresh) { try await loadList() }
    }

    private var pollInterval: Duration? {
        if hasActiveCall { return .milliseconds(1_200) }
        // The call is over; its report is still being written.
        if tasks.contains(where: \.isAwaitingReport) { return .seconds(2) }
        if hasActiveTasks { return .seconds(3) }
        if server.session?.profile.answerCalls == true { return .seconds(20) }
        return nil
    }

    private func managePolling() {
        guard !isStaged, pollTask == nil, pollInterval != nil else { return }
        pollTask = Task { [weak self] in
            // How many times in a row the server could not be found.
            var misses = 0
            while let self, !Task.isCancelled, let interval = self.pollInterval {
                try? await Task.sleep(for: interval)
                if Task.isCancelled { break }
                do {
                    try await self.look()
                    self.errorMessage = nil
                    misses = 0
                } catch {
                    // One missed poll is nothing. A server that has gone is
                    // looked for — and looked for again, at a gentler pace,
                    // for as long as there is something to follow: the Wi-Fi
                    // that dropped during a call is usually back in a moment,
                    // and the screen must pick the call up again by itself.
                    //
                    // A server that suddenly wants a key, or another one, is
                    // lost in the same way: asking it again as before changes
                    // nothing, while reconnecting puts the reason on screen.
                    guard let apiError = error as? APIError else { continue }
                    switch apiError {
                    case .unreachable, .keyRequired, .keyInvalid: break
                    default: continue
                    }
                    if await self.server.connect() {
                        misses = 0
                    } else {
                        misses += 1
                        try? await Task.sleep(for: .seconds(min(30, 5 * misses)))
                    }
                }
            }
            self?.pollTask = nil
        }
    }

    func stopPolling() {
        pollTask?.cancel()
        pollTask = nil
    }
}
