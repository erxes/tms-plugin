import { IconHash, IconPuzzle } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormCheck } from '~/components/CheckFields.tsx';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import type { Inputs } from '~/lib/api.ts';
import { money } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';

type Choice = NonNullable<Inputs['bookings']['create']['addons']>[number];

const PREFIX = 'addon:';
const WHOLE_BOOKING = 'booking';

/** A form field's name for one add-on, taken by one passenger row or by the whole booking. */
const fieldName = (addonId: string, row: number | typeof WHOLE_BOOKING) =>
  `${PREFIX}${addonId}:${row}`;

/** The add-ons ticked or counted on the form, with each passenger by their place in `rows`. */
export const chosenAddons = (form: FormData, rows: number[]) =>
  [...form.entries()].flatMap(([name, value]): Choice[] => {
    if (!name.startsWith(PREFIX) || typeof value !== 'string' || !value) return [];

    const [addonId = '', row = ''] = name.slice(PREFIX.length).split(':');

    if (row === WHOLE_BOOKING) {
      const quantity = Number.parseInt(value, 10);

      return quantity > 0 ? [{ addonId, quantity, passengerIndex: null }] : [];
    }

    const passengerIndex = rows.indexOf(Number(row));

    return passengerIndex >= 0 ? [{ addonId, quantity: 1, passengerIndex }] : [];
  });

/** The departure's tour's add-ons on sale: a count for the whole booking, or a tick per passenger. */
export const NewBookingAddons = ({
  departureId,
  rows,
}: {
  departureId: string | undefined;
  rows: number[];
}) => {
  const { t } = useTranslation('tms');

  const departure = useQuery({
    ...orpc.departures.get.queryOptions({ input: { id: departureId ?? '' } }),
    enabled: Boolean(departureId),
  });

  const tourId = departure.data?.tourId;

  const addons = useQuery({
    ...orpc.addons.list.queryOptions({ input: { tourId: tourId ?? '', active: true } }),
    enabled: Boolean(tourId),
  });

  const tour = useQuery({
    ...orpc.tours.get.queryOptions({ input: { id: tourId ?? '' } }),
    enabled: Boolean(tourId),
  });

  const currency = tour.data?.currency ?? '';

  if (!addons.data?.length) return null;

  return (
    <FormGroup title={t('Add-ons')}>
      {addons.data.map((addon) => {
        const title = `${addon.name} · ${money(addon.price, currency)}`;

        return addon.unit === 'per_booking' ? (
          <FormInput
            key={addon.id}
            icon={IconHash}
            label={title}
            name={fieldName(addon.id, WHOLE_BOOKING)}
            type="number"
            min={0}
            max={addon.maxQuantity ?? undefined}
            defaultValue={0}
          />
        ) : (
          rows.map((row, index) => (
            <FormCheck
              key={`${addon.id}-${row}`}
              icon={IconPuzzle}
              label={t('{{addon}} for passenger {{n}}', { addon: title, n: index + 1 })}
              name={fieldName(addon.id, row)}
            />
          ))
        );
      })}
    </FormGroup>
  );
};
