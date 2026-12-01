import {
  IconAlignLeft,
  IconCalendar,
  IconCategory,
  IconCheck,
  IconCircleCheck,
  IconCoins,
  IconCreditCard,
  IconHash,
  IconLetterCase,
  IconMapPin,
  IconMountain,
  IconReceiptRefund,
  IconUsersGroup,
  IconX,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Editable, EditList, EditNumber, EditRefunds, EditText } from '~/components/EditFields.tsx';
import { Field, MemberRow } from '~/components/Panel.tsx';
import { EditTerms } from '~/components/PaymentTerms.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type TextField = 'name' | 'code' | 'destination' | 'category' | 'tourType' | 'difficulty';

const useTourEdit = (tour: Tour) => {
  const scope = `${TOUR}.${tour.id}`;
  const update = useMutation(orpc.tours.update.mutationOptions(useAfterChange([orpc.tours.key()])));

  const save = (fields: Omit<Inputs['tours']['update'], 'id'>) =>
    update.mutate({ id: tour.id, ...fields });

  return {
    scope,
    save,
    text: (field: TextField) => ({
      scope: `${scope}.${field}`,
      value: tour[field],
      onSave: (value: string) => save({ [field]: value }),
    }),
  };
};

export const TourFacts = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { scope, save, text } = useTourEdit(tour);

  return (
    <PanelSection title={t('Tour')}>
      <Field label="Status" icon={IconCircleCheck}>
        <StatusBadge status={tour.status} />
      </Field>
      <Editable editable={can('tms.tour.manage')}>
        <EditText label="Name" icon={IconLetterCase} {...text('name')} />
        <EditText label="Code" icon={IconHash} {...text('code')} />
        <EditNumber
          label="Days"
          icon={IconCalendar}
          scope={`${scope}.durationDays`}
          value={tour.durationDays}
          onSave={(days) => save({ durationDays: days || 1 })}
        />
        <EditNumber
          label="Min group"
          icon={IconUsersGroup}
          scope={`${scope}.minGroupSize`}
          value={tour.minGroupSize}
          onSave={(size) => save({ minGroupSize: size || 1 })}
        />
        <EditNumber
          label="Max group"
          icon={IconUsersGroup}
          scope={`${scope}.maxGroupSize`}
          value={tour.maxGroupSize}
          onSave={(size) => save({ maxGroupSize: size || null })}
        />
        <EditText
          label="Currency"
          icon={IconCoins}
          scope={`${scope}.currency`}
          value={tour.currency}
          onSave={(currency) => save({ currency: currency.toUpperCase() })}
        />
      </Editable>
      <MemberRow label="Created by" memberId={tour.createdBy} />
    </PanelSection>
  );
};

export const TourDetails = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { scope, save, text } = useTourEdit(tour);

  return (
    <PanelSection title={t('Details')}>
      <Editable editable={can('tms.tour.manage')}>
        <EditText label="Destination" icon={IconMapPin} {...text('destination')} />
        <EditText label="Category" icon={IconCategory} {...text('category')} />
        <EditText label="Type" icon={IconCategory} {...text('tourType')} />
        <EditText label="Difficulty" icon={IconMountain} {...text('difficulty')} />
        <EditRefunds
          label="Refunds"
          icon={IconReceiptRefund}
          scope={`${scope}.cancellationPolicy`}
          value={tour.cancellationPolicy}
          onSave={(cancellationPolicy) => save({ cancellationPolicy })}
        />
        <EditTerms
          label="Payments"
          icon={IconCreditCard}
          scope={`${scope}.paymentTerms`}
          value={tour.paymentTerms}
          currency={tour.currency}
          fallback={t('the Settings terms')}
          onSave={(paymentTerms) => save({ paymentTerms })}
        />
        <EditList
          label="Included"
          icon={IconCheck}
          scope={`${scope}.included`}
          value={tour.included}
          onSave={(included) => save({ included })}
        />
        <EditList
          label="Not included"
          icon={IconX}
          scope={`${scope}.excluded`}
          value={tour.excluded}
          onSave={(excluded) => save({ excluded })}
        />
        <EditText
          label="Description"
          icon={IconAlignLeft}
          scope={`${scope}.description`}
          value={tour.description}
          onSave={(description) => save({ description })}
        />
      </Editable>
    </PanelSection>
  );
};
