import CryptoKit
import Foundation
import Observation

enum ServerContract {
    /// The server contract this app is written against.
    static let apiVersion = 2
}

/// What a server says about itself to anyone who asks (`GET /health`).
struct ServerHealth: Decodable, Equatable {
    var service: String?
    var version: Int?
    var name: String?
    var provider: String?
    var simulated: Bool?
    var auth: String?
    var reports: String?
    /// What becomes of the words spoken on a call (see `CallRecord`).
    var callRecord: String?
    /// Proof that the server holds the access key: an HMAC of the challenge.
    var proof: String?

    /// Servers from before the app could find and pair with them answer with
    /// less; they still work, but should be updated.
    var isCurrent: Bool { (version ?? 0) >= ServerContract.apiVersion }
    var needsKey: Bool { auth == "key" }
    /// A server that is there for everybody: it gives every phone that asks a
    /// key of its own.
    var registersPhones: Bool { auth == "register" }
}

/// What the secretary knows about the person it works for.
struct ServerProfile: Codable, Equatable {
    var name: String?
    /// The language the owner reads: reports and notes are written in it.
    var language: Language = .en
    /// The language the owner's callers speak — that of the country they live
    /// in. A call the secretary answers is greeted in it.
    var callLanguage: Language?
    var answerCalls = false
    var answerNote: String?

    /// Written out in full, with an explicit null for an empty name or note:
    /// the server reads a missing field as "leave it as it is".
    func encode(to encoder: Encoder) throws {
        var values = encoder.container(keyedBy: CodingKeys.self)
        try values.encode(name, forKey: .name)
        try values.encode(language, forKey: .language)
        try values.encode(callLanguage, forKey: .callLanguage)
        try values.encode(answerCalls, forKey: .answerCalls)
        try values.encode(answerNote, forKey: .answerNote)
    }
}

/// How much of what a server does for one user in a month has been used, and
/// how much there is. Only a server for everybody counts like this.
struct ServerUsage: Decodable, Equatable {
    struct Count: Decodable, Equatable {
        var used: Int
        var limit: Int
        /// Nothing goes for anybody until then: what all users have together
        /// is used up.
        var pausedUntil: String?

        var isUsedUp: Bool { used >= limit }
        var pauseEnds: Date? { pausedUntil.flatMap(ISO8601DateFormatter.date(fromServer:)) }
    }

    /// Conversations: a call nobody answered is not one.
    var calls: Count
    /// Letters, messages and forms.
    var letters: Count
    /// The first moment of next month, when everybody starts again.
    var resetsAt: String?

    var resetDate: Date? { resetsAt.flatMap(ISO8601DateFormatter.date(fromServer:)) }
}

/// What the server tells the app once it is let in (`GET /api/session`).
struct ServerSession: Decodable, Equatable {
    /// The phone service calls go through: "retell", "twilio" — or "mock".
    var provider: String?
    var callRecord: String?
    var simulated = true
    /// False while a server for everybody cannot place real calls yet.
    var ready = true
    var reports = "basic"
    var canAnswerCalls = false
    var answerNumber: String?
    var reachable = false
    var allowedCountryPrefixes: [String] = []
    /// Between which hours phones may ring, by the clock of the place that is
    /// called. Nil where the server calls at any hour.
    struct CallingHours: Decodable, Equatable {
        var from: Int
        var until: Int
    }
    var callingHours: CallingHours?
    /// Where no phone may ring just now — by the prefix of the numbers there —
    /// and from when on it may again.
    var closedUntil: [String: String] = [:]
    var maxCallMinutes: Double?
    var maxCallsPerDay: Int?
    var callsToday: Int?
    /// A number that belongs to nobody: a call to it is acted out by the
    /// server, to show what one is like.
    var practiceNumber: String?
    /// What this user has had this month, and may have.
    var usage: ServerUsage?
    /// After how many days a finished task is deleted by itself.
    var keepDays: Int?
    /// What a server for everybody calls this user by. Whoever runs it needs
    /// it to find somebody's data; it knows its users by nothing else.
    var userNumber: String?
    /// Tasks, and everything else about this user, can be deleted from the app.
    var canDelete = false
    var addresses: [String] = []
    var profile = ServerProfile()

