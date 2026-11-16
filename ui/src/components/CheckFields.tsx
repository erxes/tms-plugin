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

export const FormChecks = ({
  label,
  icon,
  hint,
  name,
  options,
  checked,
}: Named & { options: { value: string; label: string }[]; checked: readonly string[] }) => {
  const id = useId();

  return (
    <PanelFormRow label={label} icon={icon} hint={hint}>
      <div className="flex flex-col gap-2 py-1">
        {options.map((option) => (
          <label
            key={option.value}
            htmlFor={`${id}-${option.value}`}
            className="flex items-center gap-2"
          >
            <Checkbox
              id={`${id}-${option.value}`}
              name={name}
              value={option.value}
              defaultChecked={checked.includes(option.value)}
            />
            {option.label}
          </label>
        ))}
      </div>
    </PanelFormRow>
  );
};
