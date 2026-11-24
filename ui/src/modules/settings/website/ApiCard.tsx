import { useIsFetching, useMutation } from '@tanstack/react-query';
import { Checkbox, Form, Label, Switch } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Channel } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { SCOPES, withScope } from './scopes.ts';

const ScopeRow = ({
  name,
  hint,
  checked,
  disabled,
  onChange,
}: {
  name: string;
  hint: string;
  checked: boolean;
  disabled: boolean;
  onChange: (on: boolean) => void;
}) => {
  const id = useId();

  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onChange(value)}
      />
      <label htmlFor={id} className="flex min-w-0 cursor-pointer flex-col gap-0.5 text-sm">
        <span className="font-medium">{name}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
      </label>
    </li>
  );
};

/**
 * Card 1: whether the channel's website may call at all (the channel's on switch: a channel that
 * is off is refused every portal call) and what it may do, each saved when toggled.
 */
export const ApiCard = ({ channel, editable }: { channel: Channel; editable: boolean }) => {
  const { t } = useTranslation('tms');
  const switchId = useId();

  // Each change sends the whole state the member now sees, and the saves run one after another
  // (one mutation scope per channel), so a quick second tick is never lost or overtaken. The
  // controls show that state at once, until the saved channel has come back.
  const update = useMutation({
    ...orpc.channels.update.mutationOptions(useAfterChange([orpc.channels.key()])),
    scope: { id: `channel-api:${channel.id}` },
  });

  const refreshing = useIsFetching({ queryKey: orpc.channels.key() }) > 0;
  const [draft, setDraft] = useState<{ active: boolean; portalScopes: Channel['portalScopes'] }>();

  const shown =
    draft && (update.isPending || refreshing)
      ? draft
      : { active: channel.active, portalScopes: channel.portalScopes };

  const apiOn = shown.active;
  const scopes = shown.portalScopes;
  const disabled = !editable;

  const save = (next: typeof shown) => {
    setDraft(next);
    update.mutate({ id: channel.id, ...next });
  };

  return (
    <Form.Section
      title={t('Website API')}
      description={t(
        'website-api-hint',
        'Your website, mobile apps and server call it with the portal’s token.',
      )}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor={switchId}>{t('Website API on')}</Label>
            <span className="text-xs text-muted-foreground">
              {t('website-on-hint', 'Off stops every call at once.')}
            </span>
          </div>
          <Switch
            id={switchId}
            checked={apiOn}
            disabled={disabled}
            onCheckedChange={(active) => save({ ...shown, active })}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label>{t('What the website can do')}</Label>
          <ul className="flex flex-col divide-y rounded-md border">
            {SCOPES.map(({ scope, name, hint: [key, hint] }) => (
              <ScopeRow
                key={scope}
                name={t(name)}
                hint={t(key, hint)}
                checked={scopes.includes(scope)}
                disabled={disabled}
                onChange={(on) => save({ ...shown, portalScopes: withScope(scopes, scope, on) })}
              />
            ))}
          </ul>
        </div>
      </div>
    </Form.Section>
  );
};
