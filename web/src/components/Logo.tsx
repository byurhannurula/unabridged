const ORANGE = '#F26522';

/** The mark from assets/logo.svg: a feed signal inside a whole page. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill={ORANGE} />
      <rect x="15" y="11" width="34" height="42" rx="5" fill="#fff" />
      <circle cx="23" cy="45" r="3" fill={ORANGE} />
      <path
        d="M21 34a11 11 0 0 1 11 11M21 24a21 21 0 0 1 21 21"
        fill="none"
        stroke={ORANGE}
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}
