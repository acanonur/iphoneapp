/**
 * One-time setup of the phone side: creates (or updates) the two voice agents
 * this backend uses at Retell — the one that places calls and the one that
 * answers them — and writes their ids into backend/.env.
 *
 *   npm run retell:setup
 *
 * It needs a Retell API key: it asks for one the first time and keeps it in
 * backend/.env (RETELL_API_KEY). It never buys a phone number: that costs
 * money every month, so it is left to a person (see docs/real-calls.md).
 * Running it again updates the existing agents instead of making new ones.
 */
import '../src/env.js';
import Retell from 'retell-sdk';
import {
  INBOUND_AGENT,
  INBOUND_LLM,
  OUTBOUND_AGENT,
  OUTBOUND_LLM,
  pickVoice,
  upsertAgent,
} from '../src/phone-setup.js';
import { describeError } from '../src/providers/retell.js';
import { ask, saveToEnv, say } from './terminal.js';

async function main(): Promise<void> {
  let apiKey = process.env.RETELL_API_KEY?.trim();
  if (!apiKey && process.stdin.isTTY) {
    // Nobody should have to edit a settings file to get started.
    say('Real phone calls go through Retell AI. Yaver needs a key from your account there:');
    say('  1. Open https://dashboard.retellai.com and sign in (or create an account).');
    say('  2. Go to Settings → API Keys and copy the key. It starts with "key_".');
    say('     (If there are several, take the one marked "Webhook".)');
    say();
    apiKey = await ask('Paste the key here and press Enter (or just press Enter to stop): ');
    if (apiKey) {
      saveToEnv({ RETELL_API_KEY: apiKey });
      say('Saved in backend/.env. The key stays on this computer.');
      say();
    }
  }
  if (!apiKey) {
    say('No Retell API key yet.');
    say('1. Create an account at https://dashboard.retellai.com');
    say('2. Copy an API key from Settings → API Keys');
    say('3. Run this again and paste the key when asked');
    say('   (or put it in backend/.env as  RETELL_API_KEY=key_...).');
    process.exitCode = 1;
    return;
  }
  const client = new Retell({ apiKey });

  say('Checking the key and listing voices…');
  const voices = await client.voice.list();
  const voice = pickVoice(voices, process.env.RETELL_VOICE_ID?.trim(), say);
  say(`  Voice: ${voice.voice_name} (${voice.provider}, id ${voice.voice_id})`);
  if (voice.preview_audio_url) say(`  Listen: ${voice.preview_audio_url}`);

  say('Setting up the agent that places calls…');
  const outbound = await upsertAgent(
    client,
    process.env.RETELL_AGENT_ID?.trim(),
    OUTBOUND_LLM,
    OUTBOUND_AGENT,
    voice.voice_id,
    say,
  );
  say(`  ${outbound.created ? 'Created' : 'Updated'} ${outbound.agentId}`);

  say('Setting up the agent that answers calls…');
  const inbound = await upsertAgent(
    client,
    process.env.RETELL_INBOUND_AGENT_ID?.trim(),
    INBOUND_LLM,
    INBOUND_AGENT,
    voice.voice_id,
    say,
  );
  say(`  ${inbound.created ? 'Created' : 'Updated'} ${inbound.agentId}`);

  const numbers = (await client.phoneNumber.list()).items;
  const configured = process.env.RETELL_FROM_NUMBER?.trim();
  const fromNumber =
    configured || (numbers.length === 1 ? numbers[0]?.phone_number : undefined);

  saveToEnv({
    RETELL_AGENT_ID: outbound.agentId,
    RETELL_INBOUND_AGENT_ID: inbound.agentId,
    ...(fromNumber ? { RETELL_FROM_NUMBER: fromNumber, CALL_PROVIDER: 'retell' } : {}),
  });

  say();
  say('Saved to backend/.env.');
  if (fromNumber) {
    say(`Calls will be placed from ${fromNumber}. Restart the server (npm start) to use it.`);
  } else if (numbers.length > 1) {
    say('This account has several phone numbers. Put the one to use in backend/.env, as one of:');
    for (const number of numbers) say(`  RETELL_FROM_NUMBER=${number.phone_number}`);
    say('Then run "npm run retell:setup" once more — that switches real calls on.');
  } else {
    say('One thing is still missing: a phone number.');
    say('Real calls need a number in your Retell account — see docs/real-calls.md,');
    say('section "A phone number". When you have one, run this script again.');
  }
}

main().catch((error) => {
  say();
  say(`Setup failed: ${describeError(error)}`);
  if (error instanceof Retell.AuthenticationError) {
    say('The API key was not accepted. Check RETELL_API_KEY in backend/.env.');
  }
  process.exitCode = 1;
});
