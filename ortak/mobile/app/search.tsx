/**
 * Search across everything at once — the answer to "where did we write that
 * down?" when nobody remembers whether it was a note, a message or a link, or
 * which project it was in.
 */

import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { planHere } from '../../shared/src/calendarWork.js';
import type { ChatArchive } from '../../shared/src/chatArchive.js';
import { listed } from '../../shared/src/listed.js';
import { deviceOffset } from '../../shared/src/localTime.js';
import { formatCents } from '../../shared/src/money.js';
import { searchProjects, type ProjectHit } from '../../shared/src/search.js';
import type { EntityKind, EventItem, NoteItem, ShoppingItem, TaskItem } from '../../shared/src/types.js';
import { count, hoursOf, saidIn } from '../src/projects/words.js';
import { memberName, projects, useStore } from '../src/store/useStore.js';
import { Button, Card, Tag, Field, Muted, Row, Screen, useRoomFor } from '../src/ui/components.js';
import {
  BroomIcon,
  CalendarIcon,
  FileTextIcon,
  LinkIcon,
  ListChecksIcon,
  MessageIcon,
  ShoppingCartIcon,
  WalletIcon,
  type IconProps,
} from '../src/ui/icons.js';
import { colors, dueHour, fullDate, radius, relativeDay, spacing, typography } from '../src/ui/theme.js';

const FILTERS: { label: string; kinds: EntityKind[] | undefined }[] = [
  { label: 'Everything', kinds: undefined },
  { label: 'Plans', kinds: ['events'] },
  { label: 'To-dos', kinds: ['tasks', 'chores'] },
  { label: 'Notes', kinds: ['notes'] },
  { label: 'Links', kinds: ['links'] },
  { label: 'Messages', kinds: ['archiveMessages'] },
  { label: 'Money', kinds: ['expenses', 'trips'] },
];

const KINDS: Partial<Record<EntityKind, { label: string; Icon: (p: IconProps) => React.ReactElement }>> = {
  events: { label: 'Plan', Icon: CalendarIcon },
  notes: { label: 'Note', Icon: FileTextIcon },
  tasks: { label: 'To-do', Icon: ListChecksIcon },
  chores: { label: 'Chore', Icon: BroomIcon },
  shoppingItems: { label: 'Shopping', Icon: ShoppingCartIcon },
  links: { label: 'Link', Icon: LinkIcon },
  archiveMessages: { label: 'Message', Icon: MessageIcon },
  trips: { label: 'Ledger', Icon: WalletIcon },
  expenses: { label: 'Expense', Icon: WalletIcon },
};

const SHOWN = 80;

interface Results {
  hits: ProjectHit[];
  /** There is more than is shown. */
  more: boolean;
  /** An archive on a server could not be asked. */
  incomplete: boolean;
}

/** Imported chats, which are kept apart from everything else. */
async function searchChats(query: string): Promise<Results> {
  // Most projects have the one on this phone in common.
  const archives = new Map<ChatArchive, string>();
  for (const { id } of projects.all) {
    const archive = projects.archive(id);
    if (!archives.has(archive)) archives.set(archive, id);
  }

  let incomplete = false;
  const found = await Promise.all(
    [...archives].map(async ([archive, projectId]) => {
      try {
        return (await archive.search(query, SHOWN)).map((hit) => ({ ...hit, projectId }));
      } catch {
        incomplete = true;
        return [];
      }
    }),
  );
  const hits = found.flat().sort((a, b) => b.sortAt - a.sortAt);
  return { hits, more: hits.length >= SHOWN, incomplete };
}

async function searchEverything(query: string, kinds: EntityKind[] | undefined): Promise<Results> {
  const chats = !kinds || kinds.includes('archiveMessages');
  const records = !kinds || kinds.some((kind) => kind !== 'archiveMessages');

  const own = records ? searchProjects(projects.all, query, { kinds, limit: SHOWN }) : { hits: [], total: 0 };
  const said = chats ? await searchChats(query) : { hits: [], more: false, incomplete: false };
  return {
    hits: [...own.hits, ...said.hits].slice(0, SHOWN),
    more: said.more || own.total + said.hits.length > SHOWN,
    incomplete: said.incomplete,
  };
}

const recordOf = (hit: ProjectHit) => projects.get(hit.projectId)?.entities[hit.kind][hit.entityId];

/** The list a result is on, if it still is on one. */
const listOf = (hit: ProjectHit) =>
  listed(hit.kind, recordOf(hit)!, { now: Date.now(), utcOffsetMinutes: deviceOffset });

