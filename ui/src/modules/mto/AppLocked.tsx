import { IconLock } from '@tabler/icons-react';
import { buttonVariants } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { MTO_REGISTRATION_PATH, useLocks } from './membership.ts';
import { MTO_INTEGRATION_PATH, Notice } from './MtoRegistration.tsx';

/** Core's Settings › Plan, where erxes.io sells Tours' paid tiers. */
const PLAN_PATH = '/settings/plan';

/** A page outside the МТО group while Tours is locked (`useLocks`). */
export const AppLocked = () => {
  const { t } = useTranslation('tms');
  const { mtoConnected } = useLocks();

  return (
    <Notice
      icon={<IconLock />}
      title={t('Locked')}
      description={t('Unlock it with an active MTO membership, or buy TMS on erxes.io')}
    >
      <div className="flex gap-2">
        {mtoConnected ? (
          <Link to={MTO_REGISTRATION_PATH} className={buttonVariants()}>
            {t('Membership registration')}
          </Link>
        ) : (
          <Link to={MTO_INTEGRATION_PATH} className={buttonVariants()}>
            {t('Open the MTO integration')}
          </Link>
        )}
        <Link to={PLAN_PATH} className={buttonVariants({ variant: 'outline' })}>
          {t('Plan')}
        </Link>
      </div>
    </Notice>
  );
};
