import type { SVGProps } from "react";

/** One small stroke icon set drawn for this app. Decorative unless a label is passed. */
const PATHS = {
  search: "M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Zm5-1.5L20 20",
  check: "m5 12.5 4.5 4.5L19 7.5",
  alert: "M12 4 3 19.5h18L12 4Zm0 6v4.5m0 2.5v.01",
  arrow: "M5 12h14m-5.5-5.5L19 12l-5.5 5.5",
  external: "M14 4h6v6m0-6-9 9M18 14v5H5V6h5",
  filter: "M4 6h16M7 12h10M10 18h4",
  sortUp: "M12 19V5m-5.5 5.5L12 5l5.5 5.5",
  sortDown: "M12 5v14m-5.5-5.5L12 19l5.5-5.5",
  play: "M8 5.5v13l10.5-6.5L8 5.5Z",
  sun: "M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9ZM12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
  moon: "M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z",
  menu: "M4 7h16M4 12h16M4 17h16",
  close: "m6 6 12 12M18 6 6 18",
  shield: "M12 3.5 5 6v5.5c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6l-7-2.5Zm-2.6 8.5 2 2 3.4-3.8",
  flag: "M6 20V4m0 1h11l-2 4 2 4H6",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1",
  file: "M6 3.5h8l4 4V20.5H6V3.5Zm8 0v4h4M9 12.5h6M9 16h6",
  hex: "M12 3.5 19.5 8v8L12 20.5 4.5 16V8L12 3.5Z",
  chevron: "m9 6 6 6-6 6",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8.5c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5",
  help: "M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 17v.01",
  copy: "M8 8V4.5h11.5V16H16M4.5 8H16v11.5H4.5V8Z",
} as const;

export type IconName = keyof typeof PATHS;

interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
  /** Accessible name. Leave empty for decorative icons, which are hidden from assistive technology. */
  label?: string;
}

export function Icon({ name, size = 16, label, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
