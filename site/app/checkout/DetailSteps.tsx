import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/button.tsx';
import { Check, Field, Input, TextArea } from '../ui/form.tsx';
import {
  type ContactForm,
  type Detail,
  type FieldProblems,
  problemText,
  type TravellerForm,
} from './forms.ts';
import { TravellerFields } from './TravellerFields.tsx';

/** Back and Continue under a step; Back keeps everything typed. */
export const StepButtons = ({ onBack, next }: { onBack: () => void; next: ReactNode }) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
      <Button type="button" variant="ghost" onClick={onBack}>
        <ArrowLeft aria-hidden className="size-4" />
        {t('Back')}
      </Button>
      {next}
    </div>
  );
};

/** Step 2: each traveller's name, and the details the company needs before the trip. */
export const TravellersStep = ({
  travellers,
  details,
  problems,
  singleRooms,
  onChange,
  onBack,
  onContinue,
}: {
  travellers: TravellerForm[];
  details: Detail[];
  problems: FieldProblems;
  singleRooms: boolean;
  onChange: (travellers: TravellerForm[]) => void;
  onBack: () => void;
  onContinue: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">{t('Write each name as it is on their passport or ID.')}</p>
      {travellers.map((traveller, at) => (
        <TravellerFields
          key={traveller.slot}
          at={at}
          traveller={traveller}
          details={details}
          problems={problems}
          singleRooms={singleRooms}
          onChange={(changed) =>
            onChange(travellers.map((each, place) => (place === at ? changed : each)))
          }
        />
      ))}
      <StepButtons
        onBack={onBack}
        next={
          <Button type="button" variant="accent" size="lg" onClick={onContinue}>
            {t('Continue')}
          </Button>
        }
      />
    </div>
  );
};

const CONTACT: {
  field: keyof ContactForm;
  label: string;
  type: string;
  auto: string;
  hint?: string;
}[] = [
  { field: 'name', label: 'Your name', type: 'text', auto: 'name' },
  {
    field: 'email',
    label: 'Email',
    type: 'email',
    auto: 'email',
    hint: 'The company writes to you here.',
  },
  { field: 'phone', label: 'Phone', type: 'tel', auto: 'tel' },
];

/** Step 3: who books, whom the company writes to, and whether they travel themselves. */
export const ContactStep = ({
  contact,
  travelling,
  first,
  notes,
  problems,
  onContact,
  onTravelling,
  onNotes,
  onBack,
  onContinue,
}: {
  contact: ContactForm;
  travelling: boolean;
  /** The first traveller's name, who the booker is when they travel. */
  first: string;
  notes: string;
  problems: FieldProblems;
  onContact: (contact: ContactForm) => void;
  onTravelling: (travelling: boolean) => void;
  onNotes: (notes: string) => void;
  onBack: () => void;
  onContinue: () => void;
}) => {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted">
        {t('The company contacts the person booking, who pays. They need not travel.')}
      </p>
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-raised p-5">
        <Check
          label={t('I am travelling too')}
          hint={first ? t('I am {{name}}, traveller 1.', { name: first }) : t('I am traveller 1.')}
          checked={travelling}
          onChange={(event) => onTravelling(event.target.checked)}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          {CONTACT.filter((spec) => !travelling || spec.field !== 'name').map((spec) => (
            <Field
              key={spec.field}
              label={t(spec.label)}
              hint={spec.hint && t(spec.hint)}
              error={problemText(problems, `contact.${spec.field}`, t)}
            >
              {(ids) => (
                <Input
                  {...ids}
                  required
                  type={spec.type}
                  autoComplete={spec.auto}
                  value={contact[spec.field]}
                  onChange={(event) => onContact({ ...contact, [spec.field]: event.target.value })}
                />
              )}
            </Field>
          ))}
        </div>
        <Field label={t('Anything the company should know?')} optional={t('optional')}>
          {(ids) => (
            <TextArea
              {...ids}
              maxLength={2000}
              value={notes}
              onChange={(event) => onNotes(event.target.value)}
            />
          )}
        </Field>
      </div>
      <StepButtons
        onBack={onBack}
        next={
          <Button type="button" variant="accent" size="lg" onClick={onContinue}>
            {t('Review the booking')}
          </Button>
        }
      />
    </div>
  );
};
