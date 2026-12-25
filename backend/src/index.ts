import './env.js';
import { statSync } from 'node:fs';
import { dirname } from 'node:path';
import qrcode from 'qrcode-terminal';
import { API_VERSION, buildApp, type App } from './app.js';
import { loadConfig, type Config } from './config.js';
import { advertise, lanUrls } from './discovery.js';
import { pairingLink } from './pairing.js';
import { serviceName, waitsForSetting } from './phone-state.js';
import { describeError } from './providers/retell.js';
import { openTunnel } from './tunnel.js';

/** The server's window is read by a person: say what happens, with the time. */
function announce(line: string): void {
  const now = new Date();
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  console.log(`  ${clock}  ${line}`);
}

/** A hosting service puts its own time next to every line of its log. */
function announceWithoutClock(line: string): void {
  console.log(line);
}

/** Says in plain words why the server cannot start, and stops. */
function stopWith(lines: string[]): never {
  console.error('');
  for (const line of lines) console.error(`  ${line}`);
  console.error('');
  process.exit(1);
}

function qr(text: string): Promise<string> {
  return new Promise((resolve) => qrcode.generate(text, { small: true }, resolve));
}

/** Is a Yaver server already answering on this port — in another window, say? */
async function alreadyRunning(port: number): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(700),
    });
    const body = (await response.json()) as { service?: unknown };
    return body.service === 'yaver';
  } catch {
    return false;
  }
}

const RULE = '────────────────────────────────────────────────────────';

/**
 * The phone side sets itself up. Until it is there — no number bought yet,
 * say — it is looked at again every minute, so nobody has to restart this.
 */
function setUpPhone(app: App, say: (line: string) => void, cleanups: Array<() => void>): void {
  let said = '';
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  const look = async () => {
    const state = await app.setUpPhone();
    if (stopped || !state) return;
    if (state.ready) {
      say(`Real calls are ready. They are placed from ${state.fromNumber}.`);
      return;
    }
    if (state.problem !== 'starting' && state.detail !== said) {
      say(`! No real calls yet. ${state.detail}`);
      said = state.detail;
    }
    // A new setting restarts the server; everything else may come by itself.
    if (!waitsForSetting(state.problem)) timer = setTimeout(() => void look(), 60_000);
  };
  cleanups.push(() => {
    stopped = true;
    if (timer) clearTimeout(timer);
  });
  void look();
}

/**
 * The start of a server for everybody. Nobody stands next to it: what it says
 * goes to the log page of a hosting service, and is read by its owner — when
 * they set it up, and when something is wrong.
 */
function startForEverybody(app: App, config: Config, cleanups: Array<() => void>): void {
  const hosted = config.hosted!;
  const used = app.allowance!.totals();
  const address = new URL(config.publicBaseUrl!).host;
  const hours = config.callingHours;
  console.log(
    [
      '',
      RULE,
      '  Yaver is running — one server for everybody who uses the app',
      '',
      `  Address for the app:  ${address}`,
      `  Is everything there:  https://${address}/status`,
      '',
      config.provider === 'mock'
        ? '  Calls:                simulated — no real call is made (there is no key of a phone service)'
        : `  Calls:                real phone calls (${serviceName(config.provider)}), at most ${config.maxCallMinutes} minutes each`,
      ...(config.provider === 'mock'
        ? []
        : [
            `  To:                   ${config.allowedCountryPrefixes.join(', ')}` +
              (hours ? `, between ${hours.from}:00 and ${hours.until}:00 there` : ', at any time of day'),
          ]),
      config.anthropicApiKey
        ? `  Letters and reports:  written by Claude (${config.anthropicModel})`
        : '  Letters and reports:  off (no ANTHROPIC_API_KEY)',
      `  Each user, a month:   ${hosted.callsPerUser} calls and ${hosted.lettersPerUser} letters`,
      `  Everybody, a month:   ${hosted.minutesPerMonth} minutes of calls and ${hosted.lettersPerMonth} letters` +
        (config.maxCallsPerDay > 0 ? `, at most ${config.maxCallsPerDay} calls a day` : ''),
      `  Used this month:      ${used.minutes} minutes and ${used.letters} letters`,
      `  Users so far:         ${used.users}`,
      `  Kept for:             ${hosted.keepDays} days, then tasks are deleted`,
      RULE,
      '',
    ].join('\n'),
  );
  const folder = dirname(config.dbPath);
  if (!onItsOwnDisk(config.dbPath)) {
    const where = process.env.SLIPLANE_DOMAIN
      ? `In Sliplane, open this service → Volumes → Attach a volume, mount path ${folder}.`
      : process.env.RENDER
        ? `In Render, open this service → Disks → Add disk, mount path ${folder}.`
        : null;
    if (where) {
      announceWithoutClock(
        `! ${folder} is not a lasting disk: everything is lost at the next restart. ${where}`,
      );
    }
  }
  if (!hosted.publisher) {
    announceWithoutClock(
      '! PUBLISHER_NAME, PUBLISHER_ADDRESS and PUBLISHER_EMAIL are missing. The privacy page and the imprint of this server do not say yet who is behind it.',
    );
  }
  if (!hosted.hostingCompany) {
    announceWithoutClock(
      '! HOSTING_COMPANY is missing. The privacy page has to name the company this server runs at, for example HOSTING_COMPANY=Sliplane GmbH, Berlin',
    );
  }
  setUpPhone(app, announceWithoutClock, cleanups);
}

