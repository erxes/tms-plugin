import {
  IconAlertTriangle,
  IconExternalLink,
  IconEye,
  IconInfoCircle,
  type Icon,
} from '@tabler/icons-react';
import { Badge, buttonVariants } from 'erxes-ui';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useChannelLink } from '@/channels/useChannel.ts';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { tourPath } from '~/lib/recordNavigation.ts';
import type { Facts, Lacks } from './steps.ts';

/** What the step lacks, after why it matters: `Recommended · Category`. The rest, on hover. */
const Gaps = ({
  title,
  names,
  most = names.length,
  icon: GapsIcon,
  ...props
}: {
  title: string;
  names: string[];
  /** How many are named; the others are counted. */
  most?: number;
  icon: Icon;
} & Pick<ComponentProps<typeof Badge>, 'variant' | 'role'>) => {
  const { t } = useTranslation('tms');

  if (!names.length) return null;

  const all = names.map((name) => t(name));
  const more = all.length - most;

  return (
    <Badge
      {...props}
      title={`${title}: ${all.join(', ')}`}
      className="h-auto min-h-6 min-w-0 whitespace-normal"
    >
      <GapsIcon aria-hidden />
      <span>
        <span className="max-sm:sr-only">{title} · </span>
        {all.slice(0, most).join(', ')}
        {more > 0 && ` +${more}`}
      </span>
    </Badge>
  );
};

/** The builder's page header: all that is said about the tour and the open step. */
export const BuilderHeader = ({
  facts: { tour, state },
  lacks: { required, recommended },
}: {
  facts: Facts;
  lacks: Lacks;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const link = useChannelLink();

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:flex-1 sm:justify-end">
        <StatusBadge status={tour.status} />
        {!can('tms.tour.manage') && (
          <Badge
            variant="muted"
            title={t(
              'You can look at this tour. Changing it needs the right to create and change tours.',
            )}
          >
            <IconEye aria-hidden />
            {t('View only')}
          </Badge>
        )}
        <Gaps
          role="note"
          variant="destructive"
          icon={IconAlertTriangle}
          title={t('Needed to publish')}
          names={required}
        />
        <Gaps
          variant="info"
          icon={IconInfoCircle}
          title={t('Recommended')}
          names={recommended}
          most={2}
        />
      </div>
      {state.changed.length > 0 && <Badge variant="warning">{t('Not published yet')}</Badge>}
      <Link
        to={link(tourPath(tour.id))}
        title={t('Open tour')}
        className={buttonVariants({ variant: 'outline' })}
      >
        <IconExternalLink />
        <span className="max-sm:sr-only">{t('Open tour')}</span>
      </Link>
    </div>
  );
};
