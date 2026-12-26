# Yaver on the App Store — step by step

This page takes you from your Mac to the App Store in five parts:

1. [Before you start](#1-before-you-start) — Xcode, the agreements, the update (20 minutes, once)
2. [Try Yaver on your iPhone](#2-try-yaver-on-your-iphone) with your paid developer account (30 minutes)
3. [Test the App Store version with TestFlight](#3-test-the-app-store-version-with-testflight) (30 minutes), and let friends try it
4. [Is everything ready?](#4-is-everything-ready) A short check of your server before Apple looks at the app (15 minutes)
5. [Fill in App Store Connect and submit](#5-fill-in-app-store-connect-and-submit) (1–2 hours, then usually 1–2 days of review, sometimes a few weeks)

At the end: [the texts for the store page](#texts-for-the-store-page) in English, German and
Turkish, ready to copy, and [what to do if Apple says no](#if-apple-says-no).

**Your server comes first.** Yaver in the App Store works with one server that you run for
everybody; your users set up nothing. How to set it up is on its own page:
[One server for everybody](server-for-everybody.md). For parts 1 to 3 of this page, step 1 of
that page is enough. Before part 5, all of its steps 1 to 5 have to be done, because Apple
does not accept an app that only acts out its calls.

(There is another way, in which every user runs a server of their own. It costs you nothing,
but hardly anybody will do it: [Yaver on the App Store without a server for
everybody](app-store-own-server.md).)

Everything on this page happens in four places: **Terminal** and **Xcode** on your Mac, the
**Yaver app** on your iPhone, and **App Store Connect** in Safari
(<https://appstoreconnect.apple.com>, sign in with the Apple Account of your developer
account).

---

## 1. Before you start

### 1.0 Download Yaver from GitHub (skip if `Desktop → iphoneapp` exists)

1. Install **Node.js** (the "LTS" download, version 22.13 or newer) from <https://nodejs.org>, and open the **App Store** app to install **Xcode** (see 1.1).
2. Open **Terminal** (Spotlight: press ⌘+Space, type *Terminal*, Enter). Paste these four lines, one after the other, pressing Enter after each. If macOS offers to install "command line developer tools", click **Install** and repeat the line afterwards:

   ```
   cd ~/Desktop
   git clone https://github.com/acanonur/iphoneapp.git
   cd iphoneapp
   git checkout claude/ai-secretary-design-uyvh5i
   ```

3. Still in Terminal, install the tool that prepares the Xcode project. Paste these two lines,
   one after the other, pressing Enter after each. (The first one installs **Homebrew**, a free
   installer for such tools. It asks for the password of your Mac, which stays invisible while
   you type, then for Enter, and takes some minutes.)

   ```
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
   export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"; brew install xcodegen
   ```

4. A folder **iphoneapp** is now on your Desktop. From here on, the files **Update Yaver.command** and **Connect App to Server.command** inside it do the rest.

### 1.1 Xcode must be version 26 or newer

Apple only accepts apps built with **Xcode 26 or later**.

1. Open Xcode. In the menu bar: **Xcode → About Xcode**. The window shows the version.
2. If it says 16 or lower, update it:
   - The **App Store** app on the Mac offers the newest Xcode (27.x) under **Updates** (if it
     is not listed there, search for **Xcode** in the App Store and click **Get**). It needs
     **macOS Tahoe 26.6** or later, so update macOS first if needed: Apple menu → **System
     Settings → General → Software Update**. The Xcode download is large (about an hour on a
     normal connection).
   - If your Mac cannot get macOS Tahoe: look at Apple menu → **About This Mac**. With
     **macOS Sequoia 15.6** or later, download **Xcode 26.3**: open
     <https://developer.apple.com/download/all/>, sign in, search `Xcode 26.3`, download it,
     double-click the downloaded file (unpacking takes a while) and drag **Xcode** into
     **Applications**. With Sequoia 15.5 or lower, first install the newest Sequoia under
     **Software Update**. A Mac that cannot get Sequoia 15.6 can no longer make App Store
     versions; tell me.
3. Start the new Xcode once and let it install its components (choose **iOS** when it asks
   which platforms). If Xcode later shows red errors when it builds Yaver, send me a
   screenshot.

### 1.2 Accept Apple's agreement

1. In Safari, open <https://appstoreconnect.apple.com> and sign in.
2. If a banner asks you to review or accept an agreement: click it, read, **Agree**. Until
   you have, App Store Connect will not let you add an app.
3. That is all: a free app needs only the agreement from step 2. Under **Business** you will
   also see **Paid Apps**. Leave it alone: it asks for a bank account and tax forms, which
   Yaver does not need.

### 1.3 Get the newest Yaver

If a Yaver server window is open on the Mac, close it first. Then, in the Finder, open
**Desktop → iphoneapp** and double-click **Update Yaver.command**. It downloads the newest
version, prepares the server and the Xcode project, and opens Xcode. It is finished when its
window says **Done**; press Enter to close the window. Do not press ▶ in Xcode yet — part 2
says when. If the window also names **Start Yaver.command**: you do not need that file here.

(If macOS refuses to open the file: Apple menu → **System Settings → Privacy & Security**,
scroll down, click **Open Anyway**, then double-click the file again.)

### 1.4 Put your paid account into Xcode

1. In Xcode: **Xcode → Settings… → Accounts**.
2. If your account is not in the list: **+** → **Apple Account** (older Xcode: **Apple ID**)
   → sign in.
3. Click your account. On the right, under the teams, you should now see your team
   **without** "(Personal Team)" — for example "Your Name". That is the paid account.
   (The "Personal Team" may still be listed; it is the free one you used before.)
   If only the Personal Team is there, Apple has not finished your membership yet: wait for
   Apple's confirmation email, then quit and reopen Xcode. No email within 24 hours of
   paying: <https://developer.apple.com/contact/>.

---

## 2. Try Yaver on your iPhone

### 2.1 Remove the old Yaver from the iPhone

The Yaver on your phone was signed by your free "Personal Team". An app from your paid team
cannot replace it, so remove it first: touch and hold the Yaver icon → **Remove App** →
**Delete App**. (The tasks from your first tests stay on your Mac. The new Yaver starts with
an empty list.)

### 2.2 Choose the paid team in Xcode

1. Connect the iPhone to the Mac with a cable. Unlock it; if it asks "Trust This
   Computer?", tap **Trust**.
2. In Xcode, in the left column, click the blue **AISecretary** icon at the very top.
3. In the middle, under **TARGETS**, click **AISecretary**, then the tab **Signing &
   Capabilities**.
4. **Team**: choose your paid team (the one **without** "Personal Team").
5. Wait a few seconds. Xcode registers the app with Apple. When the red messages are gone,
   it worked.

**If Xcode says the bundle identifier "is not available"** (or "cannot be registered"): Apple still holds the name
`com.canonur.aisecretary` for your free team. Give the app another one:

1. Open **Terminal**, paste this line and press Enter (nothing to change in it):

   ```
   echo 'PRODUCT_BUNDLE_IDENTIFIER = com.canonur.yaver' >> ~/Desktop/iphoneapp/ios/Config/Local.xcconfig
   ```

2. Double-click **Update Yaver.command** again, then repeat steps 2–5 above.
3. Only if Xcode now says that `com.canonur.yaver` is not available either: paste this line,
   press Enter, and do step 2 of this list once more (the newer line wins):

   ```
   echo 'PRODUCT_BUNDLE_IDENTIFIER = com.canonur.yaver2' >> ~/Desktop/iphoneapp/ios/Config/Local.xcconfig
   ```

Updates never undo this: `Local.xcconfig` belongs to your Mac and keeps your team and this
line.

### 2.3 Run it

1. At the top of the Xcode window, in the middle, click the device name and choose **your
   iPhone**.
2. Press **▶** (or **Product → Run**). The first build takes a few minutes. Yaver then opens
   with its introduction. Leave it for now: it comes only once, and you go through it when the
   app belongs to your server.
3. The iPhone needs the internet the first time the app starts (Apple checks the new
   signature once).
4. If the iPhone says **"Untrusted Developer"**: on the iPhone, **Settings → General →
   VPN & Device Management** → your developer account → **Trust**. Then open Yaver again.
5. Developer Mode is already on from last time. (If Xcode asks for it: on the iPhone,
   **Settings → Privacy & Security → Developer Mode → On → Restart**, and confirm after the
   restart.)

An app installed this way keeps working for up to a year, no longer only 7 days.

### 2.4 Connect it to your server

1. If you have not done it yet: set up the server
   ([One server for everybody, step 1](server-for-everybody.md#step-1-the-server)).
2. On the Mac, double-click **Connect App to Server.command**. If it says that the app already
   belongs to your server, press Enter. If not, type the server's address and press Enter.
3. In Xcode, press **▶** again.
4. Open Yaver on the iPhone and go through the four introduction pages. On page 3, **Your
   name**, type your name: Yaver says it at the start of every call, and does not place a real
   call without it. (Later: **Settings** → **You**.) Page 4 says what becomes of the user's
   data. If it asks for a **server** instead, the app does not belong to one yet: repeat steps
   2 and 3.
5. Tap **Start**.

   *Yaver opens with its home screen instead?* Then you have been through the introduction
   before. Open **Settings** and type your name under **You**. If Settings begin with **This
   month**, the app belongs to your server. If they begin with **Server**, repeat steps 2 and 3.

The names in this guide are the ones Yaver shows in English. If your iPhone is set to German
or Turkish, Yaver uses that language — the ones you need:

| English | Deutsch | Türkçe |
|---|---|---|
| Continue · Start | Weiter · Los geht’s | Devam · Başla |
| Brief Yaver | Yaver beauftragen | Yaver’e görev ver |
| Use an example brief | Beispielauftrag verwenden | Örnek bir görev kullan |
| Try a practice call · Start the practice call | Einen Übungsanruf ausprobieren · Übungsanruf starten | Bir deneme araması yap · Deneme aramasını başlat |
| Calls are simulated | Anrufe werden simuliert | Aramalar simüle ediliyor |
| Place the call · Open the report | Anruf starten · Bericht öffnen | Aramayı başlat · Raporu aç |
| Live translator · I speak · They speak | Live-Übersetzer · Ich spreche · Gegenüber spricht | Canlı çevirmen · Ben konuşuyorum · Karşı taraf |
| Follow-up or reminder · Remind me on | Wiedervorlage oder Erinnerung · Erinnern am | Takip veya hatırlatma · Hatırlatma zamanı |
| Letter or document · What should Yaver do? | Brief oder Dokument · Was soll Yaver tun? | Mektup veya belge · Yaver ne yapsın? |
| Add a photo of the document · Send to Yaver | Foto des Dokuments hinzufügen · An Yaver senden | Belgenin fotoğrafını ekle · Yaver’e gönder |
| Settings · This month · You · Your data · About | Einstellungen · Dieser Monat · Ihre Angaben · Ihre Daten · Über Yaver | Ayarlar · Bu ay · Siz · Verileriniz · Hakkında |
| Withdraw permission · Delete all my data | Erlaubnis widerrufen · Alle meine Daten löschen | İzni geri al · Tüm verilerimi sil |
| Privacy policy · Imprint | Datenschutzerklärung · Impressum | Gizlilik politikası · Künye |
| Allow · Not now | Erlauben · Nicht jetzt | İzin ver · Şimdi değil |

### 2.5 Try everything (15 minutes)

Tick off as you go. Whenever the iPhone or Yaver asks for permission on the way
(microphone, speech recognition, camera, notifications, or Yaver's **Your data and AI
services**), tap **Allow**.

- [ ] **A call that rings nobody**: **Brief Yaver** (the red button at the bottom), then
      - while your server only acts out calls: **Use an example brief**. The screen shows the box
        **Calls are simulated**. Then **Place the call**.
      - once your server makes real calls: **Try a practice call**. The screen shows the box
        **Practice call**. Then **Start the practice call**.

      The conversation appears line by line with the translation underneath (if Yaver asks to
      download languages, tap **Download languages**). When it has ended: **Open the report**.
- [ ] **The live translator**: on the home screen, **Live translator**. At the top, choose the
      languages under **You speak** and **They speak**. Tap **I speak** and talk: the
      translation must appear **while you speak**. Tap again when you are done. Then let
      someone answer in the other language with **They speak**. If it says the languages
      need a download, tap **Download languages** and wait.
      *This is the one part the build machine cannot test — please try it properly.*
- [ ] **A reminder**: on the home screen, **Follow-up or reminder**. Write what to remember,
      set **Remind me on** to two minutes from now, **Send to Yaver**. Allow notifications.
      It rings at that time, also when the iPhone is locked.
- [ ] **A letter** (once your server has its Claude key): **Letter or document** → **Add a photo
      of the document** → photograph a letter → wait until the button says **Document read · …
      characters**. If you have not written anything under **What should Yaver do?**, *Explain
      this letter to me.* now stands there. → **Send to Yaver**. The text is read on the phone
      and Yaver explains it. If it also writes an answer, you send that yourself, with **Copy** or
      **Share**. Under the result, **Report a problem with this result** opens the help page.
- [ ] **Settings** (the sliders icon at the top right of the home screen, the right one of the
      two): **This month** shows how many calls and letters you have used. Under **About**,
      **Privacy policy** and **Imprint** open your server's own pages, in your language.
- [ ] **Settings → Your data → Delete all my data** deletes everything, and Yaver begins again
      with the introduction.
- [ ] **A real call to your own phone**, once your server makes real calls: the list is in
      [One server for everybody, step 4](server-for-everybody.md#step-4-test-calls).

If something looks wrong, take a screenshot and send it to me before going on.

---

## 3. Test the App Store version with TestFlight

What you ran in part 2 is the "development" version. TestFlight installs the exact version
Apple will review, through Apple. It takes 30 minutes and finds problems before Apple does.

### 3.1 Create the app in App Store Connect

1. <https://appstoreconnect.apple.com> → **Apps** → the blue **+** → **New App**.
2. Fill in:
   - **Platforms**: iOS
   - **Name**: `Yaver` (if App Store Connect says the name is taken: `Yaver – AI Secretary`.
     If later, in 5.2, German or Turkish refuses `Yaver`, use `Yaver – KI-Sekretär` or
     `Yaver – Yapay Zekâ Sekreteri` there; both are under 30 characters.)
   - **Primary Language**: English (U.S.)
   - **Bundle ID**: choose `com.canonur.aisecretary` (or the one you chose in 2.2) from the
     list. It appears there because Xcode registered it in part 2.
   - **SKU**: `yaver-ios` (any word only you see)
   - **User Access**: Full Access
3. **Create**. The SKU can never be changed, and the bundle ID can no longer be changed once
   the first build is uploaded (3.2) — check both before you click.

### 3.2 Upload the build from Xcode

**First make sure that the app belongs to your server** (2.4): what you upload now looks for
that one address, on every iPhone, for as long as it is installed. If you want an [address of
your own](server-for-everybody.md#13-connect-the-app-to-it), set it up before you upload the
first version, also if that is only for friends: with another address, every iPhone starts as a
new user with an empty list.

1. In Xcode, at the top where you chose your iPhone, choose **Any iOS Device (arm64)**.
2. **Product → Archive**. This takes a few minutes; then the **Organizer** window opens with
   the archive selected.
3. Click **Distribute App** → choose **App Store Connect** (in older versions of Xcode it is
   called **TestFlight & App Store**) → **Distribute**. Do *not* choose **TestFlight Internal
   Only**: such a build can go neither to your friends (3.4) nor to the App Store.
   Xcode signs the app, gives it the next build number by itself, and uploads it.
4. Wait for "Upload Successful". After 10–30 minutes, Apple emails you that the build has
   been processed.

Yaver already answers Apple's export question in its settings (it uses only the encryption
built into iOS), so the build does not stop at "Missing Compliance".

### 3.3 Install it with TestFlight

1. In App Store Connect: your app → **TestFlight**.
2. On the left, next to **Internal Testing**, click **+** → name the group `Me` → turn on
   **Enable automatic distribution** → **Create**.
3. In the group: **Testers → +** → tick yourself → **Add**.
4. Under **Builds** in the group, add the build if it is not there yet. Fill in **What to
   Test** with anything (for example "First version").
5. On the iPhone: install the free **TestFlight** app from the App Store, open it, accept
   the invitation (also by email) and tap **Install** next to Yaver.

Internal testing needs no review by Apple: the build is available as soon as it has been
processed, for 90 days. Repeat 2.5 quickly with this version. If you have an iPad, install
TestFlight there too (same Apple Account), install Yaver and try a practice call and the
translator: every iPad can run Yaver in iPhone mode, and Apple's reviewers may test it there.

### 3.4 Let friends try it

**First**, go through [One server for everybody, step 5](server-for-everybody.md#step-5-before-other-people-use-it):
as soon as other people use your server, you are responsible for their data.

People who are not in your own App Store Connect team are "external testers", up to 10,000 of
them:

1. Your app → **TestFlight** → in the left column, under **Additional**, **Test
   Information**: fill in **Beta App Description** (the first paragraph of the
   [store text](#texts-for-the-store-page) will do) and **Feedback Email**. If it asks for a
   privacy policy: `https://` + your server's address + `/privacy/en`.
2. On the left, **+** next to **External Testing** → name the group `Friends` → **Create**.
3. In the group: **Add Builds** → choose the build → tick **Automatically notify testers** →
   **Submit Review**. Apple looks at the first build of each version, usually within a day or
   two. (Without the tick you have to release the build by hand after that: **Notify Testers**.)
4. After that, in the group's **Testers** tab: **Create Public Link** → **Open to Anyone** →
   **Confirm**, and set a **limit** (for example 20). Send this link to your friends. They
   install **TestFlight** and then Yaver.

Everybody with the link can place calls that you pay for, within
[your limits](server-for-everybody.md#what-it-costs-you). Give it only to people you know.

---

## 4. Is everything ready?

Apple's reviewers use Yaver exactly as your users will: they install it and it works. They need
no extra server and no key. So your server has to be finished before you submit:

- [ ] `https://` + your server's address + `/status` shows no `!`, and under **Phone calls**
      that calls are **real**.
- [ ] These pages open in Safari and show your name and address where they belong (with your
      server's address in front): `/privacy/en`, `/privacy/de`, `/privacy/tr`, `/imprint/de`,
      `/called/de`.
- [ ] Steps 4 and 5 of [One server for everybody](server-for-everybody.md) are ticked off.
- [ ] The build that you submit was uploaded **after** the app was connected to this address.
      (If you are not sure: upload a new one, as in 3.2.)
- [ ] With the TestFlight version: a practice call, a real call to your own phone, a letter.
- [ ] There is enough credit at the phone company and at Claude for the review and the first
      weeks (about 10 dollars each).
- [ ] **Autodeploy** is off at Sliplane, and you change nothing on the server during the review.

Reviewers often sit in California. When they work, it is evening or night in Germany, and
Yaver does not place real calls there after 9 pm. That is why the app has **Try a practice
call**: it works at any hour, rings nobody and does not count. The notes for the reviewer say
so, and a video of a real call (5.4) shows the rest.

---

## 5. Fill in App Store Connect and submit

Open your app in App Store Connect. The pages are in the left column. The texts to copy are
in [Texts for the store page](#texts-for-the-store-page) below. Wherever this page says
`YOUR-SERVER`, write the address of your server, for example `yaver.sliplane.app`.

### 5.1 European Union: are you a "trader"?

Apple asks every developer this — also if the app is not offered in the EU — and asks again
when you submit a new app. Without an answer, the app is not shown in the EU.

1. **Business** (top of App Store Connect) → **Agreements** → under **Compliance**:
   **Digital Services Act** → **Complete Compliance Requirements**.
2. Choose:
   - **"This is not a trader account"** if Yaver is a free hobby project and you earn nothing
     with it, not even indirectly. No address, phone number or email is published (your name is shown as the
     seller on the App Store page in any case); EU customers are told that consumer-protection
     rights do not apply to contracts with you.
   - **"This is a trader account"** if you offer it as a business. Then your **address, phone
     number and email are shown publicly** on the App Store page in all EU countries. You
     confirm the phone number and email with codes, upload a current document that proves your
     name and address, enter bank details, and confirm that what you offer follows EU law.
   Apple says this is your own decision; ask an adviser if you are unsure.

### 5.2 App Information

1. **App Information** (under "General"):
   - **Subtitle**: see the texts below.
   - **Category**: Primary **Productivity**, Secondary **Utilities**.
   - **Content Rights**: "No, it does not contain, show, or access third-party content".
   - **Age Ratings → Set Up Age Ratings** (later: **Edit**): on the first page tick
     **nothing** (Yaver has no parental controls, no age check, no web browser, no content
     shared between users, no messaging between users, no ads) → **Next**. In every following
     section choose **None** or **No**, also for **Shared Location** and **Dating and
     Relationships** → **Next**. Under **Age Categories and Override** choose **Override to
     Higher Age Rating** → **18+**: your server's privacy page says that Yaver is for adults
     only (it holds conversations in the user's name, and children cannot give the permission
     it asks for). Leave **Age Suitability URL** empty → **Save**.
   - If you see **Digital Goods and Services in Your Apps**: **Get Started** → "Can customers
     consume digital goods and services in this app?" → **No** (Yaver sells nothing) →
     **Next**. (The EU answer cannot be changed for 12 months.) If it is not there, there is
     nothing to do.
   - Then **Save** (top right).
2. At the top right, the language menu: **English (U.S.)** → add **German** (+ → add the
   language). Fill in **Name** and **Subtitle**, then **Save**. (**Turkish** only if you also
   offer Yaver in Türkiye; see 5.3. The app itself speaks Turkish in any case.)
3. **App Privacy** (left column), the address of the policy:
   - Next to **Privacy Policy**, **Edit** → paste the address for the language shown in the menu
     at the top right → **Save**. Then the same for the other language.
     - English: `https://YOUR-SERVER/privacy/en`
     - German: `https://YOUR-SERVER/privacy/de`
     - Turkish: `https://YOUR-SERVER/privacy/tr`
   - Open each address once in Safari: it must show the policy, with your name and address in
     it.
4. **App Privacy**, the questions. Your server keeps data for your users, so the answer is
   *yes*:
   1. **Get Started** → "Do you or your third-party partners collect data from this app?" →
      **Yes, we collect data from this app** → **Next**.
   2. Tick exactly these four, then **Save**:

      | Section | Tick | Because the server keeps |
      |---|---|---|
      | Contact Info | **Name** | the name Yaver says at the start of a call |
      | Contact Info | **Phone Number** | the numbers it calls |
      | User Content | **Other User Content** | tasks, letters, conversations and reports |
      | Identifiers | **User ID** | the random number it gives each iPhone |

   3. Click each of the four and answer the same three questions the same way each time:
      - what it is used for: only **App Functionality**;
      - is it linked to the user's identity: **Yes**;
      - is it used for tracking: **No**.
   4. **Publish** (top right) → **Publish**.

   (Why not *Audio Data* or *Health*? The app sends no sound to the server: the live translator
   works on the iPhone or at Apple. And for text that users write freely, Apple wants "Other
   User Content" and nothing more, even if somebody writes about their health:
   [Apple's explanation](https://developer.apple.com/app-store/app-privacy-details/).)

### 5.3 Pricing and Availability

1. Left column, under **Monetization**: **Pricing and Availability**. Under **Price
   Schedule**: **Add Pricing** → base country **Germany** → price **Free** (0.00) → **Next**
   → **Next** → **Confirm**.
2. Under **App Availability**: **Set Up Availability** → **Specific Countries or Regions** →
   tick **Germany** only → **Next** → **Confirm**. Yaver calls German numbers for now, so
   people elsewhere would be disappointed, and other countries have rules of their own for
   automatic calls. You can add countries later at any time: first allow their numbers on the
   server (`ALLOWED_COUNTRY_PREFIXES`) and at the phone company, then tick them here.
3. Further down: under **iPhone and iPad Apps on Apple Silicon Mac** → **Apple Silicon Mac
   Availability**, untick **Make this app available**; under **iPhone and iPad Apps on Apple
   Vision Pro**, untick **Make this app available on Apple Vision Pro**. Then **Save** (top
   right). Yaver is made for the iPhone; reviewers might otherwise test it on a Mac.

### 5.4 The version page: screenshots and texts

Click **1.0 Prepare for Submission** (under "iOS App").

1. **Screenshots**. The build machine makes them for you, in all three languages and both
   sizes Apple may ask for. (From April 2027 Apple also wants pictures for the iPhone Duo, the
   folding iPhone, from every app made with Xcode 27.1 or newer. If you submit after that, tell
   me first.) Download them all at once:
   <https://github.com/acanonur/iphoneapp/archive/refs/heads/ci-screenshots.zip>. In
   **Downloads** you get the folder **iphoneapp-ci-screenshots** (if it is still a `.zip`
   file, double-click it). It must contain the folder **appstore**, with pictures whose
   names end in `.jpg`, and the file `en/shared-consent.png`; if not, the build machine is not
   finished — try again in an hour, or tell me.
   - On the version page, under **Product Page Information**, click the tab **App Previews
     and Screenshots**, then the **iPhone** tab. Drag the six pictures from
     `appstore/6.9-inch/en` (`1-call` … `6-brief`) onto the box for the large display, in order
     1–6, and the six from `appstore/6.3-inch/en` onto the box for the medium display. (Apple
     calls them *iPhone with Dynamic Island (large display)* and *(medium display)*, or 6.9"
     and 6.3".) If one of the two boxes is not on the page, click **View All Sizes in Media
     Manager** and find it there. With both sizes, nothing is missing.
   - Then choose **German** in the language menu at the top right. If it is listed under
     **Not Localized**, hold the pointer over it and click the **+** that appears. Use the
     `de` folders. (**Turkish**, only if you offer Yaver in Türkiye: the `tr` folders.) A new
     language starts with the English pictures and links but with an empty description and
     keywords, so fill in every box in each language.
2. **Promotional Text**, **Description**, **Keywords**: from the texts below, for each
   language.
3. **Support URL** (each language):
   `https://github.com/acanonur/iphoneapp/blob/claude/ai-secretary-design-uyvh5i/docs/support.md`
   — open it once in Safari: it must show Yaver's help page with a section **Report a
   problem**, not GitHub's "404" page.
4. **Marketing URL**: leave empty.
5. **Copyright**: `2026 ` followed by your full name.
6. **Build**: **+** (Add Build) → choose the build from part 3 → **Done**.
7. **App Review Information**:
   - **Sign-in required**: off (Yaver has no accounts).
   - **Contact Information**: your first and last name, phone number with `+49…`, and
     `caanonurr@gmail.com`. (Only Apple sees this.)
   - **Notes**: copy the [notes for the reviewer](#notes-for-apples-reviewer) below and
     replace the placeholders that start with `YOUR-`.
   - **Attachment 1**: drag in `shared-consent.png` from the `en` folder of the unzipped
     screenshots. It shows the question Yaver asks before data goes to an AI service.
   - **Attachment 2, a video of a real call.** The notes promise it, and it saves you a round
     of questions, because a reviewer in California cannot answer a German phone:
     1. In Yaver: **Settings → Your data → Withdraw permission**, then **Keep it**, so that the
        question appears again. (If the button is not there, the question comes by itself.)
     2. Ask somebody with another phone in Germany to answer, or use a second phone. Tell them
        that the call is filmed.
     3. On the iPhone: Control Center → **Screen Recording**.
     4. In Yaver: **Brief Yaver** → write `Ask whether this is a good time to talk, then say
        goodbye` → enter the number → **Place the call** → **Allow**. Keep recording while the
        conversation appears, then **Open the report**. Stop the recording.
     5. Put the video on the Mac with **AirDrop** and drag it into **Attachment**.
8. **Version Release**: **Manually release this version** (you decide when it goes live) or
   **Automatically release** (it goes live as soon as Apple approves).
9. **Save** (top right).

### 5.5 Submit

1. Top right: **Add for Review** (if it asks, choose to create a **new submission**). The
   status now says **Ready for Review** — that is **not** sent to Apple yet. In the panel that
   opens (or under **App Review** in the left column), click **Submit for Review**. If App
   Store Connect lists something missing, it says what; fill it in and try again.
2. The status goes to "Waiting for Review", then "In Review". Apple reviews 90% of
   submissions within 48 hours; in busy weeks it can take longer. You get an email either
   way.
3. If you chose to release manually: when the status is **Pending Developer Release**, click
   **Release This Version**.
4. After release it can take up to 24 hours until Yaver can be found in the App Store.

Only want friends to have it, not everyone? Ask Apple for an **unlisted app** (found only by
a link). Decide before you submit: in 5.4 choose **Manually release this version**, and add
the line `This app is intended for unlisted distribution.` at the end of the notes. Right
after **Submit for Review**, fill in the form at
<https://developer.apple.com/contact/request/unlisted-app/>. Release the version only after
Apple has approved the request (**Pricing and Availability** then shows **Unlisted App**).

---

## If Apple says no

You get an email and a message in App Store Connect (**App Review** in the left column, or
the version page). It names the rule ("Guideline 2.1", "5.1.2" and so on) and what they saw.

- **The app did not work or did not connect** → open `/status` on your server. Correct what is
  missing, answer in App Store Connect that it runs again, and resubmit.
- **"Guideline 2.1 – Information Needed"**, or "we could not place a call" → reply, and attach
  the video again: "Yaver places real calls to numbers in Germany between 8 am and 9 pm German
  time, which is 11 pm to noon Pacific Time. At any other hour, please use Brief Yaver > Try a
  practice call: it shows the same screens and rings nobody. The attached video shows a real
  call from the request to the report."
- **5.1.2 (data shared with AI)** → reply, and attach `shared-consent.png` again: "Before the app
  sends anything to an AI service for the first time, it names the service, the data and the
  purpose, and waits until the user taps Allow (screenshot attached). To see it: choose Letter
  or document, write a sentence and tap Send to Yaver. The permission can be withdrawn under
  Settings > Your data. The privacy policy names the same services."
- **5.1.1 (ix)** (services in regulated fields should come from a company, not a person) →
  reply: "Yaver provides no medical, legal or financial service. It makes an everyday phone
  call for the user, such as asking for an appointment, and explains in plain words what a
  letter says, as an interpreter or a friend would. It gives no advice and no diagnosis, and it
  holds no health records." If they insist, tell me: then the app needs a company behind it,
  and that is a decision for you.
- **1.1.6 (anonymous or prank calls)** → reply: "No call is anonymous. Every call begins with
  the sentence that an AI is calling, and on whose behalf, by name; the app refuses a real call
  without a name. Calls come from our own number, one call per request. Each request is checked
  before the call, and threats, deception and harassment are refused. Whoever does not want
  such calls is not called again by any user."
- **Anything else** → copy the whole message and send it to me.

You can reply and resubmit as often as needed; it does not count against you.

---

## Later: updates

1. Get the new version (**Update Yaver.command**). The app stays connected to your server.
2. **The server first, then the app**: Sliplane → your service → **Redeploy**, then look at
   `/status`. A newer server works with the app that people already have.
3. Every update you send to Apple needs a higher version (1.0 → 1.1); I change it in the
   project for you. (Do not put a version into `Local.xcconfig`: it would override every
   later version for good.)
4. Upload as in 3.2 (Xcode raises the build number by itself). In App Store Connect: left
   column, **+** next to **iOS App** → the new version number → **Create**. Fill in
   **What's New** in each language and choose the new build under **Build** (this works
   once the current version is **Ready for Distribution**). If App Store Connect asks
   age-rating questions again, answer them as in 5.2. Then submit as in 5.5.

---

## Texts for the store page

Each grey box has a **copy** button at its top right. Choose the language in the menu at
the top right of App Store Connect first, then paste the boxes of that language.

**Name** (App Information), the same in all three languages: `Yaver`

The texts say "numbers in Germany", "between 8 am and 9 pm" and "after 30 days", because that
is how the server is set at first. If you change `ALLOWED_COUNTRY_PREFIXES`, `CALLING_HOURS` or
`KEEP_DAYS`, change them here too.

Good to know: in Germany the App Store offers only a German and an English page; the
Turkish page is shown in Türkiye and Cyprus. Turkish-speaking people in Germany therefore
see the German page — that is why the German keywords include a few Turkish words.

### English (U.S.)

**Subtitle** (App Information)

```
AI secretary for phone calls
```

**Promotional Text** (version page)

```
Yaver phones the doctor, a government office or the landlord for you – in German, Turkish or English – and shows you every sentence of the call in your language.
```

**Description** (version page)

```
Yaver is an AI secretary for everyone who lives in Germany and finds German phone calls hard. It makes the call for you, shows you the conversation in your language while it happens, explains letters, and translates when you talk to someone face to face. Install it, type your name, and start: there is no account and nothing to set up.

MAKES CALLS FOR YOU
Write what you need – "Call my dentist and book a check-up for next week, mornings preferred" – and give the number. Yaver calls in German, Turkish or English. It says at once that it is an AI calling on your behalf and that the conversation is written down, and then takes care of your request.
• Follow the call on your screen: every sentence as it is spoken, with its translation into your language underneath.
• Afterwards you get a short report: what was agreed, and what you still have to do.
• Try a practice call first: it shows how everything works, and nobody's phone rings.

LETTERS, MESSAGES AND FORMS
Photograph an official letter: your iPhone reads the text, and Yaver explains what the letter says and what you have to do. Yaver also writes the email you find hard to write, and helps you fill in a form.

LIVE TRANSLATOR
For conversations in person: tap "I speak" and talk. The translation appears on the other half of the screen while you are still speaking, and is read aloud when you finish. The translation is made on your iPhone.

REMINDERS
Yaver reminds you of an appointment, or of a call you want to follow up, at the time you choose.

IN YOUR LANGUAGE
The whole app is in English, German and Turkish and follows your iPhone's language.

GOOD TO KNOW
• Yaver is free. You have a limited number of calls and letters each month; Settings shows how many you have used.
• For now, Yaver calls numbers in Germany, between 8 am and 9 pm. It does not call emergency numbers or premium-rate numbers. In an emergency, call 112 yourself.
• Yaver makes a phone call of its own, from its own number. Your number is not shown, and Yaver cannot join calls that you make yourself.
• An AI can make mistakes. Check the dates, amounts and deadlines that matter.
• Yaver is for adults.

YOUR DATA
• No advertising and no tracking. Yaver keeps no sound recording, only the written conversation for you.
• Calls and texts go through a phone service and through Claude, the AI of Anthropic. Yaver names both and asks for your permission before anything is sent there for the first time. You can withdraw it at any time.
• Finished tasks are deleted automatically after 30 days. You can delete a single task, or everything, whenever you like.

Yaver only calls when you ask it to, and it always says on whose behalf it is calling.
```

**Keywords** (version page)

```
assistant,translator,translate,interpreter,german,turkish,english,letter,expat,doctor,germany
```


### German

**Subtitle** (App Information)

```
KI-Sekretär für Telefonate
```

**Promotional Text** (version page)

```
Yaver ruft für Sie bei Arzt, Amt oder Vermieter an – auf Deutsch, Türkisch oder Englisch – und zeigt Ihnen jeden Satz des Gesprächs, übersetzt in Ihre Sprache.
```

**Description** (version page)

```
Yaver ist ein KI-Sekretär für alle, die in Deutschland leben und denen Telefonate auf Deutsch schwerfallen. Yaver ruft für Sie an, zeigt Ihnen das Gespräch schon währenddessen in Ihrer Sprache, erklärt Briefe und übersetzt, wenn Sie jemandem gegenübersitzen. Installieren, Namen eingeben, loslegen: Sie brauchen kein Konto und müssen nichts einrichten.

RUFT FÜR SIE AN
Schreiben Sie, was Sie brauchen – „Meinen Zahnarzt anrufen und für nächste Woche einen Kontrolltermin vereinbaren, am liebsten vormittags“ – und geben Sie die Nummer an. Yaver ruft auf Deutsch, Türkisch oder Englisch an, sagt gleich zu Beginn, dass hier eine KI in Ihrem Auftrag anruft und dass das Gespräch mitgeschrieben wird, und kümmert sich dann um Ihr Anliegen.
• Verfolgen Sie das Telefonat auf Ihrem Bildschirm: jeden Satz, sobald er gesprochen wird, darunter die Übersetzung in Ihre Sprache.
• Danach erhalten Sie einen kurzen Bericht: was vereinbart wurde und was Sie noch tun müssen.
• Probieren Sie zuerst einen Übungsanruf aus: Er zeigt, wie alles funktioniert, und bei niemandem klingelt das Telefon.

BRIEFE, NACHRICHTEN UND FORMULARE
Fotografieren Sie einen Brief vom Amt: Ihr iPhone liest den Text, und Yaver erklärt, was darin steht und was Sie tun müssen. Yaver schreibt auch die E-Mail, die Ihnen schwerfällt, und hilft Ihnen, ein Formular auszufüllen.

LIVE-ÜBERSETZER
Für Gespräche vor Ort: Tippen Sie auf „Ich spreche“ und reden Sie. Die Übersetzung erscheint auf der anderen Hälfte des Bildschirms, während Sie noch sprechen, und wird vorgelesen, sobald Sie fertig sind. Die Übersetzung entsteht auf Ihrem iPhone.

ERINNERUNGEN
Yaver erinnert Sie an einen Termin oder an ein Telefonat, bei dem Sie nachhaken wollen – zu der Zeit, die Sie wählen.

IN IHRER SPRACHE
Die ganze App gibt es auf Deutsch, Englisch und Türkisch; sie erscheint automatisch in der Sprache, die auf Ihrem iPhone eingestellt ist.

GUT ZU WISSEN
• Yaver ist kostenlos. Jeden Monat haben Sie eine begrenzte Zahl von Anrufen und Briefen; wie viele Sie schon verbraucht haben, sehen Sie in den Einstellungen.
• Derzeit ruft Yaver Nummern in Deutschland an, zwischen 8 und 21 Uhr. Notrufnummern und teure Sondernummern ruft Yaver nicht an. Wählen Sie im Notfall selbst die 112.
• Yaver führt ein eigenes Telefonat, von einer eigenen Nummer aus. Ihre Nummer wird nicht angezeigt, und in Gespräche, die Sie selbst führen, kann Yaver sich nicht einschalten.
• Eine KI kann Fehler machen. Prüfen Sie wichtige Termine, Beträge und Fristen.
• Yaver ist für Erwachsene.

IHRE DATEN
• Keine Werbung, kein Tracking. Yaver bewahrt keine Tonaufnahme auf, nur das mitgeschriebene Gespräch für Sie.
• Anrufe und Texte laufen über einen Telefondienst und über Claude, die KI von Anthropic. Yaver nennt Ihnen beide und fragt Sie um Erlaubnis, bevor zum ersten Mal etwas dorthin geht. Sie können sie jederzeit widerrufen.
• Erledigte Aufgaben werden nach 30 Tagen automatisch gelöscht. Eine einzelne Aufgabe oder alles können Sie jederzeit selbst löschen.

Yaver ruft nur an, wenn Sie es verlangen, und sagt immer, in wessen Auftrag es anruft.
```

**Keywords** (version page)

```
Assistent,Anruf,Übersetzer,Dolmetscher,Türkisch,Brief,Termin,Arzt,tercüman,çeviri,Almanca
```


### Turkish

Only if you also offer Yaver in Türkiye (5.3). The first sentence is written for people who
live in Germany; if the server calls Turkish numbers too, tell me, and I adapt it.

**Subtitle** (App Information)

```
Yapay zekâ telefon asistanı
```

**Promotional Text** (version page)

```
Yaver doktorunuzu, resmî daireleri ya da ev sahibinizi sizin yerinize arar – Almanca, Türkçe veya İngilizce – ve görüşmenin her cümlesini dilinize çevirip gösterir.
```

**Description** (version page)

```
Yaver, Almanya’da yaşayan ve Almanca telefon görüşmelerinde zorlanan herkes için yapay zekâlı bir sekreterdir. Sizin yerinize arar, görüşmeyi daha sürerken kendi dilinizde gösterir, mektupları açıklar ve yüz yüze konuşmaları çevirir. Yükleyin, adınızı yazın ve başlayın: hesap açmanız ya da bir şey kurmanız gerekmez.

SİZİN YERİNİZE ARAR
Ne istediğinizi yazın – “Diş hekimimi ara ve gelecek hafta için bir kontrol randevusu al, tercihen öğleden önce” – ve numarayı verin. Yaver Almanca, Türkçe veya İngilizce arar; en başta sizin adınıza arayan bir yapay zekâ olduğunu ve görüşmenin yazıya döküldüğünü söyler, sonra isteğinizle ilgilenir.
• Görüşmeyi ekranınızda izleyin: her cümle söylendiği anda, altında kendi dilinize çevirisiyle görünür.
• Ardından kısa bir rapor alırsınız: neyin kararlaştırıldığı ve sizin daha neler yapmanız gerektiği.
• Önce bir deneme araması yapın: her şeyin nasıl işlediğini görürsünüz ve kimsenin telefonu çalmaz.

MEKTUPLAR, MESAJLAR VE FORMLAR
Resmî bir mektubun fotoğrafını çekin: iPhone’unuz metni okur, Yaver de mektupta ne yazdığını ve ne yapmanız gerektiğini açıklar. Yaver, yazmakta zorlandığınız e-postayı da yazar ve form doldurmanıza yardımcı olur.

CANLI ÇEVİRMEN
Yüz yüze konuşmalar için: “Ben konuşuyorum”a dokunun ve konuşun. Çeviri, siz daha konuşurken ekranın diğer yarısında belirir ve bitirdiğinizde sesli okunur. Çeviri iPhone’unuzda yapılır.

HATIRLATMALAR
Bir randevuyu ya da takip etmek istediğiniz bir görüşmeyi Yaver size seçtiğiniz zamanda hatırlatır.

KENDİ DİLİNİZDE
Uygulamanın tamamı Türkçe, Almanca ve İngilizce olarak kullanılabilir; iPhone’unuz hangi dildeyse o dilde açılır.

BİLMENİZDE YARAR VAR
• Yaver ücretsizdir. Her ay sınırlı sayıda arama ve mektup hakkınız vardır; ne kadarını kullandığınızı Ayarlar’da görürsünüz.
• Yaver şimdilik Almanya’daki numaraları, saat 8 ile 21 arasında arar. Acil durum numaralarını ve yüksek ücretli özel numaraları aramaz. Acil bir durumda 112’yi kendiniz arayın.
• Yaver kendi numarasından, ayrı bir telefon görüşmesi yapar. Numaranız görünmez; Yaver, sizin yaptığınız görüşmelere katılamaz.
• Yapay zekâ hata yapabilir. Önemli tarihleri, tutarları ve süreleri kontrol edin.
• Yaver yetişkinler içindir.

VERİLERİNİZ
• Reklam yok, izleme yok. Yaver ses kaydı saklamaz, yalnızca görüşmenin yazılı hâlini sizin için tutar.
• Aramalar ve metinler bir telefon hizmeti ve Anthropic’in yapay zekâsı Claude üzerinden işlenir. Yaver ikisinin de adını belirtir ve oraya ilk kez bir şey göndermeden önce izninizi ister. Bu izni istediğiniz zaman geri alabilirsiniz.
• Tamamlanan görevler 30 gün sonra kendiliğinden silinir. Tek bir görevi ya da her şeyi istediğiniz zaman kendiniz silebilirsiniz.

Yaver yalnızca siz istediğinizde arar ve kimin adına aradığını her zaman söyler.
```

**Keywords** (version page)

```
sekreter,arama,çeviri,çevirmen,tercüman,almanca,ingilizce,mektup,randevu,almanya,doktor
```

## Notes for Apple's reviewer

Copy this into **App Review Information → Notes**, then replace the placeholders that start
with `YOUR-`: `YOUR-SERVER` with your server's address (for example `yaver.sliplane.app`),
`YOUR-IPHONE-MODEL` and `YOUR-IOS-VERSION` with your iPhone's model and iOS version (on the
iPhone: **Settings → General → About** shows both, as *Model Name* and *iOS Version*). If you
do not use Telnyx but another phone company, change its name too, and tell me: with Retell
some sentences are different. Apple reads the notes in English.

```
Yaver is an AI secretary for people in Germany who find German phone calls hard. The user writes what a call should achieve and gives a number. Yaver then places ONE phone call over the public telephone network, from its own number, shows the conversation as text with a translation, and reports back. It also explains letters, writes messages, and translates conversations in person. The app connects to our server by itself: no account, no sign-in, nothing to set up. The app is free; nothing can be bought in it.

WHAT TO TRY (at any time of day)
1. A practice call: Brief Yaver > Try a practice call > Start the practice call. The app first asks whether our server may keep what you write: tap Allow. The call rings nobody and shows what a real call looks like: the conversation line by line with its translation (iOS may ask to download languages), then the report.
2. A letter: Letter or document (home screen) > add a photo of any letter > Send to Yaver. The question about the AI service (Claude) appears first.
3. Live translator (home screen): choose two languages, tap "I speak" and talk; the translation appears while you speak (Siri & Dictation must be on).
4. A reminder: Follow-up or reminder (home screen).
5. Settings: what has been used this month; Your data (withdraw permission, delete all my data); About (privacy policy, imprint, help).

REAL CALLS
They go only to numbers in Germany (+49), from 8 am to 9 pm German time, which is 11 pm to noon Pacific Time; at other hours the app says so. A video of a real call is attached: request, permission, conversation, report.

THIRD-PARTY AI AND CONSENT (5.1.2(i))
Telnyx (USA) connects real calls, turns speech into text and gives Yaver its voice. Claude by Anthropic (USA) decides what Yaver says, writes the reports and explains letters. Before the app sends anything that reaches one of them for the first time, it names the service, the data and the purpose, and waits until the user taps Allow (screenshot attached). Settings > Your data > Withdraw permission takes it back.

CALLS ARE NEVER ANONYMOUS (1.1.6)
Yaver calls only when the user asks, one call per request. Every call begins by saying that an AI is calling, on whose behalf (by name), and that the conversation is written down. Without a name, a real call is refused. Every request is checked before the call: threats, deception, harassment and advertising are refused, and in an emergency the app tells the user to call 112. Premium-rate numbers are blocked. Whoever says that they do not want such calls is not called again, by any user. Calls per user and per number are limited.

PRIVACY
No account, ads, tracking or third-party SDK. Collected only to provide the service (see App Privacy): the name, the numbers called, the user's tasks with the written conversations, and a random user number. Yaver keeps no sound recording. Finished tasks are deleted after 30 days; users can delete everything at once. Policy: https://YOUR-SERVER/privacy/en. AI results are shown only to the user who asked. Under every result, "Report a problem with this result" leads to our contact.

PERMISSIONS
Camera: a letter's text is read on the iPhone; only the text is sent (photos come through iOS's picker, no library access). Microphone, speech recognition: the translator, only while it shows "Listening". Notifications: reminders.

Tested on YOUR-IPHONE-MODEL with iOS YOUR-IOS-VERSION.
```
