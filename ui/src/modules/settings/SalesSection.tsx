import { Form, InputGroup } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormPage, SwitchField, useDisabled } from './FormPage.tsx';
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

export const SalesSection = () => {
  const { t } = useTranslation('tms');

  return (
    <FormPage id="sales">
      <Form.Section
        title={t('Sales and deposits')}
        description={t('When sales close, what is paid up front and who takes a seat.')}
      >
        <div className="flex flex-col gap-4">
          <SalesCloseField />
          <TermsField />
          <CancelUnpaidField />
          <SwitchField
            name="confirmNeedsDeposit"
            label={t('Deposit before confirming')}
            description={t(
              "Staff can't confirm a booking until its deposit is paid, partner and website bookings included. A booking a sales channel confirms through its API skips this check.",
            )}
          />
          <SwitchField
            name="infantsTakeSeats"
            label={t('Infants require seats')}
            description={t(
              'On: an infant takes a departure seat. Off: infants travel on a lap, still listed, checked in and priced by their fare. Changing it keeps the seats of passengers already booked.',
            )}
          />
        </div>
      </Form.Section>
    </FormPage>
  );
};
