import type { Icon } from '@tabler/icons-react';
import { Empty, ListFilterEmpty } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

export const ListEmpty = ({
  spec,
  add,
}: {
  spec: { icon: Icon; emptyTitle: string; emptyText: string; records: string };
  add: ReactNode;
}) => {
  const { t } = useTranslation('tms');

  return (
    <ListFilterEmpty
      records={t(spec.records)}
      fallback={
        <Empty className="pointer-events-none absolute inset-x-0 top-10 bottom-0 justify-center">
          <Empty.Header>
            <Empty.Media variant="icon">
              <spec.icon />
            </Empty.Media>
            <Empty.Title>{t(spec.emptyTitle)}</Empty.Title>
            <Empty.Description className="max-w-80">{t(spec.emptyText)}</Empty.Description>
          </Empty.Header>
          {add && <Empty.Content className="pointer-events-auto">{add}</Empty.Content>}
        </Empty>
      }
    />
  );
};
