export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    // Paragraphs in the description are not hard-wrapped.
    "body-max-line-length": [0],
    "footer-max-line-length": [0],
    // A subject can start with a proper name, such as GraphQL or Drupal.
    "subject-case": [0],
  },
};
