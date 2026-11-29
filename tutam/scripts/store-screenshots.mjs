#!/usr/bin/env node
/**
 * App Store screenshots of Tutam, taken from the iOS Simulator without tapping.
 *
 * For a 6.3-inch iPhone and the 13-inch iPad, and for each language, it:
 *   1. closes the app and writes a ready-made saved state into its storage -
 *      language, favourites, a ticked pantry, a shopping list - so that the
 *      "What can I make?" and Shopping screens have something to show;
 *   2. launches the app and tells it, one screen at a time, which screen to show;
 *   3. saves a screenshot at the simulator's exact pixel size.
 *
 * Step 2 goes through a small development-only hook in the app (src/dev): the app
 * asks a server run by this script which screen to show. Links such as
 * tutam://make cannot do it, because iOS asks "Open in Tutam?" every time one is
 * followed from outside the app. The hook is left out of release builds. Where it
 * is missing (an old copy of the code, or a release build) use --manual: you open
 * each screen yourself and press Enter, and the script still sets up the data and
 * takes the screenshot at the exact size.
 *
 * Needs a Mac with Xcode, and a debug build of Tutam made by running it from Xcode
 * once, on any simulator. If a simulator it needs does not have Tutam yet, the
 * script installs it there from that build. A debug build loads its JavaScript
 * from the dev server, so `npx expo start` must be running in another Terminal
 * window.
 *
 *   node scripts/store-screenshots.mjs                  English, Turkish, German
 *   node scripts/store-screenshots.mjs --langs en       English only (quicker)
 *   node scripts/store-screenshots.mjs --only iphone    one device
 *   node scripts/store-screenshots.mjs --help
 *
 * Shots land in ~/Desktop/tutam-screenshots/<lang>/<iphone|ipad>/, with an
 * index.html there to look through them all at once. The iphone folders go in App
 * Store Connect's "iPhone with Dynamic Island (medium display)" slot, the one it
 * requires (1206 x 2622 or 1179 x 2556), and the ipad folders in "iPad 13-inch
 * display" (2064 x 2752). Alpha channels, which it rejects, are removed. This
 * replaces Tutam's saved data on those simulators (it is test data) and clears it
 * again at the end.
 */

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { argv, exit, stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { pngInfo, removeAlpha } from './png.mjs';

const BUNDLE_ID = 'com.canonur.tutam';
const STORAGE_KEY = 'tutam:state:v1';
const DRIVER_KEY = 'tutam:screenshots'; // where the app finds this script's server (src/dev/ScreenshotDriver.tsx)
const METRO_STATUS = 'http://localhost:8081/status';

const LANGS = ['en', 'tr', 'de'];

/**
 * Which simulators to use, and the pixel sizes App Store Connect accepts for the slot
 * they fill. The required iPhone slot is the "medium display" one: a 6.1 or 6.3-inch
 * iPhone with Dynamic Island, such as the iPhone 18 Pro. The Pro Max sizes belong to
 * the optional "large display" slot, and a picture of that size is refused here.
 */
const DEVICES = {
  iphone: {
    label: 'iPhone',
    slot: 'iPhone with Dynamic Island (medium display)',
    pattern: /^iPhone \d+( Pro)?$/,
    accepted: [[1206, 2622], [1179, 2556]],
    elsewhere: [{ slot: 'iPhone with Dynamic Island (large display)', sizes: [[1320, 2868], [1290, 2796], [1260, 2736]] }],
  },
  ipad: {
    label: 'iPad',
    slot: 'iPad 13-inch display',
    pattern: /^iPad Pro 13-inch/,
    accepted: [[2064, 2752], [2048, 2732]],
    elsewhere: [],
  },
};

/** The screens, in the order they are saved. `path` is the route the app is asked to show; `hint` is for --manual. */
const SCREENS = [
  { name: '01-home', path: '/', hint: 'go to the Recipes tab (the recipe box)' },
  { name: '02-recipe', path: '/recipe/starter-mercimek-corbasi', hint: 'open the red lentil soup recipe' },
  { name: '03-recipe-drink', path: '/recipe/starter-turk-kahvesi', hint: 'open the Turkish coffee recipe' },
  { name: '04-cook-mode', path: '/cook/starter-kisir', hint: 'open the bulgur salad (Kısır) recipe and start cook mode' }, // its first step has a timer
  { name: '05-what-can-i-make', path: '/make', hint: 'go to the Make tab' },
  { name: '06-shopping', path: '/shopping', hint: 'go to the Shopping tab' },
];

// Pauses and limits, in milliseconds. Pauses are multiplied by --wait; limits only when it is above 1.
const SETTLE_MS = 900; // after the app says a screen is up: animations and images finish
const FIRST_SETTLE_MS = 1500; // after the app first connects
const MANUAL_LAUNCH_MS = 3000; // --manual: a moment before the first prompt
const APP_WAIT_MS = 60000; // for the app to start and connect: a debug build fetches its JavaScript
const SCREEN_WAIT_MS = 20000; // for the app to show one screen

// ---------------------------------------------------------------------------
// The saved state each language starts from. Same shape as `Persisted` in
// src/store/useStore.ts; the shopping lines are what the recipe screen's "add
// to shopping list" produces for these two dishes, minus what the pantry covers.

/** Keys as src/logic/pantry.ts writes them: three dishes ready, seven nearly. */
const PANTRY = [
  'egg', 'tomato', 'onion', 'green pepper', 'butter', 'olive oil', 'flour',
  'milk', 'sugar', 'baking powder', 'yoghurt', 'cucumber', 'garlic', 'mint',
];

/** Favourites sort first on the home screen. */
const FAVOURITES = [
  'starter-mercimek-corbasi',
  'starter-menemen',
  'starter-kisir',
  'starter-turk-kahvesi',
];

const TITLES = {
  soup: { en: 'Red Lentil Soup', tr: 'Mercimek Çorbası', de: 'Rote Linsensuppe' },
  kisir: { en: 'Bulgur Salad (Kısır)', tr: 'Kısır', de: 'Bulgursalat (Kısır)' },
};

/** [name, quantity, unit, which dish asked for it]. */
const SHOPPING = {
  en: [
    ['red lentils', 200, 'g', 'soup'],
    ['carrot', 1, 'piece', 'soup'],
    ['potato', 1, 'piece', 'soup'],
    ['tomato paste', 2, 'tbsp', 'both'],
    ['ground cumin', 1, 'tsp', 'soup'],
    ['Turkish red pepper flakes', 2, 'tsp', 'both'],
    ['lemon', 2, 'piece', 'both'],
    ['fine bulgur', 150, 'g', 'kisir'],
    ['red pepper paste', 1, 'tbsp', 'kisir'],
    ['pomegranate molasses', 1, 'tbsp', 'kisir'],
    ['spring onions', 4, 'piece', 'kisir'],
    ['flat-leaf parsley', 1, 'bunch', 'kisir'],
  ],
  tr: [
    ['kırmızı mercimek', 200, 'g', 'soup'],
    ['havuç', 1, 'piece', 'soup'],
    ['patates', 1, 'piece', 'soup'],
    ['domates salçası', 2, 'tbsp', 'both'],
    ['kimyon', 1, 'tsp', 'soup'],
    ['pul biber', 2, 'tsp', 'both'],
    ['limon', 2, 'piece', 'both'],
    ['ince bulgur', 150, 'g', 'kisir'],
    ['biber salçası', 1, 'tbsp', 'kisir'],
    ['nar ekşisi', 1, 'tbsp', 'kisir'],
    ['taze soğan', 4, 'piece', 'kisir'],
    ['maydanoz', 1, 'bunch', 'kisir'],
  ],
  de: [
    ['rote Linsen', 200, 'g', 'soup'],
    ['Karotte', 1, 'piece', 'soup'],
    ['Kartoffel', 1, 'piece', 'soup'],
    ['Tomatenmark', 2, 'tbsp', 'both'],
    ['gemahlener Kreuzkümmel', 1, 'tsp', 'soup'],
    ['Pul Biber (türkische Chiliflocken)', 2, 'tsp', 'both'],
    ['Zitrone', 2, 'piece', 'both'],
    ['feiner Bulgur', 150, 'g', 'kisir'],
    ['Paprikamark', 1, 'tbsp', 'kisir'],
    ['Granatapfelsirup', 1, 'tbsp', 'kisir'],
    ['Frühlingszwiebeln', 4, 'piece', 'kisir'],
    ['glatte Petersilie', 1, 'bunch', 'kisir'],
  ],
};

/** Positions in the list above that are already ticked off ("Done" card). */
const DONE = new Set([1, 2, 6]);

function stateFor(lang) {
  const shopping = SHOPPING[lang].map(([name, qty, unit, which], index) => ({
    id: `buy-seed-${index + 1}`,
    name,
    qty,
    unit,
    done: DONE.has(index),
    recipes: which === 'both' ? [TITLES.soup[lang], TITLES.kisir[lang]] : [TITLES[which][lang]],
  }));
  return { lang, system: 'metric', recipes: {}, favourites: FAVOURITES, hidden: [], pantry: PANTRY, shopping };
}

// ---------------------------------------------------------------------------

class UserError extends Error {}
const fail = (message) => {
  throw new UserError(message);
};

const HELP = `Takes App Store screenshots of Tutam from the iOS Simulator.

  node scripts/store-screenshots.mjs [options]

  --langs en,tr,de    which languages (default: all three)
  --only iphone|ipad  one device instead of both
  --out <folder>      where to save (default: ~/Desktop/tutam-screenshots)
  --iphone <name>     use this simulator (name or UDID) instead of a 6.3-inch iPhone such as the 18 Pro
  --ipad <name>       use this simulator (name or UDID) instead of the 13-inch iPad
  --wait <factor>     multiply every pause; try 2 on a slow Mac (default 1)
  --no-metro          do not check for the dev server (only useful with --manual and a release build)
  --manual            you open each screen yourself and press Enter; it takes the shot
  --verbose           print every simulator command
`;

function parseArgs(list) {
  const opts = {
    langs: LANGS,
    kinds: Object.keys(DEVICES),
    out: join(homedir(), 'Desktop', 'tutam-screenshots'),
    iphone: null,
    ipad: null,
    wait: 1,
    metro: true,
    manual: false,
    verbose: false,
  };
  for (let i = 0; i < list.length; i += 1) {
    const arg = list[i];
    const value = () => {
      i += 1;
      if (i >= list.length) fail(`${arg} needs a value. Try --help.`);
      return list[i];
    };
    if (arg === '--help' || arg === '-h') {
      console.log(HELP);
      exit(0);
    } else if (arg === '--langs') opts.langs = value().split(',').map((s) => s.trim()).filter(Boolean);
    else if (arg === '--only') opts.kinds = [value().trim()];
    else if (arg === '--out') opts.out = resolve(value());
    else if (arg === '--iphone') opts.iphone = value();
    else if (arg === '--ipad') opts.ipad = value();
    else if (arg === '--wait') opts.wait = Number(value());
    else if (arg === '--no-metro') opts.metro = false;
    else if (arg === '--manual') opts.manual = true;
    else if (arg === '--verbose') opts.verbose = true;
    else fail(`Unknown option ${arg}. Try --help.`);
  }
  for (const lang of opts.langs) if (!LANGS.includes(lang)) fail(`Unknown language "${lang}": use ${LANGS.join(', ')}.`);
  for (const kind of opts.kinds) if (!DEVICES[kind]) fail(`--only takes iphone or ipad, not "${kind}".`);
  if (!(opts.wait > 0)) fail('--wait takes a number above 0, such as 2.');
  return opts;
}

// ---------------------------------------------------------------------------
// Talking to the simulator.

let verbose = false;

function run(command, args, { allowFail = false } = {}) {
  if (verbose) console.log(`  $ ${command} ${args.join(' ')}`);
  try {
    return execFileSync(command, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    if (allowFail) return null;
    if (error.code === 'ENOENT') {
      fail(`"${command}" was not found. This needs a Mac with Xcode installed.`);
    }
    const detail = String(error.stderr || error.stdout || error.message).trim();
    throw new Error(`${command} ${args.join(' ')}\n${detail}`);
  }
}

const simctl = (...args) => run('xcrun', ['simctl', ...args]);
const simctlTry = (...args) => run('xcrun', ['simctl', ...args], { allowFail: true });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

let reader = null;
async function ask(question) {
  if (!reader) fail('Internal error: no input reader.');
  return (await reader.question(question)).trim();
}

/**
 * The small server the app asks, every 400 ms, which screen to show (see
 * src/dev/screenshotDriver.ts). `go` names a screen and resolves when the app
 * says it is up.
 */
function createDriver() {
  let current = { n: 0, path: '' };
  let counter = 0;
  let lastPoll = 0;
  let waiting = null;

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    response.setHeader('Content-Type', 'application/json');
    if (url.pathname === '/command') {
      lastPoll = Date.now();
      response.end(JSON.stringify(current));
    } else if (url.pathname === '/ack') {
      if (waiting && waiting.n === Number(url.searchParams.get('n'))) waiting.done();
      response.end('{}');
    } else {
      response.statusCode = 404;
      response.end('{}');
    }
  });

  return {
    /** Starts on any free port and returns it. */
    start: () =>
      new Promise((resolveStart, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolveStart(server.address().port));
      }),
    /** Forget everything, before an app is launched, so that it cannot act on an old request. */
    reset() {
      current = { n: 0, path: '' };
      lastPoll = 0;
      waiting = null;
    },
    /** True once the app has asked for its instructions, within `timeoutMs`. */
    async waitForApp(timeoutMs) {
      const end = Date.now() + timeoutMs;
      while (Date.now() < end) {
        if (lastPoll > 0 && Date.now() - lastPoll < 2000) return true;
        await sleep(250);
      }
      return false;
    },
    go(path, timeoutMs) {
      counter += 1;
      const n = counter;
      current = { n, path };
      return new Promise((resolveGo, reject) => {
        const timer = setTimeout(() => {
          waiting = null;
          reject(Object.assign(new Error(`the app did not show ${path}`), { code: 'TIMEOUT' }));
        }, timeoutMs);
        waiting = {
          n,
          done: () => {
            clearTimeout(timer);
            waiting = null;
            resolveGo();
          },
        };
      });
    },
    stop() {
      server.closeAllConnections?.();
      server.close();
    },
  };
}

