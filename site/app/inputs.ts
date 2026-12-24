// What a visitor may type, checked in the page and again on this server; TMS checks it last.

/** A phone number: its digits, with the marks people write between them. As TMS reads one. */
export const isPhone = (text: string) =>
  /^\+?[0-9() .-]+$/.test(text) && /^\+?\d{6,15}$/.test(text.replaceAll(/[() .-]/g, ''));

/** A birth date: no later than today, wherever on earth the day is furthest on. */
export const isBirthDate = (day: string) =>
  day <= new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10);
