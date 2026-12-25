import Foundation

/// Why the server could not be reached — worked out from the system's error, so
/// the app can say something a person can act on instead of an error code.
enum ConnectionProblem: Error, Equatable {
    /// Nothing is listening at the address: the server is not running, the
    /// computer is asleep, or the address is no longer the computer's.
    case notRunning
    /// The address could not be found on this network at all.
    case notFound
    /// No answer in time: usually a different Wi-Fi, or a firewall.
    case timedOut
    /// The iPhone has no network, or the app may not use the local network.
    case offline
    /// iOS refused a plain-HTTP connection to an address on the internet.
    case needsHTTPS
    /// No secure connection came about: the certificate has run out, or was
    /// issued by nobody the iPhone knows — or the iPhone's own clock is wrong.
    case insecure
    case badAddress
    /// Something answered, but it is not this app's server.
    case notOurServer
    /// The app may not use the local network, so it can neither search for
    /// the server nor reach it.
    case localNetworkDenied
    /// No address is known yet, and a search of the Wi-Fi found no server.
    case noServerFound

    init(_ error: Error) {
        guard let urlError = error as? URLError else {
            self = .notRunning
            return
        }
        switch urlError.code {
        case .cannotConnectToHost, .networkConnectionLost:
            self = .notRunning
        case .cannotFindHost, .dnsLookupFailed:
            self = .notFound
        case .timedOut:
            self = .timedOut
        case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff:
            self = .offline
        case .appTransportSecurityRequiresSecureConnection:
            self = .needsHTTPS
        case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
             .serverCertificateHasUnknownRoot, .serverCertificateNotYetValid:
            self = .insecure
        case .badURL, .unsupportedURL:
            self = .badAddress
        default:
            self = .notRunning
        }
    }

    /// One sentence saying what is wrong.
    var title: String {
        switch self {
        case .notRunning: return L("The server is not answering.")
        case .notFound: return L("That address was not found on this network.")
        case .timedOut: return L("The server took too long to answer.")
        case .offline: return L("The iPhone is offline, or Yaver may not use the local network.")
        case .needsHTTPS: return L("This address needs a secure (https) connection.")
        case .insecure: return L("The secure connection to the server failed.")
        case .badAddress: return L("That does not look like a server address.")
        case .notOurServer: return L("Something answered, but it is not a Yaver server.")
        case .localNetworkDenied: return L("Yaver is not allowed to use the local network.")
        case .noServerFound: return L("No server was found on this Wi-Fi.")
        }
    }

    /// What to check, in the order it is most likely to help.
    var advice: String {
        switch self {
        case .notRunning:
            return L("Check that the server is running on your computer and that the computer is awake. If its address changed, tap “Find automatically”.")
        case .notFound, .timedOut:
            return L("Check that the iPhone and the computer are on the same Wi-Fi, then tap “Find automatically”.")
        case .offline:
            return L("Check Wi-Fi, and in the iPhone’s Settings → Privacy & Security → Local Network make sure Yaver is switched on.")
        case .needsHTTPS:
            return L("Addresses on the internet must start with https://. Addresses on your home Wi-Fi can use http://.")
        case .insecure:
            return L("The server’s certificate is not valid, or the iPhone’s date and time are wrong. Check both, then try again.")
        case .badAddress:
            return L("An address looks like 192.168.1.20:8787 or https://yaver.example.com.")
        case .notOurServer:
            return L("Check the address and the port (usually 8787).")
        case .localNetworkDenied:
            return L("In the iPhone’s Settings → Privacy & Security → Local Network, switch Yaver on. Then come back and tap “Find automatically”.")
        case .noServerFound:
            return L("Start the server on your computer, keep the iPhone on the same Wi-Fi, and tap “Find automatically” — or point the iPhone’s Camera at the code the server shows.")
        }
    }

    // MARK: The server that is there for everybody
    //
    // Whoever uses it can neither start it nor look for it. What they can
    // know is that the iPhone has no internet, that its clock is wrong — or
    // that Yaver has a problem.

