// Shared Tailwind utilities. Keep complete class names visible to the Tailwind scanner.
const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-control border px-4 py-2 text-sm leading-tight font-semibold whitespace-nowrap no-underline transition-[background-color,border-color,color,translate,box-shadow] duration-150 ease-out cursor-pointer motion-safe:active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-55';
const tag = 'inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold leading-tight whitespace-nowrap';
const card = 'rounded-card border border-ink/15 bg-paper shadow-xs';
const title = 'min-w-0 wrap-break-word font-display text-[clamp(1.7rem,3.65vw,3.4rem)] font-bold leading-[1.08] tracking-[-0.055em]! text-balance tabular-nums';
const input = 'block w-full min-w-0 rounded-control border border-ink/30 bg-paper py-2 text-ink leading-[1.4] transition-[border-color,box-shadow] duration-150 placeholder:text-muted enabled:hover:border-accent focus:border-accent focus:ring-3 focus:ring-accent/15 focus:outline-hidden aria-invalid:border-error aria-invalid:focus:ring-error/15 disabled:cursor-not-allowed disabled:bg-paper-2 disabled:opacity-55';

export const ui = {
  button,
  primary: `${button} border-ink bg-ink text-paper not-disabled:hover:border-accent not-disabled:hover:bg-accent not-disabled:hover:text-accent-ink`,
  secondary: `${button} border-ink/15 bg-paper text-ink not-disabled:hover:bg-accent-soft not-disabled:hover:border-accent`,
  danger: `${button} border-error-rule bg-paper text-error-soft-ink enabled:hover:bg-error-soft enabled:hover:border-error`,
  destructive: `${button} border-error bg-error text-paper enabled:hover:border-error-soft-ink enabled:hover:bg-error-soft-ink`,
  link: 'cursor-pointer font-semibold text-ink underline decoration-accent/60 underline-offset-4 transition-colors hover:text-accent hover:decoration-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus',
  tag,
  card,
  input: `${input} min-h-11.5 px-3 text-base`,
  searchInput: `${input} min-h-10 px-2.5 text-base sm:text-sm [&[type=date]]:px-1.5 [&[type=date]]:text-sm`,
  segmented: 'inline-flex max-w-full flex-wrap items-center gap-1 rounded-card border border-rule bg-paper-2 p-1 [&_button]:min-h-10 [&_button]:grow [&_button]:border-0 [&_button]:px-3! [&_button]:tabular-nums max-sm:[&_button]:px-2! max-sm:[&_button]:text-xs [&_button[aria-pressed=false]]:bg-transparent [&_button[aria-pressed=false]:hover]:bg-accent-soft',
  title,
  intro: 'mt-2.5 text-[0.9375rem] leading-relaxed text-muted sm:text-base',
  empty: 'rounded-card border border-dashed border-accent/50 bg-accent-soft/25 px-5 py-[clamp(2rem,6vw,5rem)] text-center [&_h2]:text-2xl [&_h2]:tracking-tight [&_p]:mx-auto [&_p]:max-w-md [&_p]:leading-relaxed',
  status: 'mx-auto my-[clamp(1rem,8vh,6rem)] max-w-2xl rounded-[1.25rem] border border-ink/15 border-t-8 border-t-accent bg-paper shadow-card p-[clamp(1.25rem,4vw,3.5rem)] wrap-anywhere',
  auth: 'mx-auto grid max-w-lg grid-cols-1 overflow-hidden rounded-[1.25rem] border border-ink/15 bg-paper shadow-card lg:my-[clamp(1rem,4vh,3rem)] lg:max-w-6xl lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]',
  itemTitle: 'font-display text-[clamp(1.25rem,1.85vw,1.625rem)] leading-tight font-bold tracking-[-0.035em] text-ink',
};
