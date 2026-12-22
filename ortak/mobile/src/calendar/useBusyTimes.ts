import { useMemo } from 'react';
import type { BusyInterval } from '../../../shared/src/availability.js';
import type { BusyBlock, EventItem } from '../../../shared/src/types.js';
import { useRecords, useStore } from '../store/useStore.js';

/**
 * When the people in this project are busy, as far as this phone knows.
 *
 * That is what everybody shares from their own calendar, and on top of it the
 * plans this person has in other projects. What those are is only ever said
 * here: nobody else in the project gets to know it.
 *
 * Whole days are left out: somebody's birthday does not take up the evening.
 */
export function useBusyTimes(): {
  shared: BusyInterval[];
  elsewhere: (BusyInterval & Pick<EventItem, 'id' | 'title'> & { projectId: string })[];
} {
  const projects = useStore((state) => state.projects);
  const { id, user } = useStore((state) => state.project);
  const blocks = useRecords<BusyBlock>('busyBlocks');

  const elsewhere = useMemo(
    () =>
      projects
        .filter((project) => project.id !== id)
        .flatMap((project) =>
          (Object.values(project.entities.events) as unknown as EventItem[])
            .filter((event) => !event.allDay)
            .map((event) => ({
              id: event.id,
              title: event.title,
              projectId: project.id,
              ownerId: user.id,
              startsAt: event.startsAt,
              endsAt: event.endsAt,
              label: event.title,
            })),
        ),
    [projects, id, user.id],
  );

  const shared = useMemo(() => {
    // A plan from another project is in this person's calendar too, and so
    // among what they share. Once is enough.
    const known = new Set(elsewhere.map((plan) => `${plan.startsAt}-${plan.endsAt}`));
    return blocks
      .filter((block) => !block.allDay)
      .filter((block) => block.ownerId !== user.id || !known.has(`${block.startsAt}-${block.endsAt}`))
      .map(({ ownerId, startsAt, endsAt, label }) => ({ ownerId, startsAt, endsAt, label }));
  }, [blocks, elsewhere, user.id]);

  return { shared, elsewhere };
}