async function metroIsRunning() {
  try {
    const response = await fetch(METRO_STATUS, { signal: AbortSignal.timeout(3000) });
    return (await response.text()).includes('packager-status:running');
  } catch {
    return false;
  }
}

function listDevices() {
  const data = JSON.parse(simctl('list', 'devices', 'available', '--json'));
  const devices = [];
  for (const [runtime, list] of Object.entries(data.devices ?? {})) {
    const match = runtime.match(/-(\d+)-(\d+)$/);
    const version = match ? Number(match[1]) * 1000 + Number(match[2]) : 0;
    for (const device of list) devices.push({ udid: device.udid, name: device.name, state: device.state, version });
  }
  return devices;
}

/** "iPhone 18 Pro" -> 18, "iPad Pro 13-inch (M5)" -> 5: a bigger number is newer. */
function generation(name) {
  const match = name.match(/iPhone (\d+)/) ?? name.match(/\(M(\d+)\)/);
  return match ? Number(match[1]) : 0;
}

/** Booted first, then the newest iOS, then the newest model. */
function newestFirst(a, b) {
  return (
    Number(b.state === 'Booted') - Number(a.state === 'Booted') ||
    b.version - a.version ||
    generation(b.name) - generation(a.name)
  );
}

/**
 * What kind of Tutam a running simulator has: "debug" (it loads its JavaScript from the
 * dev server, and so has the screenshot hook), "release" (JavaScript baked in, as in the
 * App Store build: it ignores the dev server and cannot be driven), or null (none).
 */