    var sharedTitle: String {
        self == .offline ? L("The iPhone is offline.") : L("Yaver cannot be reached right now.")
    }

    var sharedAdvice: String {
        switch self {
        case .offline:
            return L("Yaver needs the internet. Check Wi-Fi and mobile data, then try again.")
        case .insecure:
            return L("The secure connection failed. Check that the iPhone’s date and time are right, or try another network.")
        default:
            return L("Check that the iPhone has internet, or try again in a few minutes.")
        }
    }
}

/// Why an address did not answer, with the system's own code kept for the
/// person who has to work out what is going on.
struct ProbeFailure: Error {
    let problem: ConnectionProblem
    /// The system's error number (for example -1004), if there was one.
    let code: Int?
}

enum APIError: LocalizedError {
    /// The request never got an answer.
    case unreachable(ConnectionProblem, URL, forEverybody: Bool)
    case keyRequired(forEverybody: Bool)
    case keyInvalid(forEverybody: Bool)
    /// The server answered with an error; `code` is its machine-readable name.
    /// `resetsAt`: when it will be possible again, if that is a matter of time.
    case server(status: Int, code: String?, message: String, resetsAt: Date?)
    case unreadable

    var errorDescription: String? {
        switch self {
        case let .unreachable(problem, _, true):
            return "\(problem.sharedTitle) \(problem.sharedAdvice)"
        case let .unreachable(problem, url, false):
            return "\(problem.title) (\(url.host() ?? url.absoluteString)) \(problem.advice)"
        case .keyRequired(true), .keyInvalid(true):
            // The app sees to the key by itself. That it has just been turned
            // down is put right the next time it connects.
            return L("Something went wrong at Yaver. Try again in a moment.")
        case .keyRequired(false):
            return L("This server needs an access key. Open Settings → Server and scan the code the server shows.")
        case .keyInvalid(false):
            return L("The server did not accept the access key. Scan the code the server shows again.")
        case let .server(_, code, message, resetsAt):
            return APIError.explanation(for: code, resetsAt: resetsAt)
                ?? (message.isEmpty ? L("The server reported an error.") : message)
        case .unreadable:
            return L("The server sent something the app did not understand. Update the server or the app.")
        }
    }

