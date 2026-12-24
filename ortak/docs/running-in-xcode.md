# Running Mandalina on your iPhone from Xcode

Mandalina is an **Expo / React Native** app, not a hand-written Swift project, so
there is no `.xcodeproj` in the repository to double-click. Xcode's project is
**generated** from `app.base.json` and the installed packages, and it is
deliberately not committed — regenerating it is how config changes take effect.

> **Easy to get wrong:** this repository holds more than one app. `ios/` at the
> top level is the **AI Secretary**, a different SwiftUI project. Mandalina lives in
> `ortak/`, and the app itself in `ortak/mobile/`. Everything below happens there.

Every command block below is meant to be pasted whole. Copy the block, paste it,
press Return. There are no comments inside the blocks to strip out, and each one
finds its folder by itself, wherever you are.

---

## Before you start

On the Mac:

- **Xcode** from the App Store. Open it once and let it install the command-line
  components, then `sudo xcode-select --install` if `git`/`clang` are missing.
- **Node.js 22.16 or newer** — run `node -v` to check. It comes from
  [nodejs.org](https://nodejs.org).
- **CocoaPods** — `brew install cocoapods`. If there is no `brew` yet, install
  [Homebrew](https://brew.sh) first, and do the "Next steps" it prints at the end.
  `sudo gem install cocoapods` fails with the Ruby that comes with macOS.

---

## Step 1 — get the code onto the Mac

The block for this is in [step 1 of the README](../README.md#1-get-the-code). It
makes the folder `mandalina-app` in your home folder, or brings the one you have up to
date. Skip it if you have just done it there.

---

## Step 2 — generate the Xcode project

```bash
cd ~/mandalina-app/ortak/mobile
npm ci
[ -d ios/Mandalina.xcodeproj ] || rm -rf ios
npx expo prebuild --platform ios
pod install --project-directory=ios
open ios/Mandalina.xcworkspace
```

`prebuild` writes the `ios/` folder, and `pod install` fetches the libraries it
needs. That takes a few minutes the first time. Do this step again whenever you
have a newer version of the code, or have changed `app.base.json` or a plugin.

The third line is for whoever built the app when it was called Hane, and does nothing
for anybody else. A project in Xcode keeps the name it was made with, so the old
`ios/` goes and a new one is made. Quit Xcode before that, and choose your Team once
more in step 3.

**Open the `.xcworkspace`, not the `.xcodeproj`.** CocoaPods builds the
dependencies into the workspace; the bare project will not link.

---

## Step 3 — press ▶

In Xcode:

1. Select the **Mandalina** project in the navigator.
2. Target **Mandalina** → *Signing & Capabilities* → set **Team** to your Apple ID.
   The simulator does not need this. It stays when you do step 2 again.
3. If Xcode complains the bundle identifier is taken, see
   [below](#bundle-identifiers).
4. Pick a simulator or your iPhone in the device menu and press ▶.

That makes a Release build, the same as for the App Store. It carries everything it
needs, so nothing else has to run on the Mac.

First run on a device: connect the iPhone to the Mac with a cable, and tap **Trust**
on the phone when it asks. If the phone is not in the device menu then, choose
**Manage Devices** there, select the phone, and press **Pair**. After that, turn on
**Developer Mode** on the phone, under Settings → Privacy & Security. It is not there
before. The phone will also refuse to launch an untrusted developer. Settings →
General → VPN & Device Management → trust your certificate.

With a free Apple ID, the app opens on the phone for seven days. After that, press ▶
again. What is in the app stays, as long as you do not delete the app from the phone.

### To work on the code

A Debug build shows what you change as soon as you save it. It does not contain any
JavaScript: it asks the Metro bundler for it at launch, and **nothing in the Xcode
project starts Metro**. So choose *Product → Scheme → Edit Scheme… → Run*, set
**Build Configuration** to **Debug**, and before you press ▶, in a **separate
terminal window**:

```bash
cd ~/mandalina-app/ortak/mobile
npx expo start
```

Leave it running for as long as you are working in Xcode, and start the app with ▶
there. Do not press the `i` that this window offers: with Xcode 27 it stops with
`Can't determine id of Simulator app`. Step 2 sets the scheme back to Release, with
`plugins/withReleaseRun.js`.

If Metro is not running, the build stops with

> error: Metro is not running on port 8081, and a Debug build has no JavaScript
> of its own.

rather than building happily and dying at launch on a red screen reading
`No script URL provided` / `unsanitizedScriptURLString = (null)`, which names
nothing you could act on. The check is a build phase added by
`plugins/withMetroCheck.js`; it runs the same probe the app itself runs. Release
builds skip it because they embed the bundle, and `npx expo run:ios` skips it
because it starts Metro itself, after the build.

### The short way, up to Xcode 26

`npx expo run:ios --configuration Release` does all of step 2 and 3 in one go. With
`--device` at the end it does it for a phone that is plugged in. **With Xcode 27 it
stops** with `Can't determine id of Simulator app`, because Xcode 27 has no Simulator
app any more and this version of Expo looks for one. Use the steps above instead.

---

## App Groups and the iOS share extension

The share extension — what would put Mandalina in the iOS share sheet, so you could
send a WhatsApp message straight into it — needs an **App Group**
(`group.com.canonur.ortak`, which is `group.` and the app's bundle identifier)
shared between the app and the extension.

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
- **Sharing into Mandalina on iOS still works** through [the Shortcut
  recipe](../README.md#ios-shortcut-recipes) in the README. The `ortak://` scheme
  is still registered, so `ortak://save?text=…` opens the capture screen exactly
  as before.
- You lose only Mandalina's own row in the iOS share sheet.

**With a paid account**, you can turn it on: change `"disableIOS": true` to
`"disableIOS": false` in `app.base.json` and do step 2 again. Xcode then has a
second target, **ShareExtension**. It needs a Team as well, and takes the one you
have chosen for the app. Leave its bundle identifier as it is: the app's, with
`.share-extension` at the end.

---

## Bundle identifiers

`com.canonur.ortak` is the identifier in `app.base.json`. Bundle identifiers are
global across all of Apple's developers, so if Xcode says

> Failed Registering Bundle Identifier — the app identifier "…" cannot be
> registered to your development team because it is not available

then somebody else has already claimed that string. Pick another one in
`app.base.json` under `expo.ios.bundleIdentifier` — anything unlikely to collide,
such as a reversed domain or your own name — and do step 2 again.

**Change it in `app.base.json`, not in Xcode.** The Xcode project is generated, so
the next prebuild puts back what `app.base.json` says.

---

## Sharing projects

Mandalina works for one person as it is. To invite somebody, the app has to know where
shared projects are kept, and that address goes in when the app is built. The app
itself never asks for it.

This puts [the sharing service](../cloud/README.md) online, and its address into
the file `ortak/mobile/.env`. It is the same as step 2 of the README, so skip it if
you have just done that:

```bash
cd ~/mandalina-app/ortak/cloud
npm ci
npm run setup
```

Then press ▶ in Xcode again. Every build takes the address from that file.

**Just trying things out?** Then the service can run on your Mac. Start it in a
**separate terminal window**, and leave it running:

```bash
cd ~/mandalina-app/ortak/cloud
npm ci
npm run dev
```

In another one, put its address into the file. Then press ▶ in Xcode again:

```bash
echo ORTAK_SERVER_URL=http://localhost:8787 >> ~/mandalina-app/ortak/mobile/.env
```

That is for the simulator. On a real iPhone, `localhost` would mean the phone
itself. To get back to the service that is online, do the first block of this
section again.

---

## Sending it to the App Store

A free Apple ID is not enough for this. You need a membership in the
[Apple Developer Program](https://developer.apple.com/programs/), which costs $99 a
year.

**Decide about the iPad first.** Mandalina is set up for the iPhone and the iPad, so the
App Store wants pictures of it on both, and Apple expects later versions to go on
supporting both. For the iPhone only, change `"supportsTablet": true` to
`"supportsTablet": false` when you are at point 2, before the first version is out.
Mandalina still opens on an iPad then, at the size of an iPhone.

1. **Put sharing online** first, with the first block in
   [Sharing projects](#sharing-projects). Do that every time, even if nothing has
   changed: it makes sure that the app gets the right address. An app that was
   built without it cannot invite anybody, and people keep the version they have
   installed.
2. Raise `buildNumber` in `app.base.json` with every upload, and `version` with
   every release. This opens the file:

   ```bash
   open -a Xcode ~/mandalina-app/ortak/mobile/app.base.json
   ```

   Save it, and do [step 2](#step-2--generate-the-xcode-project) again.
3. In Xcode, set **Team** to the one that has the membership, in the same place as
   in step 3. It is not the one with "Personal Team" in its name. Then choose
   **Any iOS Device (arm64)** in the device menu, and **Product → Archive**. When it
   is done, press **Distribute App** and choose App Store Connect. The first time,
   Xcode also asks for the name that the app gets in the App Store. If somebody else
   has "Mandalina" there already, take a longer one, of up to 30 characters, such as
   "Mandalina: Shared Planner". Under the icon it still says Mandalina.
4. After a while the build shows up in App Store Connect. Try it with TestFlight
   on a real phone before anybody else does, together with a second person: start
   a project, invite them, and look whether both of you see the same. You add them
   as a tester in App Store Connect, under TestFlight. People in your team there can
   start at once. For anybody else, Apple looks at the build first.
5. **Take pictures** of the app in use, with made-up plans and names in it. Apple
   asks for an iPhone with a 6.3-inch screen, such as the iPhone 18 Pro, and for a
   13-inch iPad if Mandalina is to run on it. From April 2027 it also wants both screens
   of the iPhone Duo, if you build with the iOS 27.1 SDK or later. The simulators
   will do. This takes a picture of the one that is running, without the
   transparency that Apple refuses, and puts it on your desktop:

   ```bash
   xcrun simctl io booted screenshot --type=jpeg ~/Desktop/mandalina-$(date +%H%M%S).jpeg
   ```

6. What App Store Connect wants to know about privacy, support and the review is
   in [the guide to the sharing service](../cloud/README.md#what-app-store-connect-asks-for).

---

## When something goes wrong

**`Invalid project root`, `Xcode project not found in project: /Users/you`, or
`The files ... do not exist`.** Two causes, both common:

- You are not in `ortak/mobile`. Paste the whole block, with the `cd` in its first
  line.
- You pasted a command together with a comment after it. Anything after a `#` on
  a command line is a comment to you, but the shell passes the words as
  filenames, which is what produces that error. Paste only the command.

**`no such file or directory: /Users/you/mandalina-app/ortak/…`.** The code is not
there yet, or it is an older version of it. See
[step 1 of the README](../README.md#1-get-the-code).

**"Not available yet" when you want to invite somebody.** This build does not know
where shared projects are kept. See [Sharing projects](#sharing-projects). If you
have done that already, choose *Product → Clean Build Folder* in Xcode and press ▶
again.

**A wall of `npm warn deprecated` lines, and an `npm audit` count.** Expected,
and not worth acting on: they come from the React Native build toolchain's own
dependencies, which run on your Mac at build time and ship nothing into the app.
Do not run `npm audit fix --force` — it will move packages off the versions this
Expo SDK expects and break the build.

**Pods fail to install.**

```bash
cd ~/mandalina-app/ortak/mobile
pod install --project-directory=ios --repo-update
```

**A change in `app.base.json` does not show up, Xcode complains about files that are
missing, or there is no `ios/Mandalina.xcworkspace`.** Do step 2 again. If that does
not help, close Xcode and build `ios/` from scratch:

```bash
cd ~/mandalina-app/ortak/mobile
npx expo prebuild --platform ios --clean
open ios/Mandalina.xcworkspace
```

If it asks whether to go on, press Return. Afterwards choose your **Team** again, as in
step 3, because it was only in the old `ios/`. Without it, signing fails.

**`Metro is not running on port 8081` in Xcode, or `No script URL provided`,
`unsanitizedScriptURLString = (null)` or "No bundle URL present" at launch.** Xcode
is making a Debug build, and that needs Metro. There are two ways out.

1. **To look at the app**, build Release: *Product → Scheme → Edit Scheme… → Run →
   Build Configuration → Release*, or do step 2 again, which sets it. A Release build
   has its JavaScript in it and never asks for Metro.

2. **To work on the code**, start Metro first, as in
   [To work on the code](#to-work-on-the-code). In the simulator, React Native finds
   it by probing `http://localhost:8081/status`. A real iPhone asks at the address of
   the Mac instead, so it has to be in the same Wi-Fi, and allowed to look for devices
   there. When that fails the app has no URL at all, which is why the message says
   `(null)` rather than naming an address it could not reach. Check it yourself on the
   Mac:

   ```bash
   curl -s http://localhost:8081/status
   ```

   That must print `packager-status:running`. If Metro *is* running but chose a
   different port because 8081 was busy, quit it, free 8081, and start it again —
   the app only looks at 8081 unless `RCT_METRO_PORT` says otherwise.

**A Debug build succeeds, and the screen is blank.** Almost always Metro again;
check the terminal running it for a red error.

**`The iOS Simulator deployment target … is set to 12.4, but the range of supported
deployment target versions is 15.0 to …`.** Xcode 27 no longer builds pods that
declare an old iOS target. `plugins/withPodDeploymentTarget.js` fixes this once you
have done step 2 again.

**The app builds, installs, and closes the instant it is opened on iOS 27.** That
is iOS 27 refusing an app that has not adopted the scene lifecycle.
`plugins/withSceneLifecycle.js` adds it, again once you have done step 2.

**The app was called Hane on this phone, and now the screen stays black.** Close it in
the app switcher and open it again: iOS then forgets the window it had for the old one.
Do not delete the app, because what is only on this phone would go with it.

**`Can't determine id of Simulator app` from `npx expo run:ios`, or after pressing
`i` in the window of `npx expo start`.** Xcode 27 has no Simulator app any more, and
Expo's commands look for one. Build from Xcode as in steps 2 and 3, or without a
window:

```bash
cd ~/mandalina-app/ortak/mobile
xcodebuild -workspace ios/Mandalina.xcworkspace -scheme Mandalina -configuration Release \
  -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 18 Pro' \
  -derivedDataPath build CODE_SIGNING_ALLOWED=NO build
xcrun simctl boot "iPhone 18 Pro"
xcrun simctl install "iPhone 18 Pro" build/Build/Products/Release-iphonesimulator/Mandalina.app
xcrun simctl launch "iPhone 18 Pro" com.canonur.ortak
```

`xcrun simctl list devices available` shows which simulators you have.

**Changes to `ortak/shared/` are not picked up.** That folder lives outside the
app, so Metro is told about it in `metro.config.js`. Stop Metro with Ctrl-C after
editing it, and start it again with `npx expo start --clear`.

---

## Why there is no committed Xcode project

Expo calls this *continuous native generation*: `ios/` and `android/` are build
output, derived from `app.base.json` plus the config plugins of each package.
Committing the folder would mean maintaining generated code and resolving merge
conflicts in `project.pbxproj`, so it is in `.gitignore` and regenerated instead.
