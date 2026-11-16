import { Form, InputGroup, Switch } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SectionAnchor, useDisabled } from './SectionAnchor.tsx';
import { MAX_CLOSE_HOURS, type Values } from './values.ts';

const wholeIn = (value: string, min: number, max: number) => {
  const number = Number(value);

  return value.trim() !== '' && Number.isInteger(number) && number >= min && number <= max;
};

const SalesCloseField = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();

  return (
    <Form.Field
      control={control}
      name="salesCloseHours"
      rules={{
        validate: (value) =>
          value.trim() === '' ||
          wholeIn(value, 1, MAX_CLOSE_HOURS) ||
          t('Use a whole number of hours, up to {{max}}', { max: MAX_CLOSE_HOURS }),
      }}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('Close sales')}</Form.Label>
          <InputGroup className="w-64">
            <Form.Control>
              <InputGroup.Input
                {...field}
                inputMode="numeric"
                autoComplete="off"
                placeholder={t('At the start')}
              />
            </Form.Control>
            <InputGroup.Addon align="end">{t('hours before the start')}</InputGroup.Addon>
          </InputGroup>
          <Form.Description>
            {t(
              'New departures stop taking bookings and holds this long before they leave. Empty keeps sales open until the start. Each departure can still set its own.',
            )}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const DepositField = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();

  return (
    <Form.Field
      control={control}
      name="depositPercent"
      rules={{
        validate: (value) => wholeIn(value, 0, 100) || t('Use a whole percent from 0 to 100'),
      }}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('Deposit')}</Form.Label>
          <InputGroup className="w-36">
            <Form.Control>
              <InputGroup.Input {...field} inputMode="numeric" autoComplete="off" />
            </Form.Control>
            <InputGroup.Addon align="end">{t('% of the total')}</InputGroup.Addon>
          </InputGroup>
          <Form.Description>
            {t(
              'New bookings ask for this share up front. 0 means no deposit. Staff can change it on each booking.',
            )}
          </Form.Description>
          <Form.Message />
        </Form.Item>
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
              <Form.Label>{t('Confirm only after the deposit is paid')}</Form.Label>
              <Form.Description>
                {t(
                  'Staff cannot confirm a booking until its deposit is paid. Bookings from sales channels confirm as before.',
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
    <SectionAnchor id="sales">
      <Form.Section
        title={t('Sales and deposits')}
        description={t('When sales close and what is paid up front.')}
      >
        <div className="flex flex-col gap-4">
          <SalesCloseField />
          <DepositField />
          <ConfirmField />
        </div>
      </Form.Section>
    </SectionAnchor>
  );
};
