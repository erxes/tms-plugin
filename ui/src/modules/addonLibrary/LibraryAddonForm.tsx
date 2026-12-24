import { ChannelField } from '@/channels/ChannelScope.tsx';
import { channelOf } from '@/channels/ChannelSelect.tsx';
import { IconCoins, IconNotes, IconTag, IconUsers } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { LibraryAddon } from './LibraryAddonPanel.tsx';
import { toAmountInput, fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CurrencySelect } from '~/components/CurrencySelect.tsx';
import { FormGroup, FormInput, FormSelect, FormTextarea } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import { TranslatedFields, translationsOf } from '~/components/TranslatedFields.tsx';
import { useOwnLanguage } from '@/tours/languages.ts';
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
    translations: translationsOf(form),
  };
};

const LibraryFields = ({ item, currency }: { item?: LibraryAddon; currency?: string | null }) => {
  const { t } = useTranslation('tms');
  const own = useOwnLanguage();

  return (
    <TranslatedFields item={item} own={own}>
      <FormGroup title={t('Basic information')}>
        <ChannelField channelId={item?.channelId} />
        <FormInput
          label={t('Name')}
          icon={IconTag}
          name="name"
          defaultValue={item?.name}
          placeholder={t('e.g. Airport pickup')}
          required
          maxLength={200}
        />
        <FormTextarea
          label={t('Description')}
          icon={IconNotes}
          name="description"
          defaultValue={item?.description}
        />
      </FormGroup>
      <FormGroup title={t('Selling')}>
        <FormSelect
          label={t('Charged')}
          icon={IconUsers}
          name="unit"
          options={ADDON_UNITS}
          defaultValue={item?.unit ?? 'per_passenger'}
          required
        />
        <FormInput
          label={t('Price')}
          icon={IconCoins}
          name="price"
          defaultValue={item ? toAmountInput(item.price, item.currency) : undefined}
          type="number"
          step="any"
          min={0}
          required
        />
        <CurrencySelect
          defaultValue={currency}
          required
          hint={t('Only tours in this currency can take it.')}
        />
      </FormGroup>
    </TranslatedFields>
  );
};

export const LibraryAddonEdit = ({ item, done }: { item: LibraryAddon; done: () => void }) => {
  const update = useMutation(
    orpc.addonLibrary.update.mutationOptions(useAfterChange([orpc.addonLibrary.key()], done)),
  );

  return (
    <SaveForm
      save={(form) => update.mutate({ id: item.id, ...itemOf(form) })}
      error={update.error}
      pending={update.isPending}
      lockWhileSaving
      onCancel={done}
    >
      <LibraryFields item={item} currency={item.currency} />
    </SaveForm>
  );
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
      <LibraryFields currency={currency} />
    </SaveForm>
  );
};
