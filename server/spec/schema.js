/**
 * JSON Schema for the Stage A layout spec — the structured description the
 * vision model (`MODEL_SPEC`) extracts from a reference image. Stage C
 * (codegen) consumes this spec; it must be self-contained and free of prose.
 *
 * Shape overview:
 *  - `layout`: a recursive tree of sections/containers/elements with box
 *    geometry (fractional, 0-1 of canvas) and optional CSS grid metadata.
 *  - `typography`: named text styles referenced by `layout` nodes.
 *  - `palette`: named colors referenced by `layout` nodes.
 *  - `assets`: a manifest of non-text visual assets (icons/images) that
 *    Stage B resolves to concrete files.
 */

const COLOR_HEX = "^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$";

const boxSchema = {
  type: "object",
  additionalProperties: false,
  required: ["x", "y", "width", "height"],
  properties: {
    x: { type: "number", minimum: 0, maximum: 1 },
    y: { type: "number", minimum: 0, maximum: 1 },
    width: { type: "number", exclusiveMinimum: 0, maximum: 1 },
    height: { type: "number", exclusiveMinimum: 0, maximum: 1 }
  }
};

const gridSchema = {
  type: "object",
  additionalProperties: false,
  required: ["columns", "rows"],
  properties: {
    columns: { type: "integer", minimum: 1 },
    rows: { type: "integer", minimum: 1 },
    columnGap: { type: "number", minimum: 0 },
    rowGap: { type: "number", minimum: 0 }
  }
};

const typographyEntrySchema = {
  type: "object",
  additionalProperties: false,
  required: ["fontFamily", "fontSizePx", "fontWeight"],
  properties: {
    fontFamily: { type: "string", minLength: 1 },
    fontSizePx: { type: "number", exclusiveMinimum: 0 },
    fontWeight: { type: "integer", minimum: 100, maximum: 900 },
    lineHeight: { type: "number", exclusiveMinimum: 0 },
    letterSpacingPx: { type: "number" }
  }
};

const assetEntrySchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "kind"],
  properties: {
    id: { type: "string", minLength: 1 },
    kind: { type: "string", enum: ["icon", "image", "vector"] },
    description: { type: "string" },
    box: boxSchema
  }
};

/** Recursive layout node: a "frame" (container) or a "leaf" (concrete element). */
const layoutNodeSchema = {
  type: "object",
  additionalProperties: false,
  required: ["id", "type", "box"],
  properties: {
    id: { type: "string", minLength: 1 },
    type: {
      type: "string",
      enum: ["frame", "text", "image", "icon", "button", "input", "list"]
    },
    box: boxSchema,
    grid: gridSchema,
    typographyRef: { type: "string" },
    colorRef: { type: "string" },
    backgroundRef: { type: "string" },
    text: { type: "string" },
    assetRef: { type: "string" },
    children: {
      type: "array",
      items: { $ref: "#/$defs/layoutNode" }
    }
  }
};

export const specSchema = {
  $id: "img2htmlSpec",
  type: "object",
  additionalProperties: false,
  required: ["canvas", "layout", "typography", "palette", "assets"],
  $defs: {
    layoutNode: layoutNodeSchema
  },
  properties: {
    canvas: {
      type: "object",
      additionalProperties: false,
      required: ["widthPx", "heightPx"],
      properties: {
        widthPx: { type: "number", exclusiveMinimum: 0 },
        heightPx: { type: "number", exclusiveMinimum: 0 }
      }
    },
    layout: { $ref: "#/$defs/layoutNode" },
    typography: {
      type: "object",
      additionalProperties: typographyEntrySchema,
      minProperties: 1
    },
    palette: {
      type: "object",
      additionalProperties: { type: "string", pattern: COLOR_HEX },
      minProperties: 1
    },
    assets: {
      type: "array",
      items: assetEntrySchema
    }
  }
};
