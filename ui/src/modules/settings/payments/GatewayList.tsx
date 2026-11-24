import { IconArrowDown, IconArrowUp } from '@tabler/icons-react';
import { Badge, Button, Checkbox } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { CoreLink, INTEGRATIONS_PATH } from './CoreLink.tsx';

type Gateway = Outputs['settings']['payments']['gateways'][number];

/** `id` moved one place up (`-1`) or down (`1`) in the ticked list. */
const moved = (picked: string[], id: string, by: -1 | 1) => {
  const from = picked.indexOf(id);
  const to = from + by;

  if (from < 0 || to < 0 || to >= picked.length) return picked;

  const next = picked.filter((item) => item !== id);

  next.splice(to, 0, id);

  return next;
};

const GatewayRow = ({
  gateway,
  position,
  count,
  disabled,
  onTick,
  onMove,
}: {
  gateway: Gateway;
  /** Its place among the ticked ones, or -1. */
  position: number;
  count: number;
  disabled: boolean;
  onTick: (on: boolean) => void;
  onMove: (by: -1 | 1) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const ticked = position >= 0;

  // Ticking never moves or resizes a row: the badge, the buttons and their room are always there.
  return (
    <li className="flex min-h-11 items-center gap-3 px-3 py-2">
      <Checkbox
        id={id}
        checked={ticked}
        disabled={disabled}
        onCheckedChange={(value) => onTick(value)}
      />
      <label
        htmlFor={id}
        className="flex min-w-0 flex-1 cursor-pointer flex-wrap items-baseline gap-x-2 text-sm"
      >
        <span className="truncate font-medium">{gateway.name}</span>
        <span className="text-xs text-muted-foreground">{gateway.kind}</span>
        {ticked && (
          <span className="sr-only">
            {t('gateway-position', 'Order {{position}}', { position: position + 1 })}
          </span>
        )}
      </label>
      <span className="flex w-6 shrink-0 justify-center" aria-hidden>
        {ticked && <Badge variant="secondary">{position + 1}</Badge>}
      </span>
      {ticked && count > 1 ? (
        <div className="flex w-15 shrink-0 gap-1">
          <Button
            type="button"
            size="icon"
            variant="ghost"
            disabled={disabled || position === 0}
            aria-label={t('Move {{name}} up', { name: gateway.name })}
            onClick={() => onMove(-1)}
          >
            <IconArrowUp />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="ghost"
            disabled={disabled || position === count - 1}
            aria-label={t('Move {{name}} down', { name: gateway.name })}
            onClick={() => onMove(1)}
          >
            <IconArrowDown />
          </Button>
        </div>
      ) : (
        <span className="w-15 shrink-0" aria-hidden />
      )}
    </li>
  );
};

/**
 * Part 1 of the Payments card: core's payment accounts, always in core's order, so a quick second
 * click lands on the row it aimed at. The ticked ones are offered in their own order (first shown
 * first), which each badge shows and only the arrows change; a newly ticked one goes last. None
 * ticked: `fallback` says what is used instead.
 */
export const GatewayList = ({
  gateways,
  picked,
  disabled,
  fallback,
  onChange,
}: {
  gateways: Gateway[];
  picked: string[];
  disabled: boolean;
  fallback: string;
  onChange: (picked: string[]) => void;
}) => {
  const { t } = useTranslation('tms');

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{t('Payment accounts')}</h3>
        <CoreLink to={INTEGRATIONS_PATH}>
          {t('manage-integrations', 'Manage in Settings › Integrations')}
        </CoreLink>
      </div>
      {gateways.length ? (
        <>
          <ul className="flex flex-col divide-y rounded-md border">
            {gateways.map((gateway) => (
              <GatewayRow
                key={gateway.id}
                gateway={gateway}
                position={picked.indexOf(gateway.id)}
                count={picked.length}
                disabled={disabled}
                onTick={(on) =>
                  onChange(
                    on ? [...picked, gateway.id] : picked.filter((item) => item !== gateway.id),
                  )
                }
                onMove={(by) => onChange(moved(picked, gateway.id, by))}
              />
            ))}
          </ul>
          {!picked.length && <p className="text-xs text-muted-foreground">{fallback}</p>}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          {t('no-gateways', 'No payment accounts yet. Connect one in Settings › Integrations.')}
        </p>
      )}
    </div>
  );
};
