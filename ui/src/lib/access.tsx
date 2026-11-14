import { IconLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Empty } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { orpc } from '../orpc.ts';

/** A TMS action: `tms.booking.confirm`. */
export type Action = `tms.${string}`;

/**
 * What the signed-in member may do, from their core roles. The API checks
 * every call again; this only hides what it would refuse.
 */
export const useAccess = () => {
  const { data, isPending } = useQuery(orpc.settings.me.queryOptions());
  const granted = new Set(data?.permissions ?? []);

  return {
    loading: isPending,
    readOnly: data?.readOnly ?? false,
    can: (action: Action) => granted.has(action),
  };
};

export const AccessGuard = ({ action, children }: { action: Action; children: ReactNode }) => {
  const { t } = useTranslation('tms');
  const { can, loading } = useAccess();

  if (loading || can(action)) return children;

  return (
    <Empty className="h-full">
      <Empty.Header>
        <Empty.Media variant="icon">
          <IconLock />
        </Empty.Media>
        <Empty.Title>{t('no-access', 'You do not have access to this page')}</Empty.Title>
        <Empty.Description>
          {t('ask-admin', 'Ask an administrator to give you a role.')}
        </Empty.Description>
      </Empty.Header>
    </Empty>
  );
};
