import { formatDate, formatDateTime } from './time';

/** A date on the page, readable by machines too. */
export function DateText({ value, time, className }: { value: string | number | Date; time?: boolean; className?: string }) {
  const d = new Date(value);
  return (
    <time className={className} dateTime={Number.isNaN(d.getTime()) ? undefined : d.toISOString()}>
      {time ? formatDateTime(value) : formatDate(value)}
    </time>
  );
}