    private enum CodingKeys: String, CodingKey {
        case provider, callRecord, simulated, ready, reports, canAnswerCalls, answerNumber, reachable
        case allowedCountryPrefixes, callingHours, closedUntil, maxCallMinutes, maxCallsPerDay
        case callsToday, practiceNumber, usage, keepDays, userNumber, canDelete, addresses, profile
    }

    init() {}

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        provider = try values.decodeIfPresent(String.self, forKey: .provider)
        callRecord = try values.decodeIfPresent(String.self, forKey: .callRecord)
        simulated = try values.decodeIfPresent(Bool.self, forKey: .simulated) ?? true
        ready = try values.decodeIfPresent(Bool.self, forKey: .ready) ?? true
        reports = try values.decodeIfPresent(String.self, forKey: .reports) ?? "basic"
        canAnswerCalls = try values.decodeIfPresent(Bool.self, forKey: .canAnswerCalls) ?? false
        answerNumber = try values.decodeIfPresent(String.self, forKey: .answerNumber)
        reachable = try values.decodeIfPresent(Bool.self, forKey: .reachable) ?? false
        allowedCountryPrefixes =
            try values.decodeIfPresent([String].self, forKey: .allowedCountryPrefixes) ?? []
        callingHours = try values.decodeIfPresent(CallingHours.self, forKey: .callingHours)
        closedUntil = try values.decodeIfPresent([String: String].self, forKey: .closedUntil) ?? [:]
        maxCallMinutes = try values.decodeIfPresent(Double.self, forKey: .maxCallMinutes)
        maxCallsPerDay = try values.decodeIfPresent(Int.self, forKey: .maxCallsPerDay)
        callsToday = try values.decodeIfPresent(Int.self, forKey: .callsToday)
        practiceNumber = try values.decodeIfPresent(String.self, forKey: .practiceNumber)
        usage = try values.decodeIfPresent(ServerUsage.self, forKey: .usage)
        keepDays = try values.decodeIfPresent(Int.self, forKey: .keepDays)
        userNumber = try values.decodeIfPresent(String.self, forKey: .userNumber)
        canDelete = try values.decodeIfPresent(Bool.self, forKey: .canDelete) ?? false
        addresses = try values.decodeIfPresent([String].self, forKey: .addresses) ?? []
        profile = try values.decodeIfPresent(ServerProfile.self, forKey: .profile) ?? ServerProfile()
    }

    /// From when on this number may be rung again, if it is too early or too
    /// late for that now. As long as the number does not say which country it
    /// is in, that has to be so in every country the server calls.
    func opensAgain(for number: String, now: Date = Date()) -> Date? {
        let closed = closedUntil
            .compactMapValues(ISO8601DateFormatter.date(fromServer:))
            .filter { $0.value > now }
        let country = allowedCountryPrefixes
            .filter { number.hasPrefix($0) }
            .max { $0.count < $1.count }
        if let country { return closed[country] }
        guard allowedCountryPrefixes.allSatisfy({ closed[$0] != nil }) else { return nil }
        return closed.values.min()
    }
}

/// Where the app's server is, whether it can be reached, and what it can do.
///
/// There are two kinds. A server for everybody (see `HostedServer`) is always
/// at the same address, and the app joins it by itself: whoever uses Yaver
/// never sees that there is one. A server of one's own runs at home. Its
/// address is a setting: found on the local network automatically, handed over
/// by a QR code, or typed in — and looked for again whenever it stops
/// answering, because a compiled-in address left the app dead as soon as the
/// Wi-Fi gave the computer another one.
@Observable
@MainActor
final class ServerStore {
    static let shared = ServerStore()

    enum Status: Equatable {
        /// Not tried yet.
        case unknown
        case checking
        case connected
        /// Nothing answered. The associated value says what went wrong.
        case unreachable(ConnectionProblem)
        /// The server is there, but wants an access key the app does not have.
        case needsKey
        /// The server is there, but does not accept the key the app has.
        case wrongKey
        /// The server for everybody is there, but does not take this phone in
        /// now. The associated value says why, in words for the user.
        case turnedAway(String)
    }

    /// Whose server the app works with.
    enum Place: Equatable {
        /// One that is there for everybody, always at this address.
        case shared(URL)
        /// The user's own.
        case own
    }

