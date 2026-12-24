import { EditRefunds } from '~/components/EditRefunds.tsx';
import { IconReceiptRefund } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Section } from '~/components/Page.tsx';
import { Editable } from '~/components/EditFields.tsx';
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
  const { saved, touch, discard } = useBuilder();

  const update = useMutation(
    orpc.tours.update.mutationOptions(useAfterChange([orpc.tours.key()], saved)),
  );

  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">
        {t('Priced {{mode}}; runs {{scheduling}}. Change either in Basic information.', {
          mode: label(tour.pricingMode),
          scheduling: label(tour.scheduling),
        })}
      </p>
      <Prices tour={tour} />
      <Section title={t('Cancellation policy')}>
        <p className="text-sm text-muted-foreground">
          {t('What customers get back when they cancel. Press it to set rules for this tour.')}
        </p>
        <div className="max-w-xl rounded-lg border px-3 py-1.5">
          <Editable editable={can('tms.tour.manage')}>
            <EditRefunds
              label="Refunds"
              icon={IconReceiptRefund}
              scope={`${TOUR}.${tour.id}.builder.cancellationPolicy`}
              value={tour.cancellationPolicy}
              onSave={(cancellationPolicy) =>
                update.mutateAsync({ id: tour.id, cancellationPolicy })
              }
              onEdit={touch}
              onDiscard={discard}
              pending={update.isPending}
              error={update.error}
            />
          </Editable>
        </div>
      </Section>
    </div>
  );
};
