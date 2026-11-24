import { Label, Select } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { CoreLink, EBARIMT_PATH } from './CoreLink.tsx';

type Config = Outputs['settings']['payments']['ebarimtConfigs'][number];

/** The Select's value for no config of its own. */
const DEFAULT = 'default';

/**
 * Part 2 of the Payments card: the eBarimt config that issues the receipts, or none of its own
 * (`fallback` names what is used then).
 */
export const EbarimtPicker = ({
  configs,
  value,
  disabled,
  fallback,
  onChange,
}: {
  configs: Config[];
  value: string | null;
  disabled: boolean;
  fallback: string;
  onChange: (id: string | null) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const chosen = configs.find((config) => config.id === value);

  const nameOf = (current: unknown) =>
    configs.find((config) => config.id === current)?.name ?? fallback;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {configs.length ? (
          <Label htmlFor={id}>{t('eBarimt')}</Label>
        ) : (
          <h3 className="text-sm font-medium">{t('eBarimt')}</h3>
        )}
        <CoreLink to={EBARIMT_PATH}>{t('manage-ebarimt', 'Manage in Settings › eBarimt')}</CoreLink>
      </div>
      {configs.length ? (
        <>
          <Select
            value={chosen?.id ?? DEFAULT}
            disabled={disabled}
            onValueChange={(next) => {
              if (typeof next === 'string') onChange(next === DEFAULT ? null : next);
            }}
          >
            <Select.Trigger id={id} className="sm:max-w-sm">
              <Select.Value>{nameOf}</Select.Value>
            </Select.Trigger>
            <Select.Content align="start">
              <Select.Item value={DEFAULT}>{fallback}</Select.Item>
              {configs.map((config) => (
                <Select.Item key={config.id} value={config.id}>
                  {config.name}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          {chosen && !chosen.active && (
            <output className="block text-sm text-destructive">
              {t('ebarimt-off', 'This eBarimt config is turned off: no receipts are issued.')}
            </output>
          )}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('no-ebarimt', 'No eBarimt config yet. Add one in Settings › eBarimt.')}
        </p>
      )}
    </div>
  );
};
