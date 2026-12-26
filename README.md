> **This repository holds two independent apps.**
>
> | App | Folder | What it is |
> |---|---|---|
> | **Yaver** 📞 | [`ios/`](ios/) + [`backend/`](backend/) | Described below: an AI secretary that makes and answers phone calls for you in German, Turkish and English, and shows you what is said in your own language. |
> | **KnitStudio** 🧶 | [`ios-knitstudio/`](ios-knitstudio/) (Apple)<br>[`android/`](android/) (Android) | A knitting technique guide, pattern calculator, chart tool and yarn shopping list. Runs on **iPhone, iPad, Mac and Android**; fully on-device. The knitting engine exists twice — Swift and Kotlin — and both are tested against the same verified numbers. See [**how to run it on a Mac**](docs/running-on-your-mac.md), the [Apple README](ios-knitstudio/README.md), the [Android README](android/README.md), [how the numbers work](docs/knitstudio.md), and [how to release it](docs/platforms-and-release.md). |

---

# Yaver 📞

*Yaver* is Turkish for an aide — the person who makes the calls and carries the messages
for someone else. It is an iPhone app for people living in a country whose language they
do not speak well.

**It makes phone calls for you.** You write what you need and give a number. Yaver calls
in **German, Turkish or English**, says at once that it is an AI calling on your behalf,
and handles the conversation. While the call is going on you see every sentence on your
screen — **with its translation into your language underneath** — and afterwards a short
report: what was agreed, and what you still have to do.

> *"Call my dentist at +49 30 23125107 and book a check-up for next week, mornings
> preferred."* → three minutes later: *"Randevunuz salı 10.30'da alındı. Sigorta
> kartınızı getirmeniz gerekiyor."*

**It answers calls for you.** When you cannot pick up, Yaver does: it says it is your AI
assistant, takes a message in the caller's language, and writes down who rang and why.

**It translates a conversation as it is spoken.** For the moments you are there in person:
tap "I speak" and talk — the translation is written on the other side of the screen while
you are still speaking, and read aloud when you finish. The translation is made on the
iPhone.

It also reads the official letter you photograph, drafts the email you cannot phrase, and
fills in a form as far as it can.

The whole app is in **English, German and Turkish** and follows the iPhone's language.

<p>
<img src="docs/brand/yaver-icon.png" alt="The Yaver app icon: a white Y with a square full stop on red" width="120">
</p>

## Two ways to run it

The call itself does not happen on the iPhone: iOS lets no app listen or speak in phone
calls, FaceTime calls or WhatsApp calls ([what is possible, and what is
not](docs/phone-whatsapp-facetime.md)). It happens on a server. There are two ways to have
one:

| | One server for everybody | A server of your own |
|---|---|---|
| For | people who get the app from the App Store or from you | trying things out, or keeping everything at home |
| Who sets it up | you, once, for all of them | whoever uses the app |
| What the people with the app do | nothing: the app connects by itself | scan a code or be on the same Wi-Fi |
| Limits | per person and for all together, so that the bill cannot run away | per day |
| Guide | **[docs/server-for-everybody.md](docs/server-for-everybody.md)** | below |

## Try it in ten minutes — no accounts, no keys

