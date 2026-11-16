import { Form, Input, Select } from 'erxes-ui';
import { useId } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { RefundRules, refundProblem } from '~/components/RefundRules.tsx';
import {
  bookingNumber,
  type HoldUnit,
  holdMinutesOf,
  MAX_HOLD_MINUTES,
  type Values,
} from './values.ts';

import { SectionAnchor, useDisabled } from './SectionAnchor.tsx';

const NumberPreview = () => {
  const { t } = useTranslation('tms');

  const [prefix, next] = useWatch<Values, ['bookingPrefix', 'nextBookingNumber']>({
    name: ['bookingPrefix', 'nextBookingNumber'],
  });

  return (
    <p className="flex flex-wrap items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm">
      <span className="text-muted-foreground">{t('The next booking will be')}</span>
      <span className="font-mono font-medium">{bookingNumber(prefix, next)}</span>
    </p>
  );
};

export const BookingsSection = ({ lowestNext }: { lowestNext: number }) => {
  const { t } = useTranslation('tms');
  const { control, getFieldState } = useFormContext<Values>();
  const disabled = useDisabled();

  return (
    <SectionAnchor id="bookings">
      <Form.Section
        title={t('Booking numbers')}
        description={t('Every booking gets the next number. Numbers never repeat.')}
      >
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Form.Field
              control={control}
              name="bookingPrefix"
              rules={{
                required: t('Enter a prefix'),
                pattern: {
                  value: /^[A-Z0-9]{1,10}$/,
                  message: t('Up to 10 capital letters or digits'),
                },
              }}
              render={({ field }) => (
                <Form.Item>
                  <Form.Label required>{t('Prefix')}</Form.Label>
                  <Form.Control>
                    <Input
                      {...field}
                      maxLength={10}
                      autoComplete="off"
                      onChange={(event) => field.onChange(event.target.value.toUpperCase())}
                    />
                  </Form.Control>
                  <Form.Description>{t('Capital letters or digits, up to 10.')}</Form.Description>
                  <Form.Message />
                </Form.Item>
              )}
            />
            <Form.Field
              control={control}
              name="nextBookingNumber"
              rules={{
                validate: (value) => {
                  const next = Number(value);

                  if (!getFieldState('nextBookingNumber').isDirty) return true;

                  if (!Number.isInteger(next) || next < 1) return t('Use a whole number');

                  return (
                    next >= lowestNext ||
                    t('Use {{lowest}} or more: lower numbers may be taken', { lowest: lowestNext })
                  );
                },
              }}
              render={({ field }) => (
                <Form.Item>
                  <Form.Label>{t('Next number')}</Form.Label>
                  <Form.Control>
                    <Input {...field} inputMode="numeric" autoComplete="off" />
                  </Form.Control>
                  <Form.Description>
                    {t('Raise it to carry on from another system. It can only go up.')}
                  </Form.Description>
                  <Form.Message />
                </Form.Item>
              )}
            />
          </div>
          {!disabled && <NumberPreview />}
        </div>
      </Form.Section>
    </SectionAnchor>
  );
};

const UNITS: HoldUnit[] = ['minutes', 'hours', 'days'];

export const HoldsSection = () => {
  const { t } = useTranslation('tms');
  const { control, getValues } = useFormContext<Values>();
  const disabled = useDisabled();
  const id = useId();

  return (
    <SectionAnchor id="holds">
      <Form.Section
        title={t('Seat holds')}
        description={t(
          'A hold keeps seats for a booking that is not confirmed yet. When it runs out, the seats go back on sale by themselves.',
        )}
      >
        <Form.Field
          control={control}
          name="holdAmount"
          rules={{
            validate: (value) => {
              const amount = Number(value);
              const minutes = holdMinutesOf({ holdAmount: value, holdUnit: getValues('holdUnit') });

              return (
                (Number.isInteger(amount) && amount >= 1 && minutes <= MAX_HOLD_MINUTES) ||
                t('Use a whole number, up to 14 days in all')
              );
            },
          }}
          render={({ field }) => (
            <Form.Item>
              <Form.Label htmlFor={id}>{t('Hold seats for')}</Form.Label>
              <div className="flex max-w-xs gap-2">
                <Form.Control>
                  <Input
                    {...field}
                    id={id}
                    inputMode="numeric"
                    autoComplete="off"
                    className="w-24"
                  />
                </Form.Control>
                <Form.Field
                  control={control}
                  name="holdUnit"
                  render={({ field: unit }) => (
                    <Select value={unit.value} disabled={disabled} onValueChange={unit.onChange}>
                      <Select.Trigger aria-label={t('Unit')} className="w-32">
                        <Select.Value />
                      </Select.Trigger>
                      <Select.Content>
                        {UNITS.map((choice) => (
                          <Select.Item key={choice} value={choice}>
                            {t(choice)}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select>
                  )}
                />
              </div>
              <Form.Description>
                {t('Used when staff or a sales channel holds seats without saying how long.')}
              </Form.Description>
              <Form.Message />
            </Form.Item>
          )}
        />
      </Form.Section>
    </SectionAnchor>
  );
};

export const RefundsSection = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const disabled = useDisabled();

  return (
    <SectionAnchor id="refunds">
      <Form.Section
        title={t('Refunds')}
        description={t(
          'How much comes back when a booking is cancelled, by how early. Tours without their own rules use these. A booking keeps the rules it was sold with.',
        )}
      >
        <Form.Field
          control={control}
          name="refunds"
          rules={{ validate: (rows) => refundProblem(rows, t) ?? true }}
          render={({ field }) => (
            <Form.Item>
              <RefundRules rows={field.value} disabled={disabled} onChange={field.onChange} />
              <Form.Message />
            </Form.Item>
          )}
        />
      </Form.Section>
    </SectionAnchor>
  );
};