    /// Server errors the app can put into the user's own words.
    private static func explanation(for code: String?, resetsAt: Date?) -> String? {
        /// "1 January": the day something is possible again.
        let day = resetsAt.map(DateFormatting.day)
        switch code {
        case "destination_not_allowed":
            return L("Yaver is not set up to call this country.")
        case "limit_reached":
            return L("Your server has reached the number of calls it places per day.")
        case "number_required":
            return L("A phone call needs a phone number.")
        case "name_required":
            return L("Yaver says at the start of every real call on whose behalf it is calling. Add your name in Settings, then come back.")
        case "answering_not_set_up":
            return L("Answering calls is not set up on your server yet.")
        case "public_address_needed":
            return L("Answering calls needs a server that can be reached from the internet.")
        case "provider_failed":
            return L("The phone service did not accept this. Try again in a moment.")
        case "not_simulated":
            return L("This is only available while calls are simulated.")
        case "number_not_allowed":
            return L("Yaver does not call this number. Left out are premium-rate, special and emergency numbers, +1 numbers outside the US and Canada, and people who do not want its calls.")
        case "invalid_request":
            return L("The server could not use this request. Check what you entered and try again.")
        case "too_large":
            return L("That is too much text for one request. Shorten it and try again.")
        case "internal":
            return L("Something went wrong at Yaver. Try again in a moment.")
        case "not_found":
            return L("This task is no longer on the server.")

        // What a server for everybody can say on top of that.
        case "calls_used_up":
            return day.map { Lf("Your calls for this month are used up. You can place calls again on %@.", $0) }
                ?? L("Your calls for this month are used up.")
        case "letters_used_up":
            return day.map { Lf("Your letters and messages for this month are used up. It goes on again on %@.", $0) }
                ?? L("Your letters and messages for this month are used up.")
        case "service_limit":
            return day.map { Lf("Yaver has reached the limit for all its users together. It goes on again on %@.", $0) }
                ?? L("Yaver has reached the limit for all its users together. Try again tomorrow.")
        case "call_running":
            return L("A call is still going on. End it, or wait until it is over, then try again.")
        case "too_many_tries":
            return L("Those were many calls for one day. Try again tomorrow.")
        case "called_often":
            return resetsAt.map {
                Lf("This number has been called several times in the last 24 hours. Try again %@.", DateFormatting.soon($0))
            } ?? L("This number has been called several times in the last 24 hours. Try again tomorrow.")
        case "lines_busy":
            return resetsAt.map {
                Lf("All of Yaver’s lines are in use right now. Try again %@.", DateFormatting.soon($0))
            } ?? L("All of Yaver’s lines are in use right now. Try again in a few minutes.")
        case "connection_full":
            return L("Too many requests have come from your internet connection today. Switch to mobile data or another Wi-Fi, or try again tomorrow.")
        case "outside_hours":
            return resetsAt.map {
                Lf("It is too early or too late to call there now. Try again %@.", DateFormatting.soon($0))
            } ?? L("It is too early or too late to call there now. Try again later.")
        case "server_full":
            return L("Many people want to use Yaver today, and no more can be let in. Try again tomorrow.")
        case "slow_down":
            return L("That was too much at once. Wait a little, then try again.")
        case "user_blocked":
            return L("This iPhone can no longer use Yaver. If you think that is a mistake, write to us: you find the address in Settings under “Help and contact”.")
        case "list_full":
            return L("Your list is full. Delete tasks you no longer need, then try again.")
        case "not_ready":
            return L("Yaver cannot place calls right now. Try again later.")
        case "check_failed":
            return L("Your request could not be checked just now, so nobody was called. Try again in a minute.")
        case "request_not_allowed":
            return L("Yaver does not make this call. It helps with everyday matters, such as appointments and questions — not with threats, deception, advertising, or private information about others.")
        case "emergency":
            return Lf("This sounds like an emergency. Yaver does not make emergency calls. Call %@ yourself, right now.", Emergency.number)
        default:
            return nil
        }
    }

    /// The answers with which a server for everybody does not take a phone in.
    static func turnsPhoneAway(_ code: String?) -> Bool {
        ["user_blocked", "server_full", "slow_down", "connection_full"].contains(code ?? "")
    }

    /// Somebody needs help now: the screen then offers the emergency call.
    var isEmergency: Bool {
        if case .server(_, "emergency", _, _) = self { return true }
        return false
    }

    /// The answers that mean "not now" to a call. They come before anybody
    /// has looked at what it was for: somebody who needs help at once must not
    /// be left with "try again tomorrow".
    private static let notNow: Set<String> = [
        "outside_hours", "not_ready", "lines_busy", "called_often", "too_many_tries",
        "calls_used_up", "service_limit", "limit_reached", "connection_full", "slow_down",
        "check_failed", "call_running",
    ]

    var isNotNow: Bool {
        guard case let .server(_, code?, _, _) = self else { return false }
        return Self.notNow.contains(code)
    }

    /// The server does not know this phone, or not any more.
    var isAboutTheKey: Bool {
        switch self {
        case .keyRequired, .keyInvalid: return true
        default: return false
        }
    }

    /// Nobody can say whether the request was carried out: there was no
    /// answer, or none from Yaver itself.
    var leavesOpen: Bool {
        switch self {
        case .unreachable, .unreadable: return true
        case let .server(_, code, _, _): return code == nil || code == "internal"
        case .keyRequired, .keyInvalid: return false
        }
    }
}

/// The number for the police, the fire service and an ambulance.
enum Emergency {
    /// 112 works in the whole of Europe and in Türkiye; America has its own.
    static var number: String {
        ["US", "CA"].contains(Locale.current.region?.identifier ?? "") ? "911" : "112"
    }

