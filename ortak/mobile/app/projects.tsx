/** Every project on this phone, and the two ways to get another. */

import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { describeProject } from '../src/projects/words.js';
import { inked, projects, useStore } from '../src/store/useStore.js';
import { Avatars, Button, Card, HereMark, Muted, Row, Screen, useRoomFor } from '../src/ui/components.js';
import { colors, spacing, typography } from '../src/ui/theme.js';

export default function ProjectsScreen() {
  const router = useRouter();
  const { projects: all, project: active } = useStore();
  const words = useRoomFor(140);

  return (
    <Screen scroll gap={spacing.section}>
      <View style={{ gap: 10 }}>
        {all.map((project) => (
          <Card
            key={project.id}
            onPress={() => {
              projects.activate(project.id);
              router.back();
            }}
            selected={project.id === active.id}
          >
            <Row gap={spacing.md}>
              <Row gap={spacing.md} style={{ flex: 1, flexWrap: 'wrap' }}>
                <View style={[words, { gap: 2 }]}>
                  <Text style={typography.subheading}>{project.name}</Text>
                  <Muted>{describeProject(project, projects.link(project.id))}</Muted>
                </View>
                {project.members.length > 1 ? (
                  <Avatars members={inked(project.members)} ground={colors.surface} />
                ) : null}
              </Row>
              {project.id === active.id ? <HereMark /> : null}
            </Row>
          </Card>
        ))}
      </View>

      <View style={{ gap: spacing.sm }}>
        <Button label="Start a project" block onPress={() => router.push('/start')} />
        <Button label="Join with an invite" variant="secondary" block onPress={() => router.push('/join')} />
      </View>
    </Screen>
  );
}
