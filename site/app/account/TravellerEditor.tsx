import { useTranslation } from 'react-i18next';
import { Form, Link, useNavigation } from 'react-router';
import { Button } from '../ui/button.tsx';
import { Field, Input, TextArea } from '../ui/form.tsx';
import type { SaveAnswer } from './travellers.server.ts';

export interface EditableTraveller {
  id: string;
  passengerType: string;
  firstName: string;
  lastName: string;
  whose: 'you' | 'booking' | 'other';
  nationality: string;
  documentType: string;
  dietaryRequirements: string;
  specialRequirements: string;
  onFile: {
    birthDate: boolean;
    documentNumber: boolean;
    documentExpiry: boolean;
    emergencyContact: boolean;
  };
}

const TYPE_NAMES: Record<string, string> = { adult: 'Adult', child: 'Child', infant: 'Infant' };

const PROBLEMS = {
  closed: 'These details can no longer change online. Contact the company.',
  invalid: 'Some details aren’t right. Check them and try again.',
} as const;

/** A private field: never shown, only whether it is on file; what is typed replaces it. */
const Private = ({
  name,
  label,
  type = 'text',
  onFile,
}: {
  name: string;
  label: string;
  type?: string;
  onFile: boolean;
}) => {
  const { t } = useTranslation();

  return (
    <Field
      label={label}
      hint={onFile ? t('On file. Type a new one to replace it.') : t('Not given yet.')}
    >
      {(ids) => <Input {...ids} name={name} type={type} autoComplete="off" />}
    </Field>
  );
};

/** What a traveller may change besides their name; private fields only say they're on file. */
const Details = ({ traveller }: { traveller: EditableTraveller }) => {
  const { t } = useTranslation();

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('Nationality')}>
          {(ids) => <Input {...ids} name="nationality" defaultValue={traveller.nationality} />}
        </Field>
        <Private
          name="birthDate"
          label={t('Date of birth')}
          type="date"
          onFile={traveller.onFile.birthDate}
        />
        <Field label={t('Document type')}>
          {(ids) => (
            <Input
              {...ids}
              name="documentType"
              placeholder={t('Passport')}
              defaultValue={traveller.documentType}
            />
          )}
        </Field>
        <Private
          name="documentNumber"
          label={t('Passport or ID number')}
          onFile={traveller.onFile.documentNumber}
        />
        <Private
          name="documentExpiry"
          label={t('Document expiry')}
          type="date"
          onFile={traveller.onFile.documentExpiry}
        />
        <Private
          name="emergencyContact"
          label={t('Emergency contact (name and phone)')}
          onFile={traveller.onFile.emergencyContact}
        />
        <Field label={t('Dietary requirements')}>
          {(ids) => (
            <Input
              {...ids}
              name="dietaryRequirements"
              defaultValue={traveller.dietaryRequirements}
            />
          )}
        </Field>
      </div>
      <Field label={t('Special requirements')}>
        {(ids) => (
          <TextArea
            {...ids}
            name="specialRequirements"
            maxLength={1000}
            defaultValue={traveller.specialRequirements}
          />
        )}
      </Field>
    </>
  );
};

/** One traveller's form: what they may change, saved on its own. */
export const TravellerEditor = ({
  traveller,
  place,
  answer,
  language,
}: {
  traveller: EditableTraveller;
  place: number;
  answer: SaveAnswer | null;
  language: string;
}) => {
  const { t } = useTranslation();
  const navigation = useNavigation();

  const busy =
    navigation.state !== 'idle' && navigation.formData?.get('passengerId') === traveller.id;

  const own = traveller.whose === 'booking';
  const name = `${traveller.firstName} ${traveller.lastName}`.trim() || t('A traveller');
  const legend = `${t('Traveller {{number}}', { number: place })} · ${t(TYPE_NAMES[traveller.passengerType] ?? 'Adult')}`;

  if (traveller.whose === 'other') {
    return (
      <section className="flex flex-col gap-1 rounded-2xl border border-line bg-raised p-5 text-sm">
        <h2 className="font-semibold">{legend}</h2>
        <p>{name}</p>
        <p className="text-muted">{t('They keep their own details in their own account.')}</p>
      </section>
    );
  }

  return (
    <Form
      method="post"
      // Private details: no browser fills or restores them.
      autoComplete="off"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-raised p-5"
    >
      <fieldset className="flex min-w-0 flex-col gap-4">
        <legend className="font-semibold">
          {legend}{' '}
          {traveller.whose === 'you' && (
            <span className="font-normal text-muted">· {t('You')}</span>
          )}
        </legend>
        <input type="hidden" name="passengerId" value={traveller.id} />
        {own ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('First name')}>
              {(ids) => (
                <Input {...ids} name="firstName" required defaultValue={traveller.firstName} />
              )}
            </Field>
            <Field label={t('Last name')}>
              {(ids) => <Input {...ids} name="lastName" defaultValue={traveller.lastName} />}
            </Field>
          </div>
        ) : (
          <p className="text-sm">
            {name} ·{' '}
            <Link
              to={`/${language}/account/profile`}
              className="text-brand-ink underline underline-offset-4"
            >
              {t('Change your name in your profile')}
            </Link>
          </p>
        )}
        <Details traveller={traveller} />
      </fieldset>
      {answer?.passengerId === traveller.id &&
        (answer.ok ? (
          <output className="text-sm font-medium text-success">{t('Saved')}</output>
        ) : (
          <p role="alert" className="text-sm text-danger">
            {t(PROBLEMS[answer.problem])}
          </p>
        ))}
      <Button type="submit" variant="primary" disabled={busy} className="self-start">
        {busy ? t('Saving…') : t('Save')}
      </Button>
    </Form>
  );
};
