import { Form, InputGroup, Switch } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormPage, useDisabled } from './FormPage.tsx';
import { TermsFields, termsProblem } from '~/components/PaymentTerms.tsx';
import { currencyOf, MAX_CLOSE_HOURS, type Values } from './values.ts';

const wholeIn = (value: string, min: number, max: number) => {
  const number = Number(value);

  return value.trim() !== '' && Number.isInteger(number) && number >= min && number <= max;
};

/** A whole number of hours or days the setting counts; empty turns it off. */
const WholeField = ({
  name,
  max,
  problem,
  label,
  unit,
  empty,
  description,
}: {
  name: 'salesCloseHours' | 'cancelUnpaidAfterDays';
  max: number;
  problem: string;
  label: string;
  unit: string;
  empty: string;
  description: string;
}) => {
  const { control } = useFormContext<Values>();

  return (
    <Form.Field
      control={control}
      name={name}
      rules={{ validate: (value) => value.trim() === '' || wholeIn(value, 1, max) || problem }}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{label}</Form.Label>
          <InputGroup className="w-56">
            <Form.Control>
              <InputGroup.Input
                {...field}
                inputMode="numeric"
                autoComplete="off"
                placeholder={empty}
              />
            </Form.Control>
            <InputGroup.Addon align="end">{unit}</InputGroup.Addon>
          </InputGroup>
          <Form.Description>{description}</Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const SalesCloseField = () => {
  const { t } = useTranslation('tms');

  return (
    <WholeField
      name="salesCloseHours"
      max={MAX_CLOSE_HOURS}
      problem={t('Use a whole number of hours, up to {{max}}', { max: MAX_CLOSE_HOURS })}
      label={t('Close sales')}
      unit={t('hours before the start')}
      empty={t('At the start')}
      description={t(
        'New departures stop selling this many hours before they leave. Leave empty to sell until the start. Each departure can change it.',
      )}
    />
  );
};

const TermsField = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const currency = currencyOf(useWatch({ control, name: 'defaultCurrency' }));
  const disabled = useDisabled();

  return (
    <Form.Field
      control={control}
      name="paymentTerms"
      rules={{ validate: (draft) => termsProblem(draft, currency, t) ?? true }}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('Payment terms')}</Form.Label>
          <fieldset disabled={disabled} className="contents">
            <TermsFields
              draft={field.value}
              currency={currency}
              onChange={field.onChange}
              inputRef={field.ref}
            />
          </fieldset>
          <Form.Description>
            {t(
              'New bookings pay the deposit when booked, then the installments evenly, and the balance this many days before the start. Booked later than that, all of it is due at once. A channel’s terms come first, then the tour’s, then these.',
            )}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const CancelUnpaidField = () => {
  const { t } = useTranslation('tms');

  return (
    <WholeField
      name="cancelUnpaidAfterDays"
      max={365}
      problem={t('Use a whole number of days, up to {{max}}', { max: 365 })}
      label={t('Cancel unpaid bookings')}
      unit={t('days after a missed payment')}
      empty={t('Never')}
      description={t(
        'A booking whose payment is this many days late is cancelled, with the reason recorded. Leave empty to never cancel on its own.',
      )}
    />
  );
};

const ConfirmField = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const disabled = useDisabled();

  return (
    <Form.Field
      control={control}
      name="confirmNeedsDeposit"
      render={({ field }) => (
        <Form.Item>
          <div className="flex items-start justify-between gap-4 rounded-md border p-3">
            <div className="flex flex-col gap-1">
              <Form.Label>{t('Deposit before confirming')}</Form.Label>
              <Form.Description>
                {t(
                  "Staff can't confirm a booking until its deposit is paid. Bookings from sales channels aren't affected.",
                )}
              </Form.Description>
            </div>
            <Form.Control>
              <Switch checked={field.value} disabled={disabled} onCheckedChange={field.onChange} />
            </Form.Control>
          </div>
        </Form.Item>
      )}
    />
  );
};

export const SalesSection = () => {
  const { t } = useTranslation('tms');

  return (
    <FormPage id="sales">
      <Form.Section
        title={t('Sales and deposits')}
        description={t('When sales close and what is paid up front.')}
      >
        <div className="flex flex-col gap-4">
          <SalesCloseField />
          <TermsField />
          <CancelUnpaidField />
          <ConfirmField />
        </div>
      </Form.Section>
    </FormPage>
  );
};
