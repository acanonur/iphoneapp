# Running Hane on your iPhone from Xcode

Hane is an **Expo / React Native** app, not a hand-written Swift project, so
there is no `.xcodeproj` in the repository to double-click. Xcode's project is
**generated** from `app.base.json` and the installed packages, and it is
deliberately not committed — regenerating it is how config changes take effect.

> **Easy to get wrong:** this repository holds more than one app. `ios/` at the
> top level is the **AI Secretary**, a different SwiftUI project. Hane lives in
> `ortak/mobile/`. Everything below happens there.

Every command block below is meant to be pasted whole. Copy the block, paste it,
press Return. There are no comments inside the blocks to strip out.

---

## Before you start

On the Mac:

- **Xcode** from the App Store. Open it once and let it install the command-line
  components, then `sudo xcode-select --install` if `git`/`clang` are missing.
- **Node 22.12 or newer** — run `node -v` to check.
- **CocoaPods** — `sudo gem install cocoapods`, or `brew install cocoapods`.

---

## Step 1 — get the code onto the Mac

Only needed once.

```bash
cd ~
git clone https://github.com/acanonur/iphoneapp.git hane-app
cd hane-app/ortak/mobile
```

A version that has not been merged yet is on a branch of its own. To switch to
one, put its name in place of `BRANCH`:

```bash
cd ~/hane-app
git fetch origin BRANCH
git checkout -B BRANCH FETCH_HEAD
cd ortak/mobile
```

Confirm you are in the right place before going on. This must print a path
ending in `ortak/mobile`, and must list `app.base.json`:

```bash
pwd
ls app.base.json
```

If `ls` says `No such file or directory`, stop — the clone or the `cd` did not
do what you think, and running `npm ci` or `expo` from here will install into
your home folder and fail confusingly.

---

## Step 2 — generate the Xcode project

From `ortak/mobile`:

```bash
npm ci
npx expo prebuild --platform ios
open ios/Hane.xcworkspace
```

`prebuild` is what writes the `ios/` folder and runs `pod install`; it takes a
few minutes the first time. Run it again whenever `app.base.json`, a plugin or
the installed packages have changed.

**Open the `.xcworkspace`, not the `.xcodeproj`.** CocoaPods builds the
dependencies into the workspace; the bare project will not link.

---

## Step 3 — start Metro, then press ▶

A debug build does not contain any JavaScript. It asks the Metro bundler for it
at launch, and **nothing in the Xcode project starts Metro**. So first, in a
**separate terminal window**:

```bash
cd ~/hane-app/ortak/mobile
npx expo start
```

Leave it running for as long as you are working in Xcode.

If you forget, the build stops with

> error: Metro is not running on port 8081, and a Debug build has no JavaScript
> of its own.

rather than building happily and dying at launch on a red screen reading
`No script URL provided` / `unsanitizedScriptURLString = (null)`, which names
nothing you could act on. The check is a build phase added by
`plugins/withMetroCheck.js`; it runs the same probe the app itself runs, and
Release builds skip it because they embed the bundle.

Then in Xcode:

1. Select the **Hane** project in the navigator.
2. Target **Hane** → *Signing & Capabilities* → set **Team** to your Apple ID.
   The simulator does not need this.
