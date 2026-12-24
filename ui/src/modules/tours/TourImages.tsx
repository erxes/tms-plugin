import { useQuery } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import type { Tour } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { ImageField } from './ImageField.tsx';

/** The tour's pictures; Edit changes them with the rest of the tour. */
export const TourImages = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const images = useQuery(orpc.tours.images.queryOptions({ input: { id: tour.id } }));

  if (!images.data) return <ErrorText error={images.error} />;

  return (
    <PanelSection title={t('Tour images')}>
      <ImageField
        key={JSON.stringify([tour.id, images.data])}
        label={t('Tour images')}
        name="imageIds"
        limit={20}
        thumbnail
        hideLabel
        initial={images.data}
        disabled
      />
    </PanelSection>
  );
};
