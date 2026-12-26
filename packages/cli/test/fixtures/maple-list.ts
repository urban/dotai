/** Deny publication at the filesystem boundary after the writer stages the new location. */
import { NodeCrypto, NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Layer, PlatformError, Stdio } from "effect";
import { MainLayer, SelectionLayer } from "../../dist/MainLayer.js";
import { runDotaiCli } from "../../dist/commands/root.js";
import { localTracing } from "../../dist/runtime/LocalTracing.js";

const app = Layer.mergeAll(MainLayer, SelectionLayer, localTracing).pipe(
  Layer.updateService(FileSystem.FileSystem, (fs) => ({
    ...fs,
    rename: (_from, to) =>
      Effect.fail(
        PlatformError.systemError({
          _tag: "PermissionDenied",
          module: "FileSystem",
          method: "rename",
          pathOrDescriptor: to,
        }),
      ),
  })),
  Layer.provideMerge(
    Layer.mergeAll(NodeServices.layer, NodeCrypto.layerDigest, NodeCrypto.layerSecureRandom),
  ),
);

NodeRuntime.runMain(
  Stdio.Stdio.use(({ args }) => Effect.flatMap(args, runDotaiCli)).pipe(
    Effect.scoped,
    Effect.provide(app),
  ),
);
