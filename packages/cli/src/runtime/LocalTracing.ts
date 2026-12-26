import { Config, ConfigProvider, Effect, Layer, Option, Schema } from "effect";
import { FetchHttpClient } from "effect/http";
import { OtlpSerialization, OtlpTracer } from "effect/observability";

class InvalidMaplePort extends Schema.TaggedError<
  InvalidMaplePort,
  { readonly brand: unique symbol }
>()("InvalidMaplePort", {}) {
  override get message() {
    return "DOTAI_MAPLE_PORT must be a loopback port between 1 and 65535.";
  }
}

const operations = new Set([
  "ProjectContext.status",
  "ProjectContext.add",
  "ProjectContext.sync",
  "ProjectContext.remove",
  "Repos.init",
  "Repos.add",
  "Repos.update",
  "Repos.link",
  "Repos.unlink",
  "Repos.delete",
  "Registry.register",
  "Registry.update",
  "Registry.unregister",
  "Skills.list",
  "Skills.add",
  "Skills.refresh",
  "Skills.remove",
  "Skills.removeAllTargets",
]);
const providers = new Set([
  "ProjectContextState.read",
  "ProjectContextState.apply",
  "ReposDirectory.create",
  "Git.clone",
  "Git.pull",
  "RepositoryUpdates.run",
  "RepoLinkRegistry.save",
  "RegistryStore.save",
  "ActivationTarget.save",
]);

// Even a typed failure carries paths in its exception events and status message.
// Serialize only the operation, timing and IDs. Never forward ambient OTEL attributes.
const publicSpans = (spans: ReadonlyArray<OtlpTracer.OtlpSpan>) =>
  spans.flatMap((span) =>
    operations.has(span.name) || (span.parentSpanId !== undefined && providers.has(span.name))
      ? [
          {
            traceId: span.traceId,
            spanId: span.spanId,
            parentSpanId: span.parentSpanId,
            name: span.name,
            kind: span.kind,
            startTimeUnixNano: span.startTimeUnixNano,
            endTimeUnixNano: span.endTimeUnixNano,
            status: { code: span.status.code },
            attributes: [],
            events: [],
            links: [],
            droppedAttributesCount: 0,
            droppedEventsCount: 0,
            droppedLinksCount: 0,
          },
        ]
      : [],
  );

const localExporter = (port: number) =>
  OtlpTracer.layer({
    url: `http://127.0.0.1:${port}/v1/traces`,
    resource: { serviceName: "dotai" },
    shutdownTimeout: "2 seconds",
  }).pipe(
    Layer.updateService(OtlpSerialization.OtlpSerialization, (json) => ({
      ...json,
      traces: (data) =>
        json.traces({
          resourceSpans: data.resourceSpans.map((group) => ({
            resource: group.resource,
            scopeSpans: group.scopeSpans.map(({ scope, spans }) => ({
              scope,
              spans: publicSpans(spans),
            })),
          })),
        }),
    })),
    Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
    Layer.provide(OtlpSerialization.layerJson),
    Layer.provide(
      FetchHttpClient.layer.pipe(
        Layer.provide(Layer.succeed(FetchHttpClient.RequestInit, { redirect: "error" })),
      ),
    ),
  );

export const localTracing = Layer.unwrap(
  Effect.gen(function* () {
    const port = yield* Config.option(Config.Port("DOTAI_MAPLE_PORT")).pipe(
      Effect.mapError(() => InvalidMaplePort.make()),
    );
    if (Option.isNone(port)) {
      return Layer.empty;
    }
    if (port.value === 0) {
      return yield* InvalidMaplePort.make();
    }
    return localExporter(port.value);
  }),
);
