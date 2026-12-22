import { TourPlaces } from './TourPlaces.tsx';
import { CURRENCY_CODES } from '~/lib/format.ts';
import { EditRefunds } from '~/components/EditRefunds.tsx';
import {
  IconAlignLeft,
  IconCalendar,
  IconCalendarRepeat,
  IconCheck,
  IconCircleCheck,
  IconCoins,
  IconCreditCard,
  IconHash,
  IconLetterCase,
  IconLock,
  IconMountain,
  IconPlaneArrival,
  IconReceipt2,
  IconReceiptRefund,
  IconUsersGroup,
  IconX,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Editable, EditChoice, EditItems, EditNumber, EditText } from '~/components/EditFields.tsx';
import { Field, MemberRow } from '~/components/Panel.tsx';
import { EditTerms } from '~/components/PaymentTerms.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Tour } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { PRICING_MODES, TOUR_MARKETS, TOUR_SCHEDULINGS } from '~/lib/options.ts';
import { TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type TextField = 'name' | 'code' | 'difficulty';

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
    <>
      <PanelSection title={t('Basic information')}>
        <Field label="Status" icon={IconCircleCheck}>
          <StatusBadge status={tour.status} />
        </Field>
        {tour.kind === 'private' && (
          <Field label="Kind" icon={IconLock}>
            <span className="text-sm">
              {t('Private trip: one booking’s, never listed. Copy it to sell it.')}
            </span>
          </Field>
        )}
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
        </Editable>
        <MemberRow label="Created by" memberId={tour.createdBy} />
      </PanelSection>
      <TourSelling tour={tour} />
    </>
  );
};

const TourSelling = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { scope, save } = useTourEdit(tour);

  return (
    <PanelSection title={t('Selling')}>
      <Editable editable={can('tms.tour.manage')}>
        <EditChoice
          label="Runs"
          icon={IconCalendarRepeat}
          scope={`${scope}.scheduling`}
          value={tour.scheduling}
          options={TOUR_SCHEDULINGS}
          onSave={(scheduling) => save({ scheduling })}
        />
        <EditChoice
          label="Pricing"
          icon={IconReceipt2}
          scope={`${scope}.pricingMode`}
          value={tour.pricingMode}
          options={PRICING_MODES}
          onSave={(pricingMode) => save({ pricingMode })}
        />
        <EditChoice
          label="Market"
          icon={IconPlaneArrival}
          scope={`${scope}.market`}
          value={tour.market}
          options={TOUR_MARKETS}
          onSave={(market) => save({ market })}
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
        <EditChoice
          label="Currency"
          icon={IconCoins}
          scope={`${scope}.currency`}
          value={tour.currency}
          options={CURRENCY_CODES}
          onSave={(currency) => save({ currency })}
        />
      </Editable>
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
        <TourPlaces tour={tour} />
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
        <EditItems
          label="Included"
          icon={IconCheck}
          scope={`${scope}.included`}
          value={tour.included}
          onSave={(included) => save({ included })}
        />
        <EditItems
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
