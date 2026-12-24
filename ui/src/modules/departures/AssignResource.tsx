import {
  IconBriefcase,
  IconCalendarEvent,
  IconCategory,
  IconLanguage,
  IconSearch,
  IconUsers,
} from '@tabler/icons-react';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { Button, oneOf } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput, FormSelect } from '~/components/Forms.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { FormSheet } from '~/components/FormSheet.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { Departure, Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { scheduledTime } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { RESOURCE_TYPES } from '~/lib/options.ts';
import { pagesOf, rowsOf } from '~/lib/paging.ts';
import { orpc } from '~/orpc.ts';
import { CandidateList } from './AssignmentCandidates.tsx';

interface Filters {
  type: string;
  search: string;
  language: string;
  seats: string;
  startsLocal: string;
  endsLocal: string;
}

const useCandidates = (departure: Departure) => {
  const [filters, setFilters] = useState<Filters>({
    type: 'all',
    search: '',
    language: '',
    seats:
      departure.confirmedSeats > 0 && departure.confirmedSeats <= 1000
        ? String(departure.confirmedSeats)
        : '',
    startsLocal: '',
    endsLocal: '',
  });

  const change = (key: keyof Filters, value: string) =>
    setFilters((current) => ({ ...current, [key]: value }));

  const { type, search, language, seats, startsLocal, endsLocal } = filters;
  const minimumSeats = type === 'vehicle' && seats ? Number(seats) : undefined;

  const validSeats =
    minimumSeats === undefined ||
    (Number.isInteger(minimumSeats) && minimumSeats >= 1 && minimumSeats <= 1000);

  const query = useInfiniteQuery({
    ...orpc.assignments.candidates.infiniteOptions(
      pagesOf({
        departureId: departure.id,
        type: oneOf(RESOURCE_TYPES, type) ?? undefined,
        minimumSeats,
        language: type === 'guide' ? language.trim() || undefined : undefined,
        search: search.trim() || undefined,
        startsLocal: startsLocal || undefined,
        endsLocal: endsLocal || undefined,
        limit: 15,
      }),
    ),
    enabled: validSeats,
  });

  return { filters, change, query, validSeats };
};

interface AssignmentFields {
  filters: Filters;
  change: (key: keyof Filters, value: string) => void;
  timezone: string;
  window: Outputs['assignments']['candidates'] | undefined;
}

const AssignmentTimes = ({ filters, change, timezone, window }: AssignmentFields) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        name="startsLocal"
        label={t('From')}
        icon={IconCalendarEvent}
        type="datetime-local"
        value={filters.startsLocal}
        onChange={(event) => change('startsLocal', event.target.value)}
      />
      <FormInput
        name="endsLocal"
        label={t('Until')}
        icon={IconCalendarEvent}
        type="datetime-local"
        value={filters.endsLocal}
        onChange={(event) => change('endsLocal', event.target.value)}
      />
      <p className="text-sm text-muted-foreground">
        {t('Leave the times blank to use the departure dates in {{timezone}}.', { timezone })}
      </p>
      {window && (
        <p className="text-sm text-muted-foreground">
          {scheduledTime(window.startsLocal)} – {scheduledTime(window.endsLocal)}
        </p>
      )}
    </>
  );
};

const AssignmentFilters = ({ filters, change, timezone, window }: AssignmentFields) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormGroup title={t('Resource')}>
        <FormInput
          name="resourceSearch"
          label={t('Search resources')}
          icon={IconSearch}
          maxLength={200}
          value={filters.search}
          onChange={(event) => change('search', event.target.value)}
        />
        <FormSelect
          name="resourceType"
          label={t('Type')}
          icon={IconCategory}
          options={['all', ...RESOURCE_TYPES]}
          defaultValue="all"
          names={{ all: t('All resources') }}
          onChange={(type) => change('type', type)}
        />
        {filters.type === 'vehicle' && (
          <FormInput
            name="minimumSeats"
            label={t('Minimum seats')}
            icon={IconUsers}
            type="number"
            min={1}
            max={1000}
            value={filters.seats}
            onChange={(event) => change('seats', event.target.value)}
          />
        )}
        {filters.type === 'guide' && (
          <FormInput
            name="guideLanguage"
            label={t('Guide language')}
            icon={IconLanguage}
            maxLength={100}
            value={filters.language}
            onChange={(event) => change('language', event.target.value)}
          />
        )}
      </FormGroup>
      <FormGroup title={t('Departure details')}>
        <AssignmentTimes filters={filters} change={change} timezone={timezone} window={window} />
        <FormInput
          icon={IconBriefcase}
          label={t('Role')}
          name="role"
          placeholder={t('Lead guide')}
          maxLength={200}
        />
      </FormGroup>
    </>
  );
};

export const AssignResource = ({
  departure,
  timezone,
  onDone,
}: {
  departure: Departure;
  timezone: string;
  onDone: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [selected, choose] = useState('');
  const { filters, change, query, validSeats } = useCandidates(departure);

  const afterChange = useAfterChange(
    [orpc.assignments.key(), orpc.operations.key(), orpc.resourceUnavailability.conflicts.key()],
    onDone,
  );

  const assign = useMutation(
    orpc.assignments.assign.mutationOptions({
      ...afterChange,
      onError: (error) => {
        afterChange.onError(error);
        void query.refetch();
      },
    }),
  );

  const rows = validSeats ? rowsOf(query.data) : [];
  const window = query.data?.pages[0];

  const current =
    !query.error &&
    rows.some((row) => row.id === selected && !row.conflictDepartureId && !row.unavailabilityKind)
      ? selected
      : '';

  const save = (form: FormData) => {
    if (!current || !window) return;

    assign.mutate({
      departureId: departure.id,
      resourceId: current,
      role: text(form, 'role'),
      startsAt: filters.startsLocal ? window.startsAt : undefined,
      endsAt: filters.endsLocal ? window.endsAt : undefined,
    });
  };

  return (
    <FormSheet title={t('Assign')} onClose={onDone}>
      <SaveForm
        onCancel={onDone}
        save={save}
        error={assign.error}
        pending={assign.isPending}
        submit={t('Assign')}
      >
        <AssignmentFilters filters={filters} change={change} timezone={timezone} window={window} />
        <ErrorText error={query.error} />
        {validSeats && query.isPending && (
          <output className="text-sm">{t('Checking assignments')}</output>
        )}
        {validSeats && query.isSuccess && !rows.length && (
          <p className="text-sm">{t('Nothing matches')}</p>
        )}
        <CandidateList rows={rows} selected={current} choose={choose} />
        {query.hasNextPage && (
          <Button
            type="button"
            variant="outline"
            disabled={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('Load more')}
          </Button>
        )}
      </SaveForm>
    </FormSheet>
  );
};
