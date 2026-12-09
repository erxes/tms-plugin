import { useTranslation } from 'react-i18next';
import { Check, Field, Input } from '../ui/form.tsx';
import { type Detail, type FieldProblems, problemText, type TravellerForm } from './forms.ts';

const TYPE_NAMES = { adult: 'Adult', child: 'Child', infant: 'Infant' } as const;

type Text = Exclude<keyof TravellerForm, 'slot' | 'type' | 'singleRoom'>;

interface Spec {
  field: Text;
  label: string;
  type?: string;
  auto?: string;
  hint?: string;
  /** Empty is fine: the company doesn't need it before the trip. */
  optional?: boolean;
}

/** The fields a traveller fills in: a name always, then what the company needs. */
const specsFor = (details: Detail[]): Spec[] => [
  { field: 'firstName', label: 'First name', auto: 'given-name' },
  {
    field: 'lastName',
    label: 'Last name',
    auto: 'family-name',
    optional: !details.includes('lastName'),
  },
  ...(details.includes('contact')
    ? ([
        {
          field: 'email',
          label: 'Email',
          type: 'email',
          hint: 'An email or a phone number',
          optional: true,
        },
        { field: 'phone', label: 'Phone', type: 'tel', optional: true },
      ] satisfies Spec[])
    : []),
  ...(
    [
      { field: 'birthDate', label: 'Date of birth', type: 'date', auto: 'bday' },
      { field: 'nationality', label: 'Nationality', auto: 'country-name' },
      { field: 'documentNumber', label: 'Passport or ID number' },
      { field: 'emergencyContact', label: 'Emergency contact (name and phone)' },
    ] satisfies (Spec & { field: Detail })[]
  ).filter((spec) => details.includes(spec.field)),
];

/**
 * One traveller: a name always, then only what the company needs before the trip. Passports and
 * birth dates go to the company with the booking and are never shown back on this site.
 */
export const TravellerFields = ({
  at,
  traveller,
  details,
  problems,
  singleRooms,
  onChange,
}: {
  at: number;
  traveller: TravellerForm;
  details: Detail[];
  problems: FieldProblems;
  /** Whether the trip has nights, so a traveller may ask for a room of their own. */
  singleRooms: boolean;
  onChange: (traveller: TravellerForm) => void;
}) => {
  const { t } = useTranslation();

  return (
    <fieldset className="flex min-w-0 flex-col gap-4 rounded-2xl border border-line bg-raised p-5">
      <legend className="px-1 font-semibold">
        {t('Traveller {{number}}', { number: at + 1 })}{' '}
        <span className="font-normal text-muted">· {t(TYPE_NAMES[traveller.type])}</span>
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">
        {specsFor(details).map((spec) => (
          <Field
            key={spec.field}
            label={t(spec.label)}
            hint={spec.hint && t(spec.hint)}
            optional={
              spec.optional && spec.field !== 'email' && spec.field !== 'phone'
                ? t('optional')
                : undefined
            }
            error={problemText(problems, `travellers.${at}.${spec.field}`, t)}
          >
            {(ids) => (
              <Input
                {...ids}
                required={!spec.optional}
                type={spec.type ?? 'text'}
                autoComplete={spec.auto ?? 'off'}
                value={traveller[spec.field]}
                onChange={(event) => onChange({ ...traveller, [spec.field]: event.target.value })}
              />
            )}
          </Field>
        ))}
      </div>
      {singleRooms && traveller.type === 'adult' && (
        <Check
          label={t('A room of their own')}
          hint={t('A single room may cost extra; the price shows in the review.')}
          checked={traveller.singleRoom}
          onChange={(event) => onChange({ ...traveller, singleRoom: event.target.checked })}
        />
      )}
    </fieldset>
  );
};
