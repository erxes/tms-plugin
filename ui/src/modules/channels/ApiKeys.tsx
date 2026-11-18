import { IconCalendarX, IconKey, IconLock, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '~/components/DataList.tsx';
import { FormInput, SaveForm } from '~/components/Forms.tsx';
import { FormChecks } from '~/components/CheckFields.tsx';
import { FormDateTime } from '~/components/DateFields.tsx';
import { Section } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { ApiKey, Channel } from '~/lib/api.ts';
import { optionalInstant, text } from '~/lib/form.ts';
import { dateTime } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { API_SCOPES } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

const SCOPE_NAMES: Record<(typeof API_SCOPES)[number], string> = {
  'catalog:read': 'Read tours and seats',
  'bookings:read': 'Read its bookings',
  'bookings:write': 'Hold, book and cancel',
  'bookings:confirm': 'Confirm bookings',
};

const statusOf = (key: ApiKey) => {
  if (key.revokedAt) return 'revoked';

  return key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now() ? 'expired' : 'active';
};

const RevokeForm = ({ apiKey, onDone }: { apiKey: ApiKey; onDone: () => void }) => {
  const { t } = useTranslation('tms');

  const revoke = useMutation(
    orpc.apiKeys.revoke.mutationOptions(useAfterChange([orpc.apiKeys.key()], onDone)),
  );

  return (
    <PanelSection title={t('Revoke {{name}}', { name: apiKey.name })}>
      <SaveForm
        save={() => revoke.mutate({ id: apiKey.id })}
        error={revoke.error}
        pending={revoke.isPending}
        submit={t('Revoke key')}
        onCancel={onDone}
      >
        <p className="text-sm text-muted-foreground">
          {t(
            'revoke-key',
            "The channel's system can't use this key from now on. This can't be undone.",
          )}
        </p>
      </SaveForm>
    </PanelSection>
  );
};

const columnsOf = (revoke: (key: ApiKey) => void): Column<ApiKey>[] => [
  ...COLUMNS,
  {
    header: 'Actions',
    cell: (row) => (row.revokedAt ? null : <RevokeButton onClick={() => revoke(row)} />),
  },
];

const RevokeButton = ({ onClick }: { onClick: () => void }) => {
  const { t } = useTranslation('tms');

  return (
    <Button size="sm" variant="ghost" onClick={onClick}>
      {t('Revoke')}
    </Button>
  );
};

/** What a key may do, in the member's words. */
const Scopes = ({ scopes }: { scopes: ApiKey['scopes'] }) => {
  const { t } = useTranslation('tms');

  return scopes.map((scope) => t(SCOPE_NAMES[scope])).join(', ');
};

const COLUMNS: Column<ApiKey>[] = [
  { header: 'Name', cell: (row) => row.name },
  { header: 'Key', cell: (row) => <code className="text-xs">{`tmsk…${row.prefix}…`}</code> },
  { header: 'May', cell: (row) => <Scopes scopes={row.scopes} /> },
  { header: 'Expires', cell: (row) => (row.expiresAt ? dateTime(row.expiresAt) : '') },
  { header: 'Last used', cell: (row) => (row.lastUsedAt ? dateTime(row.lastUsedAt) : '') },
  { header: 'Status', cell: (row) => <StatusBadge status={statusOf(row)} /> },
];

const NewKeyShown = ({ secret, onDone }: { secret: string; onDone: () => void }) => {
  const { t } = useTranslation('tms');
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(secret);
    setCopied(true);
  };

  return (
    <output className="flex flex-col gap-2 rounded-lg border p-3">
      <p className="text-sm font-medium">
        {t('key-once', 'Copy this key now. It is not shown again.')}
      </p>
      <code className="break-all rounded bg-muted p-2 text-xs">{secret}</code>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => void copy()}>
          {copied ? t('Copied') : t('Copy')}
        </Button>
        <Button size="sm" variant="outline" onClick={onDone}>
          {t('Done')}
        </Button>
      </div>
    </output>
  );
};

const NewKey = ({
  channel,
  onMade,
  onCancel,
}: {
  channel: Channel;
  onMade: (secret: string) => void;
  onCancel: () => void;
}) => {
  const { t } = useTranslation('tms');

  const create = useMutation(
    orpc.apiKeys.create.mutationOptions(
      useAfterChange([orpc.apiKeys.key()], (made: { key: string }) => onMade(made.key)),
    ),
  );

  const save = (form: FormData) =>
    create.mutate({
      channelId: channel.id,
      name: text(form, 'name'),
      scopes: API_SCOPES.filter((scope) => form.getAll('scopes').includes(scope)),
      expiresAt: optionalInstant(form, 'expiresAt'),
    });

  return (
    <PanelSection title={t('New key')}>
      <SaveForm
        save={save}
        error={create.error}
        pending={create.isPending}
        submit={t('Make a key')}
        onCancel={onCancel}
      >
        <FormInput
          icon={IconKey}
          label={t('Name')}
          name="name"
          required
          placeholder={t('Website checkout')}
        />
        <FormChecks
          icon={IconLock}
          label={t('Access')}
          name="scopes"
          options={API_SCOPES.map((scope) => ({ value: scope, label: t(SCOPE_NAMES[scope]) }))}
          checked={['catalog:read']}
        />
        <FormDateTime icon={IconCalendarX} label={t('Expires')} name="expiresAt" />
      </SaveForm>
    </PanelSection>
  );
};

export const ApiKeys = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const [secret, setSecret] = useState<string | null>(null);
  const [form, setForm] = useState<ApiKey | 'new' | null>(null);
  const keys = useQuery(orpc.apiKeys.list.queryOptions({ input: { channelId: channel.id } }));
  const done = () => setForm(null);

  if (secret) return <NewKeyShown secret={secret} onDone={() => setSecret(null)} />;

  if (form === 'new') {
    return (
      <NewKey
        channel={channel}
        onCancel={done}
        onMade={(made) => {
          done();
          setSecret(made);
        }}
      />
    );
  }

  if (form) return <RevokeForm apiKey={form} onDone={done} />;

  return (
    <Section
      title={t('API keys')}
      actions={
        <Button variant="outline" onClick={() => setForm('new')}>
          <IconPlus />
          {t('New key')}
        </Button>
      }
    >
      <p className="text-sm text-muted-foreground">
        {t(
          'keys-intro',
          "The channel's website or system sends its key in the x-api-key header, from its server.",
        )}
      </p>
      <DataList
        rows={keys.data ?? []}
        rowKey={(row) => row.id}
        columns={columnsOf(setForm)}
        pending={keys.isPending}
        error={keys.error}
        empty={t('No keys yet')}
      />
    </Section>
  );
};
