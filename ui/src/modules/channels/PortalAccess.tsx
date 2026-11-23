import { IconLock } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormChecks } from '~/components/CheckFields.tsx';
import { SaveForm } from '~/components/Forms.tsx';
import { Section } from '~/components/Page.tsx';
import type { Channel } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { API_SCOPES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

const SCOPE_NAMES: Record<(typeof API_SCOPES)[number], string> = {
  'catalog:read': 'Read tours and seats',
  'bookings:read': 'Read its bookings',
  'bookings:write': 'Hold, book and cancel',
  'bookings:confirm': 'Confirm bookings',
};

/** What the channel's apps and server may do through the portal API, with its customer keys. */
export const PortalAccess = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');

  const update = useMutation(
    orpc.channels.update.mutationOptions(useAfterChange([orpc.channels.key()])),
  );

  const save = (form: FormData) =>
    update.mutate({
      id: channel.id,
      portalScopes: API_SCOPES.filter((scope) => form.getAll('portalScopes').includes(scope)),
    });

  return (
    <Section title={t('Portal access')}>
      <p className="text-sm text-muted-foreground">
        {t(
          'portal-access-intro',
          "The channel's apps and server call the portal API with a customer key: make one for this channel's portal in Settings › API keys › Customer keys, publishable for a website or mobile app, secret for your server. Trade it at erxes for a portal token and send that in the X-Portal-Token header.",
        )}
      </p>
      <SaveForm save={save} error={update.error} pending={update.isPending} submit={t('Save')}>
        <FormChecks
          icon={IconLock}
          label={t('The portal may')}
          name="portalScopes"
          options={API_SCOPES.map((scope) => ({ value: scope, label: t(SCOPE_NAMES[scope]) }))}
          checked={channel.portalScopes}
        />
      </SaveForm>
    </Section>
  );
};
