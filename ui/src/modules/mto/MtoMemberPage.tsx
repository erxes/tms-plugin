import { IconLock } from '@tabler/icons-react';
import { buttonVariants } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Page } from '~/components/Page.tsx';
import type { MtoPage } from '~/lib/api.ts';
import { reasonsOf } from '~/lib/mutate.ts';
import { MTO_MEMBER_LINKS, type NavLink } from '~/lib/nav.ts';
import { useMtoMembership } from './membership.ts';
import {
  codeOf,
  MtoFrame,
  Notice,
  Refused,
  ReloadButton,
  useFormSession,
  Waiting,
} from './MtoRegistration.tsx';

const REGISTRATION_PATH = '/tms/mto';

/**
 * Job and news items open MTO's website in a new tab, which must not inherit the sandbox. Still no
 * allow-same-origin (see MtoFrame).
 */
const MEMBERS_SANDBOX =
  'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads';

const Locked = ({ name, reason }: { name: string; reason?: string }) => {
  const { t } = useTranslation('tms');

  return (
    <Notice
      icon={<IconLock />}
      title={name}
      description={t('mto-locked', 'This section opens once your MTO membership is active.')}
    >
      {reason && <p className="text-sm text-muted-foreground">{reason}</p>}
      <Link to={REGISTRATION_PATH} className={buttonVariants()}>
        {t('Membership registration')}
      </Link>
    </Notice>
  );
};

const MemberPage = ({ name, page, icon }: Pick<NavLink, 'name' | 'icon'> & { page: MtoPage }) => {
  const { t } = useTranslation('tms');
  const membership = useMtoMembership();
  const active = membership.data?.active === true;
  const session = useFormSession(page, active);

  const reload = () => {
    void membership.refetch();

    if (active) void session.refetch();
  };

  const body = () => {
    // No saved code or no answer from MTO: locked, with the reason.
    if (membership.error) {
      const reason =
        codeOf(membership.error) === 'MTO_UNREACHABLE'
          ? t('MTO did not answer')
          : reasonsOf(membership.error).join(' ');

      return <Locked name={t(name)} reason={reason} />;
    }

    if (!membership.data) return <Waiting />;

    if (!active || codeOf(session.error) === 'NOT_A_MEMBER') return <Locked name={t(name)} />;

    if (session.error) return <Refused error={session.error} retry={reload} />;

    if (!session.data) return <Waiting />;

    return <MtoFrame url={session.data.url} title={t(name)} sandbox={MEMBERS_SANDBOX} />;
  };

  return (
    <Page
      icon={icon}
      crumbs={[{ label: t('MTO') }, { label: t(name) }]}
      actions={
        <ReloadButton fetching={membership.isFetching || session.isFetching} reload={reload} />
      }
    >
      <div className="absolute inset-0">{body()}</div>
    </Page>
  );
};

/**
 * `/tms/mto/<page>`: one of MTO's pages for its members, in a frame like the registration. Locked
 * until MTO answers that the company's membership is active.
 */
export const MtoMemberPage = () => {
  const path = `mto/${useParams().page ?? ''}`;
  const link = MTO_MEMBER_LINKS.find((item) => item.path === path);

  if (!link?.mtoPage) return <Navigate to={REGISTRATION_PATH} replace />;

  return <MemberPage key={path} name={link.name} page={link.mtoPage} icon={link.icon} />;
};
