import { IconExternalLink, IconLayoutList, IconPencil } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useCanEditRecord } from '~/lib/editRecord.ts';
import { useRecordNavigation } from '~/lib/recordNavigation.ts';
import { type RecordType, TOUR } from '~/lib/records.ts';
import type { MenuItem } from './MoreMenu.tsx';
import { RowMenu } from './RowMenu.tsx';

/** A record's row menu: open it, edit it when it can be, then the list's own actions. */
export const RecordRowMenu = ({
  recordType,
  id,
  status,
  actions = [],
}: {
  recordType: RecordType;
  id: string;
  /** Some records change only in some statuses. */
  status?: string;
  actions?: MenuItem[];
}) => {
  const { t } = useTranslation('tms');
  const { openRecord, editRecord, openBuilder } = useRecordNavigation();
  const editable = useCanEditRecord(recordType, status);
  const isTour = recordType === TOUR;

  return (
    <RowMenu
      items={[
        {
          label: isTour ? t('Open tour') : t('Open record'),
          icon: IconExternalLink,
          shown: true,
          run: () => openRecord(recordType, id),
        },
        {
          label: t('Edit'),
          icon: IconPencil,
          shown: editable,
          run: () => editRecord(recordType, id),
        },
        {
          label: t('Open tour builder'),
          icon: IconLayoutList,
          shown: isTour,
          run: () => openBuilder(id),
        },
        ...actions,
      ]}
    />
  );
};
