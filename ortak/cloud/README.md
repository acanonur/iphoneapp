# Hane's sharing service

Hane keeps everything on the phone. Only when somebody invites others to a
project does that project need a place that all their phones can reach. This is
that place: a small service on Cloudflare that you put online once. Nobody who
uses the app is ever asked about it.

## Put it online

You need Node.js 22.12 or newer, and a Cloudflare account. The free plan is
enough to start with. If you have no account yet, you can make one on the way.

```bash
cd ortak/cloud
npm ci
```

```bash
npm run setup
```

It asks for three things:

1. **To sign in** at Cloudflare. A page opens in your browser.
2. **A name and an e-mail address.** Everybody can see both, on the help page
   and in the privacy policy. They are saved in `ortak/cloud/.env`, which stays
   on your computer.
3. **A `workers.dev` subdomain**, the first time you use Cloudflare for this.
   Pick it with care. It becomes part of every invite link
   (`https://hane.your-choice.workers.dev/j/ABCD-EFGH`), and apps that people
   have already installed cannot follow you to another one.

Then it puts the service online, writes its address into `ortak/mobile/.env`,
and lets two pretend phones share a project to see whether that works. You can
run it again at any time.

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

Once the app is in the App Store, put its address there into `STORE_URL` in
[`wrangler.jsonc`](wrangler.jsonc) and run the setup again. From then on the
invite page tells people who do not have Hane yet where to get it.

## What it costs

Nothing at first. The free plan has an allowance for each day, for everybody
together. By our estimate (December 2026) it is enough for about a thousand
ordinary households, or for 150 that use Hane all day long. When it is used up,
sharing pauses until midnight UTC. Nothing is lost: the phones keep what has
changed, and send it once it goes on.

Move to the paid plan before it comes to that. It is $5 a month, and about $18
with ten thousand ordinary households, both before tax. Along with it, set
[spending limits](https://developers.cloudflare.com/billing/manage/spend-management/)
for Workers and for Durable Objects, to keep a mistake or somebody's bad joke
from getting expensive.

## Good to know

**Up to 20 people** can be in one project. How many projects there are makes no
difference: each has a database of its own.

**Starting and joining projects** is limited to 20 tries a minute from one
network. With that, trying out codes gets nobody anywhere.

**New projects are kept in the European Union.** `REGION` in `wrangler.jsonc`
changes that. The projects there are stay where they are.

**A domain of your own** makes for nicer invite links. Add the domain to the
same Cloudflare account, fill in the line with `routes` in `wrangler.jsonc`, run
the setup again, and build the app again. The first address keeps working, for
the apps that know it.

**To put a new version online**, run `npm ci` and `npm run setup` again. Do this
before you release an app that goes with it. What people have shared stays.

**When something does not work**, look in Cloudflare's dashboard, under Workers &
Pages → hane → Observability. It shows what went wrong in the last days, and
nothing else: who asked for what is not written down, and the privacy policy
says so.

**Somebody has lost their phone.** Another person in the project takes them out
in its settings and invites them again. If they were the only one in it, the
invite code still lets them join, on the new phone.

**Somebody wants a project deleted** and has no phone to do it with. They send
you its invite code. Join with it, look whether they are the only one in there,
take them out and leave: a project is deleted when the last person leaves.
Without the code there is no good way to find it.

**Only for people you know?** Give the service a secret, and only apps that were
built with the same one can start or join projects:

```bash
npx wrangler secret put SIGNUP_SECRET
```

Put it into `ortak/mobile/.env` as well, as `ORTAK_SIGNUP_SECRET`. This is
nothing for an app in the App Store, where everybody can take it apart and look.

**To take it down for good**, with every shared project in it:

```bash
npx wrangler delete
```

There is no way back from that. What is on people's phones stays there.

## Trying it out on your own computer

```bash
npm run dev
```

This needs no account, and nothing goes online. Put
`ORTAK_SERVER_URL=http://localhost:8787` into `ortak/mobile/.env` and the
simulator uses it.

```bash
npm test
```

```bash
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
