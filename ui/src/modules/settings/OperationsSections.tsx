import { Checkbox, Form } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { LineList, lineProblem } from '~/components/LineList.tsx';
import { FormPage, useDisabled } from './FormPage.tsx';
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
    <FormPage id="details">
      <Form.Section
        title={t('Passenger details')}
        description={t(
          "Staff can't confirm a booking until every passenger has these details, partner and website bookings included. A booking a sales channel confirms through its API skips this check.",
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
                {t('First name is always required. Tick nothing to need only a first name.')}
              </Form.Description>
            </Form.Item>
          )}
        />
      </Form.Section>
    </FormPage>
  );
};

export const ChecklistSection = () => {
  const { t } = useTranslation('tms');
  const { control } = useFormContext<Values>();
  const disabled = useDisabled();

  return (
    <FormPage id="checklist">
      <Form.Section
        title={t('Readiness checklist')}
        description={t(
          'Tasks a departure must finish before it can be marked ready. Staff add them with Add readiness checklist. Changes apply to checklists added from now on.',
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
    </FormPage>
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
    <FormPage id="reasons">
      <Form.Section
        title={t('Cancel reasons')}
        description={t('Staff pick one of these when cancelling, or type their own.')}
      >
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <ReasonsField name="bookingCancelReasons" label={t('For bookings')} />
          <ReasonsField name="departureCancelReasons" label={t('For departures')} />
        </div>
      </Form.Section>
    </FormPage>
  );
};
