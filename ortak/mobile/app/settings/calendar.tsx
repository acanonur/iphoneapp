/**
 * What this phone does with a project's plans and to-dos: copy them into its
 * own calendar and reminders, and tell the others when its owner is busy.
 *
 * Permission is only asked for in answer to a tap that needs it.
 */

import { Fragment, useCallback, useState, type ReactNode } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { CalendarSettings } from '../../../shared/src/calendarWork.js';
import { isShared } from '../../../shared/src/projects.js';
import {
  askForCalendar,
  askForReminders,
  listCalendars,
  listReminderLists,
  mayUseCalendar,
  phoneReminders,
  type Choice,
} from '../../src/calendar/deviceCalendar.js';
import { lookAgain } from '../../src/calendar/useDeviceCopies.js';
import { projects, useStore } from '../../src/store/useStore.js';
import { Button, Card, Divider, Muted, Row, Screen, Tag, TickBox } from '../../src/ui/components.js';
import { CheckIcon } from '../../src/ui/icons.js';
import { colors, spacing, typography } from '../../src/ui/theme.js';

const REMINDERS: { minutes: number | null; label: string }[] = [
  { minutes: null, label: 'Never' },
  { minutes: 10, label: '10 min before' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hour' },
  { minutes: 1440, label: '1 day' },
];

export default function CalendarSettingsScreen() {
  const project = useStore((s) => s.project);
  const several = useStore((s) => s.projects.length > 1);
  const { settings } = project.phone;

  // Null as long as Hane may not look.
  const [calendars, setCalendars] = useState<Choice[] | null>(null);
  const [lists, setLists] = useState<Choice[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      let current = true;
      void (async () => {
        const found = (await mayUseCalendar()) ? await listCalendars() : null;
        const foundLists = (await phoneReminders?.allowed()) ? await listReminderLists() : null;
        if (!current) return;
        setCalendars(found);
        setLists(foundLists);
      })();
      return () => {
        current = false;
      };
    }, []),
  );

  async function showCalendars() {
    if (!(await askForCalendar())) return;
    // On a new phone, what was chosen on the old one can be found again now.
    lookAgain();
    setCalendars(await listCalendars());
  }

  async function showLists() {
    if (!(await askForReminders())) return;
    lookAgain();
    setLists(await listReminderLists());
  }

  function change(patch: Partial<CalendarSettings>) {
    const latest = projects.get(project.id);
    if (latest) projects.setOnThisPhone(project.id, { settings: { ...latest.phone.settings, ...patch } });
  }

  const counting = settings.availabilityCalendarIds;
  /** Without those that are switched off in the calendar app, unless they were chosen before. */
  const listed = (...chosen: (string | null)[]): Choice[] =>
    calendars?.filter((calendar) => !calendar.hidden || chosen.includes(calendar.id)) ?? [];
  // Ticked on another phone, or deleted from this one since.
  const missing = calendars ? counting.filter((id) => !calendars.some((calendar) => calendar.id === id)) : [];

  return (
    <Screen scroll>
      {several ? (
        <Muted style={{ marginBottom: spacing.md }}>
          This is about {project.name}. Every project has its own choices.
        </Muted>
      ) : null}

      <Text style={[typography.heading, { marginBottom: spacing.xs }]}>Copy plans into</Text>
      <Muted style={{ marginBottom: spacing.sm }}>
        Whatever you choose passes them on to your other devices. Changing a plan there does not change
        it in Hane.
      </Muted>
      {calendars === null ? (
        <Button
          label="Choose a calendar"
          variant="secondary"
          onPress={() => void showCalendars()}
          style={{ alignSelf: 'flex-start' }}
        />
      ) : (
        <Picker
          choices={listed(settings.calendarId).filter((calendar) => calendar.writable)}
          chosen={settings.calendarId}
          onChoose={(calendarId) => change({ calendarId })}
        />
      )}
      {calendars && listed(settings.calendarId, ...counting).length < calendars.length ? (
        <Muted style={{ marginTop: spacing.sm }}>
          Calendars that are switched off in your calendar app are not listed: Hane cannot see what is in them.
        </Muted>
      ) : null}
      {settings.calendarId === null && project.phone.calendarCopies.length > 0 ? (
        <Muted>What has been copied already stays in your calendar.</Muted>
      ) : null}

      {settings.calendarId ? (
        <View style={{ marginTop: spacing.md }}>
          <Text style={[typography.subheading, { marginBottom: spacing.sm }]}>Remind me</Text>
          <Row style={{ flexWrap: 'wrap' }} gap={spacing.xs}>
            {REMINDERS.map(({ minutes, label }) => (
              <Tag
                key={label}
                label={label}
                selected={settings.defaultReminderMinutes === minutes}
                onPress={() => change({ defaultReminderMinutes: minutes })}
              />
            ))}
          </Row>
        </View>
      ) : null}

      {isShared(project) ? (
        <View style={{ marginTop: spacing.xl }}>
          <Text style={[typography.heading, { marginBottom: spacing.xs }]}>Show when you are busy</Text>
          <Muted style={{ marginBottom: spacing.sm }}>
            Tick the calendars that count. Everyone in {project.name} then sees when you are busy over the
            next two months, and “Find a time for us” works around it. Plans copied there from your other
            projects count too, without their names.
          </Muted>
          {calendars === null ? (
            <Button
              label="Choose calendars"
              variant="secondary"
              onPress={() => void showCalendars()}
              style={{ alignSelf: 'flex-start' }}
            />
          ) : (
            <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
              {listed(...counting).map((calendar, index) => {
                const counts = counting.includes(calendar.id);
                const toggle = () =>
                  change({
                    availabilityCalendarIds: counts
                      ? counting.filter((id) => id !== calendar.id)
                      : [...counting, calendar.id],
                  });
                return (
                  <Fragment key={calendar.id}>
                    {index > 0 ? <Divider style={{ marginVertical: 0 }} /> : null}
                    <Option choice={calendar} role="checkbox" checked={counts} onPress={toggle}>
                      <TickBox label={calendar.title} checked={counts} onPress={toggle} />
                    </Option>
                  </Fragment>
                );
              })}
              {missing.length > 0 ? (
                <>
                  <Divider style={{ marginVertical: 0 }} />
                  <Row style={{ paddingVertical: spacing.md }} gap={spacing.md}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={typography.body}>Not on this phone</Text>
                      <Text style={typography.tiny}>
                        You ticked {missing.length === 1 ? 'a calendar' : `${missing.length} calendars`} that Hane
                        cannot find here.
                      </Text>
                    </View>
                    <TickBox
                      label="Not on this phone"
                      checked
                      onPress={() =>
                        change({ availabilityCalendarIds: counting.filter((id) => !missing.includes(id)) })
                      }
                    />
                  </Row>
                </>
              ) : null}
              <Divider style={{ marginVertical: 0 }} />
              <Row style={{ paddingVertical: spacing.md }} gap={spacing.md}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={typography.body}>Also show what it is</Text>
                  <Text style={typography.tiny}>
                    {settings.shareBusyTitles
                      ? 'They can read the titles.'
                      : 'They only see that you are busy.'}
                  </Text>
                </View>
                <Switch
                  value={settings.shareBusyTitles}
                  onValueChange={(shareBusyTitles) => change({ shareBusyTitles })}
                  trackColor={{ true: colors.accent, false: colors.divider }}
                  accessibilityLabel="Also show what it is"
                />
              </Row>
            </Card>
          )}
        </View>
      ) : null}

      {phoneReminders ? (
        <View style={{ marginTop: spacing.xl }}>
          <Text style={[typography.heading, { marginBottom: spacing.xs }]}>Copy to-dos into Reminders</Text>
          <Muted style={{ marginBottom: spacing.sm }}>
            Siri and your watch can see them there. Ticking one off there does not tick it off in Hane.
          </Muted>
          {lists === null ? (
            <Button
              label="Choose a list"
              variant="secondary"
              onPress={() => void showLists()}
              style={{ alignSelf: 'flex-start' }}
            />
          ) : (
            <Picker
              choices={lists}
              chosen={settings.reminderListId}
              onChoose={(reminderListId) => change({ reminderListId })}
            />
          )}
        </View>
      ) : null}
    </Screen>
  );
}

