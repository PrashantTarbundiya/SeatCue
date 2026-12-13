import jazzPoster from '../assets/seatcue-jazz.jpg';
import { TicketIcon } from './Icons.tsx';

export function AuthPoster() {
  return (
    <div aria-hidden="true" className="group relative isolate row-start-1 grid min-w-0 place-items-center overflow-hidden bg-accent-soft max-lg:h-36 lg:col-start-2 lg:px-10">
      <div className="absolute -right-28 -bottom-28 -z-10 size-96 rounded-full bg-accent"></div>
      <div className="w-full lg:-rotate-[5deg] lg:overflow-hidden lg:rounded-card lg:shadow-card motion-safe:transition-transform motion-safe:duration-700 motion-safe:ease-out lg:motion-safe:group-hover:-rotate-2 lg:motion-safe:starting:translate-y-6 lg:motion-safe:starting:rotate-2">
        <img src={jazzPoster} alt="" width="1796" height="876" className="w-full object-cover max-lg:h-36 max-lg:object-[center_45%]" />
        <div className="relative hidden items-center justify-between gap-4 border-t border-dashed border-paper/40 bg-ink px-6 py-5 text-accent-soft lg:flex">
          <span className="inline-flex items-center gap-2 text-2xl font-bold tracking-tight"><TicketIcon className="size-8" /> SeatCue</span>
          <svg viewBox="0 0 100 30" className="w-28 fill-current">
            {[2,1,4,1,2,3,1,1,2,4,3,1,2,3,1,4,1,2,3,1].map((width, index) => (
              <rect key={index} x={index * 5} y="0" width={width} height="30" />
            ))}
          </svg>
        </div>
      </div>
    </div>
  );
}
