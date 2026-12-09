import { Checkbox, PanelFormRow } from 'erxes-ui';
import { useId } from 'react';
import type { Named } from './Forms.tsx';

export const FormCheck = ({
  label,
  icon,
  hint,
  name,
  defaultChecked,
  onChange,
}: Named & { defaultChecked?: boolean; onChange?: (checked: boolean) => void }) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id}>
      <Checkbox
        id={id}
        name={name}
        defaultChecked={defaultChecked}
        onCheckedChange={onChange && ((value) => onChange(value))}
      />
    </PanelFormRow>
  );
};
