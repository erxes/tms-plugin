import type { Icon } from '@tabler/icons-react';
import { cn, PanelFormRow, StringArrayInput } from 'erxes-ui';
import { useId, useRef, useState } from 'react';
import { useError } from './Forms.tsx';

/**
 * Short words, such as languages or meals, as core's tags: Enter or a comma adds one, ✕ takes it
 * off. The form sends each under `name` (`items(form, name)`). A change is announced as an
 * `input` event, so a form that watches its inputs for edits sees a tag taken off too.
 */
export const TagsField = ({
  label,
  icon,
  name,
  hint,
  placeholder,
  defaultValue = [],
  row: Row = PanelFormRow,
}: {
  label: string;
  icon: Icon;
  name: string;
  hint?: string;
  placeholder?: string;
  defaultValue?: string[];
  row?: typeof PanelFormRow;
}) => {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [tags, setTags] = useState(defaultValue);

  return (
    <Row label={label} icon={icon} hint={hint} htmlFor={id} error={useError(name)}>
      {/* Over the row's empty-field icon once a tag is in: it is drawn for a single-line input. */}
      <div ref={box} className={cn('min-w-0', tags.length > 0 && 'relative z-2')}>
        {tags.map((tag) => (
          <input key={tag} type="hidden" name={name} value={tag} />
        ))}
        <StringArrayInput
          id={id}
          value={tags}
          placeholder={tags.length ? '' : placeholder}
          onValueChange={(next) => {
            setTags(next);
            box.current?.dispatchEvent(new Event('input', { bubbles: true }));
          }}
        />
      </div>
    </Row>
  );
};