    static func url(_ number: String) -> URL { URL(string: "tel:\(number)")! }

    /// The emergency number somebody has typed as the one to call, the way a
    /// phone dials it — "+49 110" is 110 —, or nil if it is an ordinary number.
    /// The whole number counts, never how it begins: 0911 is Nuremberg.
    static func typed(_ dialled: String) -> String? {
        numbers.contains(dialled) ? String(dialled.suffix(3)) : nil
    }

    private static let numbers: Set<String> = [
        "112", "0112", "+112", "+49112", "+90112", "+43112", "+41112", "+44112",
        "110", "0110", "+110", "+49110", "+90110", "155", "+90155", "156", "+90156",
        "911", "+1911", "999", "+44999",
    ]
}

/// Where to send requests, and what to present there.
struct ServerEndpoint: Equatable {
    var baseURL: URL
    var accessKey: String
    /// A server that is there for everybody knows its users by their keys and
    /// by nothing else: the phone's own id does not go there.
    var isForEverybody = false
}

struct APIClient {
    let endpoint: ServerEndpoint

    init(_ endpoint: ServerEndpoint) {
        self.endpoint = endpoint
    }

    /// Stable anonymous id for this phone; identifies it to the server.
    ///
    /// Kept in the Keychain as well as in the app's own settings: the tasks —
    /// and whose calls are answered — hang on this id, and the app's settings
    /// are gone when the app is deleted. An install that already has an id
    /// keeps it.
    static let deviceID: String = {
        let settingsKey = "aisecretary.deviceId"
        let kept = Keychain.read("deviceId")
        let id = !kept.isEmpty
            ? kept
            : UserDefaults.standard.string(forKey: settingsKey) ?? UUID().uuidString
        if kept.isEmpty { Keychain.save(id, as: "deviceId") }
        UserDefaults.standard.set(id, forKey: settingsKey)
        return id
    }()

    /// A session that gives up quickly: a call is live, and a person is
    /// looking at the screen.
    private static let transport: URLSession = {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 12
        configuration.waitsForConnectivity = false
        configuration.keepsNothing()
        return URLSession(configuration: configuration)
    }()

    /// A session that waits for the network to become usable. The first time
    /// the app reaches for the home network, iOS asks whether it may — and
    /// refuses the request at once while the question is still on screen.
    /// This session holds the request until the answer is in.
    private static let patientTransport: URLSession = {
        let configuration = URLSessionConfiguration.default
        configuration.waitsForConnectivity = true
        // Up to half a minute for the question to be answered; ten seconds
        // for an address that is simply not there.
        configuration.timeoutIntervalForResource = 30
        configuration.timeoutIntervalForRequest = 10
        configuration.keepsNothing()
        return URLSession(configuration: configuration)
    }()

    /// A session for the one request that may take long: placing a call. The
    /// server answers once the phone service has taken the call, and that can
    /// take most of a minute on a bad day. Giving up sooner would say "no
    /// answer" about a call that is being placed — and invite a second one.
    private static let callTransport = makeSession(timeout: 95)

    /// Saving the profile can take a while as well: while calls are answered,
    /// the server passes a change on to the phone service before it agrees.
    /// It gives each of its (at most four) requests eight seconds.
    private static let profileTransport = makeSession(timeout: 45)

    private static func makeSession(timeout seconds: TimeInterval) -> URLSession {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = seconds
        configuration.timeoutIntervalForResource = seconds + 5
        configuration.waitsForConnectivity = false
        configuration.keepsNothing()
        return URLSession(configuration: configuration)
    }

    private struct NoBody: Encodable {}

    // MARK: - Is anybody there?

    /// How long an address is given to answer.
    enum Patience {
        /// Several addresses are tried in a row: four seconds each.
        case quick
        /// One address on the internet, perhaps over a weak mobile network.
        case steady
        /// The one address a person asked for — typed, or handed over by a
        /// pairing link. This waits out the iPhone's question about the local
        /// network instead of failing behind it.
        case patient
    }