3. If Xcode complains the bundle identifier is taken, see
   [below](#bundle-identifiers).
4. Pick a simulator or your iPhone in the device menu and press ▶.

First run on a device: the phone will refuse to launch an untrusted developer.
Settings → General → VPN & Device Management → trust your certificate.

### The short way, up to Xcode 26

`npx expo run:ios` does all of step 2 and 3 in one go, and `npx expo run:ios
--device` does it for a phone that is plugged in. **With Xcode 27 it stops** with
`Can't determine id of Simulator app`, because Xcode 27 has no Simulator app any
more and this version of Expo looks for one. Use the steps above instead.

---

## App Groups and the iOS share extension

The share extension — what would put Hane in the iOS share sheet, so you could
send a WhatsApp message straight into it — needs an **App Group**
(`group.com.ortak.app`) shared between the app and the extension.

**A free Apple ID cannot create App Groups.** They need a paid Apple Developer
account ($99/yr). With a free "Personal Team", Xcode shows the group in red
under Signing & Capabilities and the build fails.

**So the extension is off by default.** `app.base.json` carries
`"disableIOS": true` on the `expo-share-intent` plugin, which means a prebuilt
project has no second target, an empty entitlements file, and signs cleanly with
a free account.

What that costs, and what it does not:

- **Android is unaffected.** It has the full share sheet either way; the
  `disableIOS` flag is iOS-only.
- **Sharing into Hane on iOS still works** through the Shortcut recipe in the
  main README. The `ortak://` scheme is still registered, so
  `ortak://save?text=…` opens the capture screen exactly as before.
- You lose only Hane's own row in the iOS share sheet.

**With a paid account**, turn it back on by removing `"disableIOS": true` from
the `expo-share-intent` entry in `app.base.json` and running
`npx expo prebuild --platform ios --clean`. Then sign the **ShareExtension**
target as well as the app, and keep its bundle identifier nested under the app's:
`com.yourname.hane` and `com.yourname.hane.ShareExtension`.

---

## Bundle identifiers

`com.canonur.ortak` is the identifier in `app.base.json`. Bundle identifiers are
global across all of Apple's developers, so if Xcode says

> Failed Registering Bundle Identifier — the app identifier "…" cannot be
> registered to your development team because it is not available

then somebody else has already claimed that string. Pick another one in
`app.base.json` under `expo.ios.bundleIdentifier` — anything unlikely to collide,
such as a reversed domain or your own name — and run

```bash
npx expo prebuild --platform ios --clean
```

**Change it in `app.base.json`, not in Xcode.** The Xcode project is generated, so
the next prebuild overwrites anything edited there.

---

## Sharing projects

Hane works for one person as it is. To invite somebody, the app has to know where
shared projects are kept, and that address goes in when the app is built. The app
itself never asks for it.

The address belongs in the file `ortak/mobile/.env`. `npm run setup` in
[`ortak/cloud`](../cloud/README.md) writes it there after putting the sharing
service online. For trying things out you can also run the service on your Mac, in
a **second terminal window**:

```bash
cd ~/hane-app/ortak/cloud
npm ci
npm run dev
```

and put its address into the file, in place of the one that may be there:

```
ORTAK_SERVER_URL=http://localhost:8787
```

That is for the simulator. On a real iPhone, `localhost` would mean the phone
itself, so use the service that is online.

After a change to `.env`, press ▶ in Xcode again. Every build takes the address
from there.

---

## Sending it to the App Store

1. **Put sharing online** first, with `npm run setup` in
   [`ortak/cloud`](../cloud/README.md). An app that was built without it cannot
   invite anybody, and people keep the version they have installed.
2. Raise `buildNumber` in `app.base.json` with every upload, and `version` with
   every release. Then run `npx expo prebuild --platform ios` again.
3. In Xcode, choose **Any iOS Device (arm64)** in the device menu, then
   **Product → Archive**. When it is done, press **Distribute App** and choose
   App Store Connect.
4. After a while the build shows up in App Store Connect. Try it with TestFlight
   on a real phone before anybody else does, together with a second person: start
   a project, invite them, and look whether both of you see the same.
5. What App Store Connect wants to know about privacy, support and the review is
   in [the guide to the sharing service](../cloud/README.md#what-app-store-connect-asks-for).

---

## When something goes wrong

**`Invalid project root`, or `The files ... do not exist`.** Two causes, both
common:

- You are not in `ortak/mobile`. Run `pwd`; if it does not end in
  `ortak/mobile`, go back to Step 1.
- You pasted a command together with a comment after it. Anything after a `#` on
  a command line is a comment to you, but the shell passes the words as
  filenames, which is what produces that error. Paste only the command.

**`destination path 'hane-app' already exists`.** You have cloned it before. Use
that folder, or give the new one another name. Everything after that failure ran
in your home folder rather than in the project, so start again from a working
`cd`.

**`Xcode project not found in project: /Users/you`.** `expo` was run outside
`ortak/mobile`. Run `pwd` and go back to Step 1.

**`no such file or directory: ortak/mobile`.** You are not in the folder you
cloned into, or on a branch without Hane. Run `git branch --show-current` there
to see which one you are on.

**"Not available yet" when you want to invite somebody.** This build does not know
where shared projects are kept. See [Sharing projects](#sharing-projects).

**A wall of `npm warn deprecated` lines, and an `npm audit` count.** Expected,
and not worth acting on: they come from the React Native build toolchain's own
dependencies, which run on your Mac at build time and ship nothing into the app.
Do not run `npm audit fix --force` — it will move packages off the versions this
Expo SDK expects and break the build.

**Pods fail to install.**

```bash
cd ios
pod install --repo-update
```

**A stale native project after changing `app.base.json` or adding a package.**

```bash
npx expo prebuild --platform ios --clean
```

That rebuilds `ios/` from scratch. It is safe: nothing in there is hand-edited,
which is why it is not committed.

**`No script URL provided`, `unsanitizedScriptURLString = (null)`, or "No
bundle URL present" at launch.** Exactly two things cause it.

1. **Metro is not running**, in a Debug build. React Native finds the bundler by
   probing `http://localhost:8081/status`; when that fails it has no URL at all,
   which is why the message says `(null)` rather than naming an address it could
   not reach. Check it yourself on the Mac:

   ```bash
   curl -s http://localhost:8081/status
   ```

   That must print `packager-status:running`. If it prints nothing, start Metro
   with `npx expo start` from `ortak/mobile`. If Metro *is* running but chose a
   different port because 8081 was busy, quit it, free 8081, and start it again
   — the app only looks at 8081 unless `RCT_METRO_PORT` says otherwise.

2. **The scheme is building Release**, which looks for an embedded
   `main.jsbundle` instead of asking Metro. Product → Scheme → Edit Scheme →
   Run → Build Configuration must say **Debug**.

**Build succeeds, screen is blank.** Almost always Metro again; check the
terminal running it for a red error.

**`The iOS Simulator deployment target … is set to 12.4, but the range of supported
deployment target versions is 15.0 to …`.** Xcode 27 no longer builds pods that
declare an old iOS target. `plugins/withPodDeploymentTarget.js` fixes this, but
only in a freshly generated project: run `npx expo prebuild -p ios` and then
`cd ios && pod install`.

**The app builds, installs, and closes the instant it is opened on iOS 27.** That
is iOS 27 refusing an app that has not adopted the scene lifecycle.
`plugins/withSceneLifecycle.js` adds it; as above, regenerate with
`npx expo prebuild -p ios` so the plugin is applied.

**`Can't determine id of Simulator app` from `npx expo run:ios`.** Xcode 27 has no
Simulator app any more, and Expo's command looks for one. Build from Xcode as in
Step 2 and 3, or without a window, from `ortak/mobile`:

```bash
xcodebuild -workspace ios/Hane.xcworkspace -scheme Hane -configuration Release \
  -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 18 Pro' \
  -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
xcrun simctl boot "iPhone 18 Pro"
xcrun simctl install "iPhone 18 Pro" build/Build/Products/Release-iphonesimulator/Hane.app
xcrun simctl launch "iPhone 18 Pro" com.canonur.ortak
```

`xcrun simctl list devices available` shows which simulators you have.

**Changes to `ortak/shared/` are not picked up.** That folder lives outside the
app, so Metro is told about it in `metro.config.js`. Restart Metro with
`npx expo start --clear` after editing it.

---

## Why there is no committed Xcode project

Expo calls this *continuous native generation*: `ios/` and `android/` are build
output, derived from `app.base.json` plus the config plugins of each package. Committing the folder would mean maintaining generated code and
resolving merge conflicts in `project.pbxproj`, so it is in `.gitignore` and
regenerated instead.