    /// What stands between the app and its server, in words for the user.
    struct Trouble: Equatable {
        let title: String
        let advice: String
    }

    private(set) var place: Place
    private(set) var status: Status = .unknown
    private(set) var health: ServerHealth?
    private(set) var session: ServerSession?
    /// The address in use.
    private(set) var baseURL: URL
    /// The key that opens the user's own server.
    private(set) var accessKey: String
    /// The key the server for everybody has given this user. It belongs to the
    /// address in `place`, and is shown to no other.
    private var userKey = ""
    /// Other addresses this server has been seen at — tried when the one in
    /// use stops answering (the Wi-Fi address changed, the phone left home).
    private(set) var knownAddresses: [String]

    /// True once the server in use has proved it holds the access key. Until
    /// then the key is not sent to it.
    private(set) var keyTrusted = false
    /// The system's error number and the address it was for, when the server
    /// did not answer — shown small in Settings.
    private(set) var failureDetail: String?
    /// True when the last thing tried was an address a person gave — typed or
    /// scanned — and it did not work. What went wrong with *that* address is
    /// then worth keeping on screen, rather than replacing it by a search.
    private(set) var lastAttemptWasExplicit = false
    /// The same for an app that works with the server for everybody: that one
    /// goes on as before, so its own state says nothing about what went wrong
    /// with the address somebody gave.
    private(set) var failedAttempt: Trouble?

    private let defaults: UserDefaults
    private let persists: Bool
    /// The server this copy of the app was built for, if there is one.
    private let builtFor: URL?
    private var connecting: Task<Bool, Never>?

    private enum Key {
        static let url = "yaver.serverURL"
        static let known = "yaver.serverAddresses"
        /// Where the user went instead of the server the app was built for:
        /// `own`, or the address of another server for everybody.
        static let place = "yaver.serverPlace"
        static let own = "own"
    }

    init(
        defaults: UserDefaults = .standard, persists: Bool = true, builtFor: URL? = HostedServer.url
    ) {
        self.defaults = defaults
        self.persists = persists
        self.builtFor = builtFor
        accessKey = persists ? Keychain.readKey() : ""
        knownAddresses = defaults.stringArray(forKey: Key.known) ?? []

        let chosen = defaults.string(forKey: Key.place)
        if chosen != Key.own, let url = HostedServer.address(from: chosen) ?? builtFor {
            place = .shared(url)
            baseURL = url
            userKey = persists ? Keychain.readUserKey(of: Self.name(of: url)) : ""
        } else {
            place = .own
            baseURL = defaults.string(forKey: Key.url).flatMap(URL.init(string:)) ?? AppConfig.baseURL
        }
    }

    // MARK: - What the screens read

    var isConnected: Bool { status == .connected }
    /// True while the app works with a server that is there for everybody.
    /// The screens then speak of "Yaver", and of no server anywhere.
    var isForEverybody: Bool { place != .own }
    /// The user has connected a server of their own to an app that was built
    /// for another one — and can go back to that.
    var hasLeftSharedServer: Bool { builtFor != nil && place == .own }
    var isSimulated: Bool { session?.simulated ?? health?.simulated ?? true }
    /// Whether a call to this number rings nobody, even where calls are real.
    func isPractice(_ number: String?) -> Bool {
        guard let practice = session?.practiceNumber else { return false }
        return number == practice
    }
    var isOutdated: Bool { health.map { !$0.isCurrent } ?? false }
    var serverName: String { health?.name ?? baseURL.host() ?? "" }
    /// What becomes of the words spoken on a call that goes through this
    /// server. Servers from before there was a choice record the sound.
    var callRecord: CallRecord {
        if let said = session?.callRecord ?? health?.callRecord { return CallRecord(rawValue: said) ?? .unknown }
        return isForEverybody && health == nil ? .unknown : .recorded
    }
    var endpoint: ServerEndpoint {
        switch place {
        case let .shared(url):
            return ServerEndpoint(baseURL: url, accessKey: userKey, isForEverybody: true)
        case .own:
            return ServerEndpoint(baseURL: baseURL, accessKey: keyTrusted ? accessKey : "")
        }
    }

    /// What is wrong with the connection — the same words on every screen.
    /// Nil while all is well, or while nobody knows yet.
    var trouble: Trouble? { Self.trouble(status, forEverybody: isForEverybody) }

