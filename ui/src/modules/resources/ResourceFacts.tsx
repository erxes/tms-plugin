import { FormGroup } from '~/components/Forms.tsx';
import { Field } from '~/components/Panel.tsx';
import { memberQueries } from '@erxes/core-contract/client';
import {
  IconCategory,
  IconCircleCheck,
  IconCoins,
  IconId,
  IconLanguage,
  IconLetterCase,
  IconNotes,
  IconSparkles,
  IconUsers,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useMemberOptions, fromAmountInput, toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import {
  Editable,
  EditChoice,
  EditTags,
  EditMember,
  EditNumber,
  EditCurrency,
  EditText,
} from '~/components/EditFields.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Resource } from '~/lib/api.ts';
import { money } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { isPerson, RESOURCE_STATUSES, RESOURCE_TYPES } from '~/lib/options.ts';
import { RESOURCE } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

export const useMemberName = () => {
  const { options } = useMemberOptions(memberQueries, true);

  return (id: string) => options.find((option) => option.value === id)?.label;
};

const useResourceEdit = (resource: Resource) => {
  const update = useMutation(
    orpc.resources.update.mutationOptions(useAfterChange([orpc.resources.key()])),
  );

  return {
    scope: `${RESOURCE}.${resource.id}`,
    save: (fields: Omit<Inputs['resources']['update'], 'id'>) =>
      update.mutate({ id: resource.id, ...fields }),
  };
};

export const ResourceFacts = ({ resource }: { resource: Resource }) => {
  const { can } = useAccess();
  const nameOf = useMemberName();
  const { scope, save } = useResourceEdit(resource);

  return (
    <Editable editable={can('tms.resource.manage')}>
      <EditText
        label="Name"
        icon={IconLetterCase}
        scope={`${scope}.name`}
        value={resource.name}
        onSave={(name) => save({ name })}
      />
      <EditChoice
        label="Type"
        icon={IconCategory}
        scope={`${scope}.type`}
        value={resource.type}
        options={RESOURCE_TYPES}
        onSave={(type) => save({ type })}
      />
      {isPerson(resource.type) && (
        <EditMember
          label="Team member"
          scope={`${scope}.userId`}
          value={resource.userId}
          onSave={(userId) => save({ userId, ...(userId && { name: nameOf(userId) }) })}
        />
      )}
      <EditChoice
        label="Status"
        icon={IconCircleCheck}
        scope={`${scope}.status`}
        value={resource.status}
        options={RESOURCE_STATUSES}
        onSave={(status) => save({ status })}
      />
    </Editable>
  );
};

export const ResourceDetails = ({ resource }: { resource: Resource }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { scope, save } = useResourceEdit(resource);

  return (
    <>
      <FormGroup title={t('Details')}>
        <Editable editable={can('tms.resource.manage')}>
          {resource.type === 'vehicle' && (
            <EditNumber
              label="Seats"
              icon={IconUsers}
              scope={`${scope}.capacity`}
              value={resource.capacity}
              onSave={(capacity) => save({ capacity: capacity || null })}
            />
          )}
          {(resource.type === 'vehicle' || resource.type === 'driver') && (
            <EditText
              label="License"
              icon={IconId}
              scope={`${scope}.license`}
              value={resource.license}
              onSave={(license) => save({ license })}
            />
          )}
          {isPerson(resource.type) && (
            <>
              <EditTags
                label="Skills"
                icon={IconSparkles}
                value={resource.skills}
                onSave={(skills) => save({ skills })}
              />
              <EditTags
                label="Languages"
                icon={IconLanguage}
                value={resource.languages}
                onSave={(languages) => save({ languages })}
              />
            </>
          )}
          <EditText
            label="Notes"
            icon={IconNotes}
            scope={`${scope}.notes`}
            value={resource.notes}
            onSave={(notes) => save({ notes })}
          />
        </Editable>
      </FormGroup>
      {can('tms.cost.view') && <ResourceRates resource={resource} />}
    </>
  );
};

const ResourceRates = ({ resource }: { resource: Resource }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const { scope, save } = useResourceEdit(resource);
  const unit = resource.currency;

  return (
    <FormGroup title={t('Rates')}>
      <Editable editable={can('tms.resource.manage')}>
        <EditCurrency
          required={resource.costRate !== null}
          scope={`${scope}.currency`}
          value={resource.currency}
          onSave={(currency) => save({ currency })}
        />

        {unit ? (
          <EditNumber
            label="Day rate"
            icon={IconCoins}
            scope={`${scope}.costRate`}
            value={
              resource.costRate === null ? null : Number(toAmountInput(resource.costRate, unit))
            }
            format={(rate) => money(fromAmountInput(String(rate), unit), unit)}
            onSave={(rate) => save({ costRate: fromAmountInput(String(rate), unit) })}
          />
        ) : (
          <Field label="Day rate" icon={IconCoins}>
            <span className="text-xs text-muted-foreground">
              {t('A day rate needs a currency')}
            </span>
          </Field>
        )}
      </Editable>
    </FormGroup>
  );
};
