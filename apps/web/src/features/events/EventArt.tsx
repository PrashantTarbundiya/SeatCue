import type { EventCategory } from '../../lib/validation.ts';

// The illustration is decorative. The category and dates are always printed in text.
export function EventArt({ category }: { category: EventCategory }) {
  const ink = 'var(--color-ink)';
  const mint = 'var(--color-accent-soft)';
  const sea = 'var(--color-accent)';
  const cream = 'var(--color-warning-soft)';

  return (
    <svg className="-mt-px mb-4 h-[clamp(6.25rem,9vw,8rem)] w-[calc(100%+2*var(--inset)+2px)] rounded-t-card [margin-inline:calc(-1*var(--inset)-1px)]" viewBox="0 0 400 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {category === 'concert' && (
        <>
          <path fill={mint} d="M0 0h400v120H0z" />
          <circle cx="122" cy="98" r="102" fill={sea} />
          <circle cx="269" cy="71" r="126" fill={ink} />
          {[112, 105, 98, 91, 83, 76, 69].map((r) => (
            <circle key={r} cx="269" cy="71" r={r} fill="none" stroke={mint} opacity=".42" />
          ))}
          <circle cx="269" cy="71" r="53" fill={cream} />
          <circle cx="269" cy="71" r="8" fill={ink} />
          <path d="M378 -5v53l-47 58" fill="none" stroke={mint} strokeWidth="6" />
          <path d="M342 92l-17 21" stroke={sea} strokeWidth="14" />
        </>
      )}
      {category === 'conference' && (
        <>
          <path fill={cream} d="M0 0h400v120H0z" />
          <circle cx="274" cy="38" r="78" fill={mint} />
          {Array.from({ length: 7 }, (_, i) => (
            <g key={i} transform={`translate(${53 + i * 42} ${91 - i * 18})`}>
              <path fill={ink} d="M0 0l44 17v144L0 144z" />
              <path fill={sea} d="M44 17l43 -17v144l-43 17z" />
              <path fill={mint} d="M0 0l43 -17L87 0 44 17z" />
            </g>
          ))}
        </>
      )}
      {category === 'sports' && (
        <g transform="rotate(-20 200 60)">
          <path fill={sea} d="M-60 -100h520v320H-60z" />
          <g fill="none" stroke={mint} strokeWidth="2">
            <circle cx="205" cy="60" r="90" />
            <path d="M205 -100v320M340 -35v180h120V-35z" />
          </g>
          <ellipse cx="276" cy="111" rx="80" ry="15" fill={ink} />
          <circle cx="290" cy="55" r="58" fill={cream} />
          <g fill="none" stroke={ink} strokeWidth="4">
            <path d="M232 55h116M290 -3v116M246 17q65 38 0 76M334 17q-65 38 0 76" />
            <circle cx="290" cy="55" r="58" />
          </g>
        </g>
      )}
      {category === 'theatre' && (
        <>
          <path fill={ink} d="M0 0h400v120H0z" />
          <path fill={sea} d="M83 0h30l141 111H94z" />
          <path fill={mint} d="M287 0h30l-11 111H146z" />
          <ellipse fill={cream} cx="200" cy="110" rx="106" ry="10" />
          <path fill={cream} d="M179 111l20-74h2l20 74z" />
          <circle cx="200" cy="35" r="10" fill={cream} />
          <path fill={sea} d="M0 0h118Q91 68 44 80l23 40H0zM400 0H282q27 68 74 80l-23 40h67z" />
        </>
      )}
      {category === 'other' && (
        <>
          <path fill={mint} d="M0 0h400v120H0z" />
          <circle cx="145" cy="105" r="92" fill={cream} />
          {Array.from({ length: 18 }, (_, i) => (
            <path key={i} transform={`rotate(${i * 20} 260 65)`}
              fill={i % 2 ? sea : ink} d="M260 65l-12 -135h24z" />
          ))}
          <circle cx="260" cy="65" r="26" fill={mint} />
        </>
      )}
    </svg>
  );
}
