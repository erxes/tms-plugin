import { type Icon, IconPlus, IconX } from '@tabler/icons-react';
import { Button, Input, useFieldControl } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useError } from './Forms.tsx';
import { FormRow } from './StackedRow.tsx';

interface Item {
  key: string;
  text: string;
}

const itemsOf = (texts: string[]) =>
  (texts.length ? texts : ['']).map((text) => ({ key: crypto.randomUUID(), text }));

interface RowProps {
  item: Item;
  n: number;
  field: string;
  name: string;
  placeholder?: string;
  /** The id of the list's label. */
  labelId: string;
  /** The only box stays: emptying it empties the list. */
  only: boolean;
  /** Just added: it takes the focus. */
  focused: boolean;
  onFocused: () => void;
  onNext: () => void;
  onRemove: () => void;
}

const Row = ({
  item,
  n,
  field,
  name,
  placeholder,
  labelId,
  only,
  focused,
  onFocused,
  onNext,
  onRemove,
}: RowProps) => {
  const { t } = useTranslation('tms');
  const control = useFieldControl();
  const number = useId();
  const input = useId();

  return (
    <li className="flex items-center gap-1.5">
      <label
        id={number}
        htmlFor={input}
        className="w-5 shrink-0 text-right text-xs text-muted-foreground"
      >
        {n}
      </label>
      <Input
        id={input}
        ref={(box) => {
          if (box && focused) {
            box.focus();
            onFocused();
          }
        }}
        variant="bordered"
        text="sm"
        name={name}
        defaultValue={item.text}
        placeholder={placeholder}
        maxLength={500}
        {...control}
        // Named by the row's label and its number: "Highlights 2".
        aria-labelledby={`${control['aria-labelledby'] ?? labelId} ${number}`}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onNext();
          }
        }}
      />
      {!only && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('Remove item {{n}} of {{field}}', { field, n })}
          onClick={onRemove}
        >
          <IconX />
        </Button>
      )}
    </li>
  );
};

/**
 * A list typed one item to a box: Enter starts the next item, ✕ takes one off. The form sends
 * each box under `name`, empty ones too (`texts(form, name)` and drop the blanks). `onEdit`
 * hears an item added or taken off, which no input event reports.
 */
export const ListField = ({
  label,
  icon,
  name,
  hint,
  defaultValue,
  placeholders = [],
  wide,
  onEdit,
}: {
  label: string;
  icon: Icon;
  name: string;
  hint?: string;
  defaultValue: string[];
  /** Shown in each empty box, by its place: a translation shows the original's items. */
  placeholders?: string[];
  /** On a wide page the list takes both columns. */
  wide?: boolean;
  onEdit?: () => void;
}) => {
  const { t } = useTranslation('tms');
  const [items, setItems] = useState(() => itemsOf(defaultValue));
  const labelId = useId();
  const [focus, setFocus] = useState<string | null>(null);

  const insert = (after: number) => {
    const item = { key: crypto.randomUUID(), text: '' };

    setItems((now) => [...now.slice(0, after + 1), item, ...now.slice(after + 1)]);
    setFocus(item.key);
    onEdit?.();
  };

  const remove = (key: string) => {
    setItems((now) => (now.length > 1 ? now.filter((item) => item.key !== key) : itemsOf([])));
    onEdit?.();
  };

  return (
    <FormRow
      label={label}
      labelId={labelId}
      icon={icon}
      hint={hint}
      wide={wide}
      error={useError(name)}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <ol className="flex flex-col gap-1.5" aria-label={label}>
          {items.map((item, index) => (
            <Row
              key={item.key}
              item={item}
              n={index + 1}
              field={label}
              name={name}
              placeholder={placeholders[index]}
              labelId={labelId}
              only={items.length === 1}
              focused={item.key === focus}
              onFocused={() => setFocus(null)}
              onNext={() => insert(index)}
              onRemove={() => remove(item.key)}
            />
          ))}
        </ol>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => insert(items.length - 1)}
        >
          <IconPlus />
          {t('Add item')}
        </Button>
      </div>
    </FormRow>
  );
};
