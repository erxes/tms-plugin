import { useTranslation } from 'react-i18next';
import { Field, Input, TextArea } from '../ui/form.tsx';

export const EnquiryFields = ({ today }: { today: string }) => {
  const { t } = useTranslation();

  return (
    <>
      <Field label={t('Your name')}>
        {(ids) => <Input {...ids} name="name" autoComplete="name" required maxLength={200} />}
      </Field>
      <fieldset className="grid gap-4 rounded-xl border border-line p-4 sm:grid-cols-2">
        <legend className="px-1 text-sm font-medium">
          {t('Enter an email address or phone number')}
        </legend>
        <Field label={t('Email')}>
          {(ids) => (
            <Input {...ids} name="email" autoComplete="email" type="email" maxLength={254} />
          )}
        </Field>
        <Field label={t('Phone')}>
          {(ids) => <Input {...ids} name="phone" autoComplete="tel" type="tel" maxLength={40} />}
        </Field>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Preferred travel date')} optional={t('optional')}>
          {(ids) => <Input {...ids} name="travelDate" type="date" min={today} />}
        </Field>
        <Field label={t('Number of travellers')}>
          {(ids) => (
            <Input
              {...ids}
              name="travellers"
              type="number"
              required
              min={1}
              max={500}
              defaultValue={1}
            />
          )}
        </Field>
      </div>
      <Field
        label={t('Special requirements')}
        hint={t('Leave out passport numbers and other sensitive details.')}
        optional={t('optional')}
      >
        {(ids) => <TextArea {...ids} name="message" maxLength={1000} />}
      </Field>
      <input type="text" name="website" hidden tabIndex={-1} autoComplete="off" />
    </>
  );
};

export const EnquiryProblem = ({
  problem,
}: {
  problem: 'invalid' | 'limited' | 'duplicate' | 'unavailable' | 'offline';
}) => {
  const { t } = useTranslation();

  const messages = {
    invalid: t(
      'Check your name, contact details, travel date and number of travellers. Provide an email address or a valid phone number.',
    ),
    limited: t('Too many enquiries. Wait a minute and try again.'),
    duplicate: t('An enquiry was already sent from this form. Reopen it to start a new enquiry.'),
    unavailable: t('This tour is unavailable for online enquiries.'),
    offline: t('The enquiry could not be sent. Try again in a moment.'),
  };

  return (
    <p role="alert" className="rounded-xl bg-danger-soft p-4 text-sm text-danger">
      {messages[problem]}
    </p>
  );
};
