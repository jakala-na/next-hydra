import { getNodesFromConnection } from "../lib/utils/connection";

const hasValue = (value: string | null | undefined): value is string =>
  value !== null && value !== undefined && value !== "";

type CMSLinkInput = {
  label: string | null;
  external_url: string | null;
  internal_contentConnection: {
    edges: ({ node: { url: string | null } | null } | null)[] | null;
  } | null;
} | null;

type LinkProps = {
  label: string;
  url: string;
};

function toLinkProps(cta: NonNullable<CMSLinkInput>): LinkProps {
  const entryUrl = getNodesFromConnection(cta.internal_contentConnection)?.[0]
    ?.url;
  return {
    label: cta.label ?? "",
    url: [entryUrl, cta.external_url].find(hasValue) ?? "",
  };
}

/**
 * Extracts link properties from CMSLinkInput
 * @param cta - The CTA or link fields input from GraphQL
 * @returns LinkProps for the CTA or link fields
 *
 * @example
 * ```ts
 * const linkProps = getLinkProps(cta);
 * // LinkProps for the CTA or link fields
 * ```
 */

// Overload for single input
export default function getLinkProps(cta: CMSLinkInput): LinkProps;

// Overload for array input
export default function getLinkProps(
  cta: CMSLinkInput[] | null | undefined
): LinkProps[];

// Implementation
export default function getLinkProps(
  cta: CMSLinkInput | CMSLinkInput[] | null | undefined
): LinkProps | LinkProps[] {
  if (Array.isArray(cta)) {
    return cta.filter((item) => item !== null).map(toLinkProps);
  }
  return cta ? toLinkProps(cta) : [];
}