    private static func trouble(_ status: Status, forEverybody: Bool) -> Trouble? {
        switch status {
        case .unknown, .checking, .connected:
            return nil
        case let .turnedAway(reason):
            return Trouble(title: L("Yaver cannot be used right now."), advice: reason)
        case let .unreachable(problem) where forEverybody:
            return Trouble(title: problem.sharedTitle, advice: problem.sharedAdvice)
        case let .unreachable(problem):
            return Trouble(title: problem.title, advice: problem.advice)
        case .needsKey where forEverybody, .wrongKey where forEverybody:
            // The app sees to the key by itself; that it did not work out is
            // nothing the user could do anything about.
            return Trouble(
                title: ConnectionProblem.notRunning.sharedTitle,
                advice: ConnectionProblem.notRunning.sharedAdvice
            )
        case .needsKey:
            return Trouble(
                title: L("This server needs an access key."),
                advice: L("On your computer, look at the server’s window and scan the code it shows with the iPhone’s Camera.")
            )
        case .wrongKey:
            return Trouble(
                title: L("The server did not accept the access key."),
                advice: L("Scan the code the server shows again, with the iPhone’s Camera.")
            )
        }
    }

    /// The server for everybody does not take this phone in now, but knows it:
    /// what it has of this user can be deleted all the same.
    var isTurnedAwayAsUser: Bool {
        guard case .turnedAway = status else { return false }
        return !userKey.isEmpty
    }

    // MARK: - Connecting

    /// Makes sure there is a server to talk to: the one for everybody, or the
    /// user's own — at the saved address first, then at the others it has been
    /// seen at, then by a search of the local network.
    @discardableResult
    func connect(searchNetwork: Bool = true) async -> Bool {
        if let running = connecting {
            // An attempt is under way: wait for it rather than start a second.
            if await running.value { return true }
            // It found nothing — but it may have started before something
            // changed, most often before the iPhone's "allow local network?"
            // question was answered. So this caller looks once more, freshly
            // (or joins whoever already does).
            if let newer = connecting, newer != running { return await newer.value }
        }
        let attempt = Task { await self.establish(searchNetwork: searchNetwork) }
        connecting = attempt
        let result = await attempt.value
        if connecting == attempt { connecting = nil }
        return result
    }

    private func establish(searchNetwork: Bool) async -> Bool {
        status = .checking
        failureDetail = nil
        lastAttemptWasExplicit = false
        if case let .shared(url) = place { return await join(url) }
        var lastProblem: ConnectionProblem?

        var candidates: [URL] = []
        // "localhost" is the computer itself: right for the simulator, never
        // right on a real iPhone, where it would only produce a misleading error.
        if !Self.isThisDevice(baseURL) || Self.runsInSimulator { candidates.append(baseURL) }
        for address in knownAddresses {
            if let url = URL(string: address), !candidates.contains(url),
               !Self.isThisDevice(url) || Self.runsInSimulator {
                candidates.append(url)
            }
        }

        // A server that wants a key but cannot prove it holds ours is not our
        // server — or ours with another key. Either way the key stays here.
        var sawStranger = false

        for url in candidates {
            let challenge = Self.challenge()
            switch await APIClient.probe(url, challenge: challenge) {
            case let .success(found):
                // A server for everybody is one somebody chose, never one
                // that is stumbled upon while looking for one's own.
                if found.registersPhones { continue }
                if let trusted = trust(found, key: accessKey, challenge: challenge) {
                    return await adopt(url, health: found, keyTrusted: trusted)
                }
                sawStranger = true
            case let .failure(failure):
                if url == baseURL {
                    lastProblem = failure.problem
                    failureDetail = Self.detail(failure, url)
                }
            }
        }

        if searchNetwork {
            let found = await ServerDiscovery.search()
            for url in found.urls where !candidates.contains(url) {
                let challenge = Self.challenge()
                if case let .success(health) = await APIClient.probe(url, challenge: challenge),
                   !health.registersPhones,
                   let trusted = trust(health, key: accessKey, challenge: challenge) {
                    return await adopt(url, health: health, keyTrusted: trusted)
                }
            }
            if found.permissionDenied {
                keyTrusted = false
                status = .unreachable(.localNetworkDenied)
                return false
            }
        }

        // No server has proved itself: until one does, the key goes nowhere —
        // least of all to whatever now answers at the old address.
        keyTrusted = false
        if sawStranger {
            status = .wrongKey
        } else {
            status = .unreachable(lastProblem ?? .noServerFound)
        }
        return false
    }

