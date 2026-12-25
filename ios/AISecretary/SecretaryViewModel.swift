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

@Observable
@MainActor
final class SecretaryViewModel {
    private(set) var tasks: [SecretaryTask] = []
    var isLoading = false
    /// The last thing that went wrong, in words for the user. Cleared by the
    /// next thing that works.
    var errorMessage: String?

    let server: ServerStore
    private var pollTask: Task<Void, Never>?
    /// Set when the screens are fed from fixtures and nothing may touch the network.
    private let isStaged: Bool
    /// Handed-back tasks whose report the user has opened. Kept on the phone:
    /// what has been read is a fact about this reader, not about the task.
    private var seenTaskIDs: Set<String>
    /// Tasks the user has just deleted. A list that was asked for before that
    /// can still arrive afterwards, and must not bring them back.
    private var deletedTaskIDs: Set<String> = []

    private static let seenKey = "yaver.seenTasks"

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
        self.tasks = tasks ?? []
        seenTaskIDs = tasks == nil
            ? Set(UserDefaults.standard.stringArray(forKey: Self.seenKey) ?? [])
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
        guard !isStaged, isWaiting(task) else { return }
        seenTaskIDs.insert(task.id)
        // Remember only tasks that still exist, so the list cannot grow for ever.
        let current = Set(tasks.map(\.id))
        seenTaskIDs.formIntersection(current)
        UserDefaults.standard.set(Array(seenTaskIDs), forKey: Self.seenKey)
    }

    func task(withID id: String) -> SecretaryTask? {
        tasks.first { $0.id == id }
    }

    private var api: APIClient { APIClient(server.endpoint) }

    /// Every list that comes from the server goes through here.
    private func show(_ fresh: [SecretaryTask]) {
        tasks = fresh.filter { !deletedTaskIDs.contains($0.id) }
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
            show(try await api.listTasks())
            errorMessage = nil
            managePolling()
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
        guard let apiError = error as? APIError else {
            errorMessage = error.localizedDescription
            return
        }
        switch apiError {
        case .unreachable, .keyRequired, .keyInvalid:
            if await server.connect(), let fresh = try? await api.listTasks() {
                show(fresh)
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

    @discardableResult
    func create(_ request: NewTaskRequest) async throws -> SecretaryTask {
        if !server.isConnected { _ = await server.connect() }
        let known = Set(tasks.map(\.id))
        let task: SecretaryTask
        do {
            task = try await api.createTask(request)
        } catch let error as APIError where error.isConnectionFailure {
            // The answer got lost — which does not mean the request did. A
            // call may be ringing by now, and "could not reach the server"
            // would invite a second one. Look before saying so.
            guard let placed = await taskCreated(by: request, besides: known) else { throw error }
            task = placed
        }
        tasks.removeAll { $0.id == task.id }
        tasks.insert(task, at: 0)
        managePolling()
        return task
    }

    /// The task a request made on the server, if it made one: the same kind,
    /// wording and number, new since the request was sent.
    private func taskCreated(
        by request: NewTaskRequest, besides known: Set<String>
    ) async -> SecretaryTask? {
        guard let fresh = try? await api.listTasks() else { return nil }
        show(fresh)
        return fresh.first { task in
            !known.contains(task.id)
                && task.kind == request.kind
                && task.goal.trimmingCharacters(in: .whitespacesAndNewlines)
                    == request.goal.trimmingCharacters(in: .whitespacesAndNewlines)
                && task.phoneNumber == request.phoneNumber
                && (task.createdDate.map { Date().timeIntervalSince($0) < 300 } ?? false)
        }
    }

    /// Hangs up a call that is under way. Returns nil when it is done, or the
    /// reason it could not be — for the screen the button was on to show.
    @discardableResult
    func endCall(_ task: SecretaryTask) async -> String? {
        do {
            let ended = try await api.cancelTask(id: task.id)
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

    /// Turns a report's "still to do" line into a reminder of its own, which is
    /// what the design's *Add reminder* button does.
    /// Returns nil when it is done, or the reason it could not be.
    @discardableResult
    func addReminder(for task: SecretaryTask) async -> String? {
        guard let todo = task.todo, !todo.isEmpty else { return nil }
        do {
            try await create(
                NewTaskRequest(
                    kind: .reminder,
                    goal: todo,
                    summaryLanguage: task.summaryLanguage,
                    todoWhen: task.todoWhen
                )
            )
            return nil
        } catch {
            return error.localizedDescription
        }
    }

    /// True once a reminder exists for this task's outstanding item.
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
            try await api.deleteTask(id: task.id)
        } catch APIError.server(404, _, _, _) {
            // Already gone. That is what was wanted.
        } catch {
            return error.localizedDescription
        }
        deletedTaskIDs.insert(task.id)
        tasks.removeAll { $0.id == task.id }
        Reminders.cancel(id: task.id)
        return nil
    }

    /// Deletes everything there is about this user: on the server, and what
    /// the app has kept on the phone. Afterwards the app is as if it had just
    /// been installed.
    /// Returns nil when it is done, or the reason it could not be.
    func deleteEverything() async -> String? {
        if !server.isConnected { await server.connect() }
        guard server.isConnected else {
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
        deletedTaskIDs.formUnion(tasks.map(\.id))
        tasks = []
        seenTaskIDs = []
        UserDefaults.standard.removeObject(forKey: Self.seenKey)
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
                    self.show(try await self.api.listTasks())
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
