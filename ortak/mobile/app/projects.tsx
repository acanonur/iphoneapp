/** Every project on this phone, and the two ways to get another. */

import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { describeProject } from '../src/projects/words.js';
import { inked, projects, useStore } from '../src/store/useStore.js';
import { Avatars, Button, Card, Muted, Row, Screen } from '../src/ui/components.js';
import { CheckIcon } from '../src/ui/icons.js';
import { colors, spacing, typography } from '../src/ui/theme.js';

export default function ProjectsScreen() {
  const router = useRouter();
  const { projects: all, project: active } = useStore();

  return (
    <Screen scroll>
      {all.map((project) => (
        <Card
          key={project.id}
          onPress={() => {
            projects.activate(project.id);
            router.back();
          }}
          selected={project.id === active.id}
          style={project.id === active.id ? { borderColor: colors.accent } : undefined}
        >
          <Row gap={spacing.md}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={typography.subheading} numberOfLines={1}>
                {project.name}
              </Text>
              <Muted numberOfLines={2}>{describeProject(project, projects.link(project.id))}</Muted>
            </View>
            {project.members.length > 1 ? (
              <Avatars members={inked(project.members)} size={26} ground={colors.surface} />
            ) : null}
            {project.id === active.id ? <CheckIcon size={18} color={colors.accent} /> : null}
          </Row>
        </Card>
      ))}

      <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
        <Button label="Start a project" block onPress={() => router.push('/start')} />
        <Button label="Join with an invite" variant="secondary" block onPress={() => router.push('/join')} />
      </View>
    </Screen>
  );
}
