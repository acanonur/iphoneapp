# Mandalina

A calendar, to-do lists and notes, for yourself and for what you do with
others, on iPhone and Android.

Mandalina opens on your own day. There is no account, no form and nothing to set up:
type "dentist friday 9am" and it is in your calendar, type "buy stamps" and it
is on your list. When you want to do something with others, start a project for
it, such as your home, a trip or a wedding, and send them an invite. Everybody
in a project sees what is in it. What is under Personal stays yours, on your
phone.

*Mandalina* is Turkish for "mandarin": one fruit that comes in pieces, so that
there is one for everybody. A project is like that at home: one calendar that
writes into **everybody's own** calendar, one to-do list, the chores that come
round again and whose turn they are, one shopping list you can both watch while
you are in the shop, one notebook, and one ledger for the money you share, day to
day and on holiday.

> **It had other names before**: Ortak ("shared") at first, and Hane ("household")
> until December 2026. The folder is still `ortak/`, and so are the bundle
> identifier (`com.canonur.ortak`), the `ortak://` link scheme and the
> `ORTAK_SERVER_URL` build variable — renaming those would orphan the app already
> on your phones and break invites already sent. Everything a person sees says
> Mandalina.

It runs on **iOS and Android** from one codebase. Everything is kept on the
phone, and works without a connection. Only a project that somebody has been
invited to is kept online as well, so that all their phones can reach it: by a
small sharing service that whoever publishes the app puts online once
([`cloud/`](cloud/README.md)), or by [a server of your own](#a-server-of-your-own).
Nobody who uses Mandalina is ever asked where.

Nothing is iOS-first: the calendar integration uses EventKit on iOS and the
Calendar Provider on Android through the same API, and every screen is shared
code. Two things differ. Copying to-dos into Apple Reminders is iOS-only, because
Android has no equivalent system list, and it is hidden on Android rather than
shown broken. And Mandalina's own row in the share sheet is Android-only for now: on
the iPhone, [a Shortcut](#ios-shortcut-recipes) takes its place.

<p>
  <img src="docs/screenshots/today.png" width="190" alt="Today, as somebody new sees it: one box, their day and their to-dos">
  <img src="docs/screenshots/today-shared.png" width="190" alt="Today in a shared project, with what the others are doing">
  <img src="docs/screenshots/calendar.png" width="190" alt="The calendar of a shared project">
  <img src="docs/screenshots/shopping.png" width="190" alt="The live shopping list">
</p>
<p>
  <img src="docs/screenshots/chores.png" width="190" alt="Chores, with the split of who did what">
  <img src="docs/screenshots/notes.png" width="190" alt="Notes">
  <img src="docs/screenshots/money.png" width="190" alt="Money: the everyday ledger and a trip">
  <img src="docs/screenshots/ledger.png" width="190" alt="Who owes whom in the everyday ledger">
</p>

It is designed on its own **One Roof** system — an aubergine roof on every page,
white cards on warm paper below it, yellow for where you are, a colour for each
person (coral and teal first), Bricolage Grotesque for titles and Figtree for
everything else, in light and dark. The logo is a mandarin: one piece of it is
already for somebody, and its leaf is a tick. See
[`docs/design.md`](docs/design.md) for how that maps onto the code.

---

## What it does

| | |
|---|---|
| 🏠 **Projects** | Personal is there from the first second, and only yours. Start others next to it and take along what belongs there. Each has its own calendar, lists, notes and money, and stays on your phone until you invite somebody. |
| 📅 **Calendar** | Type "dinner with Deniz friday 8pm @ Trattoria" and it becomes a plan. Choose a calendar once, and it is also a real event in **your own** calendar app: Apple Calendar on the iPhone, Google Calendar on Android. Filter by context (Home / Work / Family). |
| 🔎 **Find a time for us** | Proposes times when all of you are genuinely free, going by the real calendars of everyone who shares when they are busy. Tap one to plan it. |
| 📊 **Your day** | A visual timeline where the **gaps** are as clear as the bookings. It includes when the others are busy, so you can see they are in the office until five, and what you have on in your other projects. |
| 📝 **Notes** | Notes that everybody in the project can edit, with nested `#ev/tamirat` tags, `[[wiki links]]` and backlinks, and notes you can attach to a plan, to find them there. Two taps send a copy to Apple Notes, and a Mac script does it automatically. |
| ✅ **To-dos** | Today / Upcoming / Anytime / Someday, sorted by dates rather than filed by hand, with start dates that hide work you can't begin yet. Ticking something off shows up on the other phone with who did it. Optionally copied into Apple Reminders. |
| 🔁 **Chores** | The jobs that come round again — bins, laundry, the bathroom. Ticking one schedules the next and hands the turn to the next person. A bar in each person's colour shows who actually did what over the last 30 days, weighted by how big the job is. |
| 🛒 **Shopping** | Live: while you're both in the shop, each tick appears on the other phone within a second, and you can see the other person is there. Prices with a total, and suggestions from what you usually buy. |
| 🗂️ **Chat archive** | Import a WhatsApp chat export and it becomes permanently searchable — the plumber's number from three years ago is one search away instead of gone. It stays on your phone, where nobody else can read it. |
| 🔗 **Links** | Save a link with its title and a line or two about the page: from the share sheet on Android, with a Shortcut on the iPhone, or by pasting it. |
| 💶 **Money** | An **Everyday** ledger for the running costs of living together, plus one per holiday with friends — including people who don't use the app. Splitwise-style splitting that settles everyone up in only a few transfers. |
| 🔍 **Search** | One box over everything in all your projects. Turkish and German spellings are interchangeable — "alisveris" finds "Alışveriş", "strasse" finds "Straße". |

---

## Where the good ideas came from

A survey of ten leading productivity apps (Fantastical, Things 3, OmniFocus,
Structured, Craft, Ulysses, BBEdit, Agenda, GoodNotes, Bear) found that none of
them does all three of: run on iOS *and* Android, support real shared
collaboration, and write two-way into each person's own native calendar. That
intersection is exactly what Mandalina is.

Its "best-of features worth adopting" list is implemented here:

| From | Idea | Where it lives |
|---|---|---|
| Fantastical | Natural-language event entry | The quick-add box, in three languages |
| Fantastical / Agenda | **Two-way** native calendar, not just display | Events written out *and* your calendars read back |
| Fantastical | Calendar sets for context switching | The filter row on the calendar tab |
| Fantastical | Availability / scheduling ("Openings") | **Find a time for us** |
| Things 3 | Today / Upcoming / Anytime / Someday | The to-do tab |
| OmniFocus | Defer dates | "Start" on any to-do — hides it until then |
| Things 3 | Frictionless quick capture | The box at the top of Today, Calendar and Lists |
| Structured | Visual timeline where gaps are visible | **Your day** on the home screen |
| Craft | Backlinks between documents | `[[Wiki links]]`, with "linked from" on every note |
| Bear | Markdown with nested tags | `#ev/tamirat` files under both `ev` and `ev/tamirat` |
| Agenda | Notes tied to calendar entries | "Attach to a plan" on any note |
| Craft / Agenda | Real-time collaboration | The whole app |

Deliberately **not** adopted, following the survey's own feature-bloat warning
("the most-loved apps win by doing one thing beautifully"): handwriting and OCR,
GTD perspectives, publishing, habit tracking and focus timers.

## What the market looks like, and what changed because of it

Before this version the category was surveyed again (November 2026) — couples
and household organisers this time, not general productivity apps. What it
found, and what was done about it:

| Finding | What Mandalina does |
|---|---|
| Incumbents charge roughly $30–80 a year and put basics — ad-free use, month view, reminders, even sharing itself — behind the subscription. | Nothing is gated. There is no account, no plan and no ad. |
| Cupla, the closest couples app, has calendar, lists and chores but **no shared money**; a reviewer asks for it outright. | Money is a tab, with an everyday ledger alongside trips. |
| Recurring chores with turns are now expected in the category. | **Chores**, with rotation and a 30-day split of who did what. |
| "Busy, too many options" is the complaint even in a five-star review of the category leader. | Five tabs instead of six; the chat archive moved under Notes. The new design groups by card instead of ruling everything into a ledger. |
| TimeTree does not keep external calendars in sync inside a shared calendar (its own support pages say so). | Already Mandalina's strongest point — it reads and writes each person's real calendar — so it was left alone. |
| Privacy-first rivals exist but are Apple-only (iCloud sync) or web-only; none found is self-hosted *and* native on both iOS and Android. | That intersection is still what this is: what is yours stays on your phone, and shared projects can live on your own server. |

The research was narrow in places and says so: user complaints rest on single
reviews, and Android listings and Reddit were not covered.

The name was looked up on its own, on 23 December 2026: there was no app called
Mandalina in the App Store of Turkey, Germany or the United States, nor in Google
Play. That is not a trademark clearance.

## Three honest constraints

Two of the things you asked for are limited by the phone platforms rather than
by effort. Rather than pretend otherwise, here is exactly what is and isn't
possible, and what Mandalina does instead.

### ✅ Calendar — works fully, no compromise

This one is genuinely solved. Both operating systems expose a single calendar
database that every configured account feeds into:

- **iOS** — EventKit lists iCloud (Apple Calendar) *and* any Google, Outlook or
  Exchange account you've added in Settings → Calendar → Accounts
- **Android** — the Calendar Provider lists the Google accounts on the device

So Mandalina writes **native calendar events** through `expo-calendar`. No OAuth, no
Google API key, no separate calendar to check. One of you picks an iCloud
calendar, another a Google one, and the same shared event is written into each.
Once it's in iCloud or Google, it syncs onward on its own — to your Mac, your
watch, calendar.google.com, everywhere.

Each phone remembers which entry in its calendar belongs to which plan, so
nothing is written twice, and deleting a plan removes the entry from everybody's
calendar.

**And it reads back.** Writing events out is only half of it. Each phone can also
read the calendars you nominate — work, university, whatever else is on there —
and publish them as *busy time*, so the app knows when each of you is genuinely
free. That is what makes "find a time for us" possible, and what puts the other
person's commitments on your timeline. By default it shares **only the times,
not the titles**. There is a switch if you want titles too, and nothing is shared
until you have picked a calendar.

### ⚠️ Apple Notes — no app can write to it (but Reminders is fine)

There is **no public API for Apple Notes on iOS**. No third-party app can
create, read or edit notes in it. That's an Apple restriction; no library or
trick works around it, and anything claiming otherwise is doing something that
will break.

So Mandalina keeps the note as the original and gives you three real ways to get a
copy across:

1. **Share sheet** — every note has an Export button. Tap it, tap Notes. Two
   taps, works on a stock phone, nothing to set up. This is the default.
2. **On a Mac**, where AppleScript *is* allowed to write to Notes:
   `scripts/sync-notes-to-apple-notes.sh` pulls every note of a shared project
   into a "Mandalina" folder in Notes. Put it on a cron and it's automatic.
3. **A Shortcut**, for one tap or full automation, if your shared projects are on
   a server of your own. That server hands out any note as plain text, which the
   built-in "Create Note" action can use. The recipe is [below](#ios-shortcut-recipes).

For **to-dos** the picture is better, because Reminders *is* part of EventKit and
fully writable. Choose a Reminders list under Settings → Your calendar and your
to-dos are copied into it, where Siri, your watch and the Lock Screen can all see
them. One direction only: ticking one off there does not tick it off in Mandalina.

### ⚠️ WhatsApp — no API for reading your chats

WhatsApp has no API that lets another app read your personal conversations. The
Business API only covers messages sent to a business number. Libraries that
drive WhatsApp Web (`whatsapp-web.js`, Baileys and friends) violate WhatsApp's
Terms of Service and get phone numbers banned — so Mandalina doesn't use them.

What WhatsApp *does* support is the export built into the app, and that turns
out to be enough for what you actually wanted — not losing information, and
finding it again:

- **Whole conversations.** In WhatsApp: open the chat → tap the contact or group
  name → **Export chat** → **Without media**. On **Android**, share it into Mandalina.
  On the **iPhone**, choose **Save to Files**, and tap the zip there to unpack it.
  Then open the archive with the icon at the top of Notes, tap **Import** and pick
  the `_chat.txt`. Every message becomes searchable forever, on your phone.
  Re-exporting the same group next year is safe and cheap: message ids are
  fingerprints of the content, so only genuinely new messages are added.
- **Single messages, as they happen.** Long-press a message in WhatsApp → Share
  → Mandalina. On **Android** that is a real share-sheet target, an `ACTION_SEND`
  filter generated by the `expo-share-intent` config plugin. On **iOS** the
  equivalent extension needs an App Group, which a free Apple ID cannot create,
  so it ships disabled and a [Shortcut](#ios-shortcut-recipes) fills the same
  role; a paid developer account can turn the extension on.

The parser handles the format's real-world messiness: iOS and Android layouts,
12- and 24-hour clocks, day-first vs month-first dates (inferred from the file,
and it *asks* when a file is genuinely ambiguous rather than silently guessing),
multi-line messages, attachments and system notices in English, German and
Turkish.

---

## How it fits together

```
┌──────────────────────┐          ┌──────────────────────┐
│  iPhone              │          │  Android phone       │
│                      │          │                      │
│  Mandalina           │          │  Mandalina           │
│   every project,     │          │   every project,     │
│   search, chats      │          │   search, chats      │
│    ↓ EventKit        │          │    ↓ CalendarProvider│
│  iCloud calendar     │          │  Google calendar     │
└──────────┬───────────┘          └───────────┬──────────┘
           │  shared projects only,           │
           │  over HTTPS and WebSocket        │
           └────────────────┬─────────────────┘
                            ▼
        ┌────────────────────────────────────────┐
        │  cloud/   on Cloudflare, with a        │
        │           database for each project    │
        │   or                                   │
        │  server/  your own, Fastify + SQLite   │
        └────────────────────────────────────────┘
```

- **Offline-first.** Every edit is saved on the phone immediately and queued.
  A supermarket basement, a plane or a Turkish holiday on roaming changes
  nothing; the queue flushes when there's signal again.
- **Conflicts** resolve last-writer-wins on the timestamp of the device that
  made the edit, with tombstones so deletions actually propagate. The text of a
  note is put together line by line instead, so that two people who write in it
  at the same time both keep their lines. And nobody can delete words in a note
  that they have not seen yet: it stays, with the new words in it.
- **Realtime** is just a nudge over a WebSocket ("the project is at revision N") —
  the data still moves through the normal pull. Losing the socket is a non-event.
- **Two hosts, one set of rules.** What a shared project does is written once, in
  `server/src/projectApi.ts`. The hosted service and your own server both run it,
  and both have to pass the same tests.

```
ortak/
  mobile/    Expo app (iOS + Android)
               app/                  the screens
               src/ui/theme.ts       the One Roof tokens
               src/ui/components.tsx the components built from them
  shared/    What is neither a screen nor a server: projects and how they are
             kept in step, the date parser, expense splitting, search, the
             WhatsApp export parser
  cloud/     The sharing service, on Cloudflare
  server/    The same as a server of your own, Fastify + SQLite
  docs/      Building it with Xcode, and how the design maps onto the code
  scripts/   Copying notes to Apple Notes on a Mac, updating the code, and
             drawing the icons
```

---

## Setting it up

Do steps 1 to 3 on a Mac, one after the other. Copy each block as a whole, paste
it into Terminal and press Return. Each one finds its folder by itself, wherever
you are.

You need Node.js 22.16 or newer. `node -v` shows which one you have, and
[nodejs.org](https://nodejs.org) has the current one.

### 1. Get the code

```bash
[ -d ~/mandalina-app ] || mv ~/hane-app ~/mandalina-app 2>/dev/null ||
  git clone https://github.com/acanonur/iphoneapp.git ~/mandalina-app
cd ~/mandalina-app &&
  git fetch origin HEAD &&
  git show FETCH_HEAD:ortak/scripts/update.sh | bash
```

This makes the folder `mandalina-app` in your home folder. The repository holds more
than one app, and Mandalina is in `ortak/`. If you have a folder called `hane-app`
from before, quit Xcode first: that folder gets the new name, and keeps what is in it.

**To get a newer version later**, paste the same block again, and go through steps
2 and 3 again. What you have changed yourself stays, such as the version number of
the app. If something cannot stay, the block names it and says how to get it back.

**If the app on your phones is still called Hane**, put the new version on all of them
on the same day, before anybody adds or changes a plan. Until then, a calendar that
several of you copy into can have a plan twice, and what somebody has typed into it
there can get lost.

**If the line with ✓ does not say Mandalina**, or if the block ends with
`fatal: path 'ortak/scripts/update.sh' does not exist`, the version that this guide
belongs to is still being worked on, and what you have now is an older one. This
fetches the new one from the branch it is on:

```bash
cd ~/mandalina-app &&
  git fetch origin claude/ikimiz-redesign &&
  git show FETCH_HEAD:ortak/scripts/update.sh | bash
```

### 2. Put sharing online

The app is complete for one person without this. To share projects, phones need
a place that all of them can reach. **Did you put one online when the app was called
Hane, with a domain of your own or a secret?** Then read
[this](cloud/README.md#good-to-know) first.

```bash
cd ~/mandalina-app/ortak/cloud
npm ci
npm run setup
```

This puts the sharing service on Cloudflare, where the free plan is enough to
start with, and writes its address into the app's settings.
[`cloud/README.md`](cloud/README.md) has the details, such as what it costs and
what App Store Connect asks about it.

Would you rather keep everything at home? Use
[a server of your own](#a-server-of-your-own) instead.

### 3. Build the app

Mandalina uses the phone's calendar, so it needs a build of its own rather than Expo
Go.

**To put it in the App Store and Google Play**, see [`docs/publishing/`](docs/publishing/README.md).

**For iPhone**, go on with [`docs/running-in-xcode.md`](docs/running-in-xcode.md).
It covers opening the project in Xcode, signing it, and putting it on a real
phone. There is no `.xcodeproj` in the repository, because Expo generates it.

**For Android**, install [Android Studio and a JDK](https://docs.expo.dev/get-started/set-up-your-environment/)
first, open Android Studio once, and plug in a phone that has USB debugging turned
on. Then:

```bash
cd ~/mandalina-app/ortak/mobile
npm ci
npx expo prebuild --platform android
npx expo run:android
```

It goes on running while you try the app out. Ctrl-C stops it.

> **Building with Xcode 27 / for iOS 27.** Two config plugins in
> `mobile/plugins/` exist only to make that work. `withPodDeploymentTarget`
> raises two libraries' out-of-date iOS targets, which Xcode 27 treats as errors,
> and `withSceneLifecycle` adopts the scene lifecycle iOS 27 insists on: without
> it the app closes the moment it is opened. Both can go when the app moves to a
> newer Expo SDK (it is on 54). The other two in there are about ▶ in Xcode:
> `withReleaseRun` lets it build the app the way it goes into the App Store, and
> `withMetroCheck` stops a Debug build that finds no Metro.

### 4. Use it

1. **Open it.** You are on Today, with a calendar and a to-do list that work at
   once. Nothing asks for a name or an account.
2. **Something with others?** Tap **Personal** at the top, then **Start a
   project**. It takes a name, and you can bring along what you already have.
3. **Invite someone**, in the project's settings or on Today. This is when Mandalina
   asks what the others should call you. Send the invite however you normally talk.
4. **The others** tap the link, then **Open in Mandalina**. Or they choose **Join with
   an invite** and paste the message, or type the eight characters in it.
5. **Everybody for themselves:** Settings → **Your calendar** is where you choose
   which calendar plans are copied into, and which ones count when you are busy.
6. Once everybody is in, you can **make a new code**. The old one stops working.

The first person in a project is coral and the second teal, the same on every
phone. After them come blue, pear, rose and violet, and then the colours repeat.

### A server of your own

The Node server does what the hosted service does, for a household that would
rather keep its projects at home. It needs Node.js 22.16 or newer and
[the code](#1-get-the-code), and runs on a Raspberry Pi, a small VPS, or any
machine that all your phones can reach:

```bash
cd ~/mandalina-app/ortak/server
npm ci
cp -n .env.example .env
npm start
```

It is now at `http://localhost:8788`, until you press Ctrl-C. Its settings are in
the file `.env` in that folder, and [each of them](server/.env.example) has a
working default.

On the open internet, set `SIGNUP_SECRET`, so that only your app can start or join
projects there, and put it behind HTTPS. [Caddy](https://caddyserver.com) does that
with this as its `Caddyfile`:

```
mandalina.example.com
reverse_proxy localhost:8788
```

nginx hands on less by itself. It has to be told to pass on `Host`,
`X-Forwarded-Proto` and WebSockets, or invites lead nowhere and nothing shows up
live, and to accept up to 26 MB at a time.

The app has to know where it is before you build it. On the computer you build it
on, put this into `~/mandalina-app/ortak/mobile/.env`:

```
ORTAK_SERVER_URL=https://mandalina.example.com
ORTAK_SIGNUP_SECRET=the same as SIGNUP_SECRET, if you have set one
```

At home, the address of the computer it runs on is enough, such as
`http://192.168.1.20:8788`. On a Mac, `ipconfig getifaddr en0` prints it.

Everything is in one SQLite file (`DB_PATH`, by default `./data/ortak.db`).
**Back that file up**, and stop the server with Ctrl-C before you do: while it
runs, what has changed lately is in a second file next to it. This puts a copy
into your home folder, and starts the server again:

```bash
cd ~/mandalina-app/ortak/server
cp data/ortak.db ~/mandalina-backup.db
npm start
```

Keep `mandalina-backup.db` on another disk as well, together with the file `.env`, or one
broken disk takes both.

To put the copy back, stop the server and paste this, which starts it again:

```bash
cd ~/mandalina-app/ortak/server &&
  mkdir -p data &&
  cp ~/mandalina-backup.db data/ortak.db &&
  rm -f data/ortak.db-wal data/ortak.db-shm &&
  npm start -- --put-back
```

`--put-back` is for this one time. The next time, start it with `npm start` again.

On a new disk, get [the code](#1-get-the-code) first, run `npm ci` in
`~/mandalina-app/ortak/server`, and put `.env` back there and `mandalina-backup.db` into your
home folder. Do not start the server before that: without its data, it tells every
phone that it is in no project any more.

Then open Mandalina on every phone. The server tells it what has happened, and it
fetches everything again and sends what the copy did not have. Some things are as
they were when the copy was made:

- What was deleted since then is back, now and then on one phone only.
- Whoever has joined since then has to join again. What they had added comes along,
  except words in somebody else's note that nobody else had seen yet.
- Whoever was taken out since then is in the project again, and the invite code is
  the old one. If that matters, open Mandalina on your own phone first, take them out
  again and make a new code.

Two things work only with a server of your own: chats you import into a shared
project are kept there for everybody in it, and notes can be fetched as plain
text.

---

## iOS Shortcut recipes

Two small Shortcuts fill the gaps iOS leaves. Both take about two minutes in the
Shortcuts app.

### "Save to Mandalina" — how sharing into Mandalina works on iOS

Mandalina ships with its iOS share extension **turned off**, because the extension
needs an App Group and a free Apple ID cannot create one — see
[`docs/running-in-xcode.md`](docs/running-in-xcode.md) for the details and for
how to turn it on with a paid developer account.

This Shortcut does the same job without the extension, and is the route to use
otherwise. **Android is unaffected either way**: it has the full share sheet.

1. Shortcuts → **+** → name it *Save to Mandalina*
2. Tap ⓘ → turn on **Show in Share Sheet**, accept **Text** and **URLs**
3. Add action **URL Encode** → set it to *Shortcut Input*
4. Add action **Open URLs** → set it to `ortak://save?text=` and, right behind
   it, *URL Encoded Text*

Now: long-press a message in WhatsApp → Share → *Save to Mandalina*, and Mandalina opens
on the capture screen with the text already filled in.

### "Mandalina note → Apple Notes" — automatic note export

This one needs a [server of your own](#a-server-of-your-own), and a
[token](#a-token-for-a-script).

1. New Shortcut → **Get Contents of URL**
   - URL: `https://your-server/api/notes/NOTE_ID.txt`
     (each note in a shared project shows its own address)
   - Method: GET
   - Headers: `Authorization` = `Bearer YOUR_TOKEN`
2. Add **Create Note** → Body: *Contents of URL*, Folder: your choice

Add it to your Home Screen, or use a Personal Automation to run it on a
schedule.

---

## The Mac script

On macOS, AppleScript *can* write to Notes, so this needs no share sheet at all.
It copies the notes of one shared project, wherever that is kept. Put in the
address from `ortak/mobile/.env`, and [a token](#a-token-for-a-script):

```bash
export ORTAK_URL=https://mandalina.example.com
export ORTAK_TOKEN=your-token
~/mandalina-app/ortak/scripts/sync-notes-to-apple-notes.sh
```

They appear in a folder called "Mandalina" in Notes on the Mac, and therefore on the
iPhone too, since Notes syncs through iCloud. Put another name after the command
for a folder of another name. On a cron it's fully automatic:

```
*/30 * * * * ORTAK_URL=... ORTAK_TOKEN=... ~/mandalina-app/ortak/scripts/sync-notes-to-apple-notes.sh
```

**Did you set this up when the app was called Hane?** The copies stay in the folder
"Hane" then. A cron needs the new name of the folder on your Mac, and this puts it in:

```bash
crontab -l | sed 's/hane-app/mandalina-app/' | crontab -
```

The first run needs permission: System Settings → Privacy & Security →
Automation → allow your terminal to control Notes.

It's **one direction** — Mandalina → Notes. Editing the copy in Notes doesn't come
back, and the next run overwrites it. Mandalina stays the original. What is deleted in
Mandalina stays in Notes.

Set it up on one Mac only. A second one would make copies of its own.

### A token for a script

A script takes part in a project like a person does: it joins with the invite
code. Put in your address and your code, and this prints its token:

```bash
curl -s https://mandalina.example.com/api/spaces/join \
  -H 'content-type: application/json' \
  -d '{"inviteCode":"ABCD-EFGH","userName":"My Mac"}'
```

It is the text after `"token":`. If your server has a `SIGNUP_SECRET`, it refuses
this until the secret is in there as well: `"userName":"My Mac","signupSecret":"…"`.

Everybody sees "My Mac" among the people in the project, and Mandalina counts it as one
of them. Chores that **take turns** come round to it too, so choose **Whoever** for
the chores in that project. New ledgers have it on them, so tap it off under
**Split between** when you add an expense there. To take the token out of use, take
"My Mac" out in the project's settings.

---

## A few details worth knowing

**Sharing when you are busy is opt-in, and times only by default.** You choose
which of your calendars count, for each project, and titles stay private unless
you turn them on. Plans that Mandalina has copied there from your other projects count
as well, but what they are is never sent. A phone looks again every half hour while
Mandalina is open, and when you come back to it after more than five minutes. It sends
only what has changed.

**Tasks sort themselves.** A to-do is in exactly one bucket, decided by its
dates: due today or overdue → Today; dated later → Upcoming; no dates → Anytime;
deferred a long way out → Someday. Setting a start date is how you get something
out of your face until it matters, without losing it.

**Quick-add understands three languages.** All of these work:

```
dinner with Deniz friday 8pm @ Mama Trattoria
yarın 19:00 diş hekimi
übermorgen 10:00 Termin beim Amt
14.09 Deniz birthday
workshop 19:00-21:00
spor 18:00 2 saat
```

Anything with no date in it becomes a to-do instead of an appointment. On the
to-do list the same words say when something is due, and a place in them goes
into its notes.

**Search folds the characters SQLite won't.** `remove_diacritics` handles ş, ğ,
ö, ü and ç, but not the Turkish dotless **ı** — which is exactly the character
you'd skip typing on a German or English keyboard. Mandalina folds ı, İ and ß itself
at both index and query time, so "alisveris" finds "Alışveriş" and "strasse"
finds "Straße".

**Splitting a bill never loses a cent.** Splitting €100 three ways gives 33.34,
33.33 and 33.33, not three lots of 33.33 that don't add up. Settling uses greedy
largest-debtor matching, so four friends settle a holiday in at most three
transfers rather than twelve.

**The chat archive stays on the phone.** A group chat is other people's words as
much as yours, so importing one shows it to nobody else, not even in a shared
project. Only a server of your own can keep one archive for everybody.

**Leaving takes your things with you, if you want.** Whoever leaves a shared
project chooses whether what they added stays for the others. The times at which
they were busy go either way. What the others have worked on too stays either way: a
note they wrote in, a chore they ticked off, a ledger they have used. The ledger
stays complete, with the leaver's name, expenses and payments, or nobody could see
any more who owes whom. When the last one leaves, the project is deleted from where
it was kept.

---

## Testing

```bash
cd ~/mandalina-app/ortak/shared && npm ci && npm test
```

```bash
cd ~/mandalina-app/ortak/server && npm ci && npm test
```

```bash
cd ~/mandalina-app/ortak/cloud && npm ci && npm test
```

The logic lives in `shared`, where it can be tested without a phone, so that is
where most of the tests are: cent-exact splitting across awkward remainders,
date-order inference from real export samples, the Turkish/German folding,
free-slot search across timezones and changes of the clock, task bucketing at the
local midnight edge, and copies in the phone's calendar that must never double.

Two sets of tests run against both the Node server and the hosted service: what a
shared project does ([`projectContract.ts`](server/test/projectContract.ts)), and
what phones see of each other when they share, edit, go offline and leave
([`phonesContract.ts`](server/test/phonesContract.ts)). The phones in there are
the app's own code, without the screens.

`npm run typecheck` works in all four folders.

---

## Not done yet

Honest list of what a second pass would add:

- **Push notifications** ("Deniz added milk to the list") — needs Expo push
  credentials and a token table
- **Editing a plan** — plans can be added and removed, but not changed yet
- **Recurring events** — chores repeat, but calendar events are still single
- **Invite links that open Mandalina directly** — they open a web page with a button.
  Going straight to the app needs a domain of your own
- **Moving to a new phone** — your phone's own backup covers it, but there is no
  export, and somebody without a backup starts afresh with what was only theirs
- **Other currencies than the euro** — for now, everything is in euros
- **Chore reminders** — a chore that is due shows in the list, but nothing
  nudges you; that waits on push notifications
- **Live theme switching** — light and dark follow the phone, but a change made
  while the app is open applies at the next launch
- **Name clearance** — "Mandalina" was only looked up in the App Store and in
  Google Play, not in trademark registers or among domains
- **Reading Reminders back** — the mirror is one-way; a two-way merge between
  two independent to-do stores is a much bigger promise than it looks
- **Widgets and App Intents** — table stakes on iOS, and the survey flags them;
  they need native config plugins and a development build to verify
- **Photos and receipts** on expenses — needs blob storage
- **Two-way Apple Notes sync** — not possible on iOS, and on macOS it would mean
  reconciling two editable copies
