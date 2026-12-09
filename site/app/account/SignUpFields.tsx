import { useTranslation } from 'react-i18next';
import { Check, Field, Input, Select } from '../ui/form.tsx';
import type { SignUpField } from './signInPage.server.ts';

const INPUTS: Record<string, string> = { number: 'number', date: 'date', email: 'email' };

const CHOICES = new Set(['select', 'multiSelect']);

/** The portal's own sign-up fields, as its organisation set them in erxes. */
export const SignUpFields = ({
  fields,
  typed,
}: {
  fields: SignUpField[];
  typed: Record<string, string>;
}) => {
  const { t } = useTranslation();

  return fields.map((field) => {
    const name = `field.${field.key}`;
    const optional = field.required ? undefined : t('optional');

    if (field.type === 'boolean') {
      return (
        <Check
          key={field.id}
          name={name}
          value="true"
          label={field.label}
          hint={field.description || undefined}
          required={field.required}
          defaultChecked={typed[name] === 'true'}
        />
      );
    }

    return (
      <Field
        key={field.id}
        label={field.label}
        hint={field.description || undefined}
        optional={optional}
      >
        {(ids) =>
          CHOICES.has(field.type) && field.options?.length ? (
            <Select {...ids} name={name} required={field.required} defaultValue={typed[name] ?? ''}>
              <option value="">{t('Choose')}</option>
              {field.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          ) : (
            <Input
              {...ids}
              name={name}
              type={INPUTS[field.type] ?? 'text'}
              required={field.required}
              defaultValue={typed[name] ?? ''}
            />
          )
        }
      </Field>
    );
  });
};
