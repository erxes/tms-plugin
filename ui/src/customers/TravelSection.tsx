import { useMutation, useQuery } from '@tanstack/react-query';
import { Spinner, type TRecordSectionProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { personalOf, PersonalFields } from '../bookings/Passengers.tsx';
import { FormInput, SaveForm } from '../components/Forms.tsx';
import { ErrorText } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

type Travel = Outputs['customers']['travel'];

const TravelForm = ({ travel }: { travel: Travel }) => {
  const { t } = useTranslation('tms');

  const save = useMutation(
    orpc.customers.saveTravel.mutationOptions(useAfterChange([orpc.customers.key()])),
  );

  return (
    <SaveForm
      save={(form) =>
        save.mutate({
          customerId: travel.customerId,
          nationality: text(form, 'nationality'),
          dietaryRequirements: text(form, 'dietaryRequirements'),
          ...personalOf(form),
        })
      }
      error={save.error}
      pending={save.isPending}
    >
      <FormInput label={t('Nationality')} name="nationality" defaultValue={travel.nationality} />
      <PersonalFields passenger={travel} />
      <FormInput
        label={t('Diet')}
        name="dietaryRequirements"
        defaultValue={travel.dietaryRequirements}
      />
    </SaveForm>
  );
};

const Travel = ({ customerId }: { customerId: string }) => {
  const travel = useQuery(orpc.customers.travel.queryOptions({ input: { customerId } }));

  if (travel.isPending) return <Spinner size="sm" />;

  if (travel.isError) return <ErrorText error={travel.error} />;

  return <TravelForm key={JSON.stringify(travel.data)} travel={travel.data} />;
};

/** Passport, birth date, nationality, emergency contact and diet on core's customer. */
export const TravelSection = ({ contentId }: TRecordSectionProps) => {
  const { can } = useAccess();

  return can('tms.passenger.personal') ? <Travel customerId={contentId} /> : null;
};
