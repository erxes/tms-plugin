export type Cell = string | number | null;

const FORMULA = /^\s*[=+\-@]/;

const csvCell = (value: Cell) => {
  if (value === null) return '';

  if (typeof value === 'number') return String(value);

  const text = FORMULA.test(value) ? `'${value}` : value;

  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const downloadCsv = (name: string, header: string[], rows: Cell[][]) => {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','));
  const file = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');

  link.href = url;
  link.download = `${name}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
