import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSheet, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { ApiKey, Channel } from '../lib/api.ts';
import { checked, optionalInstant, text } from '../lib/form.ts';
import { dateTime } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { API_SCOPES } from '../lib/options.ts';
import { orpc } from '../orpc.ts';

const SCOPE_NAMES: Record<(typeof API_SCOPES)[number], string> = {
  'catalog:read': 'See tours, departures, seats and prices',
  'bookings:read': 'See its bookings and holds',
  'bookings:write': 'Hold seats, book, change and cancel',
  'bookings:confirm': 'Confirm bookings',
};

const statusOf = (key: ApiKey) => {
  if (key.revokedAt) return 'revoked';

  return key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now() ? 'expired' : 'active';
};

const Revoke = ({ apiKey }: { apiKey: ApiKey }) => {
  const { t } = useTranslation('tms');
  const [asking, setAsking] = useState(false);

  const revoke = useMutation(
    orpc.apiKeys.revoke.mutationOptions(
      useAfterChange([orpc.apiKeys.key()], () => setAsking(false)),
    ),
  );

  if (apiKey.revokedAt) return null;

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
        {t('Revoke')}
      </Button>
      <FormSheet
        open={asking}
        onClose={() => setAsking(false)}
        title={t('Revoke {{name}}', { name: apiKey.name })}
      >
        <SaveForm
          save={() => revoke.mutate({ id: apiKey.id })}
          error={revoke.error}
          pending={revoke.isPending}
          submit={t('Revoke key')}
        >
          <p className="text-sm text-muted-foreground">
            {t(
              'revoke-key',
              "The channel's system can't use this key from now on. This can't be undone.",
            )}
          </p>
        </SaveForm>
      </FormSheet>
    </>
  );
};

const COLUMNS: Column<ApiKey>[] = [
  { header: 'Name', cell: (row) => row.name },
  { header: 'Key', cell: (row) => <code className="text-xs">{`tmsk…${row.prefix}…`}</code> },
  { header: 'May', cell: (row) => row.scopes.join(', ') },
  { header: 'Expires', cell: (row) => (row.expiresAt ? dateTime(row.expiresAt) : '') },
  { header: 'Last used', cell: (row) => (row.lastUsedAt ? dateTime(row.lastUsedAt) : '') },
  { header: 'Status', cell: (row) => <StatusBadge status={statusOf(row)} /> },
  { header: 'Actions', cell: (row) => <Revoke apiKey={row} /> },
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

const NewKey = ({ channel, onMade }: { channel: Channel; onMade: (secret: string) => void }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.apiKeys.key()]);

  const create = useMutation(
    orpc.apiKeys.create.mutationOptions({
      ...after,
      onSuccess: (made) => {
        after.onSuccess();
        onMade(made.key);
      },
    }),
  );

  const save = (form: FormData) =>
    create.mutate({
      channelId: channel.id,
      name: text(form, 'name'),
      scopes: API_SCOPES.filter((scope) => checked(form, `scope-${scope}`)),
      expiresAt: optionalInstant(form, 'expiresAt'),
    });

  return (
    <SaveForm save={save} error={create.error} pending={create.isPending} submit={t('Make a key')}>
      <div className="grid grid-cols-2 gap-3">
        <FormInput label={t('Name')} name="name" required placeholder={t('Website checkout')} />
        <FormInput label={t('Expires')} name="expiresAt" type="datetime-local" />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{t('The key may')}</legend>
        {API_SCOPES.map((scope) => (
          <label key={scope} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name={`scope-${scope}`}
              defaultChecked={scope === 'catalog:read'}
            />
            {t(SCOPE_NAMES[scope])}
          </label>
        ))}
      </fieldset>
    </SaveForm>
  );
};

export const ApiKeys = ({ channel }: { channel: Channel }) => {
  const { t } = useTranslation('tms');
  const [secret, setSecret] = useState<string | null>(null);
  const keys = useQuery(orpc.apiKeys.list.queryOptions({ input: { channelId: channel.id } }));

  return (
    <Section title={t('API keys')}>
      <p className="text-sm text-muted-foreground">
        {t('keys-intro', "The channel's system sends its key to the public API as a Bearer token.")}
      </p>
      <ErrorText error={keys.error} />
      <DataList
        rows={keys.data ?? []}
        rowKey={(row) => row.id}
        columns={COLUMNS}
        empty={keys.isPending ? t('Loading…') : t('No keys yet')}
      />
      {secret ? (
        <NewKeyShown secret={secret} onDone={() => setSecret(null)} />
      ) : (
        <NewKey channel={channel} onMade={setSecret} />
      )}
    </Section>
  );
};
