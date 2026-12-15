import { IconUser } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, PanelSection, useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormGroup, FormInput } from '~/components/Forms.tsx';
import { SaveForm } from '~/components/SaveForm.tsx';
import type { Outputs } from '~/lib/api.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { BOOKING } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type Entry = Pick<Outputs['waitlist']['list'][number], 'id' | 'seats' | 'status' | 'customerId'>;

/** What a change to a waitlist entry can change. */
export const WAITLIST_KEYS = [
  orpc.waitlist.key(),
  orpc.departures.key(),
  orpc.holds.key(),
  orpc.bookings.key(),
];

/** Books an offer: the waiting traveller takes the first seat, the form names the others. */
export const ConvertForm = ({ entry, onClose }: { entry: Entry; onClose: () => void }) => {
  const { t } = useTranslation('tms');
  const { open } = useOpenRecord();

  const convert = useMutation(
    orpc.waitlist.convert.mutationOptions(
      useAfterChange(WAITLIST_KEYS, (booking: { id: string }) => {
        onClose();
        open({ contentType: BOOKING, contentId: booking.id });
      }),
    ),
  );

  const others = Array.from({ length: entry.seats - 1 }, (_, index) => index + 2);

  const save = (form: FormData) =>
    convert.mutate({
      id: entry.id,
      passengers: [
        { customerId: entry.customerId },
        ...others.map((number) => ({
          firstName: text(form, `firstName-${number}`),
          lastName: text(form, `lastName-${number}`),
        })),
      ],
    });

  return (
    <PanelSection title={t('Book the offer')}>
      <SaveForm
        save={save}
        error={convert.error}
        pending={convert.isPending}
        submit={t('Create booking')}
        onCancel={onClose}
      >
        <p className="text-sm text-muted-foreground">
          {t('The waiting traveller is the first passenger.')}
        </p>
        {others.map((number) => (
          <FormGroup key={number} title={t('Passenger {{n}}', { n: number })}>
            <FormInput
              label={t('First name')}
              icon={IconUser}
              name={`firstName-${number}`}
              required
            />
            <FormInput label={t('Last name')} icon={IconUser} name={`lastName-${number}`} />
          </FormGroup>
        ))}
      </SaveForm>
    </PanelSection>
  );
};

export const EntryActions = ({ entry, onConvert }: { entry: Entry; onConvert: () => void }) => {
  const { t } = useTranslation('tms');
  const { confirm } = useConfirm();
  const offer = useMutation(orpc.waitlist.offer.mutationOptions(useAfterChange(WAITLIST_KEYS)));
  const remove = useMutation(orpc.waitlist.remove.mutationOptions(useAfterChange(WAITLIST_KEYS)));
  const pending = offer.isPending || remove.isPending;

  const askRemove = () =>
    void confirm({
      message: t('Take this traveller off the waitlist?'),
      options: {
        description:
          entry.status === 'offered' ? t('The seats held for the offer go back on sale.') : '',
        okLabel: t('Remove'),
        variants: { ok: 'destructive' },
      },
    }).then(() => remove.mutate({ id: entry.id }));

  return (
    <div className="flex gap-1">
      {entry.status === 'waiting' && (
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => offer.mutate({ id: entry.id })}
        >
          {t('Offer seats')}
        </Button>
      )}
      {entry.status === 'offered' && (
        <Button size="sm" variant="outline" disabled={pending} onClick={onConvert}>
          {t('Book')}
        </Button>
      )}
      <Button size="sm" variant="ghost" disabled={pending} onClick={askRemove}>
        {t('Remove')}
      </Button>
    </div>
  );
};
