import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useTourWrites } from './builder/writes.ts';
import { useUploads } from './pictures/upload.tsx';

type Version = Outputs['itineraries']['get'];

const usePublishVersion = (version: Version, onPublished: () => void) => {
  const client = useQueryClient();

  const after = useAfterChange<Outputs['itineraries']['publish']>(
    [orpc.itineraries.key(), orpc.tours.key()],
    (saved) => {
      client.setQueryData(
        orpc.itineraries.get.queryOptions({ input: { id: version.id } }).queryKey,
        { ...version, ...saved },
      );
      onPublished();
    },
  );

  return useMutation(orpc.itineraries.publish.mutationOptions({ onSuccess: after.onSuccess }));
};

export const VersionActions = ({
  version,
  blocked,
  onPublished,
}: {
  version: Version;
  blocked: boolean;
  onPublished: () => void;
}) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirming = useRef(false);
  const writes = useTourWrites();
  const publish = usePublishVersion(version, onPublished);
  const { release } = useUploads();

  const remove = useMutation(
    orpc.itineraries.removeDraft.mutationOptions(
      useAfterChange(
        [orpc.itineraries.list.key(), orpc.tours.key()],
        (done: { released: string[] }) => {
          for (const fileId of done.released) release(fileId);
        },
      ),
    ),
  );

  if (version.status !== 'draft') return publish.isSuccess && <PublicationSuccess />;

  const submit = async () => {
    if (blocked || writes || confirming.current) return;

    confirming.current = true;

    try {
      const accepted = await confirm({
        message: t('Publish itinerary version {{version}}?', { version: version.version }),
        options: {
          description: t(
            'Publish these saved entries: {{entries}}. Day photos: {{count}}. This version will become read-only.',
            {
              entries:
                version.days
                  .map((day) => day.title)
                  .filter(Boolean)
                  .join(', ') || t('None'),
              count: version.pictureCount,
            },
          ),
          okLabel: t('Confirm publication'),
        },
      }).then(
        () => true,
        () => false,
      );

      if (accepted) publish.mutate({ id: version.id, reviewToken: version.reviewToken });
    } finally {
      confirming.current = false;
    }
  };

  return (
    <>
      {can('tms.tour.manage') && (
        <Button
          variant="outline"
          disabled={blocked || writes}
          onClick={() => remove.mutate({ id: version.id })}
        >
          {t('Delete draft')}
        </Button>
      )}
      {can('tms.tour.publish') && (
        <Button disabled={blocked || writes} onClick={() => void submit()}>
          {t('Publish version')}
        </Button>
      )}
      <ErrorText error={publish.error ?? remove.error} />
      {publish.isSuccess && <PublicationSuccess />}
    </>
  );
};

const PublicationSuccess = () => {
  const { t } = useTranslation('tms');

  return <output className="text-xs text-success-text">{t('Itinerary version published.')}</output>;
};
