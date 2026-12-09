import { IconExternalLink } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, buttonVariants, Form, Spinner } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CopyButton } from '~/components/CopyButton.tsx';
import { CardForm } from '~/components/SaveForm.tsx';
import type { Channel } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import {
  choiceOf,
  NEW_PORTAL,
  PortalChoiceField,
  type PortalDraft,
  usePortals,
} from '@/channels/PortalChoiceField.tsx';

/** Core's page of one portal, where its name and web addresses are edited. */
const portalPath = (portalId: string) => `/settings/portals/${encodeURIComponent(portalId)}`;

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
    <span className="shrink-0 text-sm text-muted-foreground sm:w-40">{label}</span>
    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">{children}</div>
  </div>
);

/** Picks the channel's portal: a new one, or one made in Settings › Portals with no channel. */
const PortalChooser = ({ channel, onDone }: { channel: Channel; onDone?: () => void }) => {
  const { t } = useTranslation('tms');
  const [draft, setDraft] = useState<PortalDraft>({ ...NEW_PORTAL, name: channel.name });

  const change = useMutation(
    orpc.channels.setPortal.mutationOptions(useAfterChange([orpc.channels.key()], onDone)),
  );

  return (
    <CardForm
      save={() => {
        const portal = choiceOf(draft, channel.name);

        if (portal) change.mutate({ id: channel.id, portal });
      }}
      error={change.error}
      pending={change.isPending}
      submit={t('Save portal')}
      onCancel={onDone}
    >
      <PortalChoiceField
        value={draft}
        onChange={setDraft}
        channelName={channel.name}
        currentId={channel.portalId}
      />
    </CardForm>
  );
};

const PortalName = ({ portalId }: { portalId: string }) => {
  const { t } = useTranslation('tms');
  const portals = usePortals();

  if (portals.isLoading) {
    return (
      <output aria-label={t('Loading portals…')}>
        <Spinner size="sm" area="none" />
      </output>
    );
  }

  const name = portals.data?.find((portal) => portal.id === portalId)?.name;

  return <span className="font-medium">{name ?? t('Unknown portal')}</span>;
};

/** Card 2: the portal the channel's customers sign in to, and the way to change it. */
export const PortalCard = ({ channel, editable }: { channel: Channel; editable: boolean }) => {
  const { t } = useTranslation('tms');
  const [changing, setChanging] = useState(false);
  const { portalId } = channel;

  return (
    <Form.Section
      title={t('Portal')}
      description={t(
        'portal-card-hint',
        'Where customers sign in. Every plugin on the portal shares one sign-in.',
      )}
    >
      {portalId ? (
        <div className="flex flex-col gap-3">
          <Row label={t('Portal')}>
            <PortalName portalId={portalId} />
          </Row>
          <Row label={t('Portal ID')}>
            <code className="font-mono text-xs break-all">{portalId}</code>
            <CopyButton value={portalId} variant="ghost" />
          </Row>
          <div className="flex flex-wrap gap-2">
            <Link to={portalPath(portalId)} className={buttonVariants({ variant: 'outline' })}>
              <IconExternalLink />
              {t('Open in Settings › Portals')}
            </Link>
            {editable && !changing && (
              <Button type="button" variant="outline" onClick={() => setChanging(true)}>
                {t('Change portal')}
              </Button>
            )}
          </div>
          {editable && changing && (
            <PortalChooser channel={channel} onDone={() => setChanging(false)} />
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">
            {t(
              'no-portal',
              "No portal yet. Customers can't sign in and the website API has no portal keys until you pick one.",
            )}
          </p>
          {editable && <PortalChooser channel={channel} />}
        </div>
      )}
    </Form.Section>
  );
};