function installedBuild(udid) {
  const path = simctlTry('get_app_container', udid, BUNDLE_ID)?.trim();
  if (!path) return null;
  return existsSync(join(path, 'main.jsbundle')) ? 'release' : 'debug';
}

/** "iPhone 18 Pro, iOS 27.2": the same model can exist on several iOS versions. */
const describe = (d) => `${d.name}, iOS ${Math.floor(d.version / 1000)}.${d.version % 1000}`;

const listDir = (dir) => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** Somewhere to copy a debug Tutam from: a booted simulator that has one, else Xcode's newest debug simulator build. */
function findDebugApp(all, target) {
  for (const device of all) {
    if (device.state !== 'Booted' || device.udid === target.udid) continue;
    const path = simctlTry('get_app_container', device.udid, BUNDLE_ID)?.trim();
    if (path && !existsSync(join(path, 'main.jsbundle'))) return { path, from: describe(device) };
  }
  const root = join(homedir(), 'Library', 'Developer', 'Xcode', 'DerivedData');
  let best = null;
  for (const project of listDir(root).filter((name) => name.startsWith('Tutam-'))) {
    const products = join(root, project, 'Build', 'Products');
    for (const config of listDir(products).filter((name) => /^Debug.*-iphonesimulator$/.test(name))) {
      const path = join(products, config, 'Tutam.app');
      try {
        const time = statSync(path).mtimeMs;
        if (!best || time > best.time) best = { path, time, from: "Xcode's last debug build" };
      } catch {
        // Not built in this configuration.
      }
    }
  }
  return best;
}

