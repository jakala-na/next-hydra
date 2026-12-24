import { initGraphQLTada } from "gql.tada";

// Only the parts of each example schema that the Twoslash fragments use.
// gql.tada infers the result from the selections in the guide.
type Text = { kind: "SCALAR"; name: "String"; ofType: null };
type Required<T> = { kind: "NON_NULL"; name: never; ofType: T };
type Reference<Name> = { kind: "OBJECT"; name: Name; ofType: null };
type ObjectType<Name, Fields> = {
  kind: "OBJECT";
  name: Name;
  fields: { [K in keyof Fields]: { name: K; type: Fields[K] } };
};
type Schema<Types> = {
  name: never;
  query: "Query";
  mutation: never;
  subscription: never;
  types: Types & { String: unknown };
};

type Contentful = Schema<{
  Sys: ObjectType<"Sys", { id: Required<Text> }>;
  Testimonial: ObjectType<
    "Testimonial",
    {
      sys: Required<Reference<"Sys">>;
      quote: Text;
      customerName: Text;
      company: Text;
    }
  >;
}>;

type Contentstack = Schema<{
  LandingPageComponents: {
    kind: "UNION";
    name: "LandingPageComponents";
    fields: Record<string, never>;
    possibleTypes:
      | "LandingPageComponentsHeroSection"
      | "LandingPageComponentsRichText"
      | "LandingPageComponentsTestimonial";
  };
  LandingPageComponentsTestimonial: ObjectType<
    "LandingPageComponentsTestimonial",
    { testimonial: Reference<"LandingPageComponentsTestimonialBlock"> }
  >;
  LandingPageComponentsTestimonialBlock: ObjectType<
    "LandingPageComponentsTestimonialBlock",
    { quote: Text; customer_name: Text; company: Text }
  >;
}>;

export const contentful = initGraphQLTada<{ introspection: Contentful }>();
export const contentstack = initGraphQLTada<{ introspection: Contentstack }>();
