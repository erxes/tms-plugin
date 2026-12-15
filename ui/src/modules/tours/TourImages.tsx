import { useMutation, useQuery } from '@tanstack/react-query';
import { PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Tour } from '~/lib/api.ts';
import { texts } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { ImageField, ImageForm } from './ImageField.tsx';

export const TourImages = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can, readOnly } = useAccess();
  const images = useQuery(orpc.tours.images.queryOptions({ input: { id: tour.id } }));
  const [round, setRound] = useState(0);

  const save = useMutation(
    orpc.tours.update.mutationOptions(useAfterChange([orpc.tours.images.key()])),
  );

  const editable = can('tms.tour.manage') && !readOnly && Boolean(tour.productId);

  if (!images.data) return <ErrorText error={images.error} />;

  const field = (
    <ImageField
      key={JSON.stringify([tour.id, images.data, round])}
      label={t('Tour images')}
      name="imageIds"
      limit={20}
      thumbnail
      hideLabel
      initial={images.data}
      disabled={!editable}
    />
  );

  return (
    <PanelSection title={t('Tour images')}>
      {editable ? (
        <ImageForm
          inline
          save={(form) => save.mutate({ id: tour.id, imageIds: texts(form, 'imageIds') })}
          pending={save.isPending}
          error={save.error}
          onCancel={() => setRound(round + 1)}
        >
          {field}
        </ImageForm>
      ) : (
        field
      )}
    </PanelSection>
  );
};
