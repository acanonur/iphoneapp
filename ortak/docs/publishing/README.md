# Publishing Mandalina

- [App Store sheet](app-store.md)
- [Google Play sheet](google-play.md)

The pictures, the Android file (`.aab`) and its upload key are not in this repository.

## Before both stores

1. Put sharing online, so the app knows its address: `npm run setup` in `ortak/cloud`. It asks for a name and an email address; both appear on the public support and privacy pages.
2. Open your address and `/privacy` in a browser. Both must load.
3. On your phone, start a project called "Sample", add a few made-up things, and make an invite. That code goes into the review notes.

## Google Play

1. Make a developer account at [play.google.com/console](https://play.google.com/console) (US$25, once). Google checks your identity.
2. **Create app**, then fill in [the sheet](google-play.md) with the pictures.
3. **Testing → Closed testing:** upload the `.aab` and add testers.
4. A personal account made after 13 November 2023 needs **at least 12 testers for 14 days in a row** before you can apply to publish ([Google](https://support.google.com/googleplay/android-developer/answer/14151465)). Start early.
5. **Apply for production**, then make a production release.

For every later upload, raise `versionCode` in `mobile/app.base.json` and sign with the same key.

## App Store

1. Join the [Apple Developer Program](https://developer.apple.com/programs/) (US$99 a year).
2. Archive and upload from Xcode, as in [the Xcode guide](../running-in-xcode.md#sending-it-to-the-app-store).
3. In App Store Connect fill in [the sheet](app-store.md), add the iPhone and iPad pictures, choose the build, and submit.

## Pictures

| Folder | Where it goes | Size |
|---|---|---|
| `iphone-6.3` | App Store, iPhone 6.3-inch | 1206 × 2622 |
| `iphone-6.9` | App Store, iPhone 6.9-inch | 1320 × 2868 |
| `ipad-13` | App Store, iPad 13-inch | 2064 × 2752 |
| `android-phone` | Google Play, phone | 1080 × 1920 |
| `android-tablet` | Google Play, 7-inch and 10-inch tablet | 1440 × 2560 |
| `google-icon-512.png` | Google Play, app icon | 512 × 512 |
| `google-feature-graphic.png` | Google Play, feature graphic | 1024 × 500 |

The pictures show the app's screens drawn in a web browser, with made-up people. They have no status bar. Compare them with your simulator; if something differs, take your own there, because the stores want pictures of the app as it is.
