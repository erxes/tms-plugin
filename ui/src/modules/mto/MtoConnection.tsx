import { IconAlertTriangle } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Form, Input, Label, Spinner, useConfirm } from 'erxes-ui';
import { type ReactNode, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import type { Outputs } from '~/lib/api.ts';
import { dateTime } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

type Link = NonNullable<Outputs['mto']['get']>;

const CodeForm = () => {
  const { t } = useTranslation('tms');
  const id = useId();
  const [code, setCode] = useState('');

  const connect = useMutation(
    orpc.mto.connect.mutationOptions(useAfterChange([orpc.mto.key()], () => setCode(''))),
  );

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ code: code.trim() });
      }}
    >
      <Label htmlFor={id}>{t('Connection code')}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          type="password"
          autoComplete="off"
          value={code}
          placeholder="mto1_…"
          onChange={(event) => setCode(event.target.value)}
        />
        <Button type="submit" disabled={!code.trim() || connect.isPending}>
          {connect.isPending ? <Spinner size="sm" /> : t('Connect')}
        </Button>
      </div>
    </form>
  );
};

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 text-sm">
    <span className="text-muted-foreground">{label}</span>
    <span className="text-right">{children}</span>
  </div>
);

const LinkSection = ({ link }: { link: Link }) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const afterChange = useAfterChange([orpc.mto.key()]);
  const sync = useMutation(orpc.mto.sync.mutationOptions(afterChange));
  const remove = useMutation(orpc.mto.remove.mutationOptions(afterChange));
  const busy = sync.isPending || remove.isPending;

  return (
    <Form.Section
      title={link.memberName || 'MTO'}
      description={t(
        'mto-sending',
        'Every hour, when they change, MTO gets how many tourists you served each month, by country.',
      )}
    >
      <Fact label={t('Status')}>
        <StatusBadge status={link.status} />
      </Fact>
      <Fact label={t('Last sent')}>
        {link.lastPushedAt ? dateTime(link.lastPushedAt) : t('Not yet')}
      </Fact>
      {link.lastError && (
        <p role="alert" className="flex gap-2 text-sm text-foreground">
          <IconAlertTriangle aria-hidden className="size-4 flex-none text-destructive" />
          {link.lastError}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => sync.mutate()}>
          {t('Sync now')}
        </Button>
        <Button
          variant="destructive"
          disabled={busy}
          onClick={() =>
            void confirm({
              message: t('Remove the MTO connection? MTO keeps the counts it has.'),
              options: { okLabel: t('Remove'), cancelLabel: t('Back') },
            }).then(() => remove.mutate())
          }
        >
          {t('Remove')}
        </Button>
      </div>
    </Form.Section>
  );
};

/** Settings › Integrations › MTO › Connection. */
export const MtoConnection = () => {
  const { t } = useTranslation('tms');
  const query = useQuery(orpc.mto.get.queryOptions());

  if (query.error) return <ErrorText error={query.error} />;

  if (query.data === undefined) return <Spinner />;

  if (query.data) return <LinkSection link={query.data} />;

  return (
    <Form.Section
      title={t('Connect')}
      description={t(
        'mto-connect',
        'Paste the code MTO staff made for your company. TMS then sends MTO how many tourists you served each month, by country.',
      )}
    >
      <CodeForm />
    </Form.Section>
  );
};
