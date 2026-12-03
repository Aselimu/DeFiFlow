// A "D" with a workflow line running through it. The same drawing is in app/icon.svg and docs/assets/logo.svg.
export default function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg
      className="logo"
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden
    >
      <rect width="64" height="64" rx="20" fill="#17181c" />
      <path
        fill="#fff"
        d="M21 14h9c11 0 19 7.5 19 18s-8 18-19 18h-9a2.5 2.5 0 0 1-2.5-2.5v-31A2.5 2.5 0 0 1 21 14Z"
      />
      <path d="M16 44c17 0 13-21 36-21" stroke="#17181c" strokeWidth="5.5" />
    </svg>
  );
}
