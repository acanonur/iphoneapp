/**
 * Search across everything at once — the answer to "where did we write that
 * down?" when nobody remembers whether it was a note, a message or a link, or
 * which project it was in.
 */

import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import type { ChatArchive } from '../../shared/src/chatArchive.js';
import { searchProjects, type ProjectHit } from '../../shared/src/search.js';
import type { EntityKind } from '../../shared/src/types.js';
import { count, saidIn } from '../src/projects/words.js';
import { projects, useStore } from '../src/store/useStore.js';
import { Card, Tag, Field, Muted, Row, Screen } from '../src/ui/components.js';
import { colors, relativeDay, spacing, typography } from '../src/ui/theme.js';

const FILTERS: { label: string; kinds: EntityKind[] | undefined }[] = [
  { label: 'Everything', kinds: undefined },
  { label: 'Plans', kinds: ['events'] },
  { label: 'To-dos', kinds: ['tasks', 'chores'] },
  { label: 'Notes', kinds: ['notes'] },
  { label: 'Links', kinds: ['links'] },
  { label: 'Messages', kinds: ['archiveMessages'] },
  { label: 'Money', kinds: ['expenses', 'trips'] },
];

const KIND_LABELS: Partial<Record<EntityKind, string>> = {
  events: '📅 Plan',
  notes: '📝 Note',
  tasks: '✅ To-do',
  chores: '🧹 Chore',
  shoppingItems: '🛒 Shopping',
  links: '🔗 Link',
  archiveMessages: '💬 Message',
  trips: '💶 Ledger',
  expenses: '💶 Expense',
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

export default function SearchScreen() {
  const all = useStore((s) => s.projects);
  const router = useRouter();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(0);
  const [results, setResults] = useState<Results | null>(null);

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
          params: { name: hit.title, project: hit.projectId },
        });
      case 'trips':
        return router.push(`/trip/${hit.entityId}`);
      case 'expenses': {
        const expense = projects.get(hit.projectId)?.entities.expenses[hit.entityId];
        return expense ? router.push(`/trip/${String(expense.tripId)}`) : undefined;
      }
      case 'events':
        return router.dismissTo('/(tabs)/calendar');
      case 'tasks':
        return router.dismissTo({ pathname: '/(tabs)/lists', params: { half: 'todo' } });
      case 'chores':
        return router.dismissTo({ pathname: '/(tabs)/lists', params: { half: 'chores' } });
      case 'shoppingItems':
        return router.dismissTo({ pathname: '/(tabs)/lists', params: { half: 'shopping' } });
      case 'links':
        return router.dismissTo({ pathname: '/(tabs)/notes', params: { half: 'links' } });
      default:
        return undefined;
    }
  }

  const projectName = (hit: ProjectHit) =>
    all.length > 1 && hit.kind !== 'archiveMessages'
      ? all.find((project) => project.id === hit.projectId)?.name
      : undefined;

  return (
    <Screen scroll>
      <Field
        placeholder="Search everything"
        value={query}
        onChangeText={setQuery}
        autoFocus
        autoCapitalize="none"
        hint="Accents do not matter — “sut” finds “süt”."
      />

      <Row style={{ flexWrap: 'wrap', marginBottom: spacing.md }} gap={spacing.xs}>
        {FILTERS.map((option, index) => (
          <Tag
            key={option.label}
            label={option.label}
            selected={filter === index}
            onPress={() => setFilter(index)}
          />
        ))}
      </Row>

      {query.trim() && !results ? <ActivityIndicator color={colors.accent} /> : null}

      {results?.incomplete ? (
        <Card style={{ borderColor: colors.accent }}>
          <Muted>
            Chats that are kept on a server could not be searched just now. Everything else is here.
          </Muted>
        </Card>
      ) : null}

      {results && results.hits.length === 0 ? <Muted>Nothing matches “{query.trim()}”.</Muted> : null}

      {results && results.hits.length > 0 ? (
        <Text style={[typography.tiny, { marginBottom: spacing.sm }]}>
          {results.more ? `The first ${results.hits.length} results` : count(results.hits.length, 'result')}
        </Text>
      ) : null}

      {results?.hits.map((hit) => (
        <Card key={`${hit.projectId}-${hit.kind}-${hit.entityId}`} onPress={() => open(hit)}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={typography.tiny}>
              {[KIND_LABELS[hit.kind], projectName(hit)].filter(Boolean).join(' · ')}
            </Text>
            <Text style={typography.tiny}>{relativeDay(hit.sortAt)}</Text>
          </Row>
          <Text style={[typography.subheading, { marginTop: spacing.xs }]} numberOfLines={1}>
            {hit.kind === 'archiveMessages' ? saidIn(hit) : hit.title || '(untitled)'}
          </Text>
          {hit.snippet ? (
            <Text style={[typography.small, { marginTop: spacing.xs }]} numberOfLines={3}>
              {hit.snippet.replace(/⟦|⟧/g, '')}
            </Text>
          ) : null}
          {hit.context && hit.kind !== 'archiveMessages' ? (
            <Text style={typography.tiny}>{hit.context}</Text>
          ) : null}
        </Card>
      ))}

      {query.trim() ? null : (
        <View style={{ marginTop: spacing.lg }}>
          <Muted>
            One box over every plan, note, to-do, shopping item, saved link and archived WhatsApp
            message{all.length > 1 ? ', in all your projects' : ''}.
          </Muted>
        </View>
      )}
    </Screen>
  );
}
