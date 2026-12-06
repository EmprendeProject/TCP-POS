export function LogoMark({ size = 40 }: { size?: number }) {
  return (
    <img
      src="/assets/logo-mark.png"
      alt=""
      aria-hidden
      width={size}
      height={size}
      decoding="async"
      style={{
        width: size,
        height: size,
        objectFit: "contain",
        flex: "none",
      }}
    />
  );
}
