// Shared Tailwind utilities. Keep complete class names visible to the Tailwind scanner.
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-control border px-4 py-2 text-sm leading-tight font-semibold whitespace-nowrap no-underline transition-[background-color,border-color,color,transform] duration-120 ease-out enabled:cursor-pointer enabled:active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-55';
const tag = 'inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold leading-tight whitespace-nowrap';
const card = 'rounded-card border border-rule bg-paper';
const title = 'min-w-0 wrap-break-word font-display text-[clamp(2rem,4vw,3.75rem)] font-bold leading-[1.08] tracking-[-0.05em] text-balance tabular-nums';
const input = 'block w-full min-w-0 rounded-control border border-muted bg-paper py-2 text-ink leading-[1.4] transition-colors duration-120 placeholder:text-muted enabled:hover:bg-paper-2 focus-visible:outline-2 focus-visible:outline-focus focus-visible:-outline-offset-3 focus-visible:border-ink aria-invalid:border-error disabled:cursor-not-allowed disabled:bg-paper-2 disabled:opacity-55';

export const ui = {
  button,
  primary: `${button} border-ink bg-ink text-paper not-disabled:hover:border-ink-2 not-disabled:hover:bg-ink-2`,
  secondary: `${button} border-rule bg-paper-2 text-ink not-disabled:hover:bg-paper-3 not-disabled:hover:border-muted`,
  danger: `${button} border-error-rule bg-paper text-error-soft-ink enabled:hover:bg-error-soft enabled:hover:border-error`,
  destructive: `${button} border-error bg-error text-paper enabled:hover:border-error-soft-ink enabled:hover:bg-error-soft-ink`,
  link: 'cursor-pointer font-semibold text-ink underline decoration-muted underline-offset-4 transition-colors hover:text-accent hover:decoration-accent active:translate-y-px',
  tag,
  card,
  input: `${input} min-h-11.5 px-3 text-base`,
  searchInput: `${input} min-h-10 px-2.5 text-base sm:text-sm [&[type=date]]:px-1.5 [&[type=date]]:text-sm`,
  segmented: 'inline-flex max-w-full flex-wrap items-center gap-1 rounded-card bg-paper-2 p-1 [&_button]:min-h-10 [&_button]:grow [&_button]:border-0 [&_button]:px-3! [&_button]:tabular-nums max-sm:[&_button]:px-2! max-sm:[&_button]:text-xs [&_button[aria-pressed=false]]:bg-transparent [&_button[aria-pressed=false]:hover]:bg-paper-3',
  heading: 'flex flex-wrap items-end justify-between gap-4 border-b border-ink pb-4 sm:pt-3 sm:pb-6',
  title,
  intro: 'mt-2.5 text-[0.9375rem] leading-relaxed text-muted sm:text-base',
  empty: 'rounded-card border border-dashed border-rule bg-paper-2 px-5 py-[clamp(2rem,6vw,5rem)] text-center [&_h2]:text-2xl [&_h2]:tracking-tight [&_p]:mx-auto [&_p]:max-w-md [&_p]:leading-relaxed',
  cities: 'space-y-4 [&_button[aria-pressed]]:border-0 [&_button[aria-pressed]]:bg-transparent [&_button[aria-pressed]]:px-2.5 sm:[&_button[aria-pressed]]:px-3.5 [&_button[aria-pressed=true]]:text-accent [&_button[aria-pressed=true]]:underline [&_button[aria-pressed=true]]:decoration-2 [&_button[aria-pressed=true]]:underline-offset-6 [&_button[aria-expanded]]:ml-auto',
  status: 'mx-auto my-[clamp(1rem,8vh,6rem)] max-w-2xl rounded-card border border-rule border-t-8 border-t-accent bg-paper p-[clamp(1.25rem,4vw,3.5rem)] wrap-anywhere',
  auth: 'mx-auto grid max-w-lg grid-cols-1 rounded-card border border-rule bg-paper lg:my-[clamp(1rem,5vh,4rem)] lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]',
  authPoster: 'row-start-1 h-[clamp(6rem,24vw,10rem)] w-full rounded-t-card object-cover object-[center_47%] lg:col-start-2 lg:h-full lg:min-h-0 lg:rounded-l-none lg:rounded-r-card lg:object-[24%_center]',
  itemTitle: 'font-display text-[clamp(1.25rem,1.85vw,1.625rem)] leading-tight font-bold tracking-[-0.035em] text-ink',
};
