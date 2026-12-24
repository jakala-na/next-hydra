// The web application's Nosecone proxy owns CSP, including editor origins.
// Drupal draft authentication and renewal are handled by its API routes.
export const cmsProxy = () => undefined;

export const isCmsRoute = (_pathname: string) => false;
