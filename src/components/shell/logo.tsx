export function LogoMark({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" aria-hidden>
      <circle cx="18" cy="18" r="18" fill="#0f0f17" />
      <circle cx="18" cy="18" r="9.5" fill="none" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="5" />
      <path d="M18 8.5a9.5 9.5 0 0 1 9.5 9.5" fill="none" stroke="#cdeb7c" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
