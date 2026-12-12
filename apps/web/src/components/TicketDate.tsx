const day = new Intl.DateTimeFormat('en-IN', { day: '2-digit' });
const month = new Intl.DateTimeFormat('en-IN', { month: 'short' });
const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'short' });

export function TicketDate({ startsAt }: { startsAt: string }) {
  const date = new Date(startsAt);
  return (
    <time dateTime={startsAt} className="grid min-w-14 justify-items-center gap-1 font-outlier text-sm leading-tight tabular-nums">
      {weekday.format(date)}
      <strong className="font-display text-3xl leading-none font-bold tracking-tight">{day.format(date)}</strong>
      {month.format(date)}
    </time>
  );
}