async function installApp(device, source, wait) {
  console.log(`Installing Tutam on ${describe(device)} from ${source.from} ...`);
  simctl('install', device.udid, source.path);
  // The first launch creates the app's data folder, which is where the saved state goes.
  simctlTry('launch', device.udid, BUNDLE_ID);
  await sleep(4000 * wait);
  simctlTry('terminate', device.udid, BUNDLE_ID);
}

function ensureBooted(device) {
  if (device.state === 'Booted') return;
  console.log(`Starting ${describe(device)} ...`);
  simctlTry('boot', device.udid);
  simctl('bootstatus', device.udid); // returns once the device has finished booting
  device.state = 'Booted';
}

async function pickDevice(kind, all, wanted, wait, manual) {
  const { label, pattern } = DEVICES[kind];
  let candidates;
  if (wanted) {
    candidates = all.filter((d) => d.udid === wanted || d.name === wanted);
    if (candidates.length === 0) fail(`No simulator called "${wanted}". See them all with: xcrun simctl list devices available`);
  } else {
    candidates = all.filter((d) => pattern.test(d.name));
    if (candidates.length === 0) {
      fail(
        kind === 'iphone'
          ? 'No 6.3-inch iPhone simulator (such as "iPhone 18 Pro") found. Add one in Xcode (Window > Devices and Simulators), or pass --iphone <name>.'
          : 'No "iPad Pro 13-inch" simulator found. Add one in Xcode (Window > Devices and Simulators), or pass --ipad <name>.',
      );
    }
  }
  candidates.sort(newestFirst);

  // Use a simulator that already has a usable Tutam; boot at most two to find out. --manual
  // can use a release build too, since it only takes the pictures.
  const usable = (build) => build === 'debug' || (manual && build === 'release');
  const probed = [];
  let chosen = null;
  for (const device of candidates.slice(0, 2)) {
    const startedBooted = device.state === 'Booted';
    ensureBooted(device);
    probed.push({ device, startedBooted });
    const build = installedBuild(device.udid);
    if (usable(build)) {
      chosen = device;
      break;
    }
    if (build === 'release') {
      console.log(`Tutam on ${describe(device)} is a release build: it loads nothing from the dev server and cannot be driven.`);
    }
  }

  // None has one: put a debug build on the first (this replaces a release build there).
  if (!chosen) {
    const target = probed[0].device;
    const source = findDebugApp(all, target);
    if (source) {
      await installApp(target, source, wait);
      if (usable(installedBuild(target.udid))) chosen = target;
    }
  }

  // Put back any simulator that was only started to look.
  for (const { device, startedBooted } of probed) {
    if (device !== chosen && !startedBooted) simctlTry('shutdown', device.udid);
  }

  if (!chosen) {
    fail(
      `There is no debug build of Tutam on the ${label} simulators I checked (${probed.map((p) => describe(p.device)).join(', ')}), and I found none to install.\n` +
        `In Xcode choose "${candidates[0].name}" as the device and press Cmd+R once (a debug build is Xcode's default), then run this again.`,
    );
  }
  return chosen;
}