    /// Asks an address whether a Yaver server lives there.
    ///
    /// The `challenge` is a random string; a server that holds the access key
    /// answers with a proof of it (see `ServerStore.trust`), so the app can
    /// tell its own server from anything else before it sends the key there.
    static func probe(
        _ baseURL: URL, challenge: String, patience: Patience = .quick
    ) async -> Result<ServerHealth, ProbeFailure> {
        var request = URLRequest(
            url: baseURL.appending(path: "/health")
                .appending(queryItems: [URLQueryItem(name: "challenge", value: challenge)])
        )
        if patience == .quick { request.timeoutInterval = 4 }
        do {
            let session = patience == .patient ? patientTransport : transport
            let (data, response) = try await session.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200,
                  let health = try? JSONDecoder().decode(ServerHealth.self, from: data),
                  health.service == "yaver" || health.provider != nil
            else { return .failure(ProbeFailure(problem: .notOurServer, code: nil)) }
            return .success(health)
        } catch {
            return .failure(
                ProbeFailure(problem: ConnectionProblem(error), code: (error as? URLError)?.code.rawValue)
            )
        }
    }

    // MARK: - Session and profile

    /// Asks a server that is there for everybody to take this phone in. The
    /// answer is the key that stands for this user from then on. Nothing about
    /// the phone or the person is sent.
    func register() async throws -> String {
        struct Admission: Decodable { let key: String }
        let admission: Admission = try await send(path: "/api/devices", method: "POST", body: NoBody?.none)
        return admission.key
    }

    func session() async throws -> ServerSession {
        try await send(path: "/api/session", method: "GET", body: NoBody?.none)
    }

    func saveProfile(_ profile: ServerProfile) async throws -> ServerProfile {
        try await send(path: "/api/profile", method: "PUT", body: profile, over: Self.profileTransport)
    }

    /// Who the owner is and which languages they use — and nothing else. The
    /// answering switch is left out on purpose: the server keeps what it has,
    /// so a save made behind the scenes can never switch call answering, or
    /// take it back from another phone.
    struct OwnerDetails: Encodable {
        var name: String?
        var language: Language
        var callLanguage: Language

        private enum CodingKeys: String, CodingKey {
            case name, language, callLanguage
        }

        func encode(to encoder: Encoder) throws {
            var values = encoder.container(keyedBy: CodingKeys.self)
            // Written even when empty: "no name" has to replace an old name.
            try values.encode(name, forKey: .name)
            try values.encode(language, forKey: .language)
            try values.encode(callLanguage, forKey: .callLanguage)
        }
    }

    func saveOwner(_ details: OwnerDetails) async throws -> ServerProfile {
        try await send(path: "/api/profile", method: "PUT", body: details, over: Self.profileTransport)
    }

    // MARK: - Tasks

    func createTask(_ request: NewTaskRequest) async throws -> SecretaryTask {
        try await send(
            path: "/api/tasks", method: "POST", body: request,
            over: request.kind == .call ? Self.callTransport : Self.transport
        )
    }

    func listTasks() async throws -> [SecretaryTask] {
        try await send(path: "/api/tasks", method: "GET", body: NoBody?.none)
    }

    func getTask(id: String) async throws -> SecretaryTask {
        try await send(path: "/api/tasks/\(id)", method: "GET", body: NoBody?.none)
    }

    /// Hangs up a call that is still going on.
    func cancelTask(id: String) async throws -> SecretaryTask {
        try await send(path: "/api/tasks/\(id)/cancel", method: "POST", body: NoBody?.none)
    }

    /// Deletes a task for good: what was asked for, what was said, the report.
    func deleteTask(id: String) async throws {
        try await sendForNothing(path: "/api/tasks/\(id)", method: "DELETE")
    }

