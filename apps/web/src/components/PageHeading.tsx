import type { ReactNode } from 'react';
import { VinylRecord } from './VinylRecord.tsx';
import { ui } from './ui.ts';

interface PageHeadingProps {
  title: string;
  description?: string;
  children?: ReactNode;
}

export function PageHeading({ title, description, children }: PageHeadingProps) {
  return (
    <div className="group/heading relative isolate overflow-hidden rounded-[1.125rem] bg-accent-soft text-ink">
      <div aria-hidden="true" className="absolute inset-y-0 right-0 -z-10 w-16 sm:w-24 lg:w-36">
        <VinylRecord className="absolute top-1/2 left-4 size-28 -translate-y-1/2 sm:left-6 sm:size-44 lg:left-8 lg:size-60 motion-safe:transition-transform motion-safe:duration-1000 motion-safe:ease-out motion-safe:group-hover/heading:rotate-45 motion-safe:starting:-rotate-90" />
        <div className="absolute inset-y-0 hidden border-l border-dashed border-accent/45 before:absolute before:-top-2 before:-left-2 before:size-4 before:rounded-full before:bg-paper after:absolute after:-bottom-2 after:-left-2 after:size-4 after:rounded-full after:bg-paper sm:block" />
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-5 gap-y-3 py-5 pr-16 pl-4 sm:py-6 sm:pr-28 sm:pl-6 lg:py-7 lg:pr-44 lg:pl-8">
        <div className="min-w-0">
          <h1 className={ui.title}>{title}</h1>
          {description && <p className="mt-2 max-w-xl text-sm leading-relaxed text-accent-soft-ink">{description}</p>}
        </div>
        {children && <div className="flex max-w-full flex-wrap items-center gap-2 max-sm:[&>*]:px-2.5! max-sm:[&>*]:text-xs">{children}</div>}
      </div>
    </div>
  );
}