/** Makes sure the Simulator app is open, so the devices have windows to look at. Opened by path: Expo's name lookup fails on some Macs. */
function openSimulatorApp() {
  const developer = run('xcode-select', ['-p'], { allowFail: true })?.trim();
  if (developer && run('open', [join(developer, 'Applications', 'Simulator.app')], { allowFail: true }) !== null) return;
  run('open', ['-a', 'Simulator'], { allowFail: true });
}

function cleanStatusBar(udid) {
  const full = ['--time', '9:41', '--dataNetwork', 'wifi', '--wifiMode', 'active', '--wifiBars', '3', '--cellularMode', 'active', '--cellularBars', '4', '--batteryState', 'charged', '--batteryLevel', '100'];
  const basic = ['--time', '9:41', '--batteryState', 'charged', '--batteryLevel', '100'];
  if (simctlTry('status_bar', udid, 'override', ...full) === null) simctlTry('status_bar', udid, 'override', ...basic);
}

// ---------------------------------------------------------------------------
// Saved state. The app keeps everything in one AsyncStorage entry; on iOS that is
// a manifest.json in Application Support, where a string value is read as it is.

function storageDirectory(udid) {
  const data = simctl('get_app_container', udid, BUNDLE_ID, 'data').trim();
  return join(data, 'Library', 'Application Support', BUNDLE_ID, 'RCTAsyncLocalStorage_V1');
}

