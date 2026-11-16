import { Checkbox, Form } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LineList, lineProblem } from '~/components/LineList.tsx';
import { SectionAnchor, useDisabled } from './SectionAnchor.tsx';
import type { Detail, Values } from './values.ts';

const DETAILS: { value: Detail; label: string }[] = [
  { value: 'lastName', label: 'Last name' },
  { value: 'contact', label: 'Email or phone' },
  { value: 'birthDate', label: 'Birth date' },
  { value: 'nationality', label: 'Nationality' },
  { value: 'documentNumber', label: 'Passport or ID number' },
  { value: 'emergencyContact', label: 'Emergency contact' },
];

export const DetailsSection = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const disabled = useDisabled();

  return (
    <SectionAnchor id="details">
      <Form.Section
        title={t('Passenger details')}
        description={t(
          "Staff can't confirm a booking until every passenger has the details ticked here. Bookings from sales channels aren't affected.",
        )}
      >
        <Form.Field
          control={control}
          name="confirmNeedsDetails"
          render={({ field }) => (
            <Form.Item>
              <Form.Label>{t('Needed before confirming')}</Form.Label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {DETAILS.map((detail) => (
                  <label key={detail.value} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={field.value.includes(detail.value)}
                      disabled={disabled}
                      onCheckedChange={(checked) =>
                        field.onChange(
                          checked
                            ? DETAILS.map((item) => item.value).filter(
                                (value) => value === detail.value || field.value.includes(value),
                              )
                            : field.value.filter((value) => value !== detail.value),
                        )
                      }
                    />
                    {t(detail.label)}
                  </label>
                ))}
              </div>
              <Form.Description>
                {t(
                  'First name is always needed. Nothing ticked means any booking can be confirmed.',
                )}
              </Form.Description>
            </Form.Item>
          )}
        />
      </Form.Section>
    </SectionAnchor>
  );
};

export const ChecklistSection = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const disabled = useDisabled();

  return (
    <SectionAnchor id="checklist">
      <Form.Section
        title={t('Readiness checklist')}
        description={t(
          'The tasks "Add readiness checklist" puts on a departure. It can only be marked ready once they are done.',
        )}
      >
        <Form.Field
          control={control}
          name="readinessChecklist"
          rules={{ validate: (rows) => lineProblem(rows, t) ?? true }}
          render={({ field }) => (
            <Form.Item>
              <LineList
                rows={field.value}
                disabled={disabled}
                label={t('Checklist task')}
                addLabel={t('Add a task')}
                empty={t('No tasks, so departures start without a checklist.')}
                onChange={field.onChange}
              />
              <Form.Message />
            </Form.Item>
          )}
        />
      </Form.Section>
    </SectionAnchor>
  );
};

const ReasonsField = ({
  name,
  label,
}: {
  name: 'bookingCancelReasons' | 'departureCancelReasons';
  label: string;
}) => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const disabled = useDisabled();

  return (
    <Form.Field
      control={control}
      name={name}
      rules={{ validate: (rows) => lineProblem(rows, t) ?? true }}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{label}</Form.Label>
          <LineList
            rows={field.value}
            disabled={disabled}
            label={label}
            addLabel={t('Add a reason')}
            empty={t('No reasons, so staff type one each time.')}
            onChange={field.onChange}
          />
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

export const ReasonsSection = () => {
  const { t } = useTranslation('tms');

  return (
    <SectionAnchor id="reasons">
      <Form.Section
        title={t('Cancel reasons')}
        description={t('Staff pick one of these when cancelling, or type their own.')}
      >
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <ReasonsField name="bookingCancelReasons" label={t('For bookings')} />
          <ReasonsField name="departureCancelReasons" label={t('For departures')} />
        </div>
      </Form.Section>
    </SectionAnchor>
  );
};
