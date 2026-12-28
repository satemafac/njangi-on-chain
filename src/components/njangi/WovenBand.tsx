import { useId } from 'react';

/**
 * A band of embroidery, after the chain stitch on toghu, the black velvet
 * cloth of Cameroon's North West. The brand's one ornament: use it once on a
 * screen, on black, as the hem of the stage. Decorative only.
 */
export function WovenBand({ className = '' }: { className?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg aria-hidden className={`block h-3 w-full ${className}`} preserveAspectRatio="none">
      <defs>
        <pattern id={`band-${id}`} width="36" height="12" patternUnits="userSpaceOnUse">
          <path d="M0 9 L9 3 L18 9 L27 3 L36 9" fill="none" stroke="#E8B04B" strokeWidth="1.6" />
          <path d="M6.5 10.5 L9 8.2 L11.5 10.5 Z" fill="#CC6449" />
          <path d="M24.5 10.5 L27 8.2 L29.5 10.5 Z" fill="#CC6449" />
          <circle cx="18" cy="3.4" r="1.3" fill="#F8F1E4" />
          <circle cx="0" cy="3.4" r="1.3" fill="#F8F1E4" />
          <circle cx="36" cy="3.4" r="1.3" fill="#F8F1E4" />
        </pattern>
      </defs>
      <rect width="100%" height="12" fill={`url(#band-${id})`} />
    </svg>
  );
}
