import { useEffect, useRef, useState } from 'react';
import { CalendarIcon, MapPinIcon, PlusIcon, TicketIcon } from '../../components/Icons.tsx';

const steps = [
  {
    icon: MapPinIcon,
    title: 'Find a venue',
    description: 'Pick a city or use your location to see the closest venues first.'
  },
  {
    icon: TicketIcon,
    title: 'Reserve your seats',
    description: 'Choose your ticket count and review the total. Confirm your reservation or pay with Razorpay when available.'
  },
  {
    icon: CalendarIcon,
    title: 'Keep your receipt',
    description: 'Find your reference in My Bookings. You can cancel before the event starts.'
  }
];

const guarantees = [
  ['Price snapshot lock', 'Your receipt keeps your original ticket price and total in rupees, even if prices change.'],
  ['One booking for the last seat', 'If two people request the same last seat, only one gets a confirmation.'],
  ['Cancel before the show', 'Cancel before the event starts and your seats go straight back on sale.']
] as const;

export function BookingGuide() {
  const guide = useRef<HTMLOListElement>(null);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    const list = guide.current;
    if (!list || !('IntersectionObserver' in window) || list.getBoundingClientRect().top < window.innerHeight) return;

    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setWaiting(false);
        observer.disconnect();
      }
    }, { rootMargin: '0px 0px 32px' });
    setWaiting(true);
    observer.observe(list);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-[5%]">
      <section aria-labelledby="how-heading" className="relative overflow-hidden rounded-card bg-ink p-6 text-paper sm:p-9">
        <h2 id="how-heading">How booking works</h2>
        <ol
          ref={guide}
          data-waiting={waiting}
          className="mt-7 motion-safe:[&>li]:transition-[opacity,translate] motion-safe:[&>li]:duration-500 motion-safe:[&>li]:ease-out motion-safe:[&>li:nth-child(2)]:delay-100 motion-safe:[&>li:nth-child(3)]:delay-200 motion-safe:data-[waiting=true]:[&>li]:translate-y-4 motion-safe:data-[waiting=true]:[&>li]:opacity-0"
        >
          {steps.map(({ icon: Icon, title, description }) => (
            <li key={title} className="group relative flex items-start gap-4 pb-6 last:pb-0 not-last:before:absolute not-last:before:inset-y-0 not-last:before:left-[1.35rem] not-last:before:border-l not-last:before:border-dashed not-last:before:border-accent-soft/60">
              <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-accent-soft text-ink motion-safe:transition-transform motion-safe:duration-300 motion-safe:group-hover:-rotate-12">
                <Icon className="size-6" />
              </span>
              <div className="min-w-0">
                <h3 className="text-lg font-bold tracking-tight">{title}</h3>
                <p className="mt-1 max-w-prose text-sm leading-relaxed text-paper-3">{description}</p>
              </div>
            </li>
          ))}
        </ol>
        <svg aria-hidden="true" viewBox="0 0 48 12" preserveAspectRatio="none" className="absolute inset-x-0 bottom-0 h-2 w-full fill-paper">
          {Array.from({ length: 24 }, (_, i) => (
            <path key={i} transform={`translate(${i * 2} 0)`} d="M0 12 1 0 2 12Z" />
          ))}
        </svg>
      </section>
      <section aria-labelledby="guarantees-heading" className="lg:pt-9">
        <h2 id="guarantees-heading">Box office guarantees</h2>
        <div className="mt-6 divide-y divide-rule border-y border-ink">
          {guarantees.map(([title, description], index) => (
            <details key={title} open={index === 0} className="group">
              <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 py-4 text-base font-bold tracking-tight hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:text-lg [&::-webkit-details-marker]:hidden">
                {title}
                <PlusIcon className="size-6 shrink-0 text-accent group-open:rotate-45 motion-safe:transition-transform motion-safe:duration-300" />
              </summary>
              <p className="max-w-prose pb-5 pr-6 leading-relaxed text-ink-2 motion-safe:transition-[opacity,translate] motion-safe:duration-300 motion-safe:starting:translate-y-1 motion-safe:starting:opacity-0">
                {description}
              </p>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}
