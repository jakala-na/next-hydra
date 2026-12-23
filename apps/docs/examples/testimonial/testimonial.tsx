import type { LivePreviewProps } from "@repo/design-system/lib/types";
import type { ReactNode } from "react";

type TestimonialProps = {
  quote: ReactNode;
  author: string;
  company?: string;
  livePreviewProps?: LivePreviewProps<["quote", "author", "company"]>;
};

export function Testimonial({
  quote,
  author,
  company,
  livePreviewProps,
}: TestimonialProps) {
  return (
    <figure
      className="mx-auto max-w-xl border-l-4 border-primary pl-5"
      {...livePreviewProps?.root}
    >
      <blockquote
        className="text-xl leading-relaxed"
        {...livePreviewProps?.quote}
      >
        “{quote}”
      </blockquote>
      <figcaption className="mt-4 text-sm">
        <strong {...livePreviewProps?.author}>{author}</strong>
        {company && <span {...livePreviewProps?.company}>, {company}</span>}
      </figcaption>
    </figure>
  );
}
