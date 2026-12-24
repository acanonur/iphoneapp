/**
 * The landing pad for anything shared into Mandalina from another app — a WhatsApp
 * message someone forwarded, a link, an address.
 *
 * Reached from the share sheet on Android, from an `ortak://save?text=…` link
 * (what the Shortcut recipe for the iPhone uses), or by opening it and pasting.
 * A shared chat export skips this screen and goes straight to the importer.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, Text, View } from 'react-native';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { TEXT_LIMITS, cutTo } from '../../shared/src/limits.js';
import { addressIn, extractUrl } from '../../shared/src/linkMetadata.js';
import { pendingCount } from '../../shared/src/projects.js';
import { explain } from '../src/projects/words.js';
import { newTodo } from '../src/store/create.js';
import { saveLink } from '../src/store/links.js';
import { projects, useStore } from '../src/store/useStore.js';
import { newId } from '../src/util/id.js';
import { useBusy } from '../src/util/useBusy.js';
import {
  chatExportFile,
  classifyShare,
  giveBackShare,
  takeShare,
  textOf,
  useWaitingShares,
  type Destination,
} from '../src/share/incoming.js';
import { Button, Card, Tag, Field, Muted, NoticeCard, Row, Screen, Section } from '../src/ui/components.js';
import {
  FileTextIcon,
  LinkIcon,
  ListChecksIcon,
  MessageIcon,
  ShoppingCartIcon,
  type IconProps,
} from '../src/ui/icons.js';
import { colors, spacing, typography } from '../src/ui/theme.js';

const DESTINATIONS: { value: Destination; label: string; Icon: (p: IconProps) => React.ReactElement }[] = [
  { value: 'note', label: 'Note', Icon: FileTextIcon },
  { value: 'link', label: 'Link', Icon: LinkIcon },
  { value: 'task', label: 'To-do', Icon: ListChecksIcon },
  { value: 'shopping', label: 'Shopping', Icon: ShoppingCartIcon },
  { value: 'archive', label: 'Keep message', Icon: MessageIcon },
];

/** As much of a text as makes a readable to-do. */
const TODO_TITLE_MAX = 120;
/** How long to wait for word that the others have it. */
const SEND_WAIT_MS = 2_500;