function writeState(udid, lang, serverUrl) {
  const directory = storageDirectory(udid);
  mkdirSync(directory, { recursive: true });
  // A value over 1 KB may also sit in a file named after the key's MD5; the manifest wins, but tidy up.
  rmSync(join(directory, createHash('md5').update(STORAGE_KEY).digest('hex')), { force: true });
  const manifest = { [STORAGE_KEY]: JSON.stringify(stateFor(lang)) };
  if (serverUrl) manifest[DRIVER_KEY] = serverUrl; // switches the app's screenshot hook on
  writeFileSync(join(directory, 'manifest.json'), JSON.stringify(manifest));
}

function clearState(udid) {
  const directory = storageDirectory(udid);
  rmSync(join(directory, 'manifest.json'), { force: true });
}

// ---------------------------------------------------------------------------
// Taking and checking the screenshots.

function pixelSize(file) {
  const out = run('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', file], { allowFail: true });
  const width = out?.match(/pixelWidth:\s*(\d+)/)?.[1];
  const height = out?.match(/pixelHeight:\s*(\d+)/)?.[1];
  return width && height ? { width: Number(width), height: Number(height) } : null;
}

/** Takes the alpha channel out of a saved screenshot, in place. Returns whether it changed the file. */
function flattenScreenshot(file) {
  const flat = removeAlpha(readFileSync(file));
  if (!flat) return false;
  writeFileSync(file, flat);
  return true;
}

function inspect(kind, file, previousHash) {
  const bytes = readFileSync(file);
  const hash = createHash('md5').update(bytes).digest('hex');
  const size = pixelSize(file);
  const notes = [];
  const device = DEVICES[kind];
  if (size && !device.accepted.some(([w, h]) => w === size.width && h === size.height)) {
    const other = device.elsewhere.find((e) => e.sizes.some(([w, h]) => w === size.width && h === size.height));
    notes.push(
      other
        ? `${size.width} x ${size.height} belongs to "${other.slot}", not the required "${device.slot}"`
        : `${size.width} x ${size.height} is not an accepted size for "${device.slot}"`,
    );
  }
  const info = pngInfo(bytes);
  if (info && (info.colorType === 4 || info.colorType === 6)) notes.push('still has an alpha channel, which App Store Connect refuses');
  if (bytes.length < 40000) notes.push('very small file: it may be blank or still loading');
  if (hash === previousHash) notes.push('identical to the previous screen: the app may not have changed screen');
  return { hash, size, kb: Math.round(bytes.length / 1024), notes };
}

