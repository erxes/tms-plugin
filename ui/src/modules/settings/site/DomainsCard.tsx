import { IconExternalLink } from '@tabler/icons-react';
import { buttonVariants, Form } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import type { Outputs } from '~/lib/api.ts';

type Domains = Outputs['website']['domains'];

const Note = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

/** Where the portal says the website answers: the first address is the main one. */
const Addresses = ({ domains, channelId }: { domains: Domains | undefined; channelId: string }) => {
  const { t } = useTranslation('tms');

  if (!domains) return <Note>{t('Loading…')}</Note>;

  if (!domains.portalId) {
    return (
      <div className="flex flex-col items-start gap-2">
        <Note>{t('This channel has no portal yet, so the website has no address.')}</Note>
        <Link
          to={`/tms/settings/website?channel=${encodeURIComponent(channelId)}`}
          className={buttonVariants({ variant: 'outline' })}
        >
          {t('Set a portal in Website API')}
        </Link>
      </div>
    );
  }

  if (domains.origins === null)
    return <Note>{t('Core did not answer. Try again in a moment.')}</Note>;

  if (!domains.origins.length) {
    return <Note>{t('The portal has no web address yet: add one in Settings › Portals.')}</Note>;
  }

  return (
    <ul className="flex flex-col gap-2">
      {domains.origins.map((origin, index) => (
        <li key={origin} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-32 shrink-0 text-muted-foreground">
            {index === 0 ? t('Main address') : t('Also at')}
          </span>
          <a
            href={origin}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium break-all hover:underline"
          >
            {origin}
            <IconExternalLink className="size-4 shrink-0" aria-hidden />
          </a>
        </li>
      ))}
    </ul>
  );
};

/**
 * Card: the website's web addresses as the channel's portal lists them, and how a new one goes
 * live. TMS never makes an address work by itself: the website server's operator adds it to the
 * server's own list, with its DNS and certificate.
 */
export const DomainsCard = ({
  domains,
  channelId,
}: {
  domains: Domains | undefined;
  channelId: string;
}) => {
  const { t } = useTranslation('tms');

  return (
    <Form.Section
      title={t('Web addresses')}
      description={t('Where visitors open your website. Each address is the portal’s, in core.')}
    >
      <Addresses domains={domains} channelId={channelId} />
      <div className="flex flex-col gap-2 rounded-md border bg-muted/40 p-4 text-sm">
        <p className="font-medium">{t('To add an address')}</p>
        <ol className="flex list-decimal flex-col gap-1 pl-5">
          <li>{t('Add it to the channel’s portal in Settings › Portals.')}</li>
          <li>
            {t(
              'Ask whoever runs your website server to add it to the server’s site list, point the domain’s DNS at the server and set up its HTTPS certificate.',
            )}
          </li>
          <li>{t('Open the address. It shows the version you published here.')}</li>
        </ol>
        <p className="text-muted-foreground">
          {t(
            'An address typed in TMS or core never goes live by itself: the website server answers only the addresses on its own list.',
          )}
        </p>
      </div>
    </Form.Section>
  );
};
