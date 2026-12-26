import PhotosUI
import SwiftUI

/// One form for every kind of task. Pick what it is, say what you want in your
/// own words, and add whatever that kind needs — a number for a call, a
/// photograph for a letter or a form.
///
/// What is typed and not sent yet stays on the iPhone (see `BriefForm`): calls
/// are placed by day only, and a request may well be written at night.
struct BriefView: View {
    @Environment(SecretaryViewModel.self) private var model
    @Environment(\.openURL) private var openURL
    @Environment(\.scenePhase) private var scenePhase

    @Binding private var userName: String
    private let reportLanguage: Language
    private let callLanguage: Language
    private let onCancel: () -> Void
    private let onCreated: (SecretaryTask) -> Void
    /// Screenshots only: open with the permission question on screen.
    private let asksConsentAtOnce: Bool

    @State private var form: BriefForm
    @State private var isSubmitting = false
    @State private var refusal: Refusal?
    @State private var showsRefusal = false
    /// The name was missing when the form was opened. Its field then stays,
    /// rather than vanish with the first letter that is typed.
    @State private var asksName = false
    @State private var notificationsOff = false
    @State private var pendingCreated: SecretaryTask?
    @State private var showingCamera = false
    @State private var photoItem: PhotosPickerItem?
    @State private var showingPhotoPicker = false
    /// Same time as now: when a follow-up is due, unless a time is chosen.
    @State private var tomorrow = Date().addingTimeInterval(24 * 3600)
    /// True while a photograph is being read into text.
    @State private var isReadingDocument = false
    /// Set when a photo was taken but no text could be read from it.
    @State private var documentUnreadable = false
    /// A page that was read while there is one already: added, or instead?
    @State private var secondPage: String?
    @State private var asksAboutPage = false
    /// The AI services this task would go to that the user has not allowed yet.
    @State private var consentAsked: [AIService]?

    /// Why the task was not sent, and what can be done now.
    private struct Refusal {
        let title: String
        let message: String
        /// With the emergency number one tap away.
        var offersEmergencyCall = false
    }

    /// What the server accepts.
    private static let goalLimit = 2_000
    private static let documentLimit = 20_000

    /// The name as the server takes it: trimmed, of a sensible length, or none.
    private static func cleanName(_ name: String) -> String? {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : String(trimmed.prefix(80))
    }

    /// - Parameter prefilled: what the form opens with, where that comes from
    ///   somewhere else in the app: the "still to do" of a report.
    init(
        kind: TaskKind,
        prefilled: Draft = Draft(),
        userName: Binding<String>,
        reportLanguage: Language,
        callLanguage: Language,
        onCancel: @escaping () -> Void,
        onCreated: @escaping (SecretaryTask) -> Void,
        asksConsentAtOnce: Bool = false
    ) {
        _userName = userName
        self.reportLanguage = reportLanguage
        self.callLanguage = callLanguage
        self.onCancel = onCancel
        self.onCreated = onCreated
        self.asksConsentAtOnce = asksConsentAtOnce
        _form = State(initialValue: BriefForm(kind: kind, prefilled: prefilled))
    }

    // MARK: - What the form says about itself

    private var isCall: Bool { form.kind == .call }

    /// The language of this one task. What Settings says stays as it is.
    private var language: Language { form.words.language ?? callLanguage }

    private var dueDate: Date { form.words.dueAt ?? tomorrow }

    /// The number as the server wants it: international, digits only.
    private var number: String { PhoneNumber.international(form.words.phone) }

    /// The server acts this call out: nobody is rung, whatever it does with
    /// other numbers.
    private var isPractice: Bool { isCall && model.server.isPractice(number) }

    /// Somebody's phone will ring.
    private var isRealCall: Bool {
        isCall && !isPractice && model.server.isConnected && !model.server.isSimulated
    }

    /// A letter, message or form is worked on by Claude on the server. Where
    /// the server has no key for it, say so before anything is typed.
    private var writerMissing: Bool {
        guard form.kind == .letter || form.kind == .message || form.kind == .form else {
            return false
        }
        guard model.server.isConnected, let session = model.server.session else { return false }
        return session.reports != "claude"
    }