export default function CaptureScreen() {
  const all = useStore((s) => s.projects);
  const router = useRouter();
  const navigation = useNavigation();
  // The root layout takes the exported chats out.
  const waiting = useWaitingShares().filter((share) => !chatExportFile(share));
  const next = waiting[0];

  const [projectId, setProjectId] = useState(() => projects.active.id);
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [destination, setDestination] = useState<Destination>('note');
  const [saved, setSaved] = useState(false);
  const { busy, begin, end } = useBusy();
  /** How many things have been on this page, so as to tell the next from the last. */
  const shown = useRef(0);
  const unsaved = !busy && !saved && Boolean(text.trim() || title.trim());
  /** Not to be replaced by the next thing yet. */
  const occupied = unsaved || (busy && !saved);

  /** Start over with the next thing that was shared. */
  const showNext = useCallback(() => {
    if (!next) return;
    takeShare(next);
    shown.current += 1;
    setProjectId((projects.get(next.chosen?.projectId ?? '') ?? projects.active).id);
    setText(textOf(next));
    setTitle(next.title ?? '');
    setDestination(next.chosen?.destination ?? classifyShare(next));
    setSaved(false);
    end();
  }, [next]);

  useFocusEffect(
    useCallback(() => {
      if (!next) return;
      if (!occupied) showNext();
      // A link without anything in it only asks for this page.
      else if (!textOf(next)) takeShare(next);
    }, [next, occupied, showNext]),
  );

  // Whoever joins a project from a link lands on Today, and all pages in between
  // are closed. What is on this one then comes up again there, and still goes
  // where it was going: not to the people in the project just joined.
  useEffect(
    () =>
      navigation.addListener('beforeRemove', ({ data }) => {
        if (unsaved && data.action.type === 'POP_TO') {
          const chosen = { projectId, destination };
          giveBackShare({ title, text, url: null, files: [], source: null, chosen });
        }
      }),
    [navigation, unsaved, title, text, projectId, destination],
  );

  async function paste() {
    const clipboard = await Clipboard.getStringAsync();
    if (clipboard) {
      setText(clipboard);
      setDestination(extractUrl(clipboard) && clipboard.length < 400 ? 'link' : 'note');
    }
  }

  async function put(body: string, name: string): Promise<void> {
    switch (destination) {
      case 'link': {
        const url = addressIn(body);
        if (!url) throw new Error('There is no web address in it. Choose something else to save it as.');
        const note = url.endsWith(body) ? null : cutTo(body, TEXT_LIMITS.links.note);
        // Kept already; only the title is still being looked up.
        void saveLink(projectId, url, { title: name || null, note });
        return;
      }

      case 'note':
        return projects.edit(projectId, 'notes', [
          {
            id: newId('note'),
            title: name || body.split('\n')[0]!.slice(0, 60),
            body,
            tags: ['shared'],
            pinned: false,
            exportedAt: null,
            linkedEventId: null,
          },
        ]);

      case 'task': {
        const line = body.split('\n')[0]!.trimEnd();
        const short = cutTo(line, TODO_TITLE_MAX);
        const todo = newTodo(name || (short === line ? line : `${short.trimEnd()}…`));
        // The title may already say it all.
        return projects.edit(projectId, 'tasks', [{ ...todo, notes: todo.title === body ? null : body }]);
      }

      case 'shopping': {
        const lines = body
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        return projects.edit(
          projectId,
          'shoppingItems',
          lines.map((line, index) => ({
            id: newId('shop'),
            name: cutTo(line, TEXT_LIMITS.shoppingItems.name),
            quantity: null,
            category: null,
            store: null,
            checked: false,
            checkedBy: null,
            checkedAt: null,
            priceCents: null,
            note: null,
            position: Date.now() + index,
            runId: null,
          })),
        );
      }

      // Next to the imported chats, so that one search covers both.
      case 'archive':
        return projects.archive(projectId).keep({ body, chatName: name || undefined });
    }
  }

  async function save() {
    const body = text.trim();
    if (!body || !begin()) return;
    const nth = shown.current;
    try {
      await put(body, title.trim());
    } catch (error) {
      end();
      Alert.alert('Could not save it', explain(error));
      return;
    }
    Alert.alert('Saved', await whoSeesIt(), [
      {
        text: 'Done',
        onPress: () => {
          // Unless this was swiped away while it waited, or the next thing is on it.
          if (navigation.isFocused() && shown.current === nth) router.back();
        },
      },
    ]);
    setSaved(true);
  }

  /** It is with the others once it has been sent, and not before. */
  async function whoSeesIt(): Promise<string> {
    const project = projects.get(projectId);
    const place = destination === 'archive' ? projects.archive(projectId).place : null;
    if (!project || place === 'phone' || project.members.length < 2) return 'It is on this phone.';

    if (place !== 'server') {
      const { refused } = project.share ?? {};
      await Promise.race([
        projects.sync(projectId),
        new Promise((resolve) => setTimeout(resolve, SEND_WAIT_MS)),
      ]);
      const { online, problem, shutOut } = projects.link(projectId);
      if (shutOut) return `It is only on this phone. You are not in ${project.name} any more.`;
      if (!online) {
        return `No connection right now. The others in ${project.name} will see it as soon as there is one.`;
      }
      const now = projects.get(projectId)!;
      if (now.share?.refused !== refused) {
        return `It is only on this phone. Today in ${project.name} says why the others will not see it.`;
      }
      if (problem || pendingCount(now) > 0) {
        return `It is on this phone. The others in ${project.name} will see it once it has been sent.`;
      }
    }
    return `Everyone in ${project.name} can see it now.`;
  }

  return (
    <Screen scroll>
      <Section title="Save this">
        <View style={{ gap: spacing.lg }}>
          {next && occupied ? (
            <NoticeCard kicker={`${waiting.length} more to save`}>
              <Text style={typography.body}>Once this is saved, the next one comes up.</Text>
              <Button
                label="Leave this one out"
                variant="secondary"
                small
                disabled={busy}
                onPress={showNext}
                style={{ marginTop: spacing.xs, alignSelf: 'flex-start' }}
              />
            </NoticeCard>
          ) : null}

          {all.length > 1 ? (
            <Row style={{ flexWrap: 'wrap' }}>
              {all.map(({ id, name }) => (
                <Tag key={id} label={name} selected={projectId === id} onPress={() => setProjectId(id)} />
              ))}
            </Row>
          ) : null}

          <Row style={{ flexWrap: 'wrap' }}>
            {DESTINATIONS.map(({ value, label, Icon }) => (
              <Tag
                key={value}
                label={label}
                selected={destination === value}
                onPress={() => setDestination(value)}
                icon={<Icon size={16} color={destination === value ? colors.onHere : colors.accentText} />}
              />
            ))}
          </Row>
        </View>
      </Section>

      <Field
        label={destination === 'archive' ? 'Which chat was it from?' : 'Title (optional)'}
        placeholder={destination === 'archive' ? 'Neighbours' : 'Give it a name'}
        value={title}
        onChangeText={setTitle}
        maxLength={destination === 'archive' ? TEXT_LIMITS.archiveMessages.chatName : TEXT_LIMITS.notes.title}
      />

      <Field
        label="Content"
        placeholder="Paste or type anything"
        value={text}
        onChangeText={setText}
        maxLength={TEXT_LIMITS.notes.body}
        multiline
        style={{ minHeight: 160 }}
      />

      <View style={{ gap: spacing.sm }}>
        <Button label="Paste from clipboard" variant="secondary" block onPress={() => void paste()} />
        <Button label="Save" block onPress={() => void save()} busy={busy} disabled={!text.trim()} />

        {destination === 'shopping' ? (
          <Muted>Each line becomes its own item on the shopping list.</Muted>
        ) : destination === 'archive' ? (
          <Muted>
            Kept with your imported chats and searchable alongside them — handy for the one message
            worth remembering out of a whole group.
          </Muted>
        ) : null}
      </View>

      {/* The iPhone build has no share extension yet (see app.base.json). */}
      {Platform.OS === 'android' ? (
        <Card>
          <Text style={typography.subheading}>Getting here faster</Text>
          <Muted>
            Share into Mandalina from any app — long-press a WhatsApp message, tap Share, pick Mandalina. Sharing
            a whole exported chat opens the importer instead.
          </Muted>
        </Card>
      ) : null}
    </Screen>
  );
}
