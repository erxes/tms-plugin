import { Form, Label, Skeleton } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CopyButton } from '~/components/CopyButton.tsx';
import { customerSignInAddress, usePortalApiAddress } from './address.ts';

/** Core's list of portal keys, where a portal's apps and server get their keys. */
const PORTAL_KEYS = '/settings/api-keys?tab=portal';

const Address = ({ label, value, hint }: { label: string; value?: string; hint?: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-1">
    <Label>{label}</Label>
    {value ? (
      <div className="flex min-w-0 items-center gap-2">
        <code className="font-mono text-xs break-all">{value}</code>
        <CopyButton value={value} variant="ghost" />
      </div>
    ) : (
      <Skeleton className="h-5 w-64" />
    )}
    {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
  </div>
);

/** Card 3: what a channel's website, app or server needs to call the portal API. */
export const AddressCard = () => {
  const { t } = useTranslation('tms');
  const address = usePortalApiAddress();

  return (
    <Form.Section
      title={t('Address and token')}
      description={t(
        'address-card-hint',
        'What your website, mobile app or server needs to call the API.',
      )}
    >
      <div className="flex flex-col gap-4">
        <Address label={t('API address')} value={address} />
        <div className="flex flex-col gap-1">
          <Label>{t('Token')}</Label>
          <p className="text-xs text-muted-foreground">
            {t('token-hint-before', 'Make a portal key for this portal in')}{' '}
            <Link to={PORTAL_KEYS} className="text-primary-text underline underline-offset-2">
              {t('Settings › API keys › Portal keys')}
            </Link>
            {t(
              'token-hint-after',
              ': publishable for a website or mobile app, secret for your server. Trade it at core for a token and send the token as',
            )}{' '}
            <code>X-Portal-Token</code>
          </p>
        </div>
        <Address
          label={t('Customer sign-in address')}
          value={customerSignInAddress()}
          hint={
            <>
              {t('sign-in-hint', 'Signed-in customers also send their customer token to')}{' '}
              <code>/portal/v1/me</code>
            </>
          }
        />
      </div>
    </Form.Section>
  );
};
