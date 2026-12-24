import { RecordBody } from './RecordBody.tsx';
import { type Icon, IconArrowLeft, IconSettings } from '@tabler/icons-react';
import { buttonVariants, type RecordPageProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useSettingsCrumb } from '@/settings/sections.ts';
import { Link } from 'react-router-dom';
import { RECORD_TYPES } from '~/lib/recordTypes.ts';
import { Page } from './Page.tsx';

/** Records with just a Detail tab use the same slots in a single responsive column. */
export const SingleRecordPage = ({
  contentId,
  contentType,
  listPath,
  listName,
  listIcon,
}: RecordPageProps & {
  listName: string;
  listPath: string;
  /** The list's icon when it is a page of its own; without one, the list is in Settings. */
  listIcon?: Icon;
}) => {
  const { t } = useTranslation('tms');
  const settings = useSettingsCrumb();
  const type = RECORD_TYPES?.find((entry) => entry.contentType === contentType);

  if (!type) throw new Error('Unknown record type ' + contentType);

  const { Detail, Title, Actions } = type;
  const record = { contentId, contentType };

  return (
    <Page
      icon={listIcon ?? IconSettings}
      crumbs={
        listIcon
          ? [{ label: t(listName), to: listPath }, { label: t(type.title) }]
          : [settings, { label: t(listName) }]
      }
      actions={
        <Link to={listPath} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
          <IconArrowLeft aria-hidden />
          {t('Back')}
        </Link>
      }
      bodyClassName="flex flex-col"
    >
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col sm:px-6 sm:py-6">
        <div className="flex min-h-0 flex-col overflow-hidden sm:rounded-lg sm:border">
          <div className="flex min-h-10 shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
            <Title {...record} />
            {Actions && <Actions {...record} />}
          </div>
          <RecordBody Detail={Detail} {...record} />
        </div>
      </div>
    </Page>
  );
};
