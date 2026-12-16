import {
  IconAlertTriangle,
  IconPlugConnected,
  IconRefresh,
  IconUserPlus,
  IconFileCertificate,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, Empty, Spinner } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { reasonsOf, useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { RegistrationView } from './RegistrationView.tsx';

/** Core's Settings › Integrations › MTO, where the connection code is pasted. */
export const MTO_INTEGRATION_PATH = '/settings/integrations/mto';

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

/** A company MTO connected by hand has no registration: MTO starts it here, as a draft. */
const StartRegistration = () => {
  const { t, i18n } = useTranslation('tms');

  const start = useMutation(
    orpc.mto.startRegistration.mutationOptions(useAfterChange([orpc.mto.key()])),
  );

  return (
    <Button
      disabled={start.isPending}
      onClick={() => start.mutate({ language: mtoLanguage(i18n.language) })}
    >
      {start.isPending ? <Spinner size="sm" /> : <IconUserPlus />}
      {t('Start registration')}
    </Button>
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
          'mto-form-start',
          'Your company is connected to MTO but has not registered yet. Start the registration and fill MTO’s form here.',
        )}
      >
        <StartRegistration />
      </Notice>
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

export const Waiting = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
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

export const mtoLanguage = (language: string) => (language.startsWith('en') ? 'en' : 'mn');

/**
 * `/tms/mto/registration`: the company's MTO membership registration, its review and payment, and MTO's form
 * to fill while it is a draft or sent back. A member who may read the MTO link sees whether Tours
 * is connected before MTO is asked; one who may only fill the registration learns it from MTO's
 * answer.
 */
export const MtoRegistrationPage = () => {
  const { t, i18n } = useTranslation('tms');
  const { can } = useAccess();
  const readsLink = can('tms.settings.manage');
  const link = useQuery({ ...orpc.mto.get.queryOptions(), enabled: readsLink });
  const connected = !readsLink || Boolean(link.data);

  const registration = useQuery({
    ...orpc.mto.registration.queryOptions({ input: { language: mtoLanguage(i18n.language) } }),
    enabled: connected,
    retry: false,
  });

  const reload = () => {
    if (readsLink) void link.refetch();

    if (connected) void registration.refetch();
  };

  const notice = () => {
    const error = link.error ?? registration.error;

    if (error) return <Refused error={error} retry={reload} />;

    if (readsLink && link.data === null) return <NotConnected />;

    return registration.data ? null : <Waiting />;
  };

  const shown = notice();

  return (
    <Page
      icon={IconFileCertificate}
      crumbs={[{ label: t('MTO') }, { label: t('Membership registration') }]}
      actions={
        shown && (
          <ReloadButton fetching={link.isFetching || registration.isFetching} reload={reload} />
        )
      }
    >
      {shown || !registration.data ? (
        <div className="absolute inset-0">{shown}</div>
      ) : (
        <RegistrationView
          page={registration.data}
          refreshing={link.isFetching || registration.isFetching}
          onRefresh={reload}
        />
      )}
    </Page>
  );
};
