import { Checkbox, PanelFormRow } from 'erxes-ui';
import { useId } from 'react';
import type { Named } from './Forms.tsx';

export const FormCheck = ({
  label,
  icon,
  hint,
  name,
  defaultChecked,
}: Named & { defaultChecked?: boolean }) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint} htmlFor={id}>
      <Checkbox id={id} name={name} defaultChecked={defaultChecked} />
    </PanelFormRow>
  );
};
