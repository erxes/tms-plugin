import { IconDots } from '@tabler/icons-react';
import { Button, DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

export interface MenuItem {
  label: string;
  shown: boolean;
  run: () => void;
  destructive?: boolean;
}

/** A record's actions in the panel header's "more" menu; nothing when none applies. */
export const MoreMenu = ({ items }: { items: MenuItem[] }) => {
  const { t } = useTranslation('tms');
  const shown = items.filter((item) => item.shown);

  if (!shown.length) return null;

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={<Button variant="ghost" size="icon" aria-label={t('More actions')} />}
      >
        <IconDots />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        {shown.map((item) => (
          <DropdownMenu.Item
            key={item.label}
            variant={item.destructive ? 'destructive' : 'default'}
            onClick={item.run}
          >
            {item.label}
          </DropdownMenu.Item>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