    /// A real call says at once on whose behalf the AI is calling — never for
    /// "a client" nobody can name.
    private var nameMissing: Bool { isRealCall && Self.cleanName(userName) == nil }

    /// Why nothing of this kind can be asked for at the moment, whatever is
    /// typed: this month's share of the server for everybody is used up, or it
    /// is not ready yet. Known before anything is typed, so it is said before.
    private var pause: (title: String, message: String)? {
        guard !isPractice, model.server.isConnected, let session = model.server.session else { return nil }
        if isCall, !session.ready {
            return (
                L("Yaver cannot place calls right now."),
                session.reports == "claude"
                    ? L("Letters, messages and forms work as usual. Try calling again later.")
                    : L("Try again later.")
            )
        }
        guard let usage = session.usage else { return nil }
        let count: ServerUsage.Count
        let title: String
        switch form.kind {
        case .call:
            (count, title) = (usage.calls, L("Your calls for this month are used up."))
        case .letter, .message, .form:
            (count, title) = (usage.letters, L("Your letters and messages for this month are used up."))
        case .followup, .reminder:
            return nil
        }
        if count.isUsedUp {
            return (
                title,
                usage.resetDate.map { Lf("It goes on again on %@.", DateFormatting.day($0)) } ?? ""
            )
        }
        // The share all users have together, which they may use up before
        // this one user has had theirs.
        guard let ends = count.pauseEnds, ends > Date() else { return nil }
        return (
            L("Used up for now"),
            Lf(
                "Yaver has reached the limit for all its users together. It goes on again on %@.",
                DateFormatting.day(ends)
            )
        )
    }

    /// It is night where the call would go. Nothing is refused for that yet:
    /// what is written now can be sent in the morning.
    private var night: (title: String, message: String)? {
        guard isRealCall, pause == nil, let session = model.server.session,
              let hours = session.callingHours, session.opensAgain(for: number) != nil
        else { return nil }
        let open = Lf(
            "Yaver calls between %1$@ and %2$@, by the time of the country called.",
            DateFormatting.hour(hours.from), DateFormatting.hour(hours.until)
        )
        return (
            L("No calls at this hour"),
            form.staysUntilSent
                ? open + " " + L("You can already write your request: it stays here until you send it.")
                : open
        )
    }

    /// A call that cannot be placed now may have been meant for an emergency.
    private var emergencyHint: String {
        Lf("In an emergency, call %@ yourself.", Emergency.number)
    }

    /// How much of the month is left, while there is something left.
    private var usageLine: String? {
        guard !isPractice, pause == nil, model.server.isConnected, let usage = model.server.session?.usage else {
            return nil
        }
        switch form.kind {
        case .call:
            return Lf("%1$d of %2$d calls used this month", usage.calls.used, usage.calls.limit)
        case .letter, .message, .form:
            return Lf("%1$d of %2$d letters and messages used this month", usage.letters.used, usage.letters.limit)
        case .followup, .reminder:
            return nil
        }
    }

    /// 112 and the like, typed as the number to call.
    private var emergencyNumber: String? { isCall ? Emergency.typed(number) : nil }

    /// Why the number cannot be called, if the server would refuse it.
    private var phoneProblem: String? {
        guard isCall, !isPractice, emergencyNumber == nil,
              !form.words.phone.trimmingCharacters(in: .whitespaces).isEmpty
        else { return nil }
        guard number.hasPrefix("+") else {
            return L("Write the number with its country code in place of the first 0 — for example +49 for Germany or +90 for Türkiye.")
        }
        let allowed = model.server.session?.allowedCountryPrefixes ?? []
        if !allowed.isEmpty, !allowed.contains(where: { number.hasPrefix($0) }) {
            return Lf("Yaver only calls numbers starting with %@.", allowed.joined(separator: ", "))
        }
        return PhoneNumber.isTooLong(number) ? L("This number has too many digits.") : nil
    }

