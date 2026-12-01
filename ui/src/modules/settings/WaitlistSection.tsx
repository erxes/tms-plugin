import { Form, InputGroup } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormPage, SwitchField } from './FormPage.tsx';
import { MAX_OFFER_HOURS, type Values } from './values.ts';

const OfferHoursField = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();

  return (
    <Form.Field
      control={control}
      name="waitlistOfferHours"
      rules={{
        validate: (value) => {
          const hours = Number(value);

          return (
            (Number.isInteger(hours) && hours >= 1 && hours <= MAX_OFFER_HOURS) ||
            t('Use a whole number, up to 14 days in all')
          );
        },
      }}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('Hold an offer for')}</Form.Label>
          <InputGroup className="w-56">
            <Form.Control>
              <InputGroup.Input {...field} inputMode="numeric" autoComplete="off" />
            </Form.Control>
            <InputGroup.Addon align="end">{t('hours')}</InputGroup.Addon>
          </InputGroup>
          <Form.Description>
            {t('An offer nobody books in this time lapses, and its seats go to the next in line.')}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

export const WaitlistSection = () => {
  const { t } = useTranslation('tms');

  return (
    <FormPage id="waitlist">
      <Form.Section
        title={t('Waitlist')}
        description={t(
          'Travellers can wait for a full departure. Seats that free up are offered to them in the order they joined.',
        )}
      >
        <div className="flex flex-col gap-4">
          <SwitchField
            name="waitlistAutoOffer"
            label={t('Offer freed seats by themselves')}
            description={t(
              'When seats free up, they are held for the first travellers in line they fit, and the travellers are told. Off: staff offer them from the departure.',
            )}
          />
          <OfferHoursField />
        </div>
      </Form.Section>
    </FormPage>
  );
};
