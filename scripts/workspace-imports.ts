/** Check each module edge against the importing package's manifest and source boundary. */
import { isBuiltin } from "node:module";
import { Predicate, Schema } from "effect";
import { toRootedDirectoryPath, toRootedPath } from "typescript/path";

const dependencies = Schema.optionalKey(Schema.Record(Schema.String, Schema.String));
const decodeManifest = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      name: Schema.String,
      dependencies,
      devDependencies: dependencies,
      exports: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
    }),
  ),
);

// Git returns slash-separated paths. Keep the trailing slash to compare whole directories.
const packageRoot = (path: string) => /^packages\/[^/]+\//u.exec(path)?.[0] ?? "";

const workspaceUrl = new URL("../", import.meta.url);
const typeScriptTarget = (path: string, specifier: string) => {
  // TypeScript treats # and ? as path text and normalizes both slash styles.
  const directory = toRootedDirectoryPath(
    workspaceUrl.pathname + path.slice(0, path.lastIndexOf("/") + 1),
    undefined,
  );
  const target = toRootedPath(specifier, directory);
  return target.startsWith(workspaceUrl.pathname)
    ? target.slice(workspaceUrl.pathname.length)
    : undefined;
};

const esmTarget = (path: string, specifier: string) => {
  // ESM resolves encoded dot segments and strips queries and fragments before opening a file.
  const base = new URL(path.split("/").map(encodeURIComponent).join("/"), workspaceUrl);
  const target = new URL(specifier, base).pathname.replaceAll(/\/+/gu, "/");
  try {
    return target.startsWith(workspaceUrl.pathname)
      ? decodeURIComponent(target.slice(workspaceUrl.pathname.length))
      : undefined;
  } catch {
    return undefined;
  }
};

export const workspaceImportCheck = (
  files: ReadonlyArray<{ readonly path: string; readonly content: string }>,
) => {
  const workspace = files.flatMap(({ path, content }) => {
    const root = packageRoot(path);
    return path === root + "package.json" ? [{ root, ...decodeManifest(content) }] : [];
  });

  return (path: string, specifier: string) => {
    const root = packageRoot(path);
    const owner = workspace.find((pkg) => pkg.root === root);
    if (owner === undefined) {
      return `Missing workspace manifest ${root}package.json.`;
    }
    const production = path.startsWith(root + "src/");
    if (specifier.startsWith(".")) {
      for (const target of [typeScriptTarget(path, specifier), esmTarget(path, specifier)]) {
        if (
          target === undefined ||
          packageRoot(target) !== root ||
          target.split("/").includes("node_modules")
        ) {
          return "Use a public package export instead of a path outside the owning package.";
        }
        if (production && !target.startsWith(root + "src/")) {
          return "Production source can only import local files within src/.";
        }
      }
      return undefined;
    }

    const name = specifier.split("/", specifier.startsWith("@") ? 2 : 1).join("/");
    const builtin = isBuiltin(specifier);
    if (root === "packages/core/") {
      if (name === "@urban/dotai") {
        return "Core cannot depend on the CLI.";
      }
      if (production && (builtin || name.startsWith("@effect/platform-"))) {
        return "Core source must use host-independent Effect contracts.";
      }
    }
    if (builtin) {
      return undefined;
    }
    const runtimeDependency = name === owner.name || Object.hasOwn(owner.dependencies ?? {}, name);
    const devDependency = !production && Object.hasOwn(owner.devDependencies ?? {}, name);
    if (!runtimeDependency && !devDependency) {
      const field = production ? "dependencies" : "dependencies or devDependencies";
      return `Declare ${name} in ${root}package.json under ${field}.`;
    }
    const target = workspace.find((pkg) => pkg.name === name);
    if (target !== undefined) {
      const subpath = specifier === name ? "." : "." + specifier.slice(name.length);
      if (Predicate.isNullish(target.exports?.[subpath])) {
        return `Use a public export from ${name}.`;
      }
    }
    return undefined;
  };
};