    private var suggestedNumber: String? {
        guard isCall, emergencyNumber == nil else { return nil }
        return PhoneNumber.suggestion(
            for: number, region: Locale.current.region?.identifier,
            allowed: model.server.session?.allowedCountryPrefixes ?? []
        )
    }

    /// What the form still lacks, in the order of its fields.
    private var missing: String? {
        if form.words.goal.trimmingCharacters(in: .whitespacesAndNewlines).count < 4 {
            return L("Write what Yaver should do.")
        }
        guard isCall else { return nil }
        if form.words.phone.trimmingCharacters(in: .whitespaces).isEmpty {
            return L("Add the number to call.")
        }
        if phoneProblem == nil, !PhoneNumber.isComplete(number) {
            return L("The number is not complete yet.")
        }
        return nameMissing ? L("Add your name.") : nil
    }

    /// Something else on the screen says already why nothing can be sent.
    private var isExplained: Bool {
        pause != nil || writerMissing || emergencyNumber != nil || phoneProblem != nil
    }

    private var canSubmit: Bool {
        !isSubmitting && !isReadingDocument && !isExplained && missing == nil
    }

    // MARK: - The screen

    var body: some View {
        VStack(spacing: 0) {
            HeaderBar {
                HStack(spacing: 6) {
                    IconButton(glyph: .close, accessibilityLabel: L("Cancel"), action: onCancel)
                        .padding(.leading, -10)
                        // Once the task is on its way it cannot be taken back here.
                        .disabled(isSubmitting)
                    Wordmark(title: L("New task"))
                }
            }

            ScrollView {
                fields
                    // What is being sent is what is on the screen.
                    .disabled(isSubmitting)
                    .padding(.horizontal, Modernist.gutter)
                    .padding(.top, 16)
                    .padding(.bottom, 20)
            }
            .scrollDismissesKeyboard(.interactively)

            FooterBar { footer }
        }
        .onAppear {
            form.open()
        }
        // Once the typing rests, and whenever the form is left: iOS may end
        // the app without another word.
        .task(id: form.words) {
            try? await Task.sleep(for: .milliseconds(500))
            if !Task.isCancelled { form.keep() }
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active else {
                form.keep()
                return
            }
            // What stood in the way may be over: a new month, or a fault.
            Task { await model.server.refreshSession() }
        }
        .onDisappear { form.keep() }
        .onChange(of: nameMissing, initial: true) { _, isMissing in
            if isMissing { asksName = true }
        }
        .fullScreenCover(isPresented: $showingCamera) {
            // Reading the text takes a few seconds after the camera has gone:
            // say so, and do not let the task go without its document meanwhile.
            DocumentCamera(
                onBegin: {
                    isReadingDocument = true
                    documentUnreadable = false
                },
                onFinish: { text in Task { await take(text) } }
            )
            .ignoresSafeArea()
        }
        .photosPicker(isPresented: $showingPhotoPicker, selection: $photoItem, matching: .images)
        // Before anything personal goes to an AI service for the first time.
        .aiConsentQuestion($consentAsked, onAllow: submit)
        .task {
            if asksConsentAtOnce {
                consentAsked = AIConsent.needed(for: .call, server: model.server)
            }
            // So "Calls are simulated" is only said of a server that still
            // simulates them.
            await model.server.refreshSession()
        }
        .onChange(of: photoItem) { _, item in
            guard let item else { return }
            isReadingDocument = true
            documentUnreadable = false
            Task {
                let text = await DocumentText.recognize(in: item)
                photoItem = nil
                await take(text)
            }
        }
        .alert(refusal?.title ?? "", isPresented: $showsRefusal, presenting: refusal) { refusal in
            if refusal.offersEmergencyCall {
                Button(Lf("Call %@", Emergency.number)) { openURL(Emergency.url(Emergency.number)) }
            }
            Button(L("OK"), role: .cancel) {}
        } message: { refusal in
            Text(refusal.message)
        }
        .alert(L("Another page?"), isPresented: $asksAboutPage, presenting: secondPage) { page in
            Button(L("Add this page")) { form.words.documentText += "\n\n" + page }
            Button(L("Replace")) { form.words.documentText = page }
            Button(L("Cancel"), role: .cancel) {}
        } message: { _ in
            Text(L("Yaver has already read a document for this task. Add this page to it, or replace it?"))
        }
        .alert(L("Saved, but it will not ring"), isPresented: $notificationsOff) {
            Button(L("OK")) {
                if let pendingCreated { onCreated(pendingCreated) }
            }
        } message: {
            Text(L("Notifications are switched off for Yaver. The follow-up is on your list; to be reminded, allow notifications in the iPhone’s Settings and then open Yaver again."))
        }
    }