    // MARK: - The server for everybody

    /// Connects to the server that is there for everybody. It is always at the
    /// same address: there is nothing to look for on the local network, and no
    /// reason for the iPhone to ask whether Yaver may.
    private func join(_ url: URL) async -> Bool {
        switch await APIClient.probe(url, challenge: Self.challenge(), patience: .steady) {
        case let .failure(failure):
            failureDetail = Self.detail(failure, url)
            status = .unreachable(failure.problem)
            return false
        case let .success(found):
            guard found.registersPhones else {
                // Something answers there, but not the server the app is for.
                status = .unreachable(.notOurServer)
                return false
            }
            return await adopt(url, health: found, keyTrusted: false)
        }
    }

    /// Makes this phone known to the server for everybody. The first time it
    /// asks for a key; from then on that key is who this user is — also after
    /// the app has been deleted and installed again.
    private func enter() async -> Bool {
        let isNew = userKey.isEmpty
        if isNew {
            guard await register() else { return false }
        }
        if await letIn() { return true }
        // The server does not know this user any more: they have not used it
        // for a year, or it has been set up anew. They start afresh. Once — a
        // server that turns down the key it has just given out is not asked
        // for another.
        guard status == .wrongKey, !isNew else { return false }
        keepUserKey("")
        guard await register() else { return false }
        return await letIn()
    }

    private func register() async -> Bool {
        do {
            keepUserKey(try await APIClient(endpoint).register())
            return true
        } catch {
            status = Self.status(for: error)
            return false
        }
    }

    private func keepUserKey(_ key: String) {
        userKey = key
        if persists, case let .shared(url) = place {
            Keychain.saveUserKey(key, of: Self.name(of: url))
        }
    }

    /// Everything the server had of this user has been deleted: what the app
    /// knew about it no longer holds.
    ///
    /// The key stays. To a server for everybody it is a random number, and all
    /// that is left there under it is how much has been used this month — with
    /// a new key, deleting one's data would be a way to calls without end.
    func forgetSession() {
        session = nil
        status = .unknown
    }

    /// Leaves the user's own server and goes back to the one the app was
    /// built for.
    @discardableResult
    func returnToSharedServer() async -> Bool {
        guard let builtFor else { return false }
        await waitForRunningAttempt()
        settle(.shared(builtFor))
        baseURL = builtFor
        health = nil
        session = nil
        keyTrusted = false
        return await connect()
    }

    /// Notes whose server the app works with from now on.
    private func settle(_ new: Place) {
        guard new != place else { return }
        place = new
        userKey = ""
        var kept: String? = Key.own
        if case let .shared(url) = new {
            if persists { userKey = Keychain.readUserKey(of: Self.name(of: url)) }
            kept = url.absoluteString
        }
        // What the app was built for is not written down: a new version of
        // the app may bring a new address along.
        if new == (builtFor.map(Place.shared) ?? .own) { kept = nil }
        if persists { defaults.set(kept, forKey: Key.place) }
    }

    /// A server's name for its key in the Keychain: "yaver.example.com", with
    /// the port if it is not the usual one.
    private static func name(of url: URL) -> String {
        let host = (url.host() ?? url.absoluteString).lowercased()
        return url.port.map { "\(host):\($0)" } ?? host
    }

    // MARK: - The user's own server

    private static var runsInSimulator: Bool {
        #if targetEnvironment(simulator)
        return true
        #else
        return false
        #endif
    }

    private static func isThisDevice(_ url: URL) -> Bool {
        let host = url.host() ?? ""
        return host == "localhost" || host == "127.0.0.1" || host == "::1"
    }

    /// "-1004 · 192.168.2.56:8787" — small print for whoever is debugging.
    private static func detail(_ failure: ProbeFailure, _ url: URL) -> String {
        failure.code.map { "\($0) · \(name(of: url))" } ?? name(of: url)
    }

    private static func challenge() -> String {
        UUID().uuidString + UUID().uuidString
    }

