import { useQuery } from '@tanstack/react-query';
import { Button, Dialog } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useChannel } from '@/channels/useChannel.ts';
import { ErrorText } from '~/components/Page.tsx';
import type { Tour } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { LengthNote } from './ItineraryNotes.tsx';
import type { Template } from './dayPlan.ts';
import { type Summary, TemplatePicker, useTemplateDetails } from './TemplateChoice.tsx';

interface Props {
  tour: Tour;
  busy: boolean;
  selected?: Template;
  onApply: (template: Template) => void;
}

const Preview = ({ template, tour }: { template: Template; tour: Tour }) => {
  const { t } = useTranslation('tms');
  const groups = Map.groupBy(template.days, (day) => day.dayNumber);

  return (
    <>
      <LengthNote count={template.durationDays} duration={tour.durationDays} />
      {template.contentLanguage !== tour.contentLanguage && (
        <p className="text-sm text-warning-text">
          {t('The template uses a different language. Check the text before saving.')}
        </p>
      )}
      <ol className="max-h-64 divide-y overflow-y-auto rounded-lg border">
        {[...groups]
          .toSorted(([a], [b]) => a - b)
          .map(([n, stops]) => (
            <li key={n} className="flex gap-3 p-3 text-sm">
              <span className="shrink-0 text-muted-foreground">{t('Day {{n}}', { n })}</span>
              <span className="min-w-0 break-words">
                {stops.map((stop) => stop.title).join(' · ')}
              </span>
            </li>
          ))}
      </ol>
    </>
  );
};

const Choice = ({ tour, busy, selected, onApply, channel }: Props & { channel: string | null }) => {
  const { t } = useTranslation('tms');
  const details = useTemplateDetails();
  const [row, setRow] = useState<Summary>();

  const query = useQuery({
    ...orpc.itineraryTemplates.get.queryOptions({ input: { id: row?.id ?? '' } }),
    enabled: !!row,
  });

  const template = query.data;
  const close = () => setRow(undefined);

  return (
    <>
      <TemplatePicker channel={channel} selected={selected} disabled={busy} onPick={setRow} />
      {row && (
        <Dialog open onOpenChange={(open) => !open && close()}>
          <Dialog.Content className="flex flex-col">
            <Dialog.Header>
              <Dialog.Title>
                {(template ?? row).name} · {details(template ?? row)}
              </Dialog.Title>
              <Dialog.Description>
                {t(
                  'This copy replaces the days, notes and photos in the editor, including unsaved changes. Save the itinerary to keep it.',
                )}
              </Dialog.Description>
            </Dialog.Header>
            <ErrorText error={query.error} />
            {query.isPending && <output>{t('Loading…')}</output>}
            {template && <Preview template={template} tour={tour} />}
            <Dialog.Footer>
              <Button type="button" variant="outline" onClick={close}>
                {t('Cancel')}
              </Button>
              <Button
                type="button"
                disabled={busy || !template || query.isFetching || query.isError}
                onClick={() => {
                  if (template) onApply(template);
                  close();
                }}
              >
                {t('Use template')}
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog>
      )}
    </>
  );
};

export const ApplyTemplate = (props: Props) => {
  const [channel] = useChannel();

  return <Choice key={channel} channel={channel} {...props} />;
};
