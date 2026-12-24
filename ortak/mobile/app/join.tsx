/**
 * Joining somebody else's project.
 *
 * Also where an `ortak://join?code=…&server=…` link lands, which is what the
 * button on the invite page opens. Which server the project is on comes with
 * the invite, or is the one this app was built for. It is never asked for.
 */

import { useEffect, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import {
  normaliseInviteCode,
  normaliseServerUrl,
  parseJoinInput,
  type JoinDetails,
} from '../../shared/src/invite.js';
import { explain } from '../src/projects/words.js';
import { serviceUrl, signupSecretFor } from '../src/store/service.js';
import { projects, useStore } from '../src/store/useStore.js';
import { Button, Field, Muted, Screen } from '../src/ui/components.js';
import { colors, typography } from '../src/ui/theme.js';
import { useBusy } from '../src/util/useBusy.js';

export default function JoinScreen() {
  const router = useRouter();
  const link = useLocalSearchParams<{ code?: string; server?: string }>();
  const [typed, setTyped] = useState('');
  const [name, setName] = useState(useStore.getState().userName);
  const { busy, begin, end } = useBusy();

  const tapped: JoinDetails = {
    inviteCode: normaliseInviteCode(String(link.code ?? '')),
    serverUrl: normaliseServerUrl(String(link.server ?? '')),
  };
  // A link that comes in now is what they want, whatever was typed before.
  useEffect(() => {
    if (tapped.inviteCode) setTyped('');
  }, [tapped.inviteCode, tapped.serverUrl]);

  const invite = typed.trim() || !tapped.inviteCode ? parseJoinInput(typed) : tapped;
  /** Another invite can be tapped while the last one is still under way. */
  const shown = useRef<string | null>(null);
  shown.current = invite.inviteCode;
  const serverUrl = invite.serverUrl ?? serviceUrl;
  const host = serverUrl && serverUrl !== serviceUrl ? serverUrl.replace(/^https?:\/\//, '') : null;

  async function paste() {
    const text = await Clipboard.getStringAsync();
    const { inviteCode, several } = parseJoinInput(text);
    if (inviteCode) setTyped(text.trim());
    else if (several) Alert.alert('More than one code', 'Copy only the one you want, then try again.');
    else Alert.alert('No invite found', 'Copy the message with the link in it, or just the code, then try again.');
  }

  async function join() {
    if (!invite.inviteCode || !serverUrl || !name.trim() || !begin()) return;
    const isReplaced = () => shown.current !== null && shown.current !== invite.inviteCode;
    try {
      await projects.join({
        inviteCode: invite.inviteCode,
        serverUrl,
        userName: name,
        signupSecret: signupSecretFor(serverUrl),
      });
      if (isReplaced()) end();
      else router.dismissTo('/');
    } catch (error) {
      end();
      if (!isReplaced()) Alert.alert('Could not join', explain(error));
    }
  }

  function hint(): string {
    if (invite.several) return 'There is more than one code in this. Leave only the one you want.';
    if (invite.inviteCode) {
      return serverUrl
        ? `Code ${invite.inviteCode}`
        : 'A code alone does not say where the project is. Paste the whole message instead.';
    }
    return typed.trim().length < 9
      ? 'Whoever invited you can find it under Settings → Invite someone.'
      : 'No code found in this yet. A code looks like ABCD-2345.';
  }

  return (
    <Screen
      scroll
      roof={
        tapped.inviteCode && !typed ? (
          <View style={{ gap: 2 }}>
            <Text style={[typography.label, { color: colors.onRoof }]}>You have been invited</Text>
            <Text
              style={[typography.title, { fontSize: 32, lineHeight: 38, letterSpacing: 2 }]}
              maxFontSizeMultiplier={1.6}
            >
              {tapped.inviteCode}
            </Text>
          </View>
        ) : (
          <>
            <Field
              label="Your invite"
              placeholder="Paste the message, or type the code"
              value={typed}
              onChangeText={setTyped}
              autoCapitalize="none"
              autoCorrect={false}
              hint={hint()}
            />
            <Button
              label="Paste"
              variant="secondary"
              small
              onPress={() => void paste()}
              style={{ alignSelf: 'flex-start' }}
            />
          </>
        )
      }
    >
      <Field
        label="Your name"
        placeholder="What the others call you"
        value={name}
        onChangeText={setName}
        onSubmitEditing={() => void join()}
        returnKeyType="join"
        autoComplete="given-name"
        maxLength={100}
        hint="The others see this next to what you add."
      />

      <Button
        label={busy ? 'Joining…' : 'Join'}
        block
        busy={busy}
        disabled={!invite.inviteCode || !serverUrl || !name.trim()}
        onPress={() => void join()}
      />
      <Muted>
        Joining shares nothing from your other projects.{host ? ` This project is kept on ${host}.` : ''}
      </Muted>
    </Screen>
  );
}