    /// Whether to talk to a server that answered, and whether to give it the key.
    ///
    /// - `false`: go ahead without the key — the server asks for none, or the
    ///   app has none to give (it will then be asked for one).
    /// - `true`: the server proved it holds the same key; send it.
    /// - `nil`: the server wants a key and could not prove it holds ours. The
    ///   app finds servers by itself, so this check is what keeps the key from
    ///   being handed to whatever happens to answer on a strange network.
    private func trust(_ found: ServerHealth, key: String, challenge: String) -> Bool? {
        guard found.needsKey, !key.isEmpty else { return false }
        let expected = HMAC<SHA256>.authenticationCode(
            for: Data(challenge.utf8), using: SymmetricKey(data: Data(key.utf8))
        )
        let hex = expected.map { String(format: "%02x", $0) }.joined()
        return found.proof == hex ? true : nil
    }

    /// Settles on an address that answered, then asks to be let in.
    private func adopt(_ url: URL, health found: ServerHealth, keyTrusted trusted: Bool) async -> Bool {
        keyTrusted = trusted
        health = found
        if found.registersPhones {
            settle(.shared(url))
            baseURL = url
            return await enter()
        }

        settle(.own)
        if url != baseURL {
            baseURL = url
            if persists { defaults.set(url.absoluteString, forKey: Key.url) }
        }
        remember([url.absoluteString])

        guard found.isCurrent else {
            // An older server has no session to ask for; its tasks still work.
            session = nil
            status = .connected
            return true
        }

        return await letIn()
    }

    /// Asks the server to be let in, with the key the app has for it.
    private func letIn() async -> Bool {
        do {
            let fresh = try await APIClient(endpoint).session()
            session = fresh
            if !isForEverybody { remember(fresh.addresses) }
            status = .connected
            return true
        } catch {
            status = Self.status(for: error)
            return false
        }
    }

    private static func status(for error: Error) -> Status {
        guard let error = error as? APIError else { return .unreachable(.notRunning) }
        switch error {
        case .keyRequired: return .needsKey
        case .keyInvalid: return .wrongKey
        case let .unreachable(problem, _, _): return .unreachable(problem)
        // The server knows very well what it is saying no to, and says why.
        case let .server(_, code, _, _) where APIError.turnsPhoneAway(code):
            return .turnedAway(error.localizedDescription)
        case .server, .unreadable: return .unreachable(.notRunning)
        }
    }

    private func remember(_ addresses: [String]) {
        var merged = knownAddresses
        for address in addresses where !merged.contains(address) { merged.append(address) }
        // Recent ones matter; a list that only grows would slow every search.
        knownAddresses = Array(merged.suffix(8))
        if persists { defaults.set(knownAddresses, forKey: Key.known) }
    }

    /// Points the app at an address the user typed, scanned or tapped. The
    /// server in use is only given up once the new one has answered.
    @discardableResult
    func use(address: String, key: String?) async -> Bool {
        await waitForRunningAttempt()
        failedAttempt = nil
        let before = (place: place, status: status, detail: failureDetail)
        let attempt = Task { await self.switchTo(address: address, key: key) }
        connecting = attempt
        let result = await attempt.value
        if connecting == attempt { connecting = nil }
        if !result, isForEverybody, place == before.place {
            // The server for everybody has nothing to do with it, and must
            // not look as if it were down.
            failedAttempt = Self.trouble(status, forEverybody: false)
            (status, failureDetail) = (before.status, before.detail)
        } else {
            lastAttemptWasExplicit = !result
        }
        return result
    }

    /// One attempt at a time: a search that is still under way must not write
    /// its "nothing found" over what the next one finds.
    private func waitForRunningAttempt() async {
        while let running = connecting {
            _ = await running.value
            if connecting == running { connecting = nil }
        }
    }

