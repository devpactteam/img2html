import Ajv from "ajv";
import { specSchema } from "./schema.js";

const ajv = new Ajv({ allErrors: true, strict: true });
const validateFn = ajv.compile(specSchema);

/**
 * Validates a candidate spec object against the img2html spec schema.
 * @param {unknown} spec
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateSpec(spec) {
  const valid = validateFn(spec);
  if (valid) return { valid: true, errors: [] };
  const errors = (validateFn.errors || []).map(
    (err) => `${err.instancePath || "/"} ${err.message}`
  );
  return { valid: false, errors };
}
