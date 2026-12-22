import { type Icon, IconCircleCheck } from '@tabler/icons-react';
import { Button, Collapsible } from 'erxes-ui';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { holdsWords } from './entries.ts';

/** Closed sections keep their fields mounted so the form still submits all the values. */
export const TourSection = ({
  label,
  icon: Icon,
  filled = false,
  children,
}: {
  label: string;
  icon: Icon;
  filled?: boolean;
  children: ReactNode;
}) => {
  const { t } = useTranslation('tms');
  const fields = useRef<HTMLDivElement>(null);
  const [hasInput, setHasInput] = useState<boolean>();

  return (
    <Collapsible
      className="min-w-0"
      onOpenChange={(open) => {
        if (open) setHasInput(false);
        else if (fields.current) setHasInput(holdsWords(fields.current));
      }}
    >
      <Collapsible.Trigger
        render={
          <Button type="button" variant="ghost" className="h-auto min-h-10 w-full justify-start" />
        }
      >
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 text-left whitespace-normal">{label}</span>
        {(hasInput ?? filled) && (
          <IconCircleCheck aria-label={t('Written')} className="size-3.5 shrink-0 text-success" />
        )}
        <Collapsible.TriggerIcon aria-hidden className="ml-auto size-3.5 shrink-0" />
      </Collapsible.Trigger>
      <Collapsible.Panel keepMounted>
        <div ref={fields} className="@container flex min-w-0 flex-col gap-3 px-3 pt-2 pb-4">
          {children}
        </div>
      </Collapsible.Panel>
    </Collapsible>
  );
};
