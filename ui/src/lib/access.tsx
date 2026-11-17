import { IconAlertTriangle, IconArrowLeft, IconLock, IconRefresh } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, Empty } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { orpc } from '~/orpc.ts';
import { reasonsOf } from './mutate.ts';

/** A TMS action: `tms.booking.confirm`. */
export type Action = `tms.${string}`;

/**
 * What the signed-in member may do, from their core roles. The API checks
 * every call again; this only hides what it would refuse.
 */
export const useAccess = () => {
  const { data, error, isPending, refetch } = useQuery(orpc.settings.me.queryOptions());

  const granted = new Set(data?.permissions ?? []);

  return {
    loading: isPending,
    failed: data === undefined ? error : null,
    retry: () => void refetch(),
    readOnly: data?.readOnly ?? false,
    can: (action: Action) => granted.has(action),
  };
};

const cameFromInside = () => {
  const state: unknown = window.history.state;

  return (
    typeof state === 'object' &&
    state !== null &&
    'idx' in state &&
    typeof state.idx === 'number' &&
    state.idx > 0
  );
};

export interface WayOut {
  to: string;
  name: string;
}

export const AccessFailed = ({ error, retry }: { error: Error; retry: () => void }) => {
  const { t } = useTranslation('tms');

  return (
    <Empty className="h-full">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconAlertTriangle />
        </Empty.Media>
        <Empty.Title>{t('access-unknown', 'Couldn’t check what you can open')}</Empty.Title>
        <Empty.Description>
          {t('access-unknown-why', 'Tours didn’t answer. Try again in a moment.')}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button onClick={retry}>
          <IconRefresh />
          {t('Retry')}
        </Button>
        <p className="text-xs text-muted-foreground">{reasonsOf(error).join('; ')}</p>
      </Empty.Content>
    </Empty>
  );
};

export const AccessGuard = ({
  action,
  page,
  wayOut,
  children,
}: {
  action: Action;
  page: string;
  wayOut?: WayOut;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const navigate = useNavigate();
  const { can, loading } = useAccess();

  if (loading || can(action)) return children;

  return (
    <Empty className="h-full">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconLock />
        </Empty.Media>
        <Empty.Title>{t('no-access', 'You can’t open {{page}}', { page })}</Empty.Title>
        <Empty.Description>
          {t(
            'ask-admin',
            'Your role doesn’t include {{page}}. Ask an administrator to add it to your role.',
            { page },
          )}
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <div className="flex gap-2">
          {cameFromInside() && (
            <Button variant="outline" onClick={() => void navigate(-1)}>
              <IconArrowLeft />
              {t('Back')}
            </Button>
          )}
          <Link to={wayOut?.to ?? '/'} className={buttonVariants()}>
            {wayOut ? t('open-page', 'Open {{page}}', { page: wayOut.name }) : t('Go to home')}
          </Link>
        </div>
      </Empty.Content>
    </Empty>
  );
};