const NOT_CONNECTED =
  'The app did not connect to this script, so it cannot be moved between screens. Check that:\n' +
  '  - you ran "git pull" (the screenshot hook is new code, which the dev server hands to the app),\n' +
  '  - the dev server is still running in its Terminal window (npx expo start),\n' +
  '  - the app on the simulator is a debug build, and not showing a red error screen.\n' +
  'Or run this again with --manual, and open each screen yourself.';

async function captureSet(kind, device, lang, opts, mode) {
  const pause = (ms) => sleep(ms * opts.wait);
  const limit = (ms) => ms * Math.max(1, opts.wait);
  const folder = join(opts.out, lang, kind);
  mkdirSync(folder, { recursive: true });
  console.log(`\n${DEVICES[kind].label} / ${lang}  (${describe(device)})`);

  mode.driver?.reset();
  simctlTry('terminate', device.udid, BUNDLE_ID);
  writeState(device.udid, lang, mode.server);
  simctl('launch', device.udid, BUNDLE_ID);
  if (mode.driver) {
    console.log('  launched; waiting for the app to connect ...');
    if (!(await mode.driver.waitForApp(limit(APP_WAIT_MS)))) {
      const picture = join(opts.out, `not-connected-${kind}.png`);
      const saved = simctlTry('io', device.udid, 'screenshot', '--type=png', picture) !== null;
      const release = installedBuild(device.udid) === 'release';
      fail(
        (release ? `Tutam on ${describe(device)} is a release build, with its JavaScript baked in, so it never asks this script anything.\n\n` : '') +
          NOT_CONNECTED +
          (saved ? `\n\nWhat the simulator was showing is saved in ${picture}` : ''),
      );
    }
    await pause(FIRST_SETTLE_MS);
  } else {
    await pause(MANUAL_LAUNCH_MS);
  }

  const results = [];
  let previousHash = null;
  for (const screen of SCREENS) {
    const file = join(folder, `${screen.name}.png`);
    const label = `${lang}/${kind}/${screen.name}.png`;
    try {
      if (mode.manual) {
        await ask(`  ${screen.name}: ${screen.hint}, then press Enter ... `);
      } else {
        await mode.driver.go(screen.path, limit(SCREEN_WAIT_MS));
        await pause(SETTLE_MS);
      }
      simctl('io', device.udid, 'screenshot', '--type=png', file);
      flattenScreenshot(file);
      const check = inspect(kind, file, previousHash);
      previousHash = check.hash;
      const dims = check.size ? `${check.size.width}x${check.size.height}` : 'size unknown';
      console.log(`  ${check.notes.length ? '!' : 'ok'}  ${screen.name}  ${dims}  ${check.kb} KB${check.notes.length ? `  <- ${check.notes.join('; ')}` : ''}`);
      results.push({ label, file, notes: check.notes });
    } catch (error) {
      if (error.code === 'TIMEOUT') {
        fail(
          `The app stopped answering at ${screen.name} (${screen.path}). Look at the simulator: is there a red error screen?\n` +
            'If so, press Ctrl+C here, fix or reload the app, and run this again.',
        );
      }
      console.log(`  !!  ${screen.name}  failed: ${String(error.message).split('\n')[0]}`);
      results.push({ label, file, notes: ['failed'] });
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// A page to look through everything at once.

function writeIndex(out) {
  const sections = [];
  for (const lang of LANGS) {
    for (const kind of Object.keys(DEVICES)) {
      let files = [];
      try {
        files = readdirSync(join(out, lang, kind)).filter((f) => f.endsWith('.png')).sort();
      } catch {
        continue;
      }
      if (files.length === 0) continue;
      const figures = files
        .map((f) => `<figure><img src="${lang}/${kind}/${f}" alt="${f}"><figcaption>${f.replace('.png', '')}</figcaption></figure>`)
        .join('');
      sections.push(`<h2>${lang.toUpperCase()} &middot; ${DEVICES[kind].label} <small>for the "${DEVICES[kind].slot}" slot</small></h2><div class="row ${kind}">${figures}</div>`);
    }
  }
  const html = `<!doctype html><meta charset="utf-8"><title>Tutam screenshots</title>
<style>
  body{font:15px -apple-system,system-ui,sans-serif;margin:24px;background:#f4f1ea;color:#1f3d2f}
  h2{margin:32px 0 10px}
  h2 small{font-weight:400;font-size:13px;opacity:.7}
  .row{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}
  figure{margin:0}
  img{display:block;border:1px solid #cfc8b8;border-radius:8px;background:#fff}
  .iphone img{height:520px}
  .ipad img{height:420px}
  figcaption{margin-top:6px;font-size:13px;opacity:.7}
</style>
<h1>Tutam screenshots</h1>
<p>Pick the ones you like and drag them into App Store Connect. The files are in the folders next to this page.</p>
${sections.join('\n')}
`;
  writeFileSync(join(out, 'index.html'), html);
  return join(out, 'index.html');
}

// ---------------------------------------------------------------------------

/** Simulators this run has changed, so that Ctrl+C can put them back. */
const touched = new Set();

function restore(device) {
  simctlTry('terminate', device.udid, BUNDLE_ID);
  try {
    clearState(device.udid);
  } catch {
    // Nothing to clear.
  }
  simctlTry('status_bar', device.udid, 'clear');
}

process.on('SIGINT', () => {
  console.log('\nStopping and tidying up ...');
  for (const device of touched) restore(device);
  exit(130);
});

async function main() {
  const opts = parseArgs(argv.slice(2));
  verbose = opts.verbose;
  if (opts.manual && !stdin.isTTY) fail('--manual needs an interactive Terminal window.');

  if (opts.metro && !(await metroIsRunning())) {
    fail(
      'The dev server is not running, and the app on the simulator needs it.\n' +
        'Open another Terminal window, go to the tutam folder, run:  npx expo start\n' +
        'leave it running, then run this again. (Release build? Add --no-metro.)',
    );
  }

  const all = listDevices();
  const targets = [];
  for (const kind of opts.kinds) targets.push({ kind, device: await pickDevice(kind, all, opts[kind], opts.wait, opts.manual) });
  console.log('Using: ' + targets.map(({ device }) => describe(device)).join('   '));
  openSimulatorApp();

  mkdirSync(opts.out, { recursive: true });
  const mode = { manual: opts.manual, driver: null, server: null };
  if (opts.manual) {
    reader = createInterface({ input: stdin, output: stdout }).on('SIGINT', () => process.emit('SIGINT'));
  } else {
    mode.driver = createDriver();
    mode.server = `http://127.0.0.1:${await mode.driver.start()}`;
  }

  const results = [];
  try {
    for (const { kind, device } of targets) {
      touched.add(device);
      simctlTry('ui', device.udid, 'appearance', 'light');
      cleanStatusBar(device.udid);
      try {
        for (const lang of opts.langs) results.push(...(await captureSet(kind, device, lang, opts, mode)));
      } finally {
        restore(device);
        touched.delete(device);
      }
    }
  } finally {
    reader?.close();
    mode.driver?.stop();
  }

  const index = writeIndex(opts.out);
  const problems = results.filter((r) => r.notes.length > 0);
  console.log(`\nDone: ${results.length - problems.length} of ${results.length} look fine.`);
  for (const p of problems) console.log(`  check ${p.label}: ${p.notes.join('; ')}`);
  console.log(`\nSaved in ${opts.out}`);
  console.log(`  iphone folders -> "${DEVICES.iphone.slot}"   ipad folders -> "${DEVICES.ipad.slot}"`);
  run('open', [index], { allowFail: true });
}

main().catch((error) => {
  if (error instanceof UserError) console.error(`\n${error.message}\n`);
  else console.error(`\nSomething went wrong:\n${verbose ? error.stack : error.message}\n`);
  exit(1);
});