/** One of several, or none. */
function Picker({
  choices,
  chosen,
  onChoose,
}: {
  choices: readonly Choice[];
  chosen: string | null;
  onChoose: (id: string | null) => void;
}) {
  const gone = chosen !== null && !choices.some((choice) => choice.id === chosen);
  const tick = <CheckIcon size={18} color={colors.accent} />;

  return (
    <>
      {gone ? <Muted style={{ marginBottom: spacing.sm }}>The one you chose is not there any more.</Muted> : null}
      <Card style={{ paddingVertical: spacing.xs, gap: 0 }}>
        <Pressable
          onPress={() => onChoose(null)}
          accessibilityRole="radio"
          accessibilityState={{ checked: chosen === null }}
          style={{ paddingVertical: spacing.md }}
        >
          <Row gap={spacing.md}>
            <Text style={[typography.body, { flex: 1 }]}>Do not copy</Text>
            {chosen === null ? tick : null}
          </Row>
        </Pressable>
        {choices.map((choice) => (
          <Fragment key={choice.id}>
            <Divider style={{ marginVertical: 0 }} />
            <Option
              choice={choice}
              role="radio"
              checked={choice.id === chosen}
              onPress={() => onChoose(choice.id)}
            >
              {choice.id === chosen ? tick : null}
            </Option>
          </Fragment>
        ))}
      </Card>
    </>
  );
}

function Option({
  choice,
  role,
  checked,
  onPress,
  children,
}: {
  choice: Choice;
  role: 'radio' | 'checkbox';
  checked: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole={role}
      accessibilityState={{ checked }}
      style={{ paddingVertical: spacing.md }}
    >
      <Row gap={spacing.md}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: choice.color }} />
        <View style={{ flex: 1 }}>
          <Text style={typography.body} numberOfLines={1}>
            {choice.title}
          </Text>
          <Text style={typography.tiny} numberOfLines={1}>
            {choice.hidden ? 'Switched off in your calendar app' : choice.account}
          </Text>
        </View>
        {children}
      </Row>
    </Pressable>
  );
}
