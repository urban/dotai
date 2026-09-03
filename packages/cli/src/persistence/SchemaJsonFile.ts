import { Effect, Schema } from "effect";

type PlatformError = import("effect/PlatformError").PlatformError;
type FileSystemService = import("effect/FileSystem").FileSystem;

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

export const replaceFile = (options: {
  readonly contents: string;
  readonly filePath: string;
  readonly fileSystem: FileSystemService;
}): Effect.Effect<void, PlatformError> => {
  const temporaryPath = `${options.filePath}.tmp`;

  return options.fileSystem.writeFileString(temporaryPath, options.contents).pipe(
    Effect.andThen(options.fileSystem.rename(temporaryPath, options.filePath)),
    Effect.catchTag("PlatformError", (error) =>
      options.fileSystem
        .remove(temporaryPath, { force: true })
        .pipe(Effect.ignore, Effect.andThen(Effect.fail(error))),
    ),
  );
};
