export const text = (form: FormData, name: string) => {
  const value = form.get(name);

  return typeof value === 'string' ? value.trim() : '';
};

/** Every value the form sends under `name`, in order: hidden inputs of a picker or an upload. */
export const texts = (form: FormData, name: string) =>
  form.getAll(name).filter((value) => typeof value === 'string');

/** A list sent one box per item: each trimmed, the empty ones dropped. */
export const items = (form: FormData, name: string) =>
  texts(form, name)
    .map((item) => item.trim())
    .filter(Boolean);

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

/** A one-per-line field as its lines, blank lines dropped. */
export const lines = (form: FormData, name: string) =>
  text(form, name)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/** A `datetime-local` field (the member's clock) as an ISO instant; empty → null. */
export const optionalInstant = (form: FormData, name: string) => {
  const value = text(form, name);

  return value ? new Date(value).toISOString() : null;
};

/** Check a collapsed section for values, including IDs from pickers and uploaded files. */
export const hasFieldValue = (
  box: Element,
  include: (field: HTMLInputElement | HTMLTextAreaElement) => boolean = () => true,
) =>
  [...box.querySelectorAll('input, textarea')].some((field) => {
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return false;

    if (!field.name || !include(field)) return false;

    if (field instanceof HTMLInputElement && (field.type === 'checkbox' || field.type === 'radio'))
      return field.checked;

    return field.value.trim() !== '';
  });
