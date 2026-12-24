/**
 * Below the plans or to-dos that can be copied into the phone's own apps: says
 * so when that does not work, or when the others cannot be told about busy
 * times, and offers it where nobody has chosen a calendar.
 */

import { Text } from 'react-native';
import { useRouter } from 'expo-router';
import type { CopyTrouble, CopyWhat } from '../../../shared/src/deviceCopies.js';
import { Offer } from '../projects/Notices.js';
import { useStore } from '../store/useStore.js';
import { Button, NoticeCard } from '../ui/components.js';
import { spacing, typography } from '../ui/theme.js';
import { askForCalendar, askForReminders } from './deviceCalendar.js';
import { lookAgain, useCopyTrouble } from './useDeviceCopies.js';

const TROUBLES: Record<CopyWhat, Partial<Record<CopyTrouble, string>>> = {
  calendar: {
    permission: 'Mandalina may not use your calendar, so new plans are not copied into it.',
    gone: 'The calendar that your plans were copied into is gone.',
    hidden:
      'The calendar that your plans are copied into is switched off in your calendar app, so Mandalina cannot see what is in it. Switch it on there, or choose another.',
    failed: 'Some plans could not be copied into your calendar. Mandalina tries again when you next open it.',
  },
  reminders: {
    permission: 'Mandalina may not use your reminders, so new to-dos are not copied into them.',
    gone: 'The list that your to-dos were copied into is gone.',
    failed: 'Some to-dos could not be copied into Reminders. Mandalina tries again when you next open it.',
  },
  busy: {
    permission: 'Mandalina may not use your calendar, so the others are no longer told when you are busy.',
    gone: 'A calendar you ticked is not on this phone, so the others no longer see all the times you are busy.',
  },
};

export function CopyNotice({ kind }: { kind: 'calendar' | 'reminders' }) {
  const router = useRouter();
  const copyTrouble = useCopyTrouble(kind);
  const busyTrouble = useCopyTrouble('busy');
  const chosen = useStore((s) => s.project.phone.settings.calendarId !== null);
  const isCalendar = kind === 'calendar';

  // Says how to allow it where the phone does not ask any more.
  const mayUse = isCalendar ? askForCalendar : askForReminders;
  async function choose() {
    if (await mayUse()) router.push('/settings/calendar');
  }
  async function allow() {
    if (await mayUse()) lookAgain();
  }

  const trouble = copyTrouble ?? (isCalendar ? busyTrouble : null);
  if (trouble) {
    const what = copyTrouble ? kind : 'busy';
    const others = what === 'busy' ? 'Choose calendars' : `Choose another ${isCalendar ? 'calendar' : 'list'}`;
    return (
      <NoticeCard kicker={isCalendar ? 'Your phone’s calendar' : 'Reminders'}>
        <Text style={typography.body}>{TROUBLES[what][trouble]}</Text>
        <Button
          label={trouble === 'permission' ? 'Allow it' : others}
          variant="secondary"
          onPress={() => void (trouble === 'permission' ? allow() : choose())}
          style={{ marginTop: spacing.sm }}
        />
      </NoticeCard>
    );
  }

  if (chosen || !isCalendar) return null;
  return (
    <Offer
      hint="calendar"
      title="See these in your phone’s calendar too"
      body="Mandalina can copy your plans into Apple Calendar, Google or Outlook, whichever you use, and keep them up to date there."
    >
      <Button label="Choose a calendar" variant="secondary" block onPress={() => void choose()} />
    </Offer>
  );
}
