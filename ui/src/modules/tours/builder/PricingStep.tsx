import { IconReceiptRefund } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Editable, EditRefunds } from '~/components/EditFields.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { TOUR } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { Prices } from '@/tours/Prices.tsx';
import { useBuilder } from './state.tsx';

/** How the tour is priced and what a cancellation refunds; terms are with the content. */
export const PricingStep = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { saved } = useBuilder();

  const update = useMutation(
    orpc.tours.update.mutationOptions(useAfterChange([orpc.tours.key()], saved)),
  );

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {t('Priced {{mode}}; runs {{scheduling}}. Change either in Basic information.', {
          mode: label(tour.pricingMode),
          scheduling: label(tour.scheduling),
        })}
      </p>
      <Prices tour={tour} />
      <PanelSection title={t('Cancellation policy')}>
        <Editable editable={can('tms.tour.manage')}>
          <EditRefunds
            label="Refunds"
            icon={IconReceiptRefund}
            scope={`${TOUR}.${tour.id}.builder.cancellationPolicy`}
            value={tour.cancellationPolicy}
            onSave={(cancellationPolicy) => update.mutate({ id: tour.id, cancellationPolicy })}
          />
        </Editable>
      </PanelSection>
    </div>
  );
};
