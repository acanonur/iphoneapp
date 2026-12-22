/**
 * Starting another project.
 *
 * It takes a name and nothing else. The project is on this phone at once;
 * whether anybody is invited to it, and with that where it is kept online, is a
 * question for later (see invite.tsx).
 */

import { useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MOVE_GROUPS, countMovable, type MoveGroup } from '../../shared/src/transfer.js';
import { count, explain } from '../src/projects/words.js';
import { projects, useStore } from '../src/store/useStore.js';
import { Button, Card, Divider, Field, Muted, Row, Screen, TickBox } from '../src/ui/components.js';
import { spacing, typography } from '../src/ui/theme.js';
import { useBusy } from '../src/util/useBusy.js';

const WHAT: Record<MoveGroup, [one: string, many: string]> = {
  plans: ['plan', 'plans'],
  todos: ['to-do', 'to-dos'],
  shopping: ['thing to buy', 'things to buy'],
  chores: ['chore', 'chores'],
  notes: ['note', 'notes'],
  links: ['link', 'links'],
  ledgers: ['ledger', 'ledgers'],
};

export default function StartScreen() {
  const router = useRouter();
  const personal = useStore((s) => s.projects.find((project) => project.personal));
  const [name, setName] = useState('');
  const [bring, setBring] = useState<readonly MoveGroup[]>([]);
  const { begin, end } = useBusy();

  const counts = useMemo(() => (personal ? countMovable(personal.entities) : null), [personal]);
  const offered = MOVE_GROUPS.filter((group) => counts && counts[group] > 0);

  const toggle = (group: MoveGroup) =>
    setBring((chosen) =>
      chosen.includes(group) ? chosen.filter((other) => other !== group) : [...chosen, group],
    );

  function start() {
    if (!name.trim() || !begin()) return;
    try {
      projects.start(name, { bring });
    } catch (error) {
      end();
      Alert.alert('Could not start it', explain(error));
      return;
    }
    router.dismissTo('/');
  }

  return (
    <Screen scroll>
      <Field
        label="What is it for?"
        placeholder="Home, a trip, a wedding…"
        value={name}
        onChangeText={setName}
        // With something to bring along, there is still a question to answer below.
        onSubmitEditing={offered.length > 0 ? undefined : start}
        returnKeyType="done"
        maxLength={100}
        autoFocus
      />

      {offered.length > 0 ? (
        <View style={{ marginTop: spacing.sm }}>
          <Text style={[typography.subheading, { marginBottom: spacing.xs }]}>Bring something along?</Text>
          <Muted style={{ marginBottom: spacing.sm }}>
            What you tick moves here from Personal. The rest stays where only you can see it.
          </Muted>
          <Card style={{ paddingVertical: spacing.xs }}>
            {offered.map((group, index) => (
              <View key={group}>
                {index > 0 ? <Divider style={{ marginVertical: 0 }} /> : null}
                <Pressable
                  onPress={() => toggle(group)}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: bring.includes(group) }}
                  style={{ paddingVertical: spacing.sm }}
                >
                  <Row gap={spacing.md}>
                    <View aria-hidden>
                      <TickBox
                        label={count(counts![group], ...WHAT[group])}
                        checked={bring.includes(group)}
                        onPress={() => toggle(group)}
                      />
                    </View>
                    <Text style={[typography.body, { flex: 1 }]}>{count(counts![group], ...WHAT[group])}</Text>
                  </Row>
                </Pressable>
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      <Button label="Start" block disabled={!name.trim()} onPress={start} style={{ marginTop: spacing.lg }} />
      <Muted style={{ marginTop: spacing.sm }}>
        It is only on this phone until you invite somebody, which you can do at any time.
      </Muted>
    </Screen>
  );
}
