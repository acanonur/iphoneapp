import SwiftUI

/// Four steps before the first task: what the secretary does and the promises
/// it keeps, the two languages, the name it says on the user's behalf, and the
/// server it works through. Where one server is there for everybody, nobody has
/// to know about it; the last step then says what becomes of the user's data.
struct OnboardingView: View {
    @Binding var userName: String
    @Binding var reportLanguage: Language
    @Binding var callLanguage: Language
    var onFinish: () -> Void

    @Environment(SecretaryViewModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase

    @State private var step: Int
    /// Searches under way. Counted, because the one started when the app
    /// comes back to the front can overlap the one that began with the step.
    @State private var searches = 0

    private var isSearching: Bool { searches > 0 }

    private static let stepCount = 4

    init(
        userName: Binding<String>,
        reportLanguage: Binding<Language>,
        callLanguage: Binding<Language>,
        startAt step: Int = 0,
        onFinish: @escaping () -> Void
    ) {
        _userName = userName
        _reportLanguage = reportLanguage
        _callLanguage = callLanguage
        _step = State(initialValue: step)
        self.onFinish = onFinish
    }

    private var promises: [String] {
        [
            L("Says it is an AI at the start of every call."),
            model.server.callRecord.promise,
            L("Calls only when you ask. One request, one call."),
        ]
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            progressCells
            ScrollView {
                stepContent
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, Modernist.gutter)
                    .padding(.bottom, 20)
            }
            .scrollDismissesKeyboard(.interactively)
            footer
        }
    }

    // MARK: - Chrome

    private var header: some View {
        VStack(spacing: 0) {
            HStack {
                BrandWordmark()
                Spacer()
                Kicker(
                    text: Lf("Step %1$d of %2$d", step + 1, Self.stepCount),
                    color: Modernist.Neutral.s700,
                    tabularNumbers: true
                )
            }
            .frame(minHeight: Modernist.headerHeight)
            Rule()
        }
        .padding(.horizontal, Modernist.gutter)
    }

    /// One cell per step, filled as the user moves through them.
    private var progressCells: some View {
        HStack(spacing: 4) {
            ForEach(0 ..< Self.stepCount, id: \.self) { index in
                Rectangle()
                    .fill(index <= step ? Modernist.accent : Modernist.Neutral.s300)
                    .frame(height: 4)
            }
        }
        .padding(.top, 12)
        .padding(.horizontal, Modernist.gutter)
    }

    @ViewBuilder
    private var stepContent: some View {
        switch step {
        case 0: welcomeStep
        case 1: languagesStep
        case 2: nameStep
        default:
            if model.server.isForEverybody { dataStep } else { connectStep }
        }
    }

    // MARK: - Step 1 — what it is

    private var welcomeStep: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                BrandMark(height: 56)
                    .padding(.bottom, 28)
                Text(L("Phone calls, made for you."))
                    .typeStyle(.display)
                    .opticalHang(-0.058, size: 40)
                    .padding(.bottom, 20)
                Text(
                    model.server.isForEverybody
                        ? L("Say what you need and give a number. Yaver calls in German, English or Turkish, shows you the conversation in your language as it happens, and reports back.")
                        : L("Say what you need and give a number. Yaver calls in German, English or Turkish, shows you the conversation in your language as it happens, and reports back. It can answer your calls too.")
                )
                .typeStyle(.bodyLarge)
                .foregroundStyle(Modernist.Neutral.s800)
                .frame(maxWidth: 320, alignment: .leading)
            }
            .padding(.top, 32)
            .padding(.bottom, 26)

            ruledList(promises)
        }
    }

    /// Statements one below the other, each with its accent square.
    private func ruledList(_ statements: [String]) -> some View {
        VStack(spacing: 0) {
            Rule()
            ForEach(statements, id: \.self) { statement in
                HStack(alignment: .top, spacing: 14) {
                    Rectangle()
                        .fill(Modernist.accent)
                        .frame(width: 10, height: 10)
                        .padding(.top, 6)
                    Text(statement)
                        .typeStyle(.bodyTight)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.vertical, 14)
                Hairline()
            }
        }
    }

    // MARK: - Step 2 — the two languages

    private var languagesStep: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L("Your languages"))
                .typeStyle(.title)
                .opticalHang(-0.05, size: 32)
                .padding(.bottom, 10)
            Text(L("You can change both in Settings; the call language also for a single task."))
                .typeStyle(.body)
                .foregroundStyle(Modernist.Neutral.s700)
                .padding(.bottom, 30)

            Field(label: L("Reports are written in")) {
                languagePicker($reportLanguage)
            }
            .padding(.bottom, 26)

            Field(label: L("Calls are usually in")) {
                languagePicker($callLanguage)
            }
        }
        .padding(.top, 40)
    }

    private func languagePicker(_ selection: Binding<Language>) -> some View {
        SegmentedControl(
            values: Language.allCases,
            selection: selection,
            padding: EdgeInsets(top: 12, leading: 12, bottom: 12, trailing: 12)
        ) { language, _ in
            Text(language.displayName)
                .typeStyle(TypeStyle(size: 14, weight: .regular, lineHeight: 1.2))
        }
    }

    // MARK: - Step 3 — the name said on the call

    private var nameStep: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L("Your name"))
                .typeStyle(.title)
                .opticalHang(-0.05, size: 32)
                .padding(.bottom, 10)
            Text(
                L("Said at the start of every call, so the other side knows who Yaver is calling for.")
                    + " " + L("Real calls need it; you can also add it later.")
            )
            .typeStyle(.body)
            .foregroundStyle(Modernist.Neutral.s700)
            .padding(.bottom, 26)

            Field(label: L("Name")) {
                DSTextField(
                    placeholder: "",
                    text: $userName,
                    minHeight: 48,
                    fontSize: 17,
                    textContentType: .name
                )
            }

            VStack(alignment: .leading, spacing: 0) {
                Rule()
                    .padding(.bottom, 14)
                Kicker(text: L("Required disclosure"))
                // The quotation marks are those of the language the reader reads.
                Text(Lf("“%@”", Disclosure.line(callLanguage, name: userName, record: model.server.callRecord)))
                    .typeStyle(.quote)
                    .padding(.vertical, 10)
                if model.server.callRecord == .unknown {
                    // Which of the two it is, the server has yet to say.
                    Text(L("It is followed by the notice that the call is recorded or written down."))
                        .typeStyle(.smallTight)
                        .padding(.bottom, 6)
                }
                Text(
                    L("Spoken in the call language as the first sentence of every call. This cannot be turned off.")
                )
                .typeStyle(.smallTight)
                .foregroundStyle(Modernist.Neutral.s700)
            }
            .padding(.top, 30)
        }
        .padding(.top, 40)
    }

    // MARK: - Step 4 — the user's data

    /// Nothing has left the phone up to here. Before it does, the user reads
    /// what will be kept, where it goes, and how to get rid of it.
    private var dataStep: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L("Your data"))
                .typeStyle(.title)
                .opticalHang(-0.05, size: 32)
                .padding(.bottom, 10)
            Text(L("There is no account and no password. Yaver gives this iPhone a key of its own."))
                .typeStyle(.body)
                .foregroundStyle(Modernist.Neutral.s700)
                .padding(.bottom, 26)

            ruledList([
                L("Your name, your tasks and what comes of them are kept on Yaver’s server, so that Yaver can call and write for you."),
                L("Calls and texts go through AI services. Yaver names them and asks you before it uses them for the first time."),
                L("You can delete a task, or everything, at any time. After a while, finished tasks are deleted by themselves."),
            ])

            Link(destination: Links.privacyPolicy(for: model.server)) {
                ButtonLabel(title: L("Privacy policy"), icon: .arrowUpRight, iconSize: 14, gap: 6)
            }
            .buttonStyle(
                ModernistButtonStyle(
                    variant: .ghost, fontSize: 14, horizontalPadding: 0, verticalPadding: 8, hitSlop: 6
                )
            )
            .padding(.top, 14)
        }
        .padding(.top, 40)
    }

    // MARK: - Step 4 — the user's own server

    /// The secretary works through a small server on the user's computer. The
    /// app looks for it by itself; nobody has to type an address.
    private var connectStep: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L("Your server"))
                .typeStyle(.title)
                .opticalHang(-0.05, size: 32)
                .padding(.bottom, 10)
            Text(
                L("Yaver works through a small server that runs on your computer. The app finds it on your Wi-Fi by itself.")
            )
            .typeStyle(.body)
            .foregroundStyle(Modernist.Neutral.s700)
            .padding(.bottom, 24)

            connectStatus

            VStack(alignment: .leading, spacing: 0) {
                Rule()
                    .padding(.bottom, 14)
                Kicker(text: L("If it is not found"))
                    .padding(.bottom, 10)
                ForEach(Array(connectHints.enumerated()), id: \.offset) { index, hint in
                    HStack(alignment: .top, spacing: 12) {
                        Text("\(index + 1)")
                            .typeStyle(TypeStyle(size: 14, weight: .extrabold, lineHeight: 1.4, tabularNumbers: true))
                            .foregroundStyle(Modernist.Accent.s700)
                            .frame(minWidth: 14, alignment: .leading)
                        Text(hint)
                            .typeStyle(.smallTight)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.bottom, 8)
                }
                Text(L("You can also do this later, in Settings."))
                    .typeStyle(.captionSmall)
                    .foregroundStyle(Modernist.Neutral.s700)
                    .padding(.top, 4)
            }
            .padding(.top, 26)
        }
        .padding(.top, 40)
        .task { await search() }
        // The first search makes the iPhone ask whether Yaver may look around
        // the local network — and has usually given up by the time the answer
        // is tapped. Coming back from that question, look again.
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await search(again: true) } }
        }
    }

    private var connectHints: [String] {
        [
            L("Start the server on your computer."),
            L("Keep the iPhone on the same Wi-Fi as the computer."),
            L("Point the iPhone’s Camera at the code the server shows, or tap “Search again”."),
        ]
    }

    @ViewBuilder
    private var connectStatus: some View {
        let server = model.server
        if isSearching || server.status == .checking {
            HStack(spacing: 12) {
                PulsingDot(size: 12)
                Text(L("Looking for your server…"))
                    .typeStyle(TypeStyle(size: 17, weight: .extrabold, lineHeight: 1.3))
            }
        } else if server.isConnected {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 12) {
                    Rectangle().fill(Modernist.accent).frame(width: 12, height: 12)
                    Text(Lf("Connected to %@", server.serverName))
                        .typeStyle(TypeStyle(size: 17, weight: .extrabold, lineHeight: 1.3))
                }
                Text(
                    server.isSimulated
                        ? L("Calls are simulated for now — you can try everything, and no real phone call is made.")
                        : server.session?.ready == false
                            ? L("Real phone calls are not possible yet.")
                            : L("Real phone calls are switched on.")
                )
                .typeStyle(.smallTight)
                .foregroundStyle(Modernist.Neutral.s800)
            }
        } else {
            VStack(alignment: .leading, spacing: 12) {
                Text(notFound.title)
                    .typeStyle(TypeStyle(size: 17, weight: .extrabold, lineHeight: 1.3))
                if let advice = notFound.advice {
                    Text(advice)
                        .typeStyle(.smallTight)
                        .foregroundStyle(Modernist.Neutral.s800)
                }
                Button {
                    Task { await search() }
                } label: {
                    ButtonLabel(title: L("Search again"), icon: .search, iconSize: 16)
                }
                .buttonStyle(ModernistButtonStyle(variant: .secondary, block: true, height: 46))
            }
        }
    }

    /// What to say when the search came back empty-handed. Most of the time
    /// the numbered hints below are the answer; a few cases have their own.
    private var notFound: (title: String, advice: String?) {
        switch model.server.status {
        case .unreachable(.localNetworkDenied), .needsKey, .wrongKey:
            let trouble = model.server.trouble
            return (trouble?.title ?? "", trouble?.advice)
        default:
            return (L("No server found yet."), nil)
        }
    }

    private func search(again: Bool = false) async {
        guard again || !isSearching, !model.server.isConnected else { return }
        searches += 1
        await model.refresh()
        searches -= 1
    }

    // MARK: - Footer

    private var footer: some View {
        VStack(spacing: 0) {
            Rule()
            HStack(spacing: Modernist.Space.s2) {
                if step > 0 {
                    Button {
                        step = max(0, step - 1)
                    } label: {
                        Icon(glyph: .chevronLeft, size: 20)
                            .frame(width: 52, height: 52)
                    }
                    .buttonStyle(
                        ModernistButtonStyle(
                            variant: .secondary,
                            horizontalPadding: 0,
                            verticalPadding: 0
                        )
                    )
                    .accessibilityLabel(L("Back"))
                }

                Button {
                    if step < Self.stepCount - 1 { step += 1 } else { onFinish() }
                } label: {
                    ButtonLabel(
                        title: step == Self.stepCount - 1 ? L("Start") : L("Continue"),
                        icon: .arrowRight
                    )
                }
                .buttonStyle(
                    ModernistButtonStyle(variant: .primary, block: true, height: 52, fontSize: 15)
                )
            }
            .padding(.top, 12)
            .padding(.bottom, 10)
        }
        .padding(.horizontal, Modernist.gutter)
    }
}
