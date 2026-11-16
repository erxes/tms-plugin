import {
  IconCalendarEvent,
  IconCalendarX,
  IconFlag,
  IconHash,
  IconId,
  IconPhone,
  IconToolsKitchen2,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Spinner, type TRecordSectionProps } from 'erxes-ui';
import { EditDay, EditText } from '../components/EditFields.tsx';
import { ErrorText } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Inputs, Outputs } from '../lib/api.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

type Travel = Outputs['customers']['travel'];

type TextField =
  | 'nationality'
  | 'emergencyContact'
  | 'documentType'
  | 'documentNumber'
  | 'dietaryRequirements';

const TEXTS: { field: TextField; label: string; icon: typeof IconFlag }[] = [
  { field: 'nationality', label: 'Nationality', icon: IconFlag },
  { field: 'emergencyContact', label: 'Emergency contact', icon: IconPhone },
  { field: 'documentType', label: 'Document type', icon: IconId },
  { field: 'documentNumber', label: 'Document number', icon: IconHash },
  { field: 'dietaryRequirements', label: 'Diet', icon: IconToolsKitchen2 },
];

const TravelFields = ({ travel }: { travel: Travel }) => {
  const scope = `tms.travel.${travel.customerId}`;

  const update = useMutation(
    orpc.customers.saveTravel.mutationOptions(useAfterChange([orpc.customers.key()])),
  );

  const save = (fields: Omit<Inputs['customers']['saveTravel'], 'customerId'>) =>
    update.mutate({ customerId: travel.customerId, ...fields });

  return (
    <>
      {TEXTS.map(({ field, label, icon }) => (
        <EditText
          key={field}
          label={label}
          icon={icon}
          scope={`${scope}.${field}`}
          value={travel[field]}
          onSave={(value) => save({ [field]: value })}
        />
      ))}
      <EditDay
        label="Birth date"
        icon={IconCalendarEvent}
        scope={`${scope}.birthDate`}
        value={travel.birthDate}
        onSave={(birthDate) => save({ birthDate })}
      />
      <EditDay
        label="Document expires"
        icon={IconCalendarX}
        scope={`${scope}.documentExpiry`}
        value={travel.documentExpiry}
        onSave={(documentExpiry) => save({ documentExpiry })}
      />
    </>
  );
};

const Travel = ({ customerId }: { customerId: string }) => {
  const travel = useQuery(orpc.customers.travel.queryOptions({ input: { customerId } }));

  if (travel.isPending) return <Spinner size="sm" />;

  if (travel.isError) return <ErrorText error={travel.error} />;

  return <TravelFields travel={travel.data} />;
};

export const TravelSection = ({ contentId }: TRecordSectionProps) => {
  const { can } = useAccess();

  return can('tms.passenger.personal') ? <Travel customerId={contentId} /> : null;
};
