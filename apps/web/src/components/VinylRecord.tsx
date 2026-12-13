export function VinylRecord({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 360 360" aria-hidden="true" className={className}>
      <circle cx="180" cy="180" r="180" className="fill-ink" />
      <g className="fill-none stroke-accent-soft/25" strokeWidth="0.8">
        {Array.from({ length: 30 }, (_, index) => (
          <circle key={index} cx="180" cy="180" r={68 + index * 3.7} />
        ))}
      </g>
      <g className="fill-paper/10">
        <path d="M180 180 296 49A175 175 0 0 1 347 128Z" />
        <path d="M180 180 64 311A175 175 0 0 1 13 232Z" />
      </g>
      <path className="fill-paper/15" d="M180 180 340 110A175 175 0 0 1 347 128Z" />
      <circle cx="180" cy="180" r="62" className="fill-warning-soft" />
      <path d="M118 180a62 62 0 0 1 124 0Z" className="fill-accent" />
      <circle cx="180" cy="180" r="53" className="fill-none stroke-ink" />
      <circle cx="180" cy="180" r="8" className="fill-ink" />
    </svg>
  );
}
