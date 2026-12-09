/** Palomita de la racha: trazo propio, redondeado; `draw` la dibuja una vez. */
export function StreakCheck({
  size = 14,
  draw = false,
  className,
}: {
  size?: number;
  draw?: boolean;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={"streak-check" + (draw ? " is-draw" : "") + (className ? " " + className : "")}
    >
      <path
        d="M5.5 12.5l4.2 4.2L18.5 7.8"
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
