import { format } from 'date-fns';

export function displayDate(value: unknown, pattern = 'dd/MM/yyyy'): string {
  if (typeof value !== 'string' || !value.trim()) return '—';

  const input = value.trim();
  const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(input);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(input);
  if (!local && !iso) return '—';

  const [, year, month, day] = iso ?? [input, local![3], local![2], local![1]];
  const calendar = new Date(0);
  calendar.setFullYear(Number(year), Number(month) - 1, Number(day));
  calendar.setHours(0, 0, 0, 0);
  if (
    calendar.getFullYear() !== Number(year) ||
    calendar.getMonth() !== Number(month) - 1 ||
    calendar.getDate() !== Number(day)
  ) return '—';

  const date = iso && input.includes('T') ? new Date(input) : calendar;
  return Number.isNaN(date.getTime()) ? '—' : format(date, pattern);
}