    /// Deletes everything the server has of this user, and the user with it.
    func deleteEverything() async throws {
        // A server at home may have to tell its phone service first.
        try await sendForNothing(path: "/api/me", method: "DELETE", over: Self.profileTransport)
    }

    /// Simulator only: plays an incoming call that the secretary answers.
    func simulateIncomingCall(callerLanguage: Language) async throws -> SecretaryTask {
        try await send(
            path: "/api/dev/incoming",
            method: "POST",
            body: ["language": callerLanguage.rawValue]
        )
    }

    // MARK: - Transport

    private struct ServerErrorBody: Decodable {
        var error: String?
        var code: String?
        var resetsAt: String?
    }

    private func send<Body: Encodable, Response: Decodable>(
        path: String,
        method: String,
        body: Body?,
        over session: URLSession = APIClient.transport
    ) async throws -> Response {
        let (data, status) = try await exchange(path: path, method: method, body: body, over: session)
        guard (200 ..< 300).contains(status) else {
            // A failed call still comes back as a task (502): let the caller
            // see it rather than a bare error.
            if status == 502, let task = try? JSONDecoder().decode(Response.self, from: data) {
                return task
            }
            throw refusal(status: status, data: data)
        }
        do {
            return try JSONDecoder().decode(Response.self, from: data)
        } catch {
            throw endpoint.isForEverybody ? mishap(status) : APIError.unreadable
        }
    }

    /// An answer that is not Yaver's own, from a server that is there for
    /// everybody: a page of the company that hosts it, say. Whoever uses the
    /// app has no server to look after or to update.
    private func mishap(_ status: Int) -> APIError {
        .server(status: status, code: "internal", message: "", resetsAt: nil)
    }

    /// For requests that are answered with "done" and nothing else.
    private func sendForNothing(
        path: String, method: String, over session: URLSession = APIClient.transport
    ) async throws {
        let (data, status) = try await exchange(
            path: path, method: method, body: NoBody?.none, over: session
        )
        guard (200 ..< 300).contains(status) else { throw refusal(status: status, data: data) }
    }

    private func exchange<Body: Encodable>(
        path: String, method: String, body: Body?, over session: URLSession
    ) async throws -> (Data, Int) {
        var request = URLRequest(url: endpoint.baseURL.appending(path: path))
        request.httpMethod = method
        if !endpoint.isForEverybody {
            request.setValue(Self.deviceID, forHTTPHeaderField: "X-Device-Id")
        }
        if !endpoint.accessKey.isEmpty {
            request.setValue("Bearer \(endpoint.accessKey)", forHTTPHeaderField: "Authorization")
        }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONEncoder().encode(body)
        }
        do {
            let (data, response) = try await session.data(for: request)
            return (data, (response as? HTTPURLResponse)?.statusCode ?? 0)
        } catch let error where error is CancellationError || (error as? URLError)?.code == .cancelled {
            // Nobody waits for the answer any more: the screen was left while
            // it was loading. That says nothing about the server.
            throw CancellationError()
        } catch {
            throw APIError.unreachable(
                ConnectionProblem(error), endpoint.baseURL, forEverybody: endpoint.isForEverybody
            )
        }
    }

    private func refusal(status: Int, data: Data) -> APIError {
        let details = try? JSONDecoder().decode(ServerErrorBody.self, from: data)
        switch details?.code {
        case "key_required": return .keyRequired(forEverybody: endpoint.isForEverybody)
        case "key_invalid": return .keyInvalid(forEverybody: endpoint.isForEverybody)
        case nil where endpoint.isForEverybody: return mishap(status)
        default:
            return .server(
                status: status, code: details?.code, message: details?.error ?? "",
                resetsAt: details?.resetsAt.flatMap(ISO8601DateFormatter.date(fromServer:))
            )
        }
    }
}

private extension URLSessionConfiguration {
    /// Conversations and letters are not left lying about: nothing the server
    /// answers is kept on the phone's disk.
    func keepsNothing() {
        urlCache = nil
        requestCachePolicy = .reloadIgnoringLocalCacheData
    }
}
