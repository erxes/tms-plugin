import {
  IconActivity,
  IconBed,
  IconBus,
  IconClock,
  IconMapPin,
  IconLock,
  IconNotes,
  IconTag,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { MoreFields, OptionalSection } from '~/components/OptionalSection.tsx';
import { FormTime } from '~/components/DateFields.tsx';
import { FormGroup, FormInput, FormTextarea } from '~/components/Forms.tsx';
import { TagsField } from '~/components/TagsField.tsx';
import { SupplierPicker } from '~/components/RecordPickers.tsx';
import { TemplateWords } from './TemplateFields.tsx';
import { DailyGuidance } from './DailyGuidance.tsx';
import { MealsField } from './MealsField.tsx';
import { type Entry, holdsWords, NO_SUPPLIER } from './entries.ts';

interface EntryFieldsProps {
  entry: Entry;
  disabled: boolean;
  itinerary?: 'tour' | 'builder';
  /** Whether the entry needs its title: an itinerary's empty entry is left out of the save. */
  titled: boolean;
}

type Part = Pick<Entry, 'day'> & { name: (field: string) => string };

/** What the day is: its title, what happens and where. */
const Words = ({ day, name, titled }: Part & { titled: boolean }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconTag}
        label={t('Title')}
        name={name('title')}
        required={titled}
        defaultValue={day?.title}
      />
      <FormTextarea
        icon={IconNotes}
        label={t('Description')}
        name={name('description')}
        rows={4}
        defaultValue={day?.description}
      />
      <FormInput
        icon={IconMapPin}
        label={t('Location')}
        name={name('location')}
        defaultValue={day?.location}
      />
    </>
  );
};

const Times = ({ day, name }: Part) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormTime
        icon={IconClock}
        label={t('Starts')}
        name={name('startTime')}
        defaultValue={day?.startTime ?? ''}
      />
      <FormTime
        icon={IconClock}
        label={t('Ends')}
        name={name('endTime')}
        defaultValue={day?.endTime ?? ''}
      />
    </>
  );
};

/** Where travellers sleep, what they eat, how they get there and what they do. */
const Logistics = ({ day, name }: Part) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconBed}
        label={t('Stay')}
        name={name('accommodation')}
        defaultValue={day?.accommodation}
      />
      <MealsField name={name('meals')} defaultValue={day?.meals} />
      <FormInput
        icon={IconBus}
        label={t('Transport')}
        name={name('transport')}
        defaultValue={day?.transport}
      />
      <TagsField
        icon={IconActivity}
        label={t('Activities')}
        name={name('activities')}
        placeholder={t('Type one and press Enter')}
        defaultValue={day?.activities}
      />
    </>
  );
};

/** What staff keep to themselves: who supplies the day, and their notes. */
const Staff = ({ day, name, notes }: Part & { notes: string }) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <SupplierPicker
        name={name('supplierId')}
        none={{ value: NO_SUPPLIER, label: t('None') }}
        defaultValue={day?.supplierId ? { id: day.supplierId, name: day.supplierName ?? '' } : null}
      />
      <FormTextarea
        icon={IconNotes}
        label={notes}
        name={name('notes')}
        rows={2}
        defaultValue={day?.notes}
      />
    </>
  );
};

export const EntryFields = ({ entry, disabled, itinerary, titled }: EntryFieldsProps) => {
  const { t } = useTranslation('tms');
  const { key, day } = entry;
  const part = { day, name: (field: string) => `${field}-${key}` };

  if (!itinerary)
    return (
      <fieldset disabled={disabled} className="contents">
        <Words {...part} titled={titled} />
        <Times {...part} />
        <Logistics {...part} />
        <Staff {...part} notes={t('Notes')} />
      </fieldset>
    );

  const guidance = (
    <DailyGuidance name={part.name} values={day} filled={!!day?.startTime || !!day?.endTime}>
      <Times {...part} />
    </DailyGuidance>
  );

  if (itinerary === 'builder')
    return (
      <fieldset disabled={disabled} className="contents">
        <TemplateWords {...part} titled={titled} />
        <MoreFields>
          <OptionalSection
            hasValues={holdsWords}
            label={t('Stay, meals and transport')}
            icon={IconBed}
            filled={
              !!(
                day?.accommodation ||
                day?.meals.length ||
                day?.transport ||
                day?.activities.length
              )
            }
          >
            <Logistics {...part} />
          </OptionalSection>
          {guidance}
          <OptionalSection
            hasValues={holdsWords}
            label={t('Supplier and private notes')}
            icon={IconLock}
            filled={!!(day?.supplierId || day?.notes)}
          >
            <Staff {...part} notes={t('Private staff notes')} />
          </OptionalSection>
        </MoreFields>
      </fieldset>
    );

  return (
    <fieldset disabled={disabled} className="contents">
      <FormGroup title={t('What happens')}>
        <Words {...part} titled={titled} />
      </FormGroup>
      <FormGroup title={t('Stay, meals and transport')}>
        <Logistics {...part} />
      </FormGroup>
      {guidance}
      <FormGroup title={t('For staff only')}>
        <Staff {...part} notes={t('Private staff notes')} />
      </FormGroup>
    </fieldset>
  );
};
