/**
 * What somebody ought to know about the project on screen, and the cards that
 * offer a next step. Both appear on Today.
 */

import type { ReactNode } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { PROJECT_KINDS, isShared, pendingCount } from '../../../shared/src/projects.js';
import { lettingGo } from '../calendar/useDeviceCopies.js';
import { projects, useStore } from '../store/useStore.js';
import { Button, Card, Muted, NoticeCard, Row } from '../ui/components.js';
import { CloseIcon } from '../ui/icons.js';
import { colors, spacing, typography } from '../ui/theme.js';
import { count } from './words.js';

export function ProjectNotices() {
  const project = useStore((state) => state.project);
  const link = useStore((state) => state.link);
  const saveFailed = useStore((state) => state.saveFailed);
  const unreadable = useStore((state) => state.unreadable);
  const waiting = pendingCount(project);

  return (
    <>
      {saveFailed ? (
        <NoticeCard kicker="This phone is full" style={{ borderColor: colors.danger }}>
          Hane cannot save anything new. Make some room, and keep Hane open until this message is gone.
        </NoticeCard>
      ) : null}

      {unreadable > 0 ? (
        <NoticeCard kicker={`${count(unreadable, 'project')} could not be opened`}>
          Nothing has been deleted. A newer version of Hane may be able to open it.
        </NoticeCard>
      ) : null}

      {link.shutOut ? <ShutOut /> : null}

      {project.share?.refused ? (
        <NoticeCard kicker="Not everything was shared">
          <Text style={typography.body}>{project.share.refused}</Text>
          <Button
            label="OK"
            variant="secondary"
            onPress={() => projects.noted(project.id)}
            style={{ marginTop: spacing.sm, alignSelf: 'flex-start' }}
          />
        </NoticeCard>
      ) : null}

      {!link.shutOut && link.problem ? (
        <NoticeCard kicker="This project is not up to date">{link.problem}</NoticeCard>
      ) : null}

      {isShared(project) && !link.shutOut && !link.online ? (
        <Card>
          <Muted>{link.outage ? outageNotice(waiting) : offlineNotice(waiting)}</Muted>
        </Card>
      ) : null}
    </>
  );
}

const offlineNotice = (waiting: number): string =>
  waiting > 0
    ? `No connection right now. ${count(waiting, 'change')} will be sent as soon as there is one.`
    : 'No connection right now. This is how things were when you last had one.';

const outageNotice = (waiting: number): string =>
  waiting > 0
    ? `Sharing has a problem right now. It is not your connection. ${count(waiting, 'change')} will be sent once it works again.`
    : 'Sharing has a problem right now. It is not your connection. This is how things were when it last worked.';

/** The project has gone on without this phone, or has gone altogether. */
function ShutOut() {
  const project = useStore((state) => state.project);

  return (
    <NoticeCard kicker="You are not in this project any more" style={{ borderColor: colors.accent }}>
      <Text style={typography.body}>
        Somebody took you out, or it was deleted. What was in it is still on this phone.
      </Text>
      <Row style={{ marginTop: spacing.sm, flexWrap: 'wrap' }}>
        <Button label="Keep a copy" variant="secondary" onPress={() => projects.keepAsOwn(project.id)} />
        <Button
          label="Remove it"
          variant="ghost"
          onPress={() =>
            Alert.alert(`Remove ${project.name}?`, 'It goes from this phone for good.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Remove',
                style: 'destructive',
                onPress: () => void lettingGo(project, () => projects.forget(project.id)),
              },
            ])
          }
          style={{ paddingHorizontal: spacing.md }}
        />
      </Row>
    </NoticeCard>
  );
}

/** A card that offers something and can be told not to. */
export function Offer({
  hint,
  title,
  body,
  children,
}: {
  /** Remembered once closed. */
  hint: string;
  title: string;
  body: string;
  children: ReactNode;
}) {
  const closed = useStore((state) => state.closedHints.includes(hint));
  if (closed) return null;

  return (
    <Card style={{ marginTop: spacing.xl }}>
      <Row style={{ alignItems: 'flex-start' }}>
        <Text style={[typography.subheading, { flex: 1 }]}>{title}</Text>
        <Pressable
          onPress={() => projects.closeHint(hint)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Not now"
        >
          <CloseIcon size={18} color={colors.textMuted} />
        </Pressable>
      </Row>
      <Text style={typography.small}>{body}</Text>
      <View style={{ marginTop: spacing.sm, gap: spacing.sm }}>{children}</View>
    </Card>
  );
}

/** How much has to be in Personal before it is time to talk about projects. */
const SETTLED_IN = 3;

/**
 * The next step, whichever that is: a project to share, somebody to share it
 * with, or nothing at all.
 *
 * Hane opens as one person's calendar and lists, and has to be that before it
 * is anything else. So whoever is new only gets a way in for an invite they may
 * have been sent, and hears about projects once they have settled in.
 */
export function NextStep() {
  const router = useRouter();
  const project = useStore((state) => state.project);
  const alone = useStore((state) => state.alone);
  const onlyPersonal = useStore((state) => state.projects.length === 1);

  if (project.personal) {
    if (!onlyPersonal) return null;
    const things = PROJECT_KINDS.reduce((sum, kind) => sum + Object.keys(project.entities[kind]).length, 0);
    return things < SETTLED_IN ? (
      <Button
        label="Join with an invite"
        variant="ghost"
        onPress={() => router.push('/join')}
        style={{ marginTop: spacing.xl }}
      />
    ) : (
      <Offer
        hint="start"
        title="Doing something with others?"
        body="Start a project for your home, a trip or a wedding, and invite the people in it. What you have here stays yours alone."
      >
        <Button label="Start a project" variant="secondary" block onPress={() => router.push('/start')} />
        <Button label="Join with an invite" variant="ghost" onPress={() => router.push('/join')} />
      </Offer>
    );
  }

  return alone ? (
    <Offer
      hint={`invite:${project.id}`}
      title={isShared(project) ? 'Nobody else has joined yet' : 'It is just you in here'}
      body={`The people you invite see everything in ${project.name}, and nothing of your other projects.`}
    >
      <Button
        label={isShared(project) ? 'Show the invite' : 'Invite someone'}
        block
        onPress={() => router.push('/invite')}
      />
    </Offer>
  ) : null;
}
