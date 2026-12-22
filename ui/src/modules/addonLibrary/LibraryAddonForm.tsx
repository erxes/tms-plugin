import { ChannelField } from '@/channels/ChannelScope.tsx';
import { channelOf } from '@/channels/ChannelSelect.tsx';
import { IconCoins, IconNotes, IconTag, IconUsers } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { ADDON_UNITS, oneOf } from '~/lib/options.ts';
import { orpc } from '~/orpc.ts';

/** The item the member typed: its price in minor units of the currency they picked. */
const itemOf = (form: FormData) => {
  const currency = text(form, 'currency');

  return {
    channelId: channelOf(form),
    name: text(form, 'name'),
    description: text(form, 'description'),
    unit: oneOf(ADDON_UNITS, text(form, 'unit')),
    price: fromAmountInput(text(form, 'price') || '0', currency),
    currency,
  };
};

/** The side panel's form for a new library add-on, priced in the organisation's currency at first. */
export const LibraryAddonNew = ({ onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('tms');
  const currency = useQuery(orpc.settings.get.queryOptions()).data?.defaultCurrency;

  const create = useMutation(
    orpc.addonLibrary.create.mutationOptions(
      useAfterChange([orpc.addonLibrary.key()], (saved: { id: string }) => onCreated(saved.id)),
    ),
  );

  return (
    <SaveForm
      save={(form) => create.mutate(itemOf(form))}
      error={create.error}
      pending={create.isPending}
      submit={t('Create library add-on')}
      onCancel={onCancel}
    >
      <FormGroup title={t('Basic information')}>
        <ChannelField />
        <FormInput
          label={t('Name')}
          icon={IconTag}
          name="name"
          placeholder={t('e.g. Airport pickup')}
          required
          maxLength={200}
        />
        <FormTextarea label={t('Description')} icon={IconNotes} name="description" />
      </FormGroup>
      <FormGroup title={t('Selling')}>
        <FormSelect
          label={t('Charged')}
          icon={IconUsers}
          name="unit"
          options={ADDON_UNITS}
          defaultValue="per_passenger"
          required
        />
        <FormInput
          label={t('Price')}
          icon={IconCoins}
          name="price"
          type="number"
          step="any"
          min={0}
          required
        />
        <CurrencySelect
          key={currency}
          defaultValue={currency}
          required
          hint={t('Only tours in this currency can take it.')}
        />
      </FormGroup>
    </SaveForm>
  );
};
