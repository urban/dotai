import { Effect, Schema } from "effect";

export interface SchemaJsonFormat {
  readonly space?: number | string;
  readonly trailingNewline?: boolean;
}

export const makeSchemaJsonCodec = <S extends Schema.Constraint>(options: {
  readonly schema: S;
  readonly format?: SchemaJsonFormat;
}) => {
  const jsonSchema = Schema.fromJsonString(Schema.toCodecJson(options.schema), {
    space: options.format?.space,
  });

  return {
    decode: Schema.decodeEffect(jsonSchema),
    encode: (value: S["Type"]): Effect.Effect<string, Schema.SchemaError, S["EncodingServices"]> =>
      Schema.encodeEffect(jsonSchema)(value).pipe(
        Effect.map((encoded) =>
          options.format?.trailingNewline === false ? encoded : `${encoded}\n`,
        ),
      ),
  };
};
