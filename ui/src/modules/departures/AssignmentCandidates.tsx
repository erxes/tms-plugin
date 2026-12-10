import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PickedInput, useError } from '~/components/Forms.tsx';
import { RecordLink } from '~/components/Panel.tsx';
import type { Outputs } from '~/lib/api.ts';
import { label } from '~/lib/format.ts';
import { DEPARTURE, RESOURCE } from '~/lib/records.ts';
import { useAvailabilityLabels } from '@/resources/AvailabilityLabels.tsx';

type Candidate = Outputs['assignments']['candidates']['items'][number];

export const CandidateList = ({
  rows,
  selected,
  choose,
}: {
  rows: Candidate[];
  selected: string;
  choose: (id: string) => void;
}) => {
  const { t } = useTranslation('tms');
  const error = useError('resourceId');
  const { kinds } = useAvailabilityLabels();

  return (
    <>
      <PickedInput name="resourceId" value={selected} />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ul className="divide-y rounded-md border" aria-label={t('Matching resources')}>
        {rows.map((row) => (
          <li
            key={row.id}
            className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm"
          >
            <div className="min-w-0 break-words">
              <p className="font-medium">{row.name}</p>
              <p className="text-muted-foreground">
                {label(row.type)}
                {row.capacity !== null && ` · ${t('{{count}} seats', { count: row.capacity })}`}
                {row.languages.length > 0 && ` · ${row.languages.join(', ')}`}
              </p>
            </div>
            {row.conflictDepartureId || row.unavailabilityKind ? (
              <div className="flex flex-wrap items-center gap-2">
                {row.conflictDepartureId && row.conflictDepartureCode && (
                  <>
                    <span className="text-muted-foreground">{t('Assignment conflict')}</span>
                    <RecordLink contentType={DEPARTURE} contentId={row.conflictDepartureId}>
                      {row.conflictDepartureCode}
                    </RecordLink>
                  </>
                )}
                {row.unavailabilityKind && (
                  <>
                    <span className="text-warning-text">{t('Unavailable')}</span>
                    <RecordLink contentType={RESOURCE} contentId={row.id}>
                      {kinds[row.unavailabilityKind]}
                    </RecordLink>
                  </>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">{t('No assignment conflict')}</span>
                <Button
                  type="button"
                  size="sm"
                  variant={selected === row.id ? 'default' : 'outline'}
                  aria-pressed={selected === row.id}
                  aria-label={t('Select {{resource}}', { resource: row.name })}
                  onClick={() => choose(row.id)}
                >
                  {t('Select')}
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
};
