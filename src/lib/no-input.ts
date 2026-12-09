import { z } from "zod";

/** Validación de las funciones del servidor que NO reciben datos: rechaza
 *  cualquier cosa que no sea «nada» (o un objeto vacío). */
const schema = z.union([z.undefined(), z.null(), z.object({}).strict()]);

export function noInput(d: unknown): undefined {
  schema.parse(d);
  return undefined;
}
