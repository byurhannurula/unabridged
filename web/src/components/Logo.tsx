/** The mark from assets/logo.svg: lines of text, with the cut-off end of the last line restored. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#2F4EA3" />
      <g fill="#fff">
        <rect x="14" y="15" width="36" height="5" rx="2.5" />
        <rect x="14" y="25" width="36" height="5" rx="2.5" />
        <rect x="14" y="35" width="36" height="5" rx="2.5" />
        <rect x="14" y="45" width="15" height="5" rx="2.5" />
      </g>
      <rect x="31" y="45" width="19" height="5" rx="2.5" fill="#9DB4F0" />
    </svg>
  );
}
