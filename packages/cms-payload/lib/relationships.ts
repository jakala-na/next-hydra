import { z } from "zod";

const id = z.number().int().positive();

export const relationshipId = z.union([
  id,
  z.object({ id }).transform((value) => value.id),
]);
