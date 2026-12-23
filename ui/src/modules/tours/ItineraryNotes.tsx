import { IconPencil, IconRoute } from '@tabler/icons-react';
import { Button, Empty } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { complete, unwritten } from './itinerarySaving.ts';

type Version = Outputs['itineraries']['get'];

export const LengthNote = ({ count, duration }: { count: number; duration: number }) => {
  const { t } = useTranslation('tms');

  if (count === duration) return null;

  return (
    <p role="note" className="mb-3 text-sm text-warning-text">
      {t(
        'The itinerary has {{count}} days and the tour is set to {{duration}}. Match the length in Basic information.',
        { count, duration },
      )}
    </p>
  );
};

/** What a saved itinerary still lacks before it can go out with the tour, in plain words. */
export const Unfinished = ({
  version,
  tour,
  showMissing = true,
}: {
  version: Version;
  tour: Tour;
  showMissing?: boolean;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const days = unwritten(version, tour);

  if (showMissing && days.length)
    return (
      <p role="note" className="text-sm text-muted-foreground">
        {t(
          'Not written yet: day {{days}}. Save as you go; travellers see the itinerary once every day is written.',
          {
            days: days.join(', '),
          },
        )}
      </p>
    );

  if (complete(version, tour) && version.days.length > 0 && !can('tms.tour.publish'))
    return (
      <p role="note" className="text-sm text-muted-foreground">
        {t('Saved. A member who may publish tours finishes it by saving it too.')}
      </p>
    );

  return null;
};

/** A tour before its first itinerary: what one is, and the button that starts it. */
export const NoItinerary = ({ busy, onStart }: { busy: boolean; onStart: () => void }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <Empty variant="outline">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconRoute />
        </Empty.Media>
        <Empty.Title>{t('No itinerary yet')}</Empty.Title>
        <Empty.Description>
          {t(
            'Write each day of the tour: what happens, where travellers stay and what they eat. They see it once you publish.',
          )}
        </Empty.Description>
      </Empty.Header>
      {can('tms.tour.manage') && (
        <Empty.Content>
          <Button disabled={busy} onClick={onStart}>
            <IconPencil />
            {t('Start itinerary')}
          </Button>
        </Empty.Content>
      )}
    </Empty>
  );
};

/** Someone else saved the itinerary while this member was editing it. */
export const Stale = ({ busy, onReload }: { busy: boolean; onReload: () => void }) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-warning-text">
        {t('Saved days or photos have changed. Keep a copy of your edits before reloading.')}
      </p>
      <Button type="button" variant="outline" disabled={busy} onClick={onReload}>
        {t('Reload saved days')}
      </Button>
    </div>
  );
};