This is the second way, on your Mac. Out of the box the server only *simulates* calls: you can place a call, have one answered
and use the translator, and no real phone call is made. (Letters, messages and forms need
an AI key — [see below](#reports-written-by-claude).) You need a Mac with Xcode,
[Node.js](https://nodejs.org) 22.13 or newer (the "LTS" download is right) and, for step 2,
[Homebrew](https://brew.sh).

**Where the commands go.** Every block of commands on this page starts **in the project
folder** (the `iphoneapp` folder with `backend` and `ios` inside). A new Terminal window
does not start there. To get there: type `cd ` — c, d and a space — then drag the
`iphoneapp` folder from the Finder into the Terminal window, and press Enter.

If you do not have the folder yet:

```bash
cd ~/Desktop
git clone https://github.com/acanonur/iphoneapp.git
cd iphoneapp
git checkout claude/ai-secretary-design-uyvh5i
```

**Without typing.** Two files in the project folder can be double-clicked in the Finder:
**`Start Yaver.command`** starts the server (and fetches what it needs the first time);
**`Update Yaver.command`** downloads the newest version, prepares the server and the Xcode
project, and opens Xcode. (If macOS refuses to open one: Apple menu → *System Settings →
Privacy & Security*, scroll down, click *Open Anyway*, then double-click the file again.) The
steps below do the same by hand.

**1. Start the server** (Terminal, in the project folder):

```bash
cd backend
npm install
npm start
```

It prints its address and a QR code, and stays running in that window. From then on the
window says what happens in plain sentences — *An iPhone connected*, *Calling +49…*,
*The call is over*. If the Mac asks whether "node" may accept incoming connections, click
**Allow**.

**2. Build the app** (another Terminal window — ⌘N — again in the project folder; once):

```bash
brew install xcodegen
cd ios
./generate.sh
open AISecretary.xcodeproj
```

In Xcode choose your iPhone (or a simulator) at the top and press ▶. For a real iPhone,
pick your team once under *Signing & Capabilities* — `generate.sh` remembers it from then on.

**3. Connect the app to the server.** Nothing to type:

- On the same Wi-Fi the app **finds the server by itself**. The first time, iOS asks
  whether Yaver may use the local network — say yes.
- Or point the iPhone's **Camera** at the QR code in the Terminal window, tap the link,
  then tap **Open Yaver**.
- Or enter the address by hand in the app under *Settings → Server*.

Then tap **Brief Yaver**, use the example, and watch a (simulated) call arrive line by
line with its translation. *Settings → Answer my calls → Simulate an incoming call* shows
the other direction.

### If the app says it cannot reach the server

The app tells you what it thinks is wrong. The usual causes, in order:

1. **The server is not running.** The Terminal window with `npm start` must stay open,
   and the Mac must be awake.
2. **Different networks.** The iPhone and the Mac must be on the same Wi-Fi (not a guest
   network, not mobile data, no VPN on either).
3. **The Mac's address changed.** Tap *Find automatically* — the app looks the server up
   again. This is why the address is no longer built into the app.
4. **Local network permission is off.** iPhone *Settings → Privacy & Security → Local
   Network → Yaver*.
5. **The Mac's firewall asked and was told no.** *System Settings → Network → Firewall*:
   allow incoming connections for `node`.

A quick test without the app: open the address the server printed (for example
`http://192.168.1.20:8787`) in Safari on the iPhone. If the page says *The server is
running*, the phone can reach the Mac.

To use the app away from home, the server needs an address on the internet — see
[docs/real-calls.md](docs/real-calls.md#an-address-on-the-internet).

## Real phone calls

Real calls go through a phone service: [Retell AI](https://retellai.com), whose own AI does
the talking and which can also answer your calls, or [Telnyx](https://telnyx.com) or
[Twilio](https://www.twilio.com), where Claude does the talking on your server. Each costs
money per minute and needs a phone number, so real calls are switched on deliberately. **Ask
first:** since October 2026 Retell's rules allow an assistant that makes calls for private
people only with written approval, and the other two have conditions as well
([details](docs/real-calls.md)). The short version for Retell:

```bash
cd backend
npm run retell:setup        # asks for your Retell API key, creates the two voice agents
npm start                   # stop a server that is still running first (Ctrl-C in its window)
```

**[docs/real-calls.md](docs/real-calls.md)** walks through it step by step: the account,
the phone number (the part that needs a decision), answering your calls, a public address,
the first test call, what each safety switch does, and what is different with Telnyx and
Twilio.

## Reports written by Claude

```bash
cd backend
npm run claude:setup        # asks for your Anthropic API key and keeps it in backend/.env
npm start                   # stop a server that is still running first (Ctrl-C in its window)
```

With a key, the report on each call — what happened, what was agreed, what you still have
to do — is written by Claude (`claude-opus-5-5`) in your language, and letters, messages
and forms are handled too. Without a key, calls still work: you get the transcript with
its on-device translation, and the phone service's own summary where there is one.

Once a key is set the server asks the app for its access key (a paid service is now behind
it): scan the QR code in the server's window once with the iPhone's Camera.

The requests use Anthropic's server-side fallback, so that if the main model declines a
request (official letters are full of debt, health and immigration matters) it is re-run
on another model instead of leaving you with nothing. Set `ANTHROPIC_MODEL` to use a
different model.

## Publishing on the App Store

**[docs/app-store.md](docs/app-store.md)** goes through it step by step: trying the
app on your own iPhone with a paid developer account, TestFlight, and every field in App
Store Connect — with the texts for the store page in English, German and Turkish. It
describes the app with [one server for everybody](docs/server-for-everybody.md);
[docs/app-store-own-server.md](docs/app-store-own-server.md) has what is different if
every user runs a server of their own. The build machine makes the App Store screenshots in
both sizes Apple asks for today.

| | One server for everybody | A server of your own |
|---|---|---|
| Privacy policy (English, German, Turkish) | the server's own page `/privacy`, with your name and address from its settings | [docs/privacy/](docs/privacy/) |
| Help page | [docs/support.md](docs/support.md) | [docs/support-own-server.md](docs/support-own-server.md) |

The app opens the ones that fit the server it is connected to.

## How it works

An iPhone app cannot listen or speak in a phone call, so the app is a thin client and the
call happens on a server:

```
iPhone app (SwiftUI)            Server (Node · Fastify)             The phone call
┌────────────────────┐  HTTP   ┌────────────────────────┐  phone   ┌─────────────────┐
│ brief + number     │ ──────▶ │ starts the call        │ ───────▶ │ AI voice        │
│                    │         │ (through a phone       │          │ speaks DE/TR/EN │
│ the conversation,  │ ◀────── │  service)              │ ◀─────── │ with the other  │
│ line by line       │  asks   │ ◀─ each sentence as it │          │ side            │
│                    │         │    is said             │          │                 │
│ + translation      │  every  │ Claude writes the      │          └─────────────────┘
│   (on the iPhone)  │  second │ report                 │
└────────────────────┘         └────────────────────────┘
```

- **Finding the server.** The server announces itself on the local network (Bonjour,
  `_yaver._tcp`); the app listens for it, remembers every address the server has been
  seen at, and looks again when it stops answering.
- **One server for everybody.** An app that was built with the address of such a server
  (`YAVER_SERVER`, set by double-clicking `Connect App to Server.command`) registers
  itself there and gets a key of its own; nobody types anything. The server keeps each
  person's tasks apart, counts what they use, reads every request before a call is placed,
  keeps to calling hours and to a list of people who do not want to be called, and deletes
  finished tasks after 30 days.
- **Who does the talking.** With Retell, its voice agent does, with the instructions this
  server sends along. With Telnyx or Twilio, the phone service only turns speech into text
  and text into speech over a WebSocket; `backend/src/relay/` holds the conversation with
  Claude: when to wait, when to let itself be interrupted, when to hang up.
- **Live transcript.** A task carries `lines` — who said what — which grow during the
  call. The simulator feeds them in one by one; with Telnyx and Twilio the server holds the
  conversation itself; with Retell they arrive through its
  `transcript_updated` events. If Retell cannot reach the server (no public address), the
  server reads the call's record from Retell instead: calls still work, the transcript
  then arrives at the end.
- **Translation.** Each line that is not in your language is translated by the iPhone
  itself (Apple's Translation framework) as it arrives. Nothing is sent anywhere for that.
  The first time, the iPhone asks to download the two languages — once.
- **Answering.** Callers are greeted in the language your calls are usually in (the
  country's), and the assistant then follows whatever language the caller speaks; the note
  it leaves you is written in the language you read. The phone service picks up whether
  your computer is on or not: what it answered while the server was off is fetched as soon
  as the server runs again.
- **Translator.** Apple's Speech framework hears, Translation translates, and the system
  voice reads aloud. Translating works offline once the languages are downloaded; where the
  iPhone cannot recognise a language itself, Apple's servers do the listening.
- **Access.** As soon as real calls, a paid model or a public address are involved, the
  app has to present an access key. A server of your own makes one up on first start; it
  travels to the app inside the QR code. A server for everybody gives each app its own.

### Server API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Is a Yaver server here, and what does it need from the app? (open) |
| `GET` | `/api/session` | What this server can do, and the owner's profile |
| `GET` `PUT` | `/api/profile` | Name, the language you read, the language callers speak, answer calls on/off, note for callers |
| `POST` | `/api/tasks` | Start a task: `call`, `letter`, `message`, `form`, `followup`, `reminder` |
| `GET` | `/api/tasks`, `/api/tasks/:id` | The ledger; one task with its `lines`, `summary`, `todo` |
| `POST` | `/api/tasks/:id/cancel` | Hang up a call that is under way |
| `DELETE` | `/api/tasks/:id` | Delete one finished task |
| `DELETE` | `/api/me` | Delete everything this app has on the server |
| `POST` | `/api/dev/incoming` | Simulator only: play an incoming call |
| `POST` | `/webhooks/retell/:secret`, `/webhooks/telnyx/:secret`, `/webhooks/twilio/:secret` | Events from the phone service (signature checked) |
| WebSocket | `/relay/:secret` | The conversation itself, with Telnyx and Twilio |
| `GET` | `/`, `/pair` | Own server: pages for a phone's browser, "the server is running" and pairing |
| `POST` | `/api/devices` | Server for everybody: an app registers and gets its key |
| `GET` | `/status` | Server for everybody: is everything there that it needs? |
| `GET` | `/`, `/privacy`, `/imprint`, `/called` | Server for everybody: what this is, the privacy policy, who is behind it, and help for people who were called |

Every `/api` request carries `X-Device-Id`, and `Authorization: Bearer <key>` when the
server asks for a key.

## Rules that are built in — do not remove

- **It says it is an AI, and that the call is recorded or written down.** The first
  sentence of every call — placed or answered — is the disclosure, fixed by the server and
  not left to the AI (EU AI Act, Article 50): *"Hello! This is an AI assistant calling on
  behalf of Deniz Kaya. This call is being recorded."* With Telnyx and Twilio, where nothing
  is recorded, it says instead that the conversation is written down. The second half is
  there because recording someone without telling them is a crime in Germany (§ 201 StGB)
  and Türkiye (TCK Art. 133). Whoever stays on the line has heard it.
- **The recording is deleted.** The app keeps a written transcript. The recording Retell
  makes is deleted there right after the call — within two minutes of its end while your
  server runs — and by Retell itself after one day at the latest (seven for an answered
  call your server has not fetched yet). Telnyx and Twilio are not told to record at all.
- **Calls only when you ask.** One request, one call, to a number you typed; only to the
  countries the server allows (`ALLOWED_COUNTRY_PREFIXES`), and no more than
  `MAX_CALLS_PER_DAY`. A server for everybody also has each request read before a call (no
  threats, no deception, no selling, no emergencies) and calls only between 8 and 21 o'clock.
- **Whoever does not want to be called is not called again.** Somebody who says so to Yaver
  on the phone goes on a list that holds for everybody who uses the server. (With Retell the
  server learns of it from the report, so only where Claude writes the reports.)
- **Only text leaves the phone.** A photographed letter is read on the device; the
  photograph stays there. The translator's text never leaves the phone, and neither does
  its audio wherever the iPhone recognises the language itself (otherwise iOS sends the
  audio to Apple to recognise it, and the translator says so).
- **It asks before an AI service gets anything.** Before the first real call (Retell AI)
  or the first report or letter written by Claude, the app says what goes where and asks
  for permission; Settings → Your data can take it back (App Review Guideline 5.1.2(i)).
- **It never calls for "a client".** A real call needs the owner's name, which the AI says
  at the start; the server refuses a real call without one.

## Repository layout

```
Start Yaver.command   double-click: starts the server
Update Yaver.command  double-click: newest version, server packages, Xcode project
Connect App to Server.command   double-click: tells the app its server for everybody
backend/              the server: src/, test/, scripts/ (retell-setup, claude-setup)
  src/providers/      simulator, Retell, Telnyx, Twilio
  src/relay/          the phone conversation itself, held with Claude
ios/                  the iPhone app
  AISecretary/        Swift sources (the target keeps the project's first name)
    Server/           where the server is: saved address, discovery, registration, access key
    Translation/      live on-device translation of transcripts and speech
    Translator/       the conversation translator
    Views/            the screens
    DesignSystem/     Modernist: Archivo, the palette, the Lucide icons, the mark
    de.lproj tr.lproj en.lproj   the interface in three languages
  scripts/            check-strings.py (nothing ships untranslated), screenshots.sh,
                      selftest.sh (the app run against a real server)
docs/                 server-for-everybody.md, real-calls.md, phone-whatsapp-facetime.md,
                      app-store.md, support.md, privacy/, ai-secretary-design.md, brand/
```

## Working on it

```bash
(cd backend && npm test && npm run typecheck)    # the server
python3 ios/scripts/check-strings.py             # every string exists in de and tr
```

Every push is built with Xcode 16 and Xcode 26 on GitHub Actions, and every screen is
photographed in all three languages; the pictures land on the
[`ci-screenshots`](https://github.com/acanonur/iphoneapp/tree/ci-screenshots) branch. To look at one screen over sample
data yourself, add the launch argument `-yaverStage report` (or `home`, `call`,
`answered`, `translator`, `settings`, …) in Xcode's scheme.

The same run also *uses* the app: it starts the server, launches the app in the simulator
with nobody touching it, and the app has to find the server on the network, place a call
and follow it line by line, hang up, take an answered call, get past a server that asks
for its key, and connect by itself to a server for everybody ([`ios/scripts/selftest.sh`](ios/scripts/selftest.sh),
[`SelfTest.swift`](ios/AISecretary/Support/SelfTest.swift)). What that cannot check is
what the simulator does not have: Apple's on-device translation and speech recognition,
the iPhone's permission prompts, and a real phone line.

The interface is the **Modernist** system from [Claude Design](https://claude.ai/design) —
Archivo, ink on a light ground, one red, no rounded corners, everything flush left. See
[docs/ai-secretary-design.md](docs/ai-secretary-design.md).

### Updating a copy you already have

Double-click **`Update Yaver.command`** in the project folder — or by hand, in the project
folder (see [Where the commands go](#try-it-in-ten-minutes--no-accounts-no-keys)):

```bash
git pull
cd backend && npm install
cd ../ios && ./generate.sh
```

Then start the server again — if it is still running in its window, stop it there first
with Ctrl-C — (`cd ../backend`, then `npm start`), and press ▶ in Xcode.

If you once changed `AppConfig.swift` to your Mac's address, leave it — it is only the
first address the app tries now.
