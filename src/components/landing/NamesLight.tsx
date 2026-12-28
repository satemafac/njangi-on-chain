/**
 * The tradition's many names, set large in the display face: many
 * communities, one practice. A plain list (it used to light up on scroll):
 * every name is readable at once, and `highlight` is set in gold.
 */
export default function NamesLight({
  names,
  highlight,
  serifClassName,
  className = '',
}: {
  names: string[];
  highlight?: string;
  serifClassName: string;
  className?: string;
}) {
  return (
    <ul
      className={`${serifClassName} flex flex-wrap gap-x-5 gap-y-1 text-[clamp(1.5rem,1.2rem+1.4vw,2.25rem)] font-semibold leading-[1.35] ${className}`}
    >
      {names.map((name) => (
        <li key={name} className={name === highlight ? 'text-gold' : 'text-mist-2'}>
          {name}
        </li>
      ))}
    </ul>
  );
}