export default function SearchScreen() {
  const all = useStore((s) => s.projects);
  const router = useRouter();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(0);
  const [results, setResults] = useState<Results | null>(null);

  // Something may be deleted, here or by somebody else, while it is on screen.
  const hits = results?.hits.filter((hit) => hit.kind === 'archiveMessages' || recordOf(hit)) ?? [];

  // At the next pause in the typing, and only ever the latest question.
  useEffect(() => {
    if (!query.trim()) {
      setResults(null);
      return undefined;
    }
    let current = true;
    const timer = setTimeout(async () => {
      const found = await searchEverything(query, FILTERS[filter]?.kinds);
      if (current) setResults(found);
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query, filter]);

  function open(hit: ProjectHit) {
    projects.activate(hit.projectId);
    switch (hit.kind) {
      case 'notes':
        return router.push(`/note/${hit.entityId}`);
      case 'archiveMessages':
        return router.push({
          pathname: '/chat/[name]',
          params: { name: hit.title, project: hit.projectId, found: hit.entityId, at: hit.sortAt },
        });
      case 'trips':
        return router.push(`/trip/${hit.entityId}`);
      case 'expenses':
        return router.push({
          pathname: '/trip/[id]',
          params: { id: String(recordOf(hit)!.tripId), found: hit.entityId },
        });
      default: {
        const { list, ...view } = listOf(hit)!;
        const params = { ...view, found: hit.entityId };
        return router.dismissTo(
          list === 'calendar'
            ? { pathname: '/(tabs)/calendar', params }
            : { pathname: list === 'links' ? '/(tabs)/notes' : '/(tabs)/lists', params: { ...params, half: list } },
        );
      }
    }
  }

  const projectName = (hit: ProjectHit) =>
    all.length > 1 && hit.kind !== 'archiveMessages'
      ? all.find((project) => project.id === hit.projectId)?.name
      : undefined;

  return (
    <Screen
      scroll
      roof={
        <Field
          placeholder="Search everything"
          value={query}
          onChangeText={setQuery}
          autoFocus
          autoCapitalize="none"
          hint="Accents do not matter — “sut” finds “süt”."
        />
      }
    >
      <Row style={{ flexWrap: 'wrap' }}>
        {FILTERS.map((option, index) => (
          <Tag
            key={option.label}
            label={option.label}
            selected={filter === index}
            onPress={() => setFilter(index)}
          />
        ))}
      </Row>

      {query.trim() && !results ? <ActivityIndicator color={colors.accentText} /> : null}

      {results?.incomplete ? (
        <Card tone="danger">
          <Text style={typography.body}>
            Chats that are kept on a server could not be searched just now. Everything else is here.
          </Text>
        </Card>
      ) : null}

      {results && hits.length === 0 ? <Muted>Nothing matches “{query.trim()}”.</Muted> : null}

      {results && hits.length > 0 ? (
        <View style={{ gap: 10 }}>
          <Muted>{results.more ? `The first ${hits.length} results` : count(hits.length, 'result')}</Muted>
          {hits.map((hit) => (
            <Result
              // Messages have the same id in two chats if the same thing was sent to both.
              key={`${hit.projectId}-${hit.kind}-${hit.entityId}-${hit.title}`}
              hit={hit}
              projectName={projectName(hit)}
              onOpen={() => open(hit)}
            />
          ))}
        </View>
      ) : null}

      {query.trim() ? null : (
        <Muted>
          One box over every plan, note, to-do, shopping item, saved link and archived WhatsApp
          message{all.length > 1 ? ', in all your projects' : ''}.
        </Muted>
      )}
    </Screen>
  );
}

function Result({
  hit,
  projectName,
  onOpen,
}: {
  hit: ProjectHit;
  projectName: string | undefined;
  onOpen: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const origin = useRoomFor(80);
  const kind = KINDS[hit.kind];
  const dueAt = hit.kind === 'tasks' ? (recordOf(hit) as unknown as TaskItem).dueAt : null;

  const head = (
    <>
      <Row style={{ flexWrap: 'wrap', marginBottom: 6 }}>
        {kind ? (
          <View style={styles.kind}>
            <kind.Icon size={16} color={colors.onAccentSoft} />
          </View>
        ) : null}
        <Text style={[typography.tiny, origin]} numberOfLines={2}>
          {[kind?.label, projectName].filter(Boolean).join(' · ')}
        </Text>
        <Text style={typography.tiny}>
          {[relativeDay(hit.sortAt), dueAt && dueHour(dueAt)].filter(Boolean).join(', ')}
        </Text>
      </Row>
      <Text style={typography.subheading} numberOfLines={isOpen ? undefined : 1}>
        {hit.kind === 'archiveMessages' ? saidIn(hit) : hit.title || '(untitled)'}
      </Text>
    </>
  );
  const preview = (
    <>
      {hit.snippet ? (
        <Text style={typography.small} numberOfLines={3}>
          {hit.snippet.replace(/⟦|⟧/g, '')}
        </Text>
      ) : null}
      {hit.context && hit.kind !== 'archiveMessages' ? (
        <Text style={typography.tiny}>{hit.context}</Text>
      ) : null}
    </>
  );

  // What is over is on no list any more, so it opens right here.
  if ((hit.kind === 'events' || hit.kind === 'shoppingItems') && !listOf(hit)) {
    return (
      <Card style={{ gap: spacing.sm }}>
        <Pressable
          onPress={() => setIsOpen(!isOpen)}
          accessibilityRole="button"
          accessibilityState={{ expanded: isOpen }}
          style={({ pressed }) => [styles.wholeCard, pressed && { backgroundColor: colors.pressed }]}
        >
          {head}
          {!isOpen ? preview : hit.kind === 'events' ? <PastPlan hit={hit} /> : <Bought hit={hit} />}
        </Pressable>
        {isOpen ? <AttachedNotes hit={hit} /> : null}
      </Card>
    );
  }
  return (
    <Card onPress={onOpen} style={{ gap: 2 }}>
      {head}
      {preview}
    </Card>
  );
}

/** Who it was, where there are others and they are still there. */
function nameIn(hit: ProjectHit, userId: string | null | undefined): string {
  const { members } = projects.get(hit.projectId)!;
  return members.length < 2 ? '' : memberName({ members }, userId);
}

function PastPlan({ hit }: { hit: ProjectHit }) {
  const plan = planHere(recordOf(hit) as unknown as EventItem);
  const by = nameIn(hit, plan.createdBy);

  return (
    <>
      <Text style={typography.body}>{`${fullDate(plan.startsAt)}, ${hoursOf(plan)}`}</Text>
      {plan.location ? <Text style={typography.body}>{plan.location}</Text> : null}
      {plan.notes ? <Text style={typography.small}>{plan.notes}</Text> : null}
      {by ? <Text style={typography.tiny}>added by {by}</Text> : null}
    </>
  );
}

function Bought({ hit }: { hit: ProjectHit }) {
  const item = recordOf(hit) as unknown as ShoppingItem;
  const by = nameIn(hit, item.checkedBy);
  const price =
    item.priceCents == null
      ? null
      : formatCents(item.priceCents, projects.get(hit.projectId)!.baseCurrency);
  const about = [item.quantity, price, item.store, item.category].filter(Boolean).join(' · ');

  return (
    <>
      <Text style={typography.body}>
        {['Bought', by && `by ${by}`, item.checkedAt && `on ${fullDate(item.checkedAt)}`]
          .filter(Boolean)
          .join(' ')}
      </Text>
      {about ? <Text style={typography.small}>{about}</Text> : null}
      {item.note ? <Text style={typography.small}>{item.note}</Text> : null}
    </>
  );
}

/** The notes that belong to a plan. */
function AttachedNotes({ hit }: { hit: ProjectHit }) {
  const router = useRouter();
  const notes = Object.values(projects.get(hit.projectId)!.entities.notes) as unknown as NoteItem[];

  return notes
    .filter((note) => note.linkedEventId === hit.entityId)
    .map((note) => (
      <Button
        key={note.id}
        label={note.title || 'Untitled'}
        variant="ghost"
        small
        onPress={() => {
          projects.activate(hit.projectId);
          router.push(`/note/${note.id}`);
        }}
        icon={<FileTextIcon size={17} color={colors.accentText} />}
        style={{ alignSelf: 'flex-start' }}
      />
    ));
}

const styles = StyleSheet.create({
  kind: {
    width: 28,
    height: 28,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSoft,
  },
  /** Reaches to the edges of its card. */
  wholeCard: {
    margin: -spacing.lg,
    padding: spacing.lg,
    gap: 2,
    borderRadius: radius.card,
    borderCurve: 'continuous',
  },
});
