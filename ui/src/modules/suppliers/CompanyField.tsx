import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { IconBuilding } from '@tabler/icons-react';
import { Combobox, Command, EntityPicker, PanelFormRow, Popover } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PickedInput, useError } from '~/components/Forms.tsx';

export type CompanyChoice = { companyId: string; name: string } | { companyId: null; name: string };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export const CompanyField = ({
  value,
  onChange,
}: {
  value: CompanyChoice | null;
  onChange: (choice: CompanyChoice) => void;
}) => {
  const { t } = useTranslation('tms');
  const id = useId();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const companies = useQuery({
    ...core.companies.list.queryOptions({ input: { search: search || undefined, limit: 20 } }),
    enabled: open,
  });

  const items = companies.data?.data ?? [];

  const choose = (choice: CompanyChoice) => {
    onChange(choice);
    setOpen(false);
  };

  return (
    <PanelFormRow
      label={t('Company')}
      icon={IconBuilding}
      htmlFor={id}
      required
      error={useError('company')}
      hint={t('Name, phone and email are edited in erxes.')}
    >
      <PickedInput name="company" value={value?.name ?? ''} />
      <Popover open={open} onOpenChange={setOpen}>
        <Combobox.Trigger id={id} variant="bordered" className="w-full">
          <Combobox.Value value={value?.name} placeholder={t('Pick or add a company')} />
        </Combobox.Trigger>
        <Combobox.Content>
          <EntityPicker
            items={items}
            itemKey={(company) => ({ id: company.id, label: company.primaryName })}
            value={value?.companyId ? [value.companyId] : []}
            onValueChange={([picked]) => {
              const company = items.find((item) => item.id === picked);

              if (company) choose({ companyId: company.id, name: company.primaryName });
            }}
            loading={companies.isPending}
            error={companies.error}
            onSearchChange={setSearch}
            searchPlaceholder={t('Search erxes companies')}
            renderCreate={(typed, clear) =>
              typed &&
              !items.some((company) => sameName(company.primaryName, typed)) && (
                <Command.Item
                  value={`new:${typed}`}
                  onSelect={() => {
                    choose({ companyId: null, name: typed });
                    clear();
                  }}
                >
                  {t('Add company “{{name}}”', { name: typed })}
                </Command.Item>
              )
            }
          />
        </Combobox.Content>
      </Popover>
    </PanelFormRow>
  );
};
