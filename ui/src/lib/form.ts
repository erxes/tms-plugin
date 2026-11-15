// Forms are native (`SaveForm` hands `save` the FormData): react-hook-form is not shared
// with web, and FormData covers these forms.

export const text = (form: FormData, name: string) => {
  const value = form.get(name);

  return typeof value === 'string' ? value.trim() : '';
};

/** Empty → null. */
export const optional = (form: FormData, name: string) => text(form, name) || null;

export const int = (form: FormData, name: string) => Number.parseInt(text(form, name) || '0', 10);

export const optionalInt = (form: FormData, name: string) => {
  const value = text(form, name);

  return value ? Number.parseInt(value, 10) : null;
};

export const optionalNumber = (form: FormData, name: string) => {
  const value = text(form, name);

  return value ? Number(value) : null;
};

export const checked = (form: FormData, name: string) => form.get(name) === 'on';

/** `a, b ,c` → `['a', 'b', 'c']`. */
export const list = (form: FormData, name: string) =>
  text(form, name)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

/** A `datetime-local` field (the member's clock) as an ISO instant; empty → null. */
export const optionalInstant = (form: FormData, name: string) => {
  const value = text(form, name);

  return value ? new Date(value).toISOString() : null;
};
