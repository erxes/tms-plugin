import { IconCircleCheck, IconCircleDashed } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs, Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

type Need = Outputs['tours']['publishCheck'][number]['need'];

/** Moves the tour to `status`; the API checks what publishing and archiving need. */
export const useTourStatus = (tour: Tour) => {
  const setStatus = useMutation(
    orpc.tours.setStatus.mutationOptions(useAfterChange([orpc.tours.key()])),
  );

  return {
    to: (status: Tour['status']) => setStatus.mutate({ id: tour.id, status }),
    pending: setStatus.isPending,
  };
};

/** The price publishing needs, as the tour is priced. */
const PRICE_NEED: Record<Tour['pricingMode'], string> = {
  per_person: 'An adult price',
  per_group: 'A group price',
  on_request: 'No price list: priced on request',
};

/**
 * What publishing needs, ticked off as the tour gets it, with Publish once it has it all. Shown
 * until the tour is published; the API refuses publishing with the same list.
 */
export const PublishChecklist = ({
  tour,
  publication,
}: {
  tour: Tour;
  publication?: { disabled: boolean; confirm: () => void };
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const status = useTourStatus(tour);
  const checks = useQuery(orpc.tours.publishCheck.queryOptions({ input: { id: tour.id } }));

  if (tour.status === 'published') return null;

  const names: Record<Need, string> = {
    description: t('A description'),
    market: t('A market: inbound, outbound or domestic'),
    itinerary: t('A published itinerary'),
    itineraryDays: t('Itinerary days 1 to {{days}}', { days: tour.durationDays }),
    price: t(PRICE_NEED[tour.pricingMode]),
    pictureAlt: t('Alt text on every picture that is not decoration'),
  };

  const rows = checks.data ?? [];
  const noItinerary = rows.some((check) => check.need === 'itinerary' && !check.met);
  const shown = rows.filter((check) => !(noItinerary && check.need === 'itineraryDays'));
  const ready = rows.length > 0 && rows.every((check) => check.met);

  return (
    <PanelSection title={t('Before publishing')}>
      <ErrorText error={checks.error} />
      {checks.isPending ? (
        <Skeleton className="mx-2 h-16" />
      ) : (
        <ul className="flex flex-col gap-1.5 px-2 py-1 text-xs">
          {shown.map((check) => (
            <li key={check.need} className="flex items-center gap-2">
              {check.met ? (
                <IconCircleCheck className="size-4 shrink-0 text-success-text" aria-hidden />
              ) : (
                <IconCircleDashed className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span className={check.met ? undefined : 'text-muted-foreground'}>
                {names[check.need]}
                <span className="sr-only">{check.met ? t('Done') : t('Missing')}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {ready && tour.status === 'draft' && can('tms.tour.publish') && (
        <div className="px-2 py-1">
          <Button
            size="sm"
            disabled={publication?.disabled ?? status.pending}
            onClick={publication?.confirm ?? (() => status.to('published'))}
          >
            {t('Publish')}
          </Button>
        </div>
      )}
    </PanelSection>
  );
};
