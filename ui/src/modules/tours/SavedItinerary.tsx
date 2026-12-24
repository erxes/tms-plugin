import { IconPencil } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { ItineraryOverview } from './ItineraryOverview.tsx';

/** The itinerary to read, with the button that starts an edit for a member who may. */
export const SavedItinerary = ({
  version,
  picker,
  busy,
  error,
  onStart,
}: {
  version: Outputs['itineraries']['get'];
  picker: ReactNode;
  busy: boolean;
  error: Error | null;
  onStart: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <section className="flex flex-col gap-3">
      {can('tms.tour.manage') && (
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 basis-64">{picker}</div>
          <Button className="ml-auto" disabled={busy} onClick={onStart}>
            <IconPencil />
            {t('Edit itinerary')}
          </Button>
        </div>
      )}
      <ErrorText error={error} />
      <ItineraryOverview version={version} />
    </section>
  );
};
