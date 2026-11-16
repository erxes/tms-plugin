import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs, Supplier, Tour } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { dateTime } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

type Version = Outputs['itineraries']['get'];

type Day = Version['days'][number];

const listOf = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const dayOf = (form: FormData, dayNumber: number) => {
  const field = (name: string) => text(form, `${name}-${dayNumber}`);

  return {
    dayNumber,
    title: field('title'),
    description: field('description'),
    location: field('location'),
    startTime: field('startTime') || null,
    endTime: field('endTime') || null,
    accommodation: field('accommodation'),
    transport: field('transport'),
    supplierId: field('supplierId') === NO_SUPPLIER ? null : field('supplierId') || null,
    activities: listOf(field('activities')),
    meals: listOf(field('meals')),
    notes: field('notes'),
  };
};

const NO_SUPPLIER = 'none';

const DayFields = ({
  dayNumber,
  day,
  disabled,
  suppliers,
}: {
  dayNumber: number;
  day?: Day;
  disabled: boolean;
  suppliers: Supplier[];
}) => {
  const { t } = useTranslation('tms');
  const name = (field: string) => `${field}-${dayNumber}`;

  return (
    <PanelSection title={t('Day {{n}}', { n: dayNumber })} nested>
      <fieldset disabled={disabled} className="contents">
        <FormInput label={t('Title')} name={name('title')} required defaultValue={day?.title} />
        <FormTextarea
          label={t('Description')}
          name={name('description')}
          rows={2}
          defaultValue={day?.description}
        />
        <FormInput label={t('Location')} name={name('location')} defaultValue={day?.location} />
        <FormInput
          label={t('Starts')}
          name={name('startTime')}
          type="time"
          defaultValue={day?.startTime ?? ''}
        />
        <FormInput
          label={t('Ends')}
          name={name('endTime')}
          type="time"
          defaultValue={day?.endTime ?? ''}
        />
        <FormInput
          label={t('Accommodation')}
          name={name('accommodation')}
          defaultValue={day?.accommodation}
        />
        <FormInput label={t('Transport')} name={name('transport')} defaultValue={day?.transport} />
        <FormInput
          label={t('Meals, separated by commas')}
          name={name('meals')}
          defaultValue={day?.meals.join(', ')}
        />
        <FormInput
          label={t('Activities, separated by commas')}
          name={name('activities')}
          defaultValue={day?.activities.join(', ')}
        />
        <FormSelect
          label={t('Supplier')}
          name={name('supplierId')}
          options={[NO_SUPPLIER, ...suppliers.map((row) => row.id)]}
          names={{
            [NO_SUPPLIER]: t('None'),
            ...Object.fromEntries(suppliers.map((row) => [row.id, row.name])),
          }}
          defaultValue={day?.supplierId ?? NO_SUPPLIER}
        />
        <FormTextarea label={t('Notes')} name={name('notes')} rows={2} defaultValue={day?.notes} />
      </fieldset>
    </PanelSection>
  );
};

/** All days of one version; a draft saves, a published version only shows. */
const VersionDays = ({ version, tour }: { version: Version; tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const editable = version.status === 'draft' && can('tms.tour.manage');
  const after = useAfterChange([orpc.itineraries.key()]);
  const save = useMutation(orpc.itineraries.saveDays.mutationOptions(after));
  const suppliers = useQuery(orpc.suppliers.list.queryOptions({ input: { limit: 200 } }));

  const numbers = Array.from(
    { length: Math.max(tour.durationDays, version.days.length) },
    (_, i) => i + 1,
  );

  return (
    <SaveForm
      save={(form) =>
        save.mutate({
          id: version.id,
          notes: text(form, 'notes'),
          days: numbers.map((dayNumber) => dayOf(form, dayNumber)),
        })
      }
      error={save.error}
      pending={save.isPending || !editable}
      submit={t('Save days')}
    >
      <FormTextarea
        label={t('Version notes')}
        name="notes"
        rows={2}
        defaultValue={version.notes}
        disabled={!editable}
      />
      {numbers.map((dayNumber) => (
        <DayFields
          key={dayNumber}
          dayNumber={dayNumber}
          day={version.days.find((day) => day.dayNumber === dayNumber)}
          disabled={!editable}
          suppliers={suppliers.data?.items ?? []}
        />
      ))}
    </SaveForm>
  );
};

const VersionActions = ({ version }: { version: Version }) => {
  const { t } = useTranslation('tms');
  const after = useAfterChange([orpc.itineraries.key(), orpc.tours.key()]);
  const publish = useMutation(orpc.itineraries.publish.mutationOptions(after));

  const remove = useMutation(
    orpc.itineraries.removeDraft.mutationOptions(
      useAfterChange([orpc.itineraries.list.key(), orpc.tours.key()]),
    ),
  );

  if (version.status !== 'draft') return null;

  return (
    <>
      <Button
        variant="outline"
        disabled={remove.isPending}
        onClick={() => remove.mutate({ id: version.id })}
      >
        {t('Delete draft')}
      </Button>
      <Button disabled={publish.isPending} onClick={() => publish.mutate({ id: version.id })}>
        {t('Publish version')}
      </Button>
    </>
  );
};

const VersionView = ({ id, tour }: { id: string; tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const version = useQuery(orpc.itineraries.get.queryOptions({ input: { id } }));

  if (!version.data) return <ErrorText error={version.error} />;

  return (
    <Section
      title={t('Version {{version}}', { version: version.data.version })}
      actions={can('tms.tour.manage') && <VersionActions version={version.data} />}
    >
      <VersionDays
        key={`${version.data.id}-${new Date(version.data.updatedAt).getTime()}`}
        version={version.data}
        tour={tour}
      />
    </Section>
  );
};

/** Versions of the day-by-day plan: edit a draft, publish it, keep the old ones. */
export const Itinerary = ({ tour }: { tour: Tour }) => {
  const { t } = useTranslation('tms');
  const { can } = useAccess();
  const versions = useQuery(orpc.itineraries.list.queryOptions({ input: { tourId: tour.id } }));
  const [picked, setPicked] = useState<string | null>(null);

  const draft = useMutation(
    orpc.itineraries.createDraft.mutationOptions(
      useAfterChange([orpc.itineraries.key()], (created: { id: string }) => setPicked(created.id)),
    ),
  );

  const rows = versions.data ?? [];
  const shown = rows.find((row) => row.id === picked)?.id ?? rows[0]?.id;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {rows.map((row) => (
          <Button
            key={row.id}
            variant={row.id === shown ? 'secondary' : 'ghost'}
            onClick={() => setPicked(row.id)}
          >
            {t('Version {{version}}', { version: row.version })}
            <StatusBadge status={row.status} />
          </Button>
        ))}
        {rows.find((row) => row.id === shown)?.publishedAt && (
          <p className="text-xs text-muted-foreground">
            {t('Published {{at}}', {
              at: dateTime(rows.find((row) => row.id === shown)?.publishedAt ?? ''),
            })}
          </p>
        )}
        {can('tms.tour.manage') && !rows.some((row) => row.status === 'draft') && (
          <Button
            variant="outline"
            disabled={draft.isPending}
            onClick={() => draft.mutate({ tourId: tour.id })}
          >
            {t('New version')}
          </Button>
        )}
        <ErrorText error={versions.error ?? draft.error} />
      </div>
      {shown ? (
        <VersionView id={shown} tour={tour} />
      ) : (
        <p className="text-xs text-muted-foreground">{t('No itinerary yet')}</p>
      )}
    </div>
  );
};
