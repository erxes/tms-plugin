import { Textarea } from 'erxes-ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { StackedRow } from '~/components/StackedRow.tsx';
import type { Outputs } from '~/lib/api.ts';
import { ImageField } from './ImageField.tsx';

/** What an itinerary has beside its days: a cover image and notes. */
export const VersionFields = ({
  version,
  editable,
  onEdit,
}: {
  version: Pick<Outputs['itineraries']['get'], 'notes' | 'coverImageId'>;
  editable: boolean;
  onEdit: () => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <ImageField
        name="coverImageId"
        label={t('Itinerary cover')}
        initial={version.coverImageId ? [version.coverImageId] : []}
        limit={1}
        disabled={!editable}
        onEdit={onEdit}
      />
      <div className="sm:col-span-2">
        <StackedRow label={t('Notes')} htmlFor={id}>
          <Textarea
            id={id}
            name="notes"
            rows={6}
            text="sm"
            defaultValue={version.notes}
            disabled={!editable}
          />
        </StackedRow>
      </div>
    </div>
  );
};