    private var fields: some View {
        VStack(alignment: .leading, spacing: 22) {
            typeField
            if let pause {
                Notice(title: pause.title, message: withEmergencyHint(pause.message), tone: .accent)
            }
            if let night {
                Notice(title: night.title, message: withEmergencyHint(night.message))
            }
            if writerMissing {
                Notice(
                    title: CallProblem.reportsOff.title,
                    message: CallProblem.reportsOff.explanation(
                        forEverybody: model.server.isForEverybody
                    ),
                    tone: .accent
                )
            }
            if form.isFromEarlier { earlierNote }
            goalField
            if isCall { phoneField }
            if isCall, asksName, !isPractice { nameField }
            if form.kind == .followup { dueField } else { languageField }
            if form.kind.takesDocument { documentField }
            if isCall, model.server.isConnected, model.server.isSimulated {
                Notice(
                    title: L("Calls are simulated"),
                    message: model.server.isForEverybody
                        ? L("No real phone call is made for now. You can try everything.")
                        : L("Your server is not connected to a phone service yet, so this call will be acted out, not placed.")
                )
            }
            if isPractice, !model.server.isSimulated {
                Notice(
                    title: L("Practice call"),
                    message: L("Nobody is rung: Yaver acts out an example, so that you can see how a call goes. It does not count as one of your calls.")
                )
            }
            exampleButton
            smallPrint
        }
    }

    private func withEmergencyHint(_ message: String) -> String {
        guard isCall else { return message }
        return [message, emergencyHint].filter { !$0.isEmpty }.joined(separator: " ")
    }

    // MARK: - Fields

    /// A small action beside a field, set as text.
    private static let link = ModernistButtonStyle(
        variant: .ghost, fontSize: 14, horizontalPadding: 0, verticalPadding: 8, hitSlop: 6
    )

    private func hint(_ text: String, ink: Color = Modernist.Neutral.s700) -> some View {
        Text(text)
            .typeStyle(.captionSmall)
            .foregroundStyle(ink)
    }

    private var typeField: some View {
        Field(label: L("Type")) {
            SegmentedControl(
                values: TaskKind.briefable,
                selection: Binding(get: { form.kind }, set: { form.change(to: $0) }),
                padding: EdgeInsets(top: 10, leading: 8, bottom: 10, trailing: 8)
            ) { kind, _ in
                VStack(alignment: .leading, spacing: 10) {
                    Icon(glyph: kind.glyph, size: 16)
                    Text(kind.briefLabel)
                        .typeStyle(TypeStyle(size: 11, weight: .regular, lineHeight: 1.15))
                        .lineLimit(1)
                        .minimumScaleFactor(0.4)
                }
            }
        }
    }

