import { Badge } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';

export type Unavailability = Outputs['resourceUnavailability']['list']['items'][number];

export const AVAILABILITY_KINDS = ['leave', 'maintenance', 'inspection', 'other'] as const;
export const OPEN_STATUSES = ['active', 'pending_resolution', 'advisory'] as const;

export const useAvailabilityLabels = () => {
  const { t } = useTranslation('tms');

  return {
    kinds: {
      leave: t('Staff leave'),
      maintenance: t('Vehicle maintenance'),
      inspection: t('Vehicle inspection'),
      other: t('Other unavailability'),
    },
    statuses: {
      active: t('Unavailable'),
      pending_resolution: t('Pending resolution'),
      advisory: t('Advisory'),
      cancelled: t('Cancelled'),
      resolved: t('Resolved'),
    },
  };
};

export const AvailabilityBadge = ({ status }: { status: Unavailability['status'] }) => {
  const { statuses } = useAvailabilityLabels();

  return (
    <Badge
      className="max-w-full whitespace-normal wrap-anywhere"
      variant={status === 'active' || status === 'pending_resolution' ? 'warning' : 'secondary'}
    >
      {statuses[status]}
    </Badge>
  );
};
