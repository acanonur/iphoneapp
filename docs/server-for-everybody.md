# One server for everybody

Nobody who downloads an app sets up a server for it. So **you** run one: a single small
server on the internet, for everybody who has your app. The app connects to it by itself.

**For your users:** install Yaver, type a name, place a call. No address, no key, no account.

**For you:** you set the server up once (about an hour), you pay for the calls, and you are
responsible for what happens with your users' data. This page goes through all of it.

(Why can the AI not simply speak in the iPhone's own calls, in WhatsApp or in FaceTime? See
[the answer, with sources](phone-whatsapp-facetime.md). In short: Apple and WhatsApp do not
allow it. The server is the way around that.)

| | Afterwards … | Takes | Costs |
|---|---|---|---|
| [Step 1](#step-1-the-server) | your server runs, and the app connects to it by itself. Calls are acted out. | 1 hour | nothing for 48 hours, then €10.71 a month |
| [Step 2](#step-2-claude) | letters, messages and forms work | 10 minutes | 3–6 US cents a letter |
| [Step 3](#step-3-the-phone-company) | Yaver makes real calls | a question by e-mail first, then about a week | $1 a month, and about 35 US cents a call |
| [Step 4](#step-4-test-calls) | you know that it works | 1 hour | the calls |
| [Step 5](#step-5-before-other-people-use-it) | other people may use it | an evening | nothing |
| [Step 6](#step-6-the-app-store) | it can go to the App Store | 1–2 hours, then Apple's review | nothing |

You can stop after every step. Nothing here changes a server that runs on your own Mac.

---

## Step 1: The server

We use **Sliplane** (<https://sliplane.io>), a company in Berlin: a data centre in Germany,
everything in the browser, private people are welcome, and its terms do not forbid health
data (a doctor's appointment is health data; [Render's terms](https://render.com/terms) do
forbid it). The first server is free for 48 hours.

### 1.1 The account

1. Open <https://sliplane.io> and sign in **with GitHub** (the account that holds the Yaver
   project).
2. *Prefer German?* Account settings → **Language** → Deutsch. The German names are in
   brackets below.
3. Account settings → **Security**: switch on two-factor login and keep the recovery codes.
4. Team settings → **Compliance**: accept the data-processing agreement (*AVV annehmen*) and
   download it. The law wants this contract before the first personal data arrives.

### 1.2 Create the server

1. Create a **project** (*Projekt erstellen*), for example `Yaver`, open it, and click
   **Deploy App**.
2. Create a **server** (*Server erstellen*): location **Germany**, type **Starter**, and
   start the free 48-hour test. (Not "Germany (Confidential)"; that is something else.)
3. Add a service (*Service hinzufügen*) and fill in the form. If a field has a slightly
   different name, take the closest one:

   | Field | What to enter |
   |---|---|
   | Deploy source | **GitHub** |
   | Repository | `acanonur/iphoneapp`. Not in the list? **Configure Repository Access** → allow this one repository → **Refresh List** |
   | Deploy branch | `claude/ai-secretary-design-uyvh5i` |
   | Dockerfile Path | `/backend/Dockerfile` |
   | Docker context (*Context-Verzeichnis*) | `/backend` |
   | Expose Service (*Service veröffentlichen*) | **on**, protocol **HTTP** (cannot be changed later) |
   | Health check route | `/health` |
   | Environment Variables | paste the grey box below |
   | Volumes | **Create new Volume**: name `yaver-data`, mount path `/data` |
   | Service Name | for example `yaver`. The address becomes `yaver.sliplane.app`, if that is still free |

   ```
   HOSTED=true
   PORT=8787
   ANTHROPIC_API_KEY=-
   TELNYX_API_KEY=-
   TELNYX_PUBLIC_KEY=-
   PUBLISHER_NAME=-
   PUBLISHER_ADDRESS=-
   PUBLISHER_EMAIL=-
   HOSTING_COMPANY=Sliplane GmbH, Berlin
   ```

   A dash means "I do not have this yet". You fill these in later.
4. Click **Deploy**. The first time takes a few minutes.
5. In Safari, open `https://` + your address + `/status`, for example
   `https://yaver.sliplane.app/status`. **This page tells you at any time what is still
   missing.** Right now it says that phone calls are *simulated*, and that Claude, your name
   and your address are missing.
6. In the service's settings, switch **Autodeploy** off. Otherwise every change to the
   project would restart your server, in the middle of somebody's call.
7. **Within 48 hours**, or the test server is deleted: add a payment method (Team → Billing),
   click the countdown on the server → **Buy** → monthly.

> **The volume (`/data`) is important.** Everything your users have is stored there. Without
> it, everything is gone after each restart. The status page warns you if it is missing.

### 1.3 Connect the app to it

1. On your Mac, double-click **Update Yaver.command** (it gets the newest version).
2. Double-click **Connect App to Server.command**. Type the address of your server, for
   example `yaver.sliplane.app`, and press Enter. It checks the server and opens Xcode.
3. In Xcode choose your iPhone at the top and press **▶**.
4. On the iPhone, go through the introduction. The question for a server is gone: Yaver is
   connected. **Brief Yaver → Use an example brief → Place the call** acts out a call.

Every app you build from now on belongs to this server, also the one you upload to Apple.
(To go back to a server on your Mac: run the file again and type `home`.)

> **Before the App Store: think about an address of your own**, such as `yaver.your-name.de`
> (about €10–15 a year at any domain company). Every installed app looks for its server at
> the address it was built with. If you ever move to another company, an address of your own
> moves with you; `yaver.sliplane.app` does not. In Sliplane: your service → **Domains** →
> **Add Domain**, then enter the record it shows (a "CNAME") at the domain company. Then add
> the line `PUBLIC_BASE_URL=https://yaver.your-name.de` to the variables, and repeat 1.3.

---

## Step 2: Claude

Claude is the AI by Anthropic. It explains letters, writes messages, writes the reports, and,
with Telnyx or Twilio, it is the one who talks on the phone.

1. Open <https://platform.claude.com>, create an account and buy a little credit (10 dollars
   are plenty for the start). Leave automatic recharging **off** and set a monthly spending
   limit: then nothing can cost more than you decided.
2. Open **API keys**, create a key and copy it. It starts with `sk-ant-`.
3. In Sliplane: your service → environment variables → replace the dash after
   `ANTHROPIC_API_KEY=` by the key, mark it as **secret** (*Geheim*), then **Save and
   redeploy**. Never send this key to anybody, and never put it into GitHub.
4. Open `/status`: *Claude* now has a ✓. In the app, try **Letter or document**.

---

## Step 3: The phone company

Yaver needs a company that connects it to the telephone network. We compared more than a
dozen of them (December 2026). **None says plainly: "a private person may offer this to other private
people."** So ask first; it costs one e-mail.

| | Telnyx — first choice | Twilio — plan B | Retell |
|---|---|---|---|
| May an AI talk on the phone? | Yes, if it says that it is one ([rules](https://telnyx.com/acceptable-use-policy)) | Not forbidden | Not this kind of assistant, unless Retell agrees in writing ([rules, section 11](https://www.retellai.com/legal/prohibited-use-policy)) |
| Without a business? | An account and a German number: yes. The level "Verified": **ask** | **No**: business use only, and German numbers only with a trade licence or freelance registration | Yes, but no German number |
| Makes a sound recording? | Not for us (it may check samples against fraud) | Not for us | Always, for a short time |
| A 3-minute call to Germany | about 30–37 US cents, with Claude | about 35–40 US cents, with Claude | about 55–75 US cents |
| A 3-minute call to a Turkish mobile | about $1.25–1.65 | about $1.15 | about $1.30, and only with a number from another company |

### 3.1 Ask Telnyx first

Send this to `sales@telnyx.com` or through <https://telnyx.com/contact-us>. Change what does
not fit; everything in it should be true for you.

```
Subject: iPhone app with a voice AI, private developer in Germany – questions before I open an account

Hello,

I am a private person in Germany, without a company. I am about to publish an iPhone app. Its users are private people who do not speak the local language well. In the app, a user can ask an AI assistant to make one phone call for them, for example to a doctor's practice, a public office, a shop or a landlord, to make an appointment or to ask a question.

How it works:
- Every call starts because one user asks for this one call. No advertising, no lists, no repeated calls.
- The first sentence of every call says that an AI assistant is speaking, for whom it calls, and that the conversation is written down automatically. Before the goodbye, the person called is told about their right to object and where they can read more.
- Calls are made between 8 am and 9 pm only. Whoever says that they do not want such calls is put on a do-not-call list for all users.
- I would use the Voice API with Conversation Relay and one German number. No recording is switched on. I expect fewer than 200 minutes a month at first, to Germany only; later perhaps also to Türkiye.

My questions:
1. Is this use allowed under your Acceptable Use Policy?
2. Can a private person in Germany without a company reach the account level "Verified"? Which documents do you need?
3. At the level "Paid": does the announcement "This is an automated call generated on the Telnyx platform ..." also play at the start of calls that use Conversation Relay?
4. Can an account at the level "Paid" call German landlines and mobiles, and Turkish ones?
5. Is the text of Conversation Relay calls stored at Telnyx? If so, for how long, and can this be switched off?
6. Section 21.8 of your terms lets you name customers' end users publicly. Can you confirm that you will not do this with mine?

Thank you very much.
```

**What the answer means**

- *"Verified" is possible for you:* go on with 3.2.
- *"Verified" is not possible:* then every call would begin with an English warning about fraud.
  That is good enough for tests with friends, but not for a doctor's practice. Plan B
  (Twilio) needs a real trade or freelance registration. If you want to earn money with the
  app you need that registration anyway; do not register only to pass a check.
- *They say no:* do not try it anyway. Use Twilio with a registration, or ask Retell for a
  written yes (`support@retellai.com`).

### 3.2 The Telnyx account

1. Sign up at <https://telnyx.com/sign-up>. Tell the truth: no company means "no company".
2. In the portal (<https://portal.telnyx.com>), **Account settings → Profile → Data Storage
   Location** → **EU (Germany)** → **Save Location**. Do this first: it can be changed only
   once.
3. **Account → Levels** (<https://portal.telnyx.com/#/account/account-levels>) shows what is
   missing for "Paid" and "Verified": a check of who you are, your mobile number, two-factor
   login, your address, and a first payment by card or PayPal. Go as far as "Verified".
   Credit is always paid in advance. Leave automatic recharging off, if it is offered.
4. **Numbers → Buy Numbers**: one German number, about 1 dollar a month. Telnyx wants a copy
   of your ID or passport, a signed form and a proof of address (a utility bill) that is less than three
   months old; for a local number, your address has to be in that area
   ([requirements](https://support.telnyx.com/en/articles/1311450-germany-did-requirements)).
   It takes about three days.
5. **API Keys**: create a key and copy it at once (it is shown only then). On the page for
   the **Public Key** (<https://portal.telnyx.com/#/api-keys/public-key>) copy that one too.
6. In Sliplane, put both into `TELNYX_API_KEY` and `TELNYX_PUBLIC_KEY`, mark the first as
   secret, and fill in **your name, address and e-mail** (Step 5 says why):

   ```
   PUBLISHER_NAME=Your first and last name
   PUBLISHER_ADDRESS=Street 1, 12345 Town, Germany
   PUBLISHER_EMAIL=your e-mail address
   ```

   Then **Save and redeploy**.
7. Open `/status`. The server finds the number and sets up the rest at Telnyx by itself.
   When *Phone calls* says that calls are real and shows no `!`, it is ready. As long as
   something is missing, the page says what, and where to find it.

> **With the key and your name in place, calls are real and cost money**, for everybody who has the
> app. Until you are ready for others, give the app to nobody but yourself.

### 3.3 Twilio instead

Only with a trade licence or freelance registration. Ask first, through
<https://www.twilio.com/en-us/help/sales>: the same text as above without the questions 2 to
6, but with this one: *"Section 3(a) of your Predictive and Generative AI/ML Features
Addendum restricts building own AI products. Does it allow an app like mine that is built on
ConversationRelay?"*

Then, at <https://console.twilio.com>: upgrade the trial account; buy a German number with
your registration; accept the AI addendum (**Voice → Settings → Privacy & Security**); allow
only the countries you need (**Voice → Settings → Geo permissions**). In Sliplane, delete the
two `TELNYX_…` lines and add `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN` (both are on the
console's first page). The rest is as above.

### 3.4 Why not Retell

The server can also work with Retell (`RETELL_API_KEY` in place of the `TELNYX_…` lines), but
for a server that others use in Germany I advise against it. Two reasons:

- Retell allows this kind of assistant only with written approval (see the table).
- Retell makes a sound recording of every call. The German data protection authorities expect
  the person who is called to say yes **before** a recording starts
  ([decision of 2018, in German](https://www.datenschutzkonferenz-online.de/media/dskb/20180323_dskb_aufzeichnung_telefon.pdf)).
  Yaver only announces it. With Telnyx and Twilio nothing is recorded.

---

## Step 4: Test calls

Do this before anybody else gets the app. For each call: **Brief Yaver**, write the task,
enter **your own number**, **Place the call**. Answer as if you were the doctor's practice.

- [ ] **German, English and Turkish**, one call each. (Your German number is fine for all
      three: choose the language of the call in the app.) Listen: does Yaver answer within
      one or two seconds? Is the voice easy to understand? Does it stop when you interrupt it?
- [ ] **The first sentence** says that an AI is speaking, for whom, and that the conversation
      is written down. Nothing is played before it. (An English announcement about fraud
      means that your Telnyx account is not "Verified" yet.)
- [ ] **Before the goodbye** Yaver tells you about your right to object and says your server's
      address. Could you write it down while listening? If not, a short address of your own
      helps (see step 1).
- [ ] **Every sentence appears in the app** while you speak, with its translation. In Turkish
      it can come sentence by sentence rather than word by word.
- [ ] **A long call**: keep it going for ten minutes. It must not break off before that.
- [ ] **Say "Please do not call me like this again."** Yaver says goodbye. When you try to
      call the number again, the app says that Yaver does not call this number. Then add
      `MAY_CALL_AGAIN=` with your number (`+49…`) to the variables, redeploy, and it works again.
- [ ] **Do not answer**, and **let it ring until your mailbox answers**: the report says so.

Tell me what you noticed. The voices, the speed and how long Yaver waits can all be changed.
None of this could be tested without an account at a phone company: the program is checked
against the companies' documentation, but no real call has been made with it yet.

---

## Step 5: Before other people use it

As soon as one other person uses your server, **you** are responsible for their data by law
(GDPR), also when it is free and only among friends.

- [ ] **Your name and postal address.** They are shown on your server's own pages, so that
      users and people who were called know who is behind it. In Germany this is a duty for
      every public app (§ 18 MStV). A P.O. box is not enough. Set in 3.2.
- [ ] **Look at the four pages** your server shows, in German, English and Turkish:
      `/` (the start page), `/privacy` (for users; the app links to it), `/imprint`, and
      `/called` (for people Yaver has phoned). They are filled in from your settings and
      describe this software. A lawyer has not checked them.
- [ ] **The contracts about data.** Sliplane: accepted in 1.1. Anthropic, Telnyx and Twilio:
      part of their terms, nothing to do. Keep a copy of each.
- [ ] **A written risk check** (*Datenschutz-Folgenabschätzung*) and a one-page **list of what
      is processed**. The German authorities want the risk check for every AI that talks to
      people, before it starts. For a test with friends, two or three honest pages are a
      sensible minimum. I can draft both for you once the phone company is chosen.
- [ ] **For everybody (App Store): one appointment with a lawyer or data-protection adviser.**
      Ask three things: is the risk check good enough, do I need an outside data protection
      officer (very likely yes), and are the opening sentence, the notice before the goodbye
      and the `/called` page right?
- [ ] **A plan for the day something leaks:** switch the server off (Sliplane → stop), and
      report it to your state's data-protection authority within 72 hours.

**Friends first.** With TestFlight you can invite up to 10,000 people by link before the app is
in the store: [App Store guide, part 3](app-store.md#3-test-the-app-store-version-with-testflight).
For people outside your own team Apple looks at the first version for a day or so.

---

## Step 6: The App Store

Submit the app only when real calls work: Apple refuses apps that are only a demonstration.
What is different with a server for everybody is written into
[the App Store guide](app-store.md): no extra server for Apple's testers, other answers about
privacy, other texts for the store page, and other notes for the reviewer.

---

## What it costs you

| | |
|---|---|
| Server (Sliplane, Starter) | €10.71 a month |
| Phone number | about $1 a month |
| A 3-minute call within Germany, everything included | about 30–37 US cents |
| A letter | 3–6 US cents |
| **The most it can cost in a month** with the limits below, all calls to Germany | **about €50** |

These limits are built in. You change them as variables in Sliplane; the names in brackets
are the settings.

| | |
|---|---|
| Each user, per month | 10 calls and 20 letters (`USER_CALLS_PER_MONTH`, `USER_LETTERS_PER_MONTH`) |
| All users together, per month | 200 minutes and 300 letters (`TOTAL_MINUTES_PER_MONTH`, `TOTAL_LETTERS_PER_MONTH`) |
| All users together, per day | 20 calls (`MAX_CALLS_PER_DAY`) |
| Longest call | 10 minutes (`MAX_CALL_MINUTES`) |
| Countries | Germany only (`ALLOWED_COUNTRY_PREFIXES=+49,+90` adds Türkiye) |
| Hours | 8:00–21:00 where the phone rings (`CALLING_HOURS=8-21`) |
| Finished tasks are deleted after | 30 days (`KEEP_DAYS`) |

200 minutes are about 65 calls a month. When they are used up, the app says that Yaver has
reached the limit for all its users together, and when it goes on again. Calls that nobody
answers do not count for the user.

Set a limit at Claude and at the phone company as well: two locks are better than one. (Every
request is read by Claude before a call, about one US cent each time, also if no call comes
of it. Somebody who tries on purpose could add about $30 a month that way.)

**Who pays later?** Free with these limits is the simplest start. If more people come, the
usual way is a subscription or packs of calls, sold through Apple. (Comparable apps take
about €5 for 10 calls.) Then you need a business registration, and your address, phone number
and e-mail address are shown in the App Store. The app cannot sell anything yet; I can build
that when you want it.

---

## What the server takes care of

- **It says at once that it is an AI**, for whom it calls, and that the conversation is
  written down. Nobody can switch this off.
- **Before the goodbye it tells whoever was called about their right to object**, and the
  address of your server, where they can read more. The law wants this said in the first
  conversation (Art. 21(4) GDPR). It comes at the end, not in the opening, so that it does not
  drive people off; whoever hangs up earlier does not hear it.
- **It reads each request before it dials.** Threats, fraud, advertising and emergencies are
  refused. So are emergency and premium-rate numbers.
- **Whoever does not want such calls is not called again**, by any user.
- **Nobody sees the tasks of anybody else.** Every iPhone gets a key of its own.
- **No sound is kept.** Only the written conversation, until the user deletes it or the 30
  days are over. Reminders with a day stay until 30 days after that day.
- **The app asks for permission** before a user's first request, reminders and practice calls
  included, because a request can say something about somebody's health. Whoever takes the
  permission back is asked whether everything stored should be deleted, too.
- **It makes a clean copy of its data** every few hours, for Sliplane's daily backup.
- **A practice call** ("Try a practice call" in the app) shows new users what a call is like,
  without ringing anybody and without using up one of their calls.

Not part of it: **answering calls.** One number cannot tell for whom a call is meant; each
user would need a number of their own. This works only with a server of one's own.

---

## Everyday life

- **Is everything all right?** Open `/status`.
- **What is going on?** Sliplane → your service → logs. It says when a call begins and ends,
  with a short number for the user and a masked phone number: no names, no conversations.
- **Somebody misuses it:** copy the user's short number from the log (eight letters and
  digits) into `BLOCKED_USERS=`, then save and redeploy.
- **Somebody writes "never call me again":** put their number into `BLOCKED_NUMBER_PREFIXES=`,
  for example `+493012345678`. Several: with commas between them.
- **Somebody who was called wants their data deleted:** put their number into
  `FORGET_NUMBERS=`, save and redeploy: every call with that number is deleted, and the log
  says how many there were. Then take the number out again. (Users delete everything
  themselves, in the app under Settings → **Your data**.) If somebody wants to *know* what you
  have about them, you have to answer within a month: ask me, or your adviser.
- **A new version:** Sliplane → your service → **Redeploy**. Calls that are going on are cut
  off, so do it early in the morning. All data stays.
- **Get lost data back:** Sliplane keeps a copy of the volume for each of the last 7 days
  (server → volumes → backups → **Restore**). This makes a new volume: take the old one off
  the service, and attach the new one at `/data`. The file `copy-for-backup.db` in it is a
  clean copy of the data. Better ask me before you do this.
- **Stop for good:** delete the *server* in Sliplane. Pausing it does not stop the costs. Before
  that, take the app out of the App Store, and give the phone number back.

## If something does not work

| What you see | What to do |
|---|---|
| The deployment fails | Check **Dockerfile Path** `/backend/Dockerfile` and **Docker context** `/backend`. Otherwise send me the last lines of the build log. |
| *Connect App to Server* says nobody answers | Open `https://…/health` in Safari. If that page does not load either, look into the logs in Sliplane. |
| *Connect App to Server* says the server is meant for one person | `HOSTED=true` is missing in the variables. |
| The app says *"Yaver cannot place calls right now"* | Something is missing: `/status` says what. If it worked before, the credit at the phone company is probably used up: the log says so. |
| Every call ends at once | The country is not open at the phone company, or the account's level is too low. The log says which page to open. |
| `/status` warns about the disk | The volume is not attached at `/data` (1.2). |
| Calls break off after some minutes | Tell me: this would be a time limit at the hosting company that its documentation does not mention. |
