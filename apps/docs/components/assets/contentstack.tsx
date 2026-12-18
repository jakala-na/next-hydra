import { useId } from "react";

export function Contentstack(props: React.SVGProps<SVGSVGElement>) {
  const mask = useId();
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="1em"
      height="1em"
      viewBox="0 0 128 128"
      {...props}
    >
      <title>Contentstack</title>
      <defs>
        <mask id={mask} style={{ maskType: "alpha" }}>
          <image href="/contentstack-logo.webp" width="128" height="128" />
        </mask>
      </defs>
      <rect
        width="128"
        height="128"
        fill="currentColor"
        mask={`url(#${mask})`}
      />
    </svg>
  );
}
