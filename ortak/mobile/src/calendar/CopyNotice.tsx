/**
 * Below the plans or to-dos that can be copied into the phone's own apps: says
 * so when that does not work, and offers it where nobody has chosen a calendar.
 */

import { Linking, Text } from 'react-native';
import { useRouter } from 'expo-router';
import type { CopyTrouble } from '../../../shared/src/deviceCopies.js';
import { Offer } from '../projects/Notices.js';
import { useStore } from '../store/useStore.js';
import { Button, NoticeCard } from '../ui/components.js';
import { spacing, typography } from '../ui/theme.js';
import { askForCalendar, askForReminders } from './deviceCalendar.js';
import { useCopyTrouble } from './useDeviceCopies.js';

const TROUBLES: {
  calendar: Record<CopyTrouble, string>;
  reminders: Partial<Record<CopyTrouble, string>>;
} = {
  calendar: {
    permission: 'Hane may not use your calendar any more, so new plans are not copied into it.',
    gone: 'The calendar that your plans were copied into is gone.',
    hidden:
      'The calendar that your plans are copied into is switched off in your calendar app, so Hane cannot see what is in it. Switch it on there, or choose another.',
    failed: 'Some plans could not be copied into your calendar. Hane tries again when you next open it.',
  },
  reminders: {
    permission: 'Hane may not use your reminders any more, so new to-dos are not copied into them.',
    gone: 'The list that your to-dos were copied into is gone.',
    failed: 'Some to-dos could not be copied into Reminders. Hane tries again when you next open it.',
  },
};

export function CopyNotice({ kind }: { kind: 'calendar' | 'reminders' }) {
  const router = useRouter();
  const trouble = useCopyTrouble(kind);
  const chosen = useStore((s) => s.project.phone.settings.calendarId !== null);
  const isCalendar = kind === 'calendar';

  async function choose() {
    if (await (isCalendar ? askForCalendar() : askForReminders())) router.push('/settings/calendar');
  }

  if (trouble) {
    const refused = trouble === 'permission';
    return (
      <NoticeCard kicker={isCalendar ? 'Your phone’s calendar' : 'Reminders'} style={{ marginTop: spacing.xl }}>
        <Text style={typography.body}>{TROUBLES[kind][trouble]}</Text>
        <Button
          label={refused ? 'Open Settings' : `Choose another ${isCalendar ? 'calendar' : 'list'}`}
          variant="secondary"
          onPress={() => void (refused ? Linking.openSettings() : choose())}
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
      body="Hane can copy your plans into Apple Calendar, Google or Outlook, whichever you use, and keep them up to date there."
    >
      <Button label="Choose a calendar" variant="secondary" block onPress={() => void choose()} />
    </Offer>
  );
}