/** Whether the data is on a disk of its own, rather than inside the container. */
function onItsOwnDisk(path: string): boolean {
  try {
    return statSync(dirname(path)).dev !== statSync('/').dev;
  } catch {
    return false;
  }
}

async function main(config: Config): Promise<void> {
  // Before anything touches the data: a second server on the same folder
  // would take the first one's calls for leftovers of a crash and end them.
  if (await alreadyRunning(config.port)) {
    stopWith([
      `Yaver is already running on this computer (port ${config.port}) — probably in another Terminal window.`,
      'Use that window, or stop it there first (Ctrl-C) and then start again.',
    ]);
  }

  const app = buildApp(config, { announce: config.hosted ? announceWithoutClock : announce });
  const { fastify } = app;

  // Things to shut down with the server. Collected here because Fastify takes
  // no new hooks once it is listening.
  const cleanups: Array<() => void> = [];
  fastify.addHook('onClose', async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      void fastify.close().finally(() => process.exit(0));
    });
  }

  try {
    await fastify.listen({ port: config.port, host: config.host });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      stopWith([
        `Port ${config.port} is already used by another program on this computer.`,
        'Start Yaver on another port, for example:   PORT=8788 npm start',
      ]);
    }
    throw error;
  }

  if (config.hosted) {
    startForEverybody(app, config, cleanups);
    return;
  }

  let publicUrl = config.publicBaseUrl;
  let tunnelNote: string | null = null;
  if (config.tunnel && !publicUrl) {
    try {
      const tunnel = await openTunnel(config.port, {
        onStopped: () => {
          app.setPublicBaseUrl(null);
          announce(
            'The public address has stopped working. Stop the server (Ctrl-C) and start it again to get a new one.',
          );
          // Calls are still answered; their notes are fetched instead of sent here.
          app.refreshCallAnswering().catch(() => {});
        },
      });
      publicUrl = tunnel.url;
      app.setPublicBaseUrl(publicUrl);
      cleanups.push(() => tunnel.stop());
    } catch (error) {
      tunnelNote = error instanceof Error ? error.message : String(error);
    }
  }

  if (config.advertise) {
    const announcement = advertise(
      config.port,
      { auth: app.accessKey ? 'key' : 'none', version: API_VERSION },
      announce,
    );
    cleanups.push(() => announcement.stop());
  }

  // Not waited for: the phone service may be slow or away, and the window
  // must show how to connect either way. What it finds is said further down.
  app.refreshCallAnswering().catch((error: unknown) => {
    announce(
      `Call answering could not be checked at the phone service (${describeError(error)}). ` +
        'Calls are still answered as before; start the server again later to bring it up to date.',
    );
  });

  // Telnyx and Twilio: the number is found, and what is missing there is made.
  if (app.phoneState()) setUpPhone(app, announce, cleanups);

  const local = lanUrls(config.port);
  const best = publicUrl ?? local[0] ?? `http://localhost:${config.port}`;
  const code = await qr(pairingLink(best, app.accessKey));

  // Plain text, not a log line: this is the part a person reads.
  const lines = [
    '',
    RULE,
    '  Yaver server is running',
    '',
    config.provider === 'mock'
      ? '  Calls:  simulated — no real phone call is made'
      : `  Calls:  REAL phone calls (${serviceName(config.provider)})`,
    config.anthropicApiKey
      ? `  Reports: written by Claude (${config.anthropicModel})`
      : '  Reports: basic (no Anthropic key set)',
    ...(config.provider === 'retell' && app.store.inboundOwner()?.answerCalls
      ? ['  Answering: on — also while this computer is off; missed notes are fetched now']
      : []),
    '',
    ...(publicUrl ? [`  From anywhere:   ${publicUrl}`] : []),
    ...local.map((url, index) => `  ${index === 0 ? 'On this Wi-Fi:  ' : '                '} ${url}`),
    ...(tunnelNote ? ['', `  No public address: ${tunnelNote}`] : []),
    ...(app.accessKey ? ['', `  Access key:      ${app.accessKey}`] : []),
    '',
    '  Connect the iPhone: open the Camera, point it at this code,',
    '  tap the link, then tap "Open Yaver".',
    '',
    code,
    '  Or in the app: Settings → Server → Find automatically.',
    '',
    '  If the Mac asks whether "node" may accept incoming connections,',
    '  click Allow. Keep this window open; press Ctrl-C to stop the server.',
    RULE,
    '',
  ];
  console.log(lines.join('\n'));
}

let config: Config;
try {
  config = loadConfig();
} catch (error) {
  // A setting the server cannot work with: say which, without a stack trace.
  stopWith([error instanceof Error ? error.message : String(error)]);
}

main(config).catch((error) => {
  console.error(error);
  process.exit(1);
});