    private var earlierNote: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L("You wrote this earlier and have not sent it yet."))
                .typeStyle(.smallTight)
                .foregroundStyle(Modernist.Neutral.s800)
            Button(L("Empty the form")) { form.empty() }
                .buttonStyle(Self.link)
        }
    }

    /// What somebody might write here, for each kind of task.
    private var goalExample: String {
        switch form.kind {
        case .call: return BriefForm.example.goal
        case .letter: return L("What does this letter want from me, and by when?")
        case .message: return L("Write to my landlord: the heating in the bathroom is broken.")
        case .form: return L("Fill in this form for me. I moved here on 1 March.")
        case .followup, .reminder: return L("Send the form back to the health insurance.")
        }
    }

    private var goalField: some View {
        Field(label: L("What should Yaver do?")) {
            VStack(alignment: .leading, spacing: 6) {
                DSTextEditor(
                    placeholder: Lf("e.g. %@", goalExample),
                    text: $form.words.goal,
                    minHeight: 128,
                    fontSize: 16
                )
                if form.words.goal.count > Self.goalLimit {
                    hint(Lf("Only the first %d characters are sent.", Self.goalLimit), ink: Modernist.Accent.s700)
                }
                if isCall {
                    hint(L("Write only what the other side needs to know."))
                }
            }
        }
    }

    private var phoneField: some View {
        VStack(alignment: .leading, spacing: 6) {
            Field(label: L("Who to call")) {
                DSTextField(
                    placeholder: BriefForm.example.phone,
                    text: $form.words.phone,
                    minHeight: 48,
                    fontSize: 17,
                    tabularNumbers: true,
                    keyboard: .phonePad,
                    textContentType: .telephoneNumber
                )
            }
            if let phoneProblem {
                hint(phoneProblem, ink: Modernist.Accent.s700)
            }
            if let suggestedNumber {
                Button {
                    form.words.phone = suggestedNumber
                } label: {
                    ButtonLabel(title: Lf("Use %@", suggestedNumber), icon: .arrowRight, iconSize: 14, gap: 6)
                }
                .buttonStyle(Self.link)
            }
            if let emergencyNumber {
                Notice(
                    title: L("This is an emergency number."),
                    message: L("Yaver does not make emergency calls: call it yourself."),
                    tone: .accent
                )
                Button {
                    openURL(Emergency.url(emergencyNumber))
                } label: {
                    ButtonLabel(title: Lf("Call %@", emergencyNumber), icon: .phone, iconSize: 16)
                }
                .buttonStyle(
                    ModernistButtonStyle(variant: .secondary, block: true, height: 48, fontSize: 15)
                )
            }
        }
    }

    private var nameField: some View {
        VStack(alignment: .leading, spacing: 6) {
            Field(label: L("Your name")) {
                DSTextField(
                    placeholder: "",
                    text: $userName,
                    minHeight: 48,
                    fontSize: 17,
                    textContentType: .name
                )
            }
            hint(L("Yaver says at the start of every real call on whose behalf it is calling."))
        }
    }

    private var languageField: some View {
        Field(label: isCall ? L("Call language") : L("Language to write in")) {
            SegmentedControl(
                values: Language.allCases,
                selection: Binding(get: { language }, set: { form.words.language = $0 }),
                padding: EdgeInsets(top: 11, leading: 12, bottom: 11, trailing: 12)
            ) { language, _ in
                Text(language.displayName)
                    .typeStyle(TypeStyle(size: 14, weight: .regular, lineHeight: 1.2))
            }
        }
    }

    /// When to be reminded. The reminder is a notification on this iPhone.
    private var dueField: some View {
        Field(label: L("Remind me on")) {
            DatePicker(
                L("Remind me on"),
                selection: Binding(get: { dueDate }, set: { form.words.dueAt = $0 }),
                in: Date()...,
                displayedComponents: [.date, .hourAndMinute]
            )
            .labelsHidden()
            .datePickerStyle(.compact)
            .tint(Modernist.accent)
            .environment(\.locale, L10n.locale)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: - The document

    /// Photographs the letter or form and keeps only the text it reads.
    private var documentField: some View {
        VStack(alignment: .leading, spacing: Modernist.Space.s2) {
            Button {
                if DocumentCamera.isSupported { showingCamera = true } else { showingPhotoPicker = true }
            } label: {
                ButtonLabel(title: documentButtonTitle, icon: .camera)
            }
            .buttonStyle(
                ModernistButtonStyle(variant: .secondary, block: true, height: 48, fontSize: 14)
            )
            .disabled(isReadingDocument)

            if documentUnreadable {
                hint(
                    L("No text could be read from the photo. Try again, flat and in good light."),
                    ink: Modernist.Accent.s700
                )
            } else if !form.words.documentText.isEmpty {
                if form.words.documentText.count > Self.documentLimit {
                    hint(
                        Lf("Only the first %d characters are sent.", Self.documentLimit),
                        ink: Modernist.Accent.s700
                    )
                }
                hint(L("Only the text is sent — the photograph stays on your phone."))
            } else if DocumentCamera.isSupported {
                hint(L("Several pages? Photograph them one after the other, then tap Save or the checkmark."))
            }
        }
    }

    private var documentButtonTitle: String {
        if isReadingDocument { return L("Reading the document…") }
        return form.words.documentText.isEmpty
            ? L("Add a photo of the document")
            : Lf("Document read · %d characters", form.words.documentText.count)
    }

    /// Takes the text read from a photo — or says that there was none, rather
    /// than leaving the screen looking as if nothing had happened.
    private func take(_ text: String) async {
        defer { isReadingDocument = false }
        guard !text.isEmpty else {
            documentUnreadable = true
            return
        }
        guard form.words.documentText.isEmpty else {
            // A question cannot come up while the camera is still leaving.
            var tries = 0
            while showingCamera || showingPhotoPicker, tries < 30 {
                try? await Task.sleep(for: .milliseconds(100))
                tries += 1
            }
            try? await Task.sleep(for: .milliseconds(400))
            secondPage = text
            asksAboutPage = true
            return
        }
        form.words.documentText = text
        // Most people who photograph a letter want to know what it says.
        if form.kind == .letter,
           form.words.goal.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            form.words.goal = L("Explain this letter to me.")
        }
        // The form may have been left while the photo was being read.
        form.keepLate()
    }

    // MARK: - The example

    /// Calls are real here, but there is one that rings nobody.
    private var offersPractice: Bool {
        !model.server.isSimulated && model.server.session?.practiceNumber != nil
    }

    @ViewBuilder
    private var exampleButton: some View {
        if form.hasOwnWords || !form.showsExample {
            Button {
                if form.hasOwnWords { form.backToOwnWords() } else { showExample() }
            } label: {
                Text(
                    form.hasOwnWords
                        ? (form.showsExample ? L("Back to my text") : L("Show my other text"))
                        : offersPractice ? L("Try a practice call") : L("Use an example brief")
                )
            }
            .buttonStyle(ModernistButtonStyle(variant: .ghost))
            .padding(.top, -8)
            .padding(.leading, -4)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func showExample() {
        // The example goes to a number nobody has: the server acts the call
        // out. One that does not know that number, and places real calls,
        // would dial it: then it is left for the user to type.
        let simulated = model.server.session?.simulated ?? model.server.health?.simulated ?? false
        form.showExample(withNumber: simulated || model.server.session?.practiceNumber != nil)
    }

    // MARK: - The small print

    /// How long a call may take. Whoever expects a long one should know.
    private var callLimit: String? {
        guard isRealCall, let minutes = model.server.session?.maxCallMinutes, minutes >= 1 else {
            return nil
        }
        return Lf("A call lasts at most %d minutes.", Int(minutes))
    }

    private var smallPrint: some View {
        VStack(alignment: .leading, spacing: 0) {
            if isCall || usageLine != nil {
                Rule()
                    .padding(.bottom, 12)
            }
            if isCall {
                Text(
                    L("Yaver says at once that it is an AI calling on your behalf. This disclosure is required by law and cannot be turned off.")
                )
                .typeStyle(.smallTight)
                .foregroundStyle(Modernist.Neutral.s700)
                .padding(.bottom, 10)
            }
            ForEach([callLimit, usageLine].compactMap { $0 }, id: \.self) { line in
                Text(line)
                    .typeStyle(TypeStyle(size: 13, weight: .regular, lineHeight: 1.4, tabularNumbers: true))
                    .foregroundStyle(Modernist.Neutral.s700)
            }
        }
    }

    // MARK: - Sending

    private var footer: some View {
        VStack(alignment: .leading, spacing: Modernist.Space.s2) {
            if let missing, !isExplained {
                Text(missing)
                    .typeStyle(.smallTight)
                    .foregroundStyle(Modernist.Neutral.s700)
                    // The button says it to whoever cannot see it.
                    .accessibilityHidden(true)
            }
            Button(action: submit) {
                ButtonLabel(title: submitLabel, icon: isSubmitting ? nil : submitIcon)
            }
            .buttonStyle(
                ModernistButtonStyle(variant: .primary, block: true, height: 56, fontSize: 16)
            )
            .disabled(!canSubmit)
            .accessibilityHint(isExplained ? "" : missing ?? "")
        }
    }

    private var submitLabel: String {
        if isSubmitting {
            // With a server for everybody, Claude reads a request before
            // anybody's phone rings. That takes a few seconds.
            return isRealCall && model.server.isForEverybody ? L("Checking your request…") : L("Sending…")
        }
        if isPractice, !model.server.isSimulated { return L("Start the practice call") }
        return isCall ? L("Place the call") : L("Send to Yaver")
    }

    /// The design gives the call its phone glyph and the document kinds an
    /// arrow; a message or follow-up submits with the label alone.
    private var submitIcon: Lucide? {
        if isCall { return .phone }
        return form.kind.takesDocument ? .arrowRight : nil
    }

    private var request: NewTaskRequest {
        let kind = form.kind
        return NewTaskRequest(
            kind: kind,
            goal: String(
                form.words.goal.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.goalLimit)
            ),
            phoneNumber: isCall ? number : nil,
            // For a call this is the language spoken; for a letter or a
            // message it is the language the other side reads.
            language: language,
            summaryLanguage: reportLanguage,
            userName: Self.cleanName(userName),
            // Only the kinds that work from a document take one along; a scan
            // made before the type was changed stays behind.
            documentText: kind.takesDocument && !form.words.documentText.isEmpty
                ? String(form.words.documentText.prefix(Self.documentLimit))
                : nil,
            todoWhen: kind == .followup ? DateFormatting.due(dueDate) : nil,
            dueAt: kind == .followup ? dueDate.ISO8601Format() : nil
        )
    }

    private func submit() {
        guard canSubmit else { return }
        if form.kind == .followup, dueDate <= Date() {
            refuse(
                Refusal(
                    title: L("Could not send the task"),
                    message: L("The time you chose is already over. Choose a later one.")
                )
            )
            return
        }
        let request = request
        isSubmitting = true
        Task {
            defer { isSubmitting = false }
            do {
                let missing = try await model.consentMissing(for: request.kind, to: request.phoneNumber)
                guard missing.isEmpty else {
                    consentAsked = missing
                    return
                }
                let created = try await model.create(request)
                form.sent()
                if created.kind == .followup {
                    let scheduled = await Reminders.schedule(
                        id: created.id, text: created.goal, at: dueDate
                    )
                    if !scheduled {
                        // Saved, but it will not ring: say so before moving on.
                        notificationsOff = true
                        pendingCreated = created
                        return
                    }
                }
                onCreated(created)
            } catch is CancellationError {
                // The form is gone, and nobody is waiting for an answer.
            } catch let problem as ArrivedAfterAll {
                refuse(Refusal(title: L("Already sent"), message: problem.localizedDescription))
            } catch {
                let problem = error as? APIError
                let isEmergency = problem?.isEmergency == true
                let isNotNow = isRealCall && problem?.isNotNow == true
                refuse(
                    Refusal(
                        title: isEmergency ? L("Call for help yourself") : L("Could not send the task"),
                        message: isNotNow
                            ? error.localizedDescription + " " + emergencyHint
                            : error.localizedDescription,
                        offersEmergencyCall: isEmergency || isNotNow
                    )
                )
            }
        }
    }

    private func refuse(_ reason: Refusal) {
        refusal = reason
        showsRefusal = true
    }
}
