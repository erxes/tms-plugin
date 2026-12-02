import { type Icon, IconDots } from '@tabler/icons-react';
import { Button, DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

export interface MenuItem {
  label: string;
  icon: Icon;
  shown: boolean;
  run: () => void;
  /** The record's next step: shown as a button beside the menu, as PMS and eCommerce do. */
  primary?: boolean;
  destructive?: boolean;
}

/** A record panel's actions: its next step as a button, the rest behind "…". */
export const MoreMenu = ({ items }: { items: MenuItem[] }) => {
  const { t } = useTranslation('tms');
  const shown = items.filter((item) => item.shown);
  const primary = shown.find((item) => item.primary && !item.destructive);
  const rest = shown.filter((item) => item !== primary);

  if (!shown.length) return null;

  return (
    <div className="flex items-center gap-1">
      {primary && (
        <Button size="sm" onClick={primary.run}>
          <primary.icon />
          {primary.label}
        </Button>
      )}
      {rest.length > 0 && (
        <DropdownMenu>
          <DropdownMenu.Trigger
            render={<Button variant="ghost" size="icon" aria-label={t('More actions')} />}
          >
            <IconDots />
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="end">
            {rest.map((item) => (
              <DropdownMenu.Item
                key={item.label}
                variant={item.destructive ? 'destructive' : 'default'}
                onClick={item.run}
              >
                <item.icon />
                {item.label}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu>
      )}
    </div>
  );
};
