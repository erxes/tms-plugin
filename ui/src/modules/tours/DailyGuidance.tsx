import { IconBackpack, IconClock, IconInfoCircle, IconMapPin, IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { FormTime } from '~/components/DateFields.tsx';
import { FormInput, FormTextarea } from '~/components/Forms.tsx';

interface Guidance {
  meetingPoint?: string;
  meetingTime?: string | null;
  preparation?: string;
  safety?: string;
  optionalActivities?: string;
}

const details = [
  { key: 'preparation', label: 'What to bring and wear', icon: IconBackpack },
  { key: 'safety', label: 'Safety and accessibility', icon: IconInfoCircle },
  { key: 'optionalActivities', label: 'Optional activities', icon: IconPlus },
] as const;

interface Fields {
  name: (key: string) => string;
  values?: Guidance;
  original?: Guidance;
  localTime?: boolean;
}

export const GuidanceFields = ({ name, values, original, localTime }: Fields) => {
  const { t } = useTranslation('tms');

  return (
    <>
      <FormInput
        icon={IconMapPin}
        label={t('Meeting point')}
        name={name('meetingPoint')}
        maxLength={200}
        defaultValue={values?.meetingPoint}
        placeholder={original?.meetingPoint}
      />
      {localTime && (
        <FormTime
          icon={IconClock}
          label={t('Meeting time')}
          name={name('meetingTime')}
          defaultValue={values?.meetingTime ?? ''}
          hint={t('Local time at the meeting point.')}
        />
      )}
      {details.map(({ key, label, icon }) => (
        <FormTextarea
          key={key}
          icon={icon}
          label={t(label)}
          name={name(key)}
          rows={2}
          maxLength={5000}
          defaultValue={values?.[key]}
          placeholder={original?.[key]}
        />
      ))}
    </>
  );
};

export const DailyGuidance = ({ name, values }: Fields) => {
  const { t } = useTranslation('tms');

  return (
    <details className="min-w-0 rounded-md border border-dashed p-3">
      <summary className="cursor-pointer text-xs font-medium">
        {t('Traveller details (optional)')}
      </summary>
      <div className="mt-3 flex min-w-0 flex-col gap-2">
        <p className="text-xs text-muted-foreground">
          {t('Travellers see these details. Keep supplier instructions in Private staff notes.')}
        </p>
        <GuidanceFields name={name} values={values} localTime />
      </div>
    </details>
  );
};
