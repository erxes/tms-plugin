import { type Icon, IconCircleCheck, IconClock, IconMapPin } from '@tabler/icons-react';
import { Button, Collapsible, Label, Textarea } from 'erxes-ui';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FormTime } from '~/components/DateFields.tsx';
import { FormInput } from '~/components/Forms.tsx';
import { holdsWords } from './entries.ts';

interface Guidance {
  meetingPoint?: string;
  meetingTime?: string | null;
  preparation?: string;
  safety?: string;
  optionalActivities?: string;
}

const details = [
  { key: 'preparation', label: 'What to bring and wear' },
  { key: 'safety', label: 'Safety and accessibility' },
  { key: 'optionalActivities', label: 'Optional activities' },
] as const;

interface Fields {
  name: (key: string) => string;
  values?: Guidance;
}

const GuidanceFields = ({ name, values, children }: Fields & { children: ReactNode }) => {
  const id = useId();
  const { t } = useTranslation('tms');

  return (
    <>
      <div className="grid min-w-0 gap-3 @xl:grid-cols-2">
        {children}
        <FormInput
          icon={IconMapPin}
          label={t('Meeting point')}
          name={name('meetingPoint')}
          maxLength={200}
          defaultValue={values?.meetingPoint}
        />
        <FormTime
          icon={IconClock}
          label={t('Meeting time')}
          name={name('meetingTime')}
          defaultValue={values?.meetingTime ?? ''}
          hint={t('Local time at the meeting point.')}
        />
      </div>
      <div className="grid min-w-0 gap-3 @xl:grid-cols-3">
        {details.map(({ key, label }) => (
          <div key={key} className="flex min-w-0 flex-col justify-end gap-1.5">
            <Label variant="muted" htmlFor={id + key}>
              {t(label)}
            </Label>
            <Textarea
              id={id + key}
              name={name(key)}
              rows={2}
              text="sm"
              maxLength={5000}
              defaultValue={values?.[key]}
            />
          </div>
        ))}
      </div>
    </>
  );
};

/** Whether there are saved traveller details to flag on the closed section. */
const written = (values?: Guidance) =>
  !!values &&
  [
    values.meetingPoint,
    values.meetingTime,
    values.preparation,
    values.safety,
    values.optionalActivities,
  ].some(Boolean);

/** Closed sections keep their fields mounted so the form still submits all the values. */
export const DaySection = ({
  label,
  icon: Icon,
  filled,
  children,
}: {
  label: string;
  icon: Icon;
  filled: boolean;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const fields = useRef<HTMLDivElement>(null);
  const [hasInput, setHasInput] = useState<boolean>();

  return (
    <Collapsible
      className="min-w-0"
      onOpenChange={(open) => {
        if (open) setHasInput(false);
        else if (fields.current) setHasInput(holdsWords(fields.current));
      }}
    >
      <Collapsible.Trigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-auto min-h-8 w-full justify-start"
          />
        }
      >
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className="min-w-0 text-left whitespace-normal">{label}</span>
        {(hasInput ?? filled) && (
          <IconCircleCheck aria-label={t('Written')} className="size-3.5 shrink-0 text-success" />
        )}
        <Collapsible.TriggerIcon aria-hidden className="ml-auto size-3.5 shrink-0" />
      </Collapsible.Trigger>
      <Collapsible.Panel keepMounted>
        <div ref={fields} className="@container flex min-w-0 flex-col gap-3 px-3 pt-2 pb-4">
          {children}
        </div>
      </Collapsible.Panel>
    </Collapsible>
  );
};

/**
 * What only some days need, folded away until asked for: the day's times, which come as
 * `children`, then where to meet and what to bring.
 */
export const DailyGuidance = ({
  name,
  values,
  filled,
  children,
}: Fields & { filled: boolean; children: ReactNode }) => {
  const { t } = useTranslation('tms');

  return (
    <DaySection
      filled={filled || written(values)}
      icon={IconClock}
      label={t('Times and traveller details (optional)')}
    >
      <p className="text-xs text-muted-foreground">
        {t('Travellers see these details. Keep supplier instructions in Private staff notes.')}
      </p>
      <GuidanceFields name={name} values={values}>
        {children}
      </GuidanceFields>
    </DaySection>
  );
};
