/**
 * Settings: the project on screen, who is in it, what this phone does with it,
 * and the way out.
 */

import { useEffect, useRef, useState } from 'react';
import { Alert, Linking, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { renameOnLedgers } from '../../../shared/src/ledger.js';
import { sameName } from '../../../shared/src/people.js';
import { isShared, pendingCount } from '../../../shared/src/projects.js';
import type { Member } from '../../../shared/src/types.js';
import { lettingGo, useCopyTrouble } from '../../src/calendar/useDeviceCopies.js';
import { count, describeProject, explain } from '../../src/projects/words.js';
import { privacyUrl } from '../../src/store/service.js';
import { projects, useStore } from '../../src/store/useStore.js';
import {
  Avatar,
  Button,
  Card,
  Field,
  Heading,
  Muted,
  Row,
  Rows,
  Screen,
  pressedStyle,
  rowStyle,
  useRoomFor,
} from '../../src/ui/components.js';
import { ChevronRightIcon } from '../../src/ui/icons.js';
import { clockTime, colors, relativeDayInText, spacing, typography } from '../../src/ui/theme.js';
import { useBusy } from '../../src/util/useBusy.js';

export default function SettingsScreen() {
  const { project, members, link, projects: all } = useStore();
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const shared = isShared(project);
  const waiting = pendingCount(project);
  const copying = useCopyingInWords();

  return (
    // Keyed, so that the name fields start afresh when there is another project.
    <Screen scroll key={project.id}>
      <View style={{ gap: 2 }}>
        <Heading>{project.name}</Heading>
        <Muted>
          {describeProject(project, link)}
          {shared && !link.shutOut && link.lastSyncAt
            ? ` · last updated ${relativeDayInText(link.lastSyncAt)}, ${clockTime(link.lastSyncAt)}`
            : ''}
          {waiting > 0 ? ` · ${count(waiting, 'change')} waiting to be sent` : ''}
        </Muted>
      </View>

      {project.personal || link.shutOut ? null : (
        <>
          <NameField
            key={project.id}
            label="Name of the project"
            value={project.name}
            save={(name) => projects.rename(project.id, name)}
          />
          <Card style={{ gap: spacing.md }}>
            {/* With large text the way out stands below its name, so the next name starts further away. */}
            <View style={{ gap: spacing.md * Math.max(0, fontScale - 1) }}>
              {members.map((member) => (
                <Person key={member.id} member={member} />
              ))}
            </View>
            <Button label="Invite someone" variant="secondary" onPress={() => router.push('/invite')} />
          </Card>
        </>
      )}

      {link.shutOut ? null : (
        <NameField
          key={project.id}
          label="Your name"
          placeholder="For the people you share a project with"
          value={project.user.name}
          hint={all.filter(isShared).length > 1 ? `This only changes it in ${project.name}.` : undefined}
          save={async (name) => {
            await projects.renameSelf(project.id, name);
            renameOnLedgers(projects, project.id);
          }}
        />
      )}

      <Rows>
        {project.personal ? (
          <GoTo
            title="Invite someone"
            detail="Personal is only for you, so start a project first"
            onPress={() => router.push('/start')}
          />
        ) : null}
        <GoTo
          title="Your calendar"
          detail={copying}
          onPress={() => router.push('/settings/calendar')}
        />
        <GoTo
          title="Chat archive"
          detail="WhatsApp chats you have imported"
          onPress={() => router.push('/archive')}
        />
        {privacyUrl ? (
          <GoTo title="Privacy policy" onPress={() => void Linking.openURL(privacyUrl!)} />
        ) : null}
      </Rows>

      {project.personal ? null : <WayOut />}
    </Screen>
  );
}

/** What gets from here into the phone's own apps. */
function useCopyingInWords(): string {
  const { calendarId, reminderListId } = useStore((state) => state.project.phone.settings);
  const plansTrouble = useCopyTrouble('calendar');
  const todosTrouble = useCopyTrouble('reminders');
  const busyTrouble = useCopyTrouble('busy');
  if (plansTrouble) return 'Not all of your plans are copied. Calendar says why.';
  if (todosTrouble) return 'Not all of your to-dos are copied. Lists says why.';
  if (busyTrouble) return 'The others do not see all the times you are busy. Calendar says why.';
  if (!calendarId && !reminderListId) return 'See what is in Mandalina in your phone’s own apps too';
  const what = !reminderListId ? 'Plans' : !calendarId ? 'To-dos' : 'Plans and to-dos';
  return `${what} are copied into your phone’s own apps`;
}

/** A name, saved when the keyboard goes away, or the screen does. */
function NameField({
  value,
  save,
  ...props
}: {
  label: string;
  value: string;
  placeholder?: string;
  hint?: string;
  save: (name: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState(value);
  const unsaved = useRef<(() => void) | null>(null);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  // Android does not end the editing when the back key closes the keyboard, nor
  // when the screen is left.
  useEffect(() => () => unsaved.current?.(), []);

  async function finish(text: string) {
    unsaved.current = null;
    const name = text.trim();
    if (!name || name === value) return setDraft(value);
    // One after the other, or the older of two names could be the last to arrive.
    const turn = saving.current.then(() => save(name));
    saving.current = turn.catch(() => undefined);
    try {
      await turn;
    } catch (error) {
      setDraft((shown) => (shown === text ? value : shown));
      Alert.alert('Could not change it', explain(error));
    }
  }

  return (
    <Field
      {...props}
      value={draft}
      onChangeText={(text) => {
        setDraft(text);
        unsaved.current = () => void finish(text);
      }}
      onEndEditing={() => unsaved.current?.()}
      returnKeyType="done"
      maxLength={100}
    />
  );
}

function Person({ member }: { member: Member }) {
  const project = useStore((s) => s.project);
  const isMe = member.id === project.user.id;
  const words = useRoomFor(100);
  const { busy, begin, end } = useBusy();

  // Somebody with a new phone is in here twice, and one of the two can go.
  const twice = project.members.some((other) => other.id !== member.id && sameName(other.name, member.name));
  const since = twice ? `since ${relativeDayInText(member.createdAt)}, ${clockTime(member.createdAt)}` : '';

  async function takeOut() {
    if (!begin()) return;
    try {
      await projects.removeMember(project.id, member.id);
    } catch (error) {
      Alert.alert('That did not work', explain(error));
    }
    end();
  }

  function ask() {
    Alert.alert(
      `Take ${member.name} out?`,
      `${since ? `In it ${since}. ` : ''}They can no longer see ${project.name}. What they added stays. If they should not come back, make a new invite code afterwards.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Take out', style: 'destructive', onPress: () => void takeOut() },
      ],
    );
  }

  return (
    <Row gap={spacing.md} style={{ minHeight: 44 }}>
      <Avatar name={member.name || 'Me'} color={member.color} />
      <Row gap={spacing.md} style={{ flex: 1, flexWrap: 'wrap', rowGap: 0 }}>
        <View style={[words, { paddingVertical: spacing.sm }]}>
          <Text style={typography.body}>{member.name ? `${member.name}${isMe ? ' (you)' : ''}` : 'You'}</Text>
          {since ? <Text style={typography.tiny}>{since}</Text> : null}
        </View>
        {isMe ? null : (
          <Button
            label="Take out"
            accessibilityLabel={`Take ${member.name} out${since ? `, ${since}` : ''}`}
            variant="ghost"
            danger
            small
            disabled={busy}
            onPress={ask}
            // With what it reaches out above and below, as high as the row.
            style={{ minHeight: 36 }}
          />
        )}
      </Row>
    </Row>
  );
}

function GoTo({ title, detail, onPress }: { title: string; detail?: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [rowStyle, pressed && pressedStyle]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={typography.body}>{title}</Text>
        {detail ? <Text style={typography.tiny}>{detail}</Text> : null}
      </View>
      <ChevronRightIcon size={18} color={colors.textMuted} />
    </Pressable>
  );
}

/**
 * Leaving a project, or deleting one.
 *
 * There are no accounts, so for a shared project this is also how somebody
 * takes back their name and everything they have added.
 */
function WayOut() {
  const project = useStore((s) => s.project);
  const alone = useStore((s) => s.alone);
  const shutOut = useStore((s) => s.link.shutOut);
  const router = useRouter();
  const { busy, begin, end } = useBusy();
  const onlyHere = !isShared(project) || shutOut;

  async function forget() {
    if (!begin()) return;
    await lettingGo(project, () => projects.forget(project.id));
    router.dismissTo('/');
  }

  async function leave(removeMine: boolean) {
    if (!begin()) return;
    try {
      await lettingGo(project, () => projects.leave(project.id, removeMine));
      router.dismissTo('/');
    } catch (error) {
      end();
      Alert.alert(
        'Could not leave',
        `${explain(error)} You can also take it off this phone only, but then the others still see you in it.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Only from this phone', style: 'destructive', onPress: () => void forget() },
        ],
      );
    }
  }

  function ask() {
    if (onlyHere || alone) {
      Alert.alert(
        `Delete ${project.name}?`,
        onlyHere
          ? 'Everything in it goes from this phone, for good.'
          : 'You are the only one in it. It goes from this phone and from where it is kept online, for good.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => void (onlyHere ? forget() : leave(false)) },
        ],
      );
      return;
    }
    Alert.alert(
      `Leave ${project.name}?`,
      'It goes from this phone, and your name comes off the list of people.\n\nShould what you added stay for the others? What they have changed as well stays in any case, and so do ledgers you have used together.',
      [
        { text: 'Leave it there', onPress: () => void leave(false) },
        { text: 'Delete what I added', style: 'destructive', onPress: () => void leave(true) },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  return (
    <Button
      label={onlyHere || alone ? 'Delete this project' : 'Leave this project'}
      variant="ghost"
      danger
      busy={busy}
      onPress={ask}
    />
  );
}
