import { Form, Switch } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { useParams } from 'react-router-dom';
import type { SectionId } from './sections.ts';
import type { Values } from './values.ts';

export const useDisabled = () => useFormContext<Values>().formState.disabled;

/** One settings page. The others stay mounted, hidden, so one Save sends what each changed. */
export const FormPage = ({ id, children }: { id: SectionId; children: ReactNode }) => (
  <div data-settings-section={id} hidden={useParams().section !== id}>
    {children}
  </div>
);

type SwitchName = {
  [Key in keyof Values]: Values[Key] extends boolean ? Key : never;
}[keyof Values];

/** A setting that is on or off, with what it does next to the switch. */
export const SwitchField = ({
  name,
  label,
  description,
}: {
  name: SwitchName;
  label: string;
  description: string;
}) => {
  const { control } = useFormContext<Values>();
  const disabled = useDisabled();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <div className="flex items-start justify-between gap-4 rounded-md border p-3">
            <div className="flex flex-col gap-1">
              <Form.Label>{label}</Form.Label>
              <Form.Description>{description}</Form.Description>
            </div>
            <Form.Control>
              <Switch checked={field.value} disabled={disabled} onCheckedChange={field.onChange} />
            </Form.Control>
          </div>
        </Form.Item>
      )}
    />
  );
};
