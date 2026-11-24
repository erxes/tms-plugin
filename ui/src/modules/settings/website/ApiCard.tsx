import { useIsFetching, useMutation } from '@tanstack/react-query';
import { Checkbox, Form, Label, Switch } from 'erxes-ui';
import { useId } from 'react';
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

  const update = useMutation(
    orpc.channels.update.mutationOptions(useAfterChange([orpc.channels.key()])),
  );

  // Each toggle sends the whole list, so the next waits for the channel saved by the last;
  // meanwhile the controls show what was sent.
  const refreshing = useIsFetching({ queryKey: orpc.channels.key() }) > 0;
  const waiting = update.isPending || (update.isSuccess && refreshing);
  const sent = waiting ? update.variables : undefined;
  const apiOn = sent?.active ?? channel.active;
  const scopes = sent?.portalScopes ?? channel.portalScopes;
  const disabled = !editable || waiting;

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
            onCheckedChange={(active) => update.mutate({ id: channel.id, active })}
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
                onChange={(on) =>
                  update.mutate({
                    id: channel.id,
                    portalScopes: withScope(scopes, scope, on),
                  })
                }
              />
            ))}
          </ul>
        </div>
      </div>
    </Form.Section>
  );
};
