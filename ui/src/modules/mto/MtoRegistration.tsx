import {
  IconAlertTriangle,
  IconPlugConnected,
  IconRefresh,
  IconUserPlus,
  IconWorld,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, Empty, Spinner } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { MtoPage } from '~/lib/api.ts';
import { reasonsOf } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/** Core's Settings › Integrations › MTO, where the connection code is pasted. */
const MTO_INTEGRATION_PATH = '/settings/integrations/mto';

/** A fresh address this long before the old one runs out, so the frame never holds a dead one. */
const EARLY_SECONDS = 5 * 60;

export const codeOf = (error: Error | null) =>
  error && 'code' in error && typeof error.code === 'string' ? error.code : '';

export const Notice = ({
  icon,
  title,
  description,
  children,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  children?: ReactNode;
}) => (
  <Empty className="h-full">
    <Empty.Header>
      <Empty.Media variant="icon">{icon}</Empty.Media>
      <Empty.Title>{title}</Empty.Title>
      <Empty.Description>{description}</Empty.Description>
    </Empty.Header>
    {children && <Empty.Content>{children}</Empty.Content>}
  </Empty>
);

/** Not connected, or MTO no longer knows the code: the fix is in the MTO integration. */
const ConnectFirst = ({ description }: { description: string }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();

  return (
    <Notice
      icon={<IconPlugConnected />}
      title={t('Connect to MTO first')}
      description={description}
    >
      {can('tms.settings.manage') ? (
        <Link to={MTO_INTEGRATION_PATH} className={buttonVariants()}>
          {t('Open the MTO integration')}
        </Link>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('mto-ask-admin', 'Ask an administrator to connect Tours to MTO.')}
        </p>
      )}
    </Notice>
  );
};

const NotConnected = () => {
  const { t } = useTranslation('tms');

  return (
    <ConnectFirst
      description={t(
        'mto-form-connect',
        'Paste the connection code MTO gave your company in Settings › Integrations › MTO. Then your registration form opens here.',
      )}
    />
  );
};

export const Refused = ({ error, retry }: { error: Error; retry: () => void }) => {
  const { t } = useTranslation('tms');
  const code = codeOf(error);

  if (code === 'NOT_CONNECTED') return <NotConnected />;

  if (code === 'INVALID_CODE') {
    return (
      <ConnectFirst
        description={t(
          'mto-form-new-code',
          'MTO no longer knows the saved code. Ask MTO for a new one and paste it in Settings › Integrations › MTO.',
        )}
      />
    );
  }

  if (code === 'NO_REGISTRATION') {
    return (
      <Notice
        icon={<IconUserPlus />}
        title={t('No MTO registration yet')}
        description={t(
          'mto-form-register',
          'Register your company on the MTO website first. Your registration form then opens here.',
        )}
      />
    );
  }

  if (code === 'WEBSITE_NOT_SET') {
    return (
      <Notice
        icon={<IconWorld />}
        title={t('The MTO form is not available yet')}
        description={t(
          'mto-form-no-website',
          'MTO has not set its website address yet. Try again later or contact MTO.',
        )}
      />
    );
  }

  return (
    <Notice
      icon={<IconAlertTriangle />}
      title={t('The MTO form did not open')}
      description={reasonsOf(error).join(' ')}
    >
      <Button variant="outline" onClick={retry}>
        <IconRefresh />
        {t('Try again')}
      </Button>
    </Notice>
  );
};

/** MTO's address for one of its pages. It signs the frame in for `expiresIn` seconds; a fresh one
 * is asked for before that. */
export const useFormSession = (page: MtoPage, enabled: boolean) =>
  useQuery({
    ...orpc.mto.formSession.queryOptions({ input: { page } }),
    enabled,
    // The address carries a sign-in: never keep it after the page closes, nor reuse a stale one.
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchInterval: ({ state: { data } }) =>
      data ? Math.max(data.expiresIn - EARLY_SECONDS, 60) * 1000 : false,
  });

export const Waiting = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

/**
 * MTO's page in a frame. No allow-same-origin: beside allow-scripts it lets the page lift its own
 * sandbox, so MTO's page runs in an opaque origin (docs/architecture.md, MTO).
 */
export const MtoFrame = ({
  url,
  title,
  sandbox,
}: {
  url: string;
  title: string;
  sandbox: string;
}) => (
  <iframe
    key={url}
    src={url}
    title={title}
    className="size-full border-0"
    sandbox={sandbox}
    allow="clipboard-write"
  />
);

export const ReloadButton = ({ fetching, reload }: { fetching: boolean; reload: () => void }) => {
  const { t } = useTranslation('tms');

  return (
    <Button variant="outline" size="sm" disabled={fetching} onClick={reload}>
      {fetching ? <Spinner size="sm" /> : <IconRefresh />}
      {t('Reload')}
    </Button>
  );
};

/**
 * `/tms/mto`: the company's MTO membership registration, MTO's website form in a frame.
 * A member who may read the MTO link sees whether Tours is connected before any form is asked
 * for; one who may only fill the registration learns it from the form's own answer.
 */
export const MtoRegistrationPage = () => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const readsLink = can('tms.settings.manage');
  const link = useQuery({ ...orpc.mto.get.queryOptions(), enabled: readsLink });
  const connected = !readsLink || Boolean(link.data);
  const session = useFormSession('registration', connected);

  const reload = () => {
    if (readsLink) void link.refetch();

    if (connected) void session.refetch();
  };

  const body = () => {
    const error = link.error ?? session.error;

    if (error) return <Refused error={error} retry={reload} />;

    if (readsLink && link.data === null) return <NotConnected />;

    if (!session.data) return <Waiting />;

    return (
      <MtoFrame
        url={session.data.url}
        title={t('MTO registration')}
        sandbox="allow-scripts allow-forms allow-popups allow-downloads"
      />
    );
  };

  return (
    <Page
      icon={IconWorld}
      crumbs={[{ label: t('MTO') }, { label: t('Membership registration') }]}
      actions={<ReloadButton fetching={link.isFetching || session.isFetching} reload={reload} />}
    >
      <div className="absolute inset-0">{body()}</div>
    </Page>
  );
};
