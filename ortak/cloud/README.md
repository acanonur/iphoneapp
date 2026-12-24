# Mandalina's sharing service

Mandalina keeps everything on the phone. Only when somebody invites others to a
project does that project need a place that all their phones can reach. This is
that place: a small service on Cloudflare that you put online once. Nobody who
uses the app is ever asked about it.

## Put it online

You need [the code](../README.md#1-get-the-code), Node.js 22.16 or newer, and a
Cloudflare account. The free plan is enough to start with. If you have no account
yet, you can make one on the way.

**Did you put it online when the app was called Hane, with a domain of your own or a
secret?** Then read [this](#good-to-know) first.

```bash
cd ~/mandalina-app/ortak/cloud
npm ci
npm run setup
```

It asks for three things:

1. **To sign in** at Cloudflare. A page opens in your browser.
2. **A name and an e-mail address.** Everybody can see both, on the help page
   and in the privacy policy. They are saved in `ortak/cloud/.env`, which stays
   on your computer.
3. **A `workers.dev` subdomain**, the first time you use Cloudflare for this.
   Pick it with care. It becomes part of every invite link
   (`https://mandalina.your-choice.workers.dev/j/ABCD-EFGH`), and apps that people
   have already installed cannot follow you to another one.

Then it puts the service online, writes its address into `ortak/mobile/.env`,
and lets two pretend phones share a project to see whether that works. To run the
setup again, paste the same block. You can do that at any time.

Two things are left to do:

- **Read the privacy policy** at the address it prints. It makes promises in
  your name. The text is in [`server/src/privacy.ts`](../server/src/privacy.ts),
  and what is said about this service is at the end of
  [`src/worker.ts`](src/worker.ts). A lawyer has not looked at it.
- **Build the app again.** The address goes into the app when it is built.

## What App Store Connect asks for

| Question | Answer |
|---|---|
| Privacy Policy URL | the address, with `/privacy` at the end |
| Support URL | the address itself |
| App Privacy: what do you collect? | **Name**, **User ID**, **Other User Content**, and **Other Financial Info** for shared expenses. Each one is linked to the user, only for App Functionality, and not used for tracking. |
| Notes for App Review | the invite code of a sample project, so that they can try out joining one |

What somebody never shares is not collected, because it never leaves the phone.

Once the app is in the App Store, the invite page can tell people who do not have
Mandalina yet where to get it. This opens the file with the settings:

```bash
open -a Xcode ~/mandalina-app/ortak/cloud/wrangler.jsonc
```

Put the address of the app's page in the App Store between the quotation marks
after `"STORE_URL":`, save, and run the setup again.

## What it costs

Nothing at first. The free plan has an allowance for each day, for everybody
together: 100,000 rows written, and 100,000 requests. A new to-do, plan or expense
is six rows, a tick five, and opening the app none. By our estimate (December
2026) that is enough for about eight hundred households with twenty changes a day
each. Sharing when you are busy writes four rows for every appointment of the next
two months, and after that only what changes. When the allowance is used up,
sharing pauses until midnight UTC. Nothing is lost: the phones keep what has
changed, and send it once it goes on.

A single project cannot use it up for everybody. After 40,000 rows in one day,
the phones in that project keep what else changes there until midnight UTC, and
all the others go on. And no project holds more than 100 MB, which is about a
hundred books. All of them together may have 5 GB on the free plan.

Somebody with a script and bad intentions can still use up both, by starting one
project after another. Then sharing stands still for everybody, until midnight UTC
or until you move to the paid plan, which has no such limits. What is on the phones
is safe either way.

Better move to the paid plan before it comes to that. It is $5 a month, and less
than $20 with ten thousand such households, both before tax. Along with it, set
[spending limits](https://developers.cloudflare.com/billing/manage/spend-management/)
for Workers and for Durable Objects, to keep a mistake or somebody's bad joke
from getting expensive. When one is reached, sharing stops until you raise it or
the next billing period begins.

## Good to know

**Up to 20 people** can be in one project. How many projects there are makes no
difference: each has a database of its own.

**Starting and joining projects** is limited to 20 tries a minute from one
network. With that, trying out codes gets nobody anywhere.

**New projects are kept in the European Union.** `REGION` in `wrangler.jsonc`
changes that. The projects there are stay where they are.

**A domain of your own** makes for nicer invite links. Add the domain to the
same Cloudflare account. In `wrangler.jsonc`, put it into the line with `routes`,
and take away the `//` in front of that line. Then run the setup again, and build
the app again. The first address keeps working, for the apps that know it.

**Did you put it online when the app was called Hane?** Then it is at an address that
begins with `hane.`, and the setup puts a second one next to it. Projects that are shared
already stay with the first and go on working there, so leave it online. The link in an
invite from before works too, but typing its code does not, in an app that was built with
the new address. If you gave the first one a domain of your own or a secret, change
`"name"` in `wrangler.jsonc` to `"hane"` before you run the setup. Then there is no second
one, and everything stays as it is.

Once nobody needs the first one any more, this takes it down for good, with every
project that is still in it:

```bash
cd ~/mandalina-app/ortak/cloud
npx wrangler delete hane
```

**To put a new version online**, [get it](../README.md#1-get-the-code), and run the
setup again. Do this before you release an app that goes with it. What people have
shared stays.

**When something does not work**, look in Cloudflare's dashboard, under Workers &
Pages → mandalina → Observability. It shows what went wrong in the last days, and
nothing else: who asked for what is not written down, and the privacy policy
says so.

**Somebody has lost their phone.** Another person in the project takes them out
in its settings and invites them again. Under the same name as before, they can
have their old place in a ledger back, with what they paid and what they owe. If
they were the only one in the project, the invite code still lets them join, on the
new phone.

**Somebody wants a project deleted** and has no phone to do it with. They send
you its invite code. Join with it, look whether they are the only one in there,
take them out and leave: a project is deleted when the last person leaves.
Without the code there is no good way to find it.

**Only for people you know?** Give the service a secret, and only apps that were
built with the same one can start or join projects:

```bash
cd ~/mandalina-app/ortak/cloud
npx wrangler secret put SIGNUP_SECRET
```

Put it into `ortak/mobile/.env` as well, as `ORTAK_SIGNUP_SECRET`, and build the
app again. This is nothing for an app in the App Store, where everybody can take it
apart and look.

**To take it down for good**, with every shared project in it:

```bash
cd ~/mandalina-app/ortak/cloud
npx wrangler delete
```

There is no way back from that. What is on people's phones stays there.

## Trying it out on your own computer

```bash
cd ~/mandalina-app/ortak/cloud
npm ci
npm run dev
```

This needs no account, and nothing goes online. It runs until you press Ctrl-C.
[The Xcode guide](../docs/running-in-xcode.md#sharing-projects) says how the app in
the simulator finds it.

These are the tests:

```bash
cd ~/mandalina-app/ortak/cloud
npm ci
npm test
npm run typecheck
```

## How it is built

| | |
|---|---|
| [`src/worker.ts`](src/worker.ts) | The front door: the web pages, and finding the project that a request is for |
| [`src/project.ts`](src/project.ts) | One shared project: a Durable Object with a database to itself, asleep when nobody needs it |
| [`src/connections.ts`](src/connections.ts) | The live connections to a project, which outlast its sleep |
| [`src/invite.ts`](src/invite.ts) | One invite code, and the project it leads to |
| [`setup.mjs`](setup.mjs) | `npm run setup` |

What a project does, such as who may see what and whose change wins, is not in
here. That is [`server/src/projectApi.ts`](../server/src/projectApi.ts), the same
code that runs on [a server of your own](../server/), and both have to pass
[the same tests](../server/test/projectContract.ts).
