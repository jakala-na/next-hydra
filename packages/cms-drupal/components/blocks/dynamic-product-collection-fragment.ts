import { graphql } from "../../graphql";

export const DrupalDynamicProductCollection = graphql(`
  fragment DrupalDynamicProductCollection on ParagraphDynamicProductCollection {
    productHeading: heading
    productDescription: description
    productCategory
  }
`);
