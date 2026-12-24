/**
 * Inviting people to the project on screen.
 *
 * This is the moment a project stops being only on this phone, so it is also
 * the moment that has to be said. Everything about where it goes instead is
 * settled when the app is built (see service.ts).
 */

import { useState } from 'react';
import { Alert, Share, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { buildInviteMessage } from '../../shared/src/invite.js';
import { isShared } from '../../shared/src/projects.js';
import { explain } from '../src/projects/words.js';
import { serviceUrl, signupSecretFor } from '../src/store/service.js';
import { projects, useStore } from '../src/store/useStore.js';
import { Button, EmptyState, Field, Muted, Screen } from '../src/ui/components.js';
import { spacing, typography } from '../src/ui/theme.js';
import { useBusy } from '../src/util/useBusy.js';

export default function InviteScreen() {
  const router = useRouter();
  const project = useStore((s) => s.project);

  if (project.personal) {
    return (
      <Screen scroll>
        <EmptyState
          title="Personal is only for you"
          body="To do something with others, start a project for it. You can bring along what belongs there."
          action={<Button label="Start a project" onPress={() => router.replace('/start')} />}
        />
      </Screen>
    );
  }
  if (isShared(project)) return <TheInvite />;
  if (serviceUrl) return <FirstInvite serverUrl={serviceUrl} />;

  return (
    <Screen scroll>
      <EmptyState
        title="Not available yet"
        body={
          __DEV__
            ? 'This build does not know where to keep shared projects. Run “npm run setup” in ortak/cloud once, then build the app again.'
            : 'This version of Mandalina cannot share projects yet. Yours is safe on this phone, and can be shared as soon as it can.'
        }
      />
    </Screen>
  );
}

/** Before there is an invite, there has to be somebody inviting. */
function FirstInvite({ serverUrl }: { serverUrl: string }) {
  const project = useStore((s) => s.project);
  const [name, setName] = useState(useStore.getState().userName);
  const { busy, begin, end } = useBusy();

  async function create() {
    if (!name.trim() || !begin()) return;
    try {
      await projects.share(project.id, {
        serverUrl,
        userName: name,
        signupSecret: signupSecretFor(serverUrl),
      });
    } catch (error) {
      Alert.alert('Could not create an invite', explain(error));
    }
    end();
  }

  return (
    <Screen scroll>
      <Text style={typography.body}>
        So far {project.name} is only on this phone. With an invite it is also kept online, so that
        everyone in it sees the same. Your other projects stay where they are.
      </Text>
      <Field
        label="Your name"
        placeholder="What the others call you"
        value={name}
        onChangeText={setName}
        onSubmitEditing={() => void create()}
        returnKeyType="done"
        autoComplete="given-name"
        maxLength={100}
        hint="The people you invite see this next to what you add."
      />
      <Button
        label={busy ? 'Creating it…' : 'Create an invite'}
        block
        busy={busy}
        disabled={!name.trim()}
        onPress={() => void create()}
      />
    </Screen>
  );
}

function TheInvite() {
  const project = useStore((s) => s.project);
  const { busy, begin, end } = useBusy();
  const { share } = project;
  if (!share) return null;

  const message = buildInviteMessage({
    serverUrl: share.serverUrl,
    inviteCode: share.inviteCode,
    spaceName: project.name,
    invitedBy: project.user.name,
    page: share.features?.includes('invite-page') ?? false,
    byHand: share.serverUrl === serviceUrl,
  });

  async function send() {
    try {
      await Share.share({ message });
    } catch {
      await Clipboard.setStringAsync(message);
      Alert.alert('Copied instead', 'The share sheet would not open, so the invite is on your clipboard.');
    }
  }

  async function copy() {
    await Clipboard.setStringAsync(message);
    Alert.alert('Copied', 'Paste it into any chat.');
  }

  function replaceCode() {
    Alert.alert('Make a new code?', 'The one above stops working. Everybody who has joined stays in.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'New code',
        onPress: async () => {
          if (!begin()) return;
          try {
            await projects.rotateInvite(project.id);
          } catch (error) {
            Alert.alert('Could not make a new code', explain(error));
          }
          end();
        },
      },
    ]);
  }

  return (
    <Screen
      scroll
      roof={
        <View style={{ gap: 2 }}>
          <Muted style={{ textAlign: 'center' }}>Invite code for {project.name}</Muted>
          <Text
            style={[
              typography.title,
              { fontSize: 40, lineHeight: 48, letterSpacing: 2, textAlign: 'center' },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1.6}
            selectable
          >
            {share.inviteCode}
          </Text>
        </View>
      }
    >
      <View style={{ gap: spacing.sm }}>
        <Button label="Send invite" block onPress={() => void send()} />
        <Button label="Copy invite" variant="secondary" block onPress={() => void copy()} />
      </View>

      <Muted>
        Whoever has the code can join, up to 20 people, and sees everything in {project.name}. Once
        everybody is in, you can make a new one, and the old one stops working.
      </Muted>
      <Button label="Make a new code" variant="ghost" busy={busy} onPress={replaceCode} />
    </Screen>
  );
}
