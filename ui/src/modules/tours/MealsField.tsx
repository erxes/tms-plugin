import { IconCheck, IconToolsKitchen2 } from '@tabler/icons-react';
import { oneOf, PanelFormRow, StringArrayInput, ToggleGroup } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useError } from '~/components/Forms.tsx';
import { mealName, STANDARD_MEALS } from './meals.ts';

/**
 * A day's meals: breakfast, lunch and dinner, one press each. A meal saved under another name
 * stays as a tag the member can take off.
 * The form sends each under `name` (`items(form, name)`), and hears a press as an `input` event.
 */
export const MealsField = ({
  name,
  defaultValue = [],
  row: Row = PanelFormRow,
}: {
  name: string;
  defaultValue?: string[];
  row?: typeof PanelFormRow;
}) => {
  const { t } = useTranslation('tms');
  const box = useRef<HTMLDivElement>(null);
  const [meals, setMeals] = useState(defaultValue);
  const standard = STANDARD_MEALS.filter((meal) => meals.includes(meal));
  const other = meals.filter((meal) => !oneOf(STANDARD_MEALS, meal));

  const change = (next: string[]) => {
    setMeals(next);
    box.current?.dispatchEvent(new Event('input', { bubbles: true }));
  };

  return (
    <Row label={t('Meals')} icon={IconToolsKitchen2} error={useError(name)}>
      <div ref={box} className="flex min-w-0 flex-wrap items-center gap-2">
        {meals.map((meal) => (
          <input key={meal} type="hidden" name={name} value={meal} />
        ))}
        <ToggleGroup
          multiple
          className="max-w-full flex-wrap justify-start"
          variant="chip"
          size="sm"
          aria-label={t('Meals')}
          value={standard}
          onValueChange={(pressed) =>
            change([...STANDARD_MEALS.filter((meal) => pressed.includes(meal)), ...other])
          }
        >
          {STANDARD_MEALS.map((meal) => (
            <ToggleGroup.Item key={meal} value={meal} className="h-7 shrink-0">
              {standard.includes(meal) && <IconCheck aria-hidden />}
              {mealName(t, meal)}
            </ToggleGroup.Item>
          ))}
        </ToggleGroup>
        {other.length > 0 && (
          <StringArrayInput
            value={other}
            aria-label={t('Other meals')}
            onValueChange={(next) => change([...standard, ...next])}
          />
        )}
      </div>
    </Row>
  );
};
