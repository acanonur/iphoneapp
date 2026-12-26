# Can Yaver speak in my own phone calls, in WhatsApp or in FaceTime?

The question comes up again and again, because it would be the simplest thing: no server,
no phone company, the AI just talks inside the call on the iPhone. Here is what is possible,
as of 25 December 2026 (iOS 27.3), with the sources.

**In short: no.** Apple lets no app hear a phone call, a FaceTime call or a WhatsApp call,
and WhatsApp allows no AI in private calls. That is why Yaver makes calls of its own, from a
number of its own. This needs a server and a phone company, but only *one* for everybody
who uses the app: see [One server for everybody](server-for-everybody.md). Whoever installs
the app then sets up nothing.

## The iPhone's own calls

| | Possible? |
|---|---|
| An app listens to the call | **No.** While another app holds a call, iOS gives no other app the microphone: *"your app isn't permitted to capture the microphone of the active call"* ([Apple](https://developer.apple.com/documentation/avfaudio/avaudiosession/setactive(_:options:))). Apple's support says there is no function for the sound of a mobile call ([Apple forum](https://developer.apple.com/forums/thread/823193)). A server does not change this. |
| An app speaks into the call | **Only one way.** Since iOS 18.2 there is an aid for people who cannot speak: one app may be heard in calls ([Apple](https://developer.apple.com/documentation/avfaudio/adding-synthesized-speech-to-calls)). It does not hear the answer, so it cannot hold a conversation. |
| An app makes calls of its own and has their sound | **Yes** — but to reach an ordinary phone number, such a call has to go through a phone company on the internet. That is what Yaver's server does. |
| Showing your own number to the person called | **No.** They see Yaver's number. A phone company may only show a number you have the right to use, in Germany by law ([§ 120 TKG](https://dejure.org/gesetze/TKG/120.html)); for strangers' numbers, an app cannot promise that. |

### What works instead, during your own call

- **Apple's translation (free).** An iPhone 15 Pro or newer with iOS 26 or later translates
  phone calls itself: *Live Translation* in the Phone app. German and English: yes.
  **Turkish: no** ([languages](https://support.apple.com/en-us/121115),
  [how it works](https://support.apple.com/en-us/123720)).
- **A second iPhone or iPad beside the phone (free).** Switch the call to the loudspeaker and
  open Yaver's **translator** on the other device. Tap the side that is speaking: the other
  person's words appear translated, and your own are read aloud in their language, so that the
  phone picks them up. This includes Turkish, and it also works with **WhatsApp and FaceTime
  calls**, because the two devices share nothing but the air between them. Tell the other
  person at the start that a translation app is listening. (I could not try this out; how well
  it understands depends on the loudspeaker and the room.)
- **Deutsche Telekom's "Magenta AI Assistant".** Customers of a MagentaMobil contract can
  have a call translated inside the mobile network since 15 December 2026, with 17 languages
  including **Turkish**. Say "Hey Magenta" or press \*9 during the call; no app is needed. It
  is free until the end of June 2027 and costs from €1.95 a day after that. It interprets; it
  does not make the call for you
  ([Telekom](https://www.telekom.com/en/newsroom/latest-updates/media-information/2026/12/goodbye-language-barriers-more-than-words-magenta-ai-assistant-revolutionizes-phone-calls)).
- **Adding a third person to the call.** The iPhone can merge two phone calls
  ([Apple](https://support.apple.com/en-us/111787)), if the mobile company allows
  conference calls. An AI that has a phone number can be added that way and hears both
  sides. *Yaver cannot do this yet*; it would be the best next step if you want Yaver inside
  your own calls. It does not work with WhatsApp or FaceTime.

## WhatsApp

- **Private calls: no.** There is no official way for an app or an AI to place, answer or hear
  them. The way that was being tested for chats has been closed again
  ([WhatsApp](https://faq.whatsapp.com/1050934623978152)).
- **Unofficial tools: hands off.** Automating a private account is against WhatsApp's rules,
  and the *user's* account can be banned for good
  ([WhatsApp](https://faq.whatsapp.com/378279804439436)).
- **WhatsApp for businesses: not for this.** A registered business with a number of its own
  may let an AI speak in WhatsApp calls. But the person called has to allow calls first, and
  the call must never touch the ordinary telephone network
  ([Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/calling/integration-patterns)).
  Doctors, offices and landlords cannot be reached that way.
- **What works:** sending the *report* of a call to somebody by WhatsApp. Open the report, tap
  the share symbol at the top right (a square with an arrow) and choose **WhatsApp**.

## FaceTime

- **No.** Apple offers no FaceTime for servers or AIs. An app can start a FaceTime call for
  you, but gets no sound from it.
- The one exception (iOS 27.2) is for sign-language interpreters and captions for deaf or
  hard-of-hearing people. Apple allows it for accessibility services only.
- Doctors, offices and shops are reached by telephone anyway.

## What follows for Yaver

Ordinary phone calls, made by Yaver from its own number, are the way that works — for every
user, every iPhone, and everybody who can be phoned. The conversation is shown live in the
app, with its translation. For a WhatsApp or FaceTime call there is the translator on a
second device; more than that is not possible today.
