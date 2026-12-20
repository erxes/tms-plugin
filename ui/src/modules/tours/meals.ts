/** The meals the website names in the visitor's language; any other word shows as written. */
export const STANDARD_MEALS = ['breakfast', 'lunch', 'dinner'] as const;

const NAMES: Record<string, string> = {
  breakfast: 'Breakfast',
  lunch: 'Lunch',
  dinner: 'Dinner',
};

/** A meal's name for staff: a standard meal translated, another word as written. */
export const mealName = (t: (key: string) => string, meal: string) =>
  NAMES[meal] ? t(NAMES[meal]) : meal;