    private func switchTo(address: String, key: String?) async -> Bool {
        guard let url = Self.url(from: address) else {
            status = .unreachable(.badAddress)
            return false
        }
        // Plain http is for the home network. Anything on the internet has to
        // be https, or the access key would travel in the clear.
        guard url.scheme == "https" || Self.isLocal(url) else {
            status = .unreachable(.needsHTTPS)
            return false
        }
        let candidateKey = (key ?? accessKey).trimmingCharacters(in: .whitespacesAndNewlines)

        status = .checking
        failureDetail = nil
        let challenge = Self.challenge()
        // Patient: this may be the app's first reach into the home network,
        // with the iPhone's question about it still on screen.
        switch await APIClient.probe(url, challenge: challenge, patience: .patient) {
        case let .failure(failure):
            failureDetail = Self.detail(failure, url)
            status = .unreachable(failure.problem)
            return false
        case let .success(found):
            // Nobody has to bring a key to a server for everybody.
            if found.registersPhones { return await adopt(url, health: found, keyTrusted: false) }
            guard let trusted = trust(found, key: candidateKey, challenge: challenge) else {
                status = .wrongKey
                return false
            }
            accessKey = candidateKey
            if persists { Keychain.saveKey(candidateKey) }
            return await adopt(url, health: found, keyTrusted: trusted)
        }
    }

    /// An address on the home network: a private IPv4 address, a `.local`
    /// name, a bare host name, or this device itself.
    nonisolated static func isLocal(_ url: URL) -> Bool {
        guard let host = url.host()?.lowercased(), !host.isEmpty else { return false }
        if host == "localhost" || host.hasSuffix(".local") || !host.contains(".") { return true }
        let parts = host.split(separator: ".").compactMap { Int($0) }
        guard parts.count == 4, parts.allSatisfy({ (0 ... 255).contains($0) }) else { return false }
        switch (parts[0], parts[1]) {
        case (10, _), (127, _), (192, 168), (169, 254): return true
        case (172, 16 ... 31): return true
        // The range carriers and some VPNs (Tailscale) hand out.
        case (100, 64 ... 127): return true
        default: return false
        }
    }

    /// What a pairing link asks for: `yaver://pair?url=http://192.168.2.56:8787&key=…`
    /// The server's pairing page opens such a link.
    struct Pairing: Equatable {
        let address: String
        let key: String?

        init?(link: URL) {
            guard link.scheme == "yaver", link.host() == "pair",
                  let items = URLComponents(url: link, resolvingAgainstBaseURL: false)?.queryItems,
                  let address = items.first(where: { $0.name == "url" })?.value,
                  ServerStore.url(from: address) != nil
            else { return nil }
            self.address = address
            key = items.first(where: { $0.name == "key" })?.value
        }

        /// The server's host, for asking the user whether they meant this.
        var host: String { ServerStore.url(from: address)?.host() ?? address }
    }

    @discardableResult
    func pair(_ pairing: Pairing) async -> Bool {
        // A link without a key leaves the key the app already has alone.
        await use(address: pairing.address, key: pairing.key)
    }

    /// Re-reads what the server offers and what it knows about this phone.
    /// Both can change behind the app's back: real calls are set up on the
    /// computer, or another phone takes over call answering. Says whether what
    /// the app knows is now as the server has it.
    @discardableResult
    func refreshSession() async -> Bool {
        guard persists else { return true }
        guard isConnected, health?.isCurrent == true,
              let fresh = try? await APIClient(endpoint).session()
        else { return false }
        session = fresh
        return true
    }

    func setSession(profile: ServerProfile) {
        session?.profile = profile
    }

    /// Accepts "192.168.2.56:8787", "my-mac.local" or a full URL.
    nonisolated static func url(from text: String) -> URL? {
        var address = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !address.isEmpty else { return nil }
        if !address.contains("://") {
            // Typed without "http://" or "https://": a computer at home speaks
            // plain HTTP on the server's port, an address on the internet
            // ("yaver.example.com") is reached over HTTPS.
            let home = URL(string: "http://" + address).map(isLocal) ?? true
            address = (home ? "http://" : "https://") + address
        }
        while address.hasSuffix("/") { address.removeLast() }
        guard var components = URLComponents(string: address),
              let host = components.host, !host.isEmpty
        else { return nil }
        // A bare address means the server's own port, not the web's.
        if components.port == nil, components.scheme == "http" { components.port = 8787 }
        components.path = ""
        components.query = nil
        components.fragment = nil
        return components.url
    }

    #if DEBUG
    /// For previews and screenshots: a store that already looks connected.
    func stage(health: ServerHealth, session: ServerSession, status: Status = .connected) {
        self.health = health
        self.session = session
        self.status = status
    }
    #endif
}
