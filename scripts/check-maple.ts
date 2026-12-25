/** Compare real CLI exits with both the exported OTLP bytes and an independent Maple query. */
import assert from "node:assert/strict";
import { NodeHttpServer, NodeRuntime, NodeServices } from "@effect/platform-node";
import { Config, Console, Context, Effect, FileSystem, Layer, Schedule, Schema } from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { checkOptIn, checkPrivacy, exercise } from "./maple-scenarios.ts";
import { capture } from "./check-process.ts";

const service = "dotai";
const traceId = Schema.String.check(Schema.isPattern(/^[a-f0-9]{32}$/));
const spanId = Schema.String.check(Schema.isPattern(/^[a-f0-9]{16}$/));

interface Child {
  readonly name: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
}

function checkChildren(
  parent: string,
  children: ReadonlyArray<Child>,
  expected: ReadonlyArray<string>,
) {
  assert.deepEqual(children.map((child) => child.name).sort(), [...expected].sort());
  const ids = new Set([parent]);
  for (const child of children) {
    assert.equal(child.parentSpanId, parent);
    assert.ok(!ids.has(child.spanId), "Span IDs must be unique within a trace");
    ids.add(child.spanId);
  }
  return children.length === 0
    ? ""
    : " → " + children.map((child) => `${child.name} ${child.spanId}`).join(", ");
}

const rawSpan = Schema.Struct({
  traceId,
  spanId,
  parentSpanId: Schema.optionalKey(spanId),
  name: Schema.String,
  startTimeUnixNano: Schema.BigIntFromString,
  endTimeUnixNano: Schema.BigIntFromString,
  status: Schema.Struct({ code: Schema.Finite, message: Schema.optionalKey(Schema.Never) }),
  attributes: Schema.Array(Schema.Never),
  events: Schema.Array(Schema.Never),
  links: Schema.Array(Schema.Never),
});
const decodeExport = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      resourceSpans: Schema.Array(
        Schema.Struct({
          resource: Schema.Struct({
            attributes: Schema.Array(
              Schema.Struct({
                key: Schema.String,
                value: Schema.Struct({ stringValue: Schema.String }),
              }),
            ),
          }),
          scopeSpans: Schema.Array(Schema.Struct({ spans: Schema.Array(rawSpan) })),
        }),
      ),
    }),
  ),
);

const checkExport = Effect.fnUntraced(function* (directory: string, path: string) {
  const server = Context.get(yield* Layer.build(NodeHttpServer.layerTest), HttpServer.HttpServer);
  assert.ok("port" in server.address);
  const bodies: Array<string> = [];
  yield* server.serve(
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      if (request.method !== "POST" || request.url !== "/v1/traces") {
        return HttpServerResponse.empty({ status: 404 });
      }
      bodies.push(yield* request.text);
      return HttpServerResponse.text("{}", { contentType: "application/json" });
    }),
  );
  yield* checkOptIn(directory, path, server.address.port);
  assert.equal(bodies.length, 0, "Export requires a valid, explicit DOTAI_MAPLE_PORT");

  const traces = yield* exercise(directory, server.address.port, path);
  assert.equal(bodies.length, traces.length, "Each CLI process must flush one OTLP batch");
  const ids = new Set<string>();
  for (const [index, body] of bodies.entries()) {
    const expected = traces[index];
    assert.ok(expected);
    checkPrivacy(body);
    const data = yield* decodeExport(body).pipe(
      Effect.mapError(() => "Unexpected OTLP shape or disallowed span data"),
    );
    const spans = data.resourceSpans.flatMap((group) => {
      assert.ok(
        group.resource.attributes.some(
          (attr) => attr.key === "service.name" && attr.value.stringValue === service,
        ),
      );
      return group.scopeSpans.flatMap((scope) => scope.spans);
    });
    const root = spans.find((span) => span.name === expected.operation);
    assert.ok(root, "Missing " + expected.operation);
    assert.equal(root.parentSpanId, undefined);
    assert.ok(root.startTimeUnixNano < root.endTimeUnixNano, root.name + " must cover execution");
    assert.equal(root.status.code, expected.status === "Unset" ? 0 : 2);
    const children = spans.filter((span) => span !== root);
    for (const child of children) {
      assert.equal(child.traceId, root.traceId);
      assert.ok(
        root.startTimeUnixNano <= child.startTimeUnixNano &&
          child.startTimeUnixNano < child.endTimeUnixNano &&
          child.endTimeUnixNano <= root.endTimeUnixNano,
        child.name + " must run inside " + root.name,
      );
      assert.equal(child.status.code, root.status.code);
    }
    const summary = checkChildren(root.spanId, children, expected.children);
    ids.add(root.traceId);
    yield* Console.log(
      `OTLP ${root.traceId} status=${root.status.code} ${root.name} ${root.spanId}${summary}, disclosure check passed`,
    );
  }
  assert.equal(ids.size, traces.length);
  return server.address.port;
}, Effect.scoped);

const storedSpan = {
  spanId,
  spanName: Schema.String,
  serviceName: Schema.String,
  statusCode: Schema.String,
};
const search = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      spans: Schema.Array(Schema.Struct({ ...storedSpan, traceId })),
    }),
  ),
);
const detail = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({
      traceId,
      spans: Schema.Array(
        Schema.Struct({
          ...storedSpan,
          children: Schema.Array(Schema.Struct({ ...storedSpan, parentSpanId: spanId })),
        }),
      ),
    }),
  ),
);

// The raw receiver has closed. Reuse its ephemeral port with a fresh, isolated store.
const checkStored = Effect.fnUntraced(function* (directory: string, path: string, port: number) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const url = `http://127.0.0.1:${port}`;
  const env = {
    HOME: directory,
    PATH: path,
    TMPDIR: directory,
    MAPLE_LOCAL_URL: url,
    MAPLE_TELEMETRY: "off",
    MAPLE_NO_UPDATE_CHECK: "1",
  };
  const server = yield* spawner.spawn(
    ChildProcess.make(
      "maple",
      ["start", "--offline", "--in-memory", "--host", "127.0.0.1", "--port", String(port)],
      {
        cwd: directory,
        env,
        extendEnv: false,
        stdin: "ignore",
        stdout: "ignore",
        stderr: "inherit",
        killSignal: "SIGINT",
        forceKillAfter: "5 seconds",
      },
    ),
  );
  const ready = Effect.gen(function* () {
    assert.ok(yield* server.isRunning, "Maple exited before becoming ready");
    return yield* HttpClient.get(url + "/health").pipe(
      Effect.flatMap((response) => response.text),
      Effect.map((text) => text.trim() === "OK"),
      Effect.timeout("1 second"),
      Effect.orElseSucceed(() => false),
    );
  });
  yield* ready.pipe(
    Effect.repeat({ until: (ok) => ok, schedule: Schedule.spaced("150 millis") }),
    Effect.timeout("20 seconds"),
  );
  const traces = yield* exercise(directory, port, path);

  const query = Effect.fnUntraced(function* (...args: Array<string>) {
    assert.ok(yield* server.isRunning, "Maple stopped before retrieval");
    const result = yield* capture("maple", ["--local", "--format", "json", ...args], {
      cwd: directory,
      env,
    });
    checkPrivacy(result.stdout);
    checkPrivacy(result.stderr);
    assert.equal(result.code, 0, result.stderr);
    return result.stdout;
  });
  const ids = new Set<string>();
  for (const operation of new Set(traces.map((trace) => trace.operation))) {
    const cases = traces.filter((trace) => trace.operation === operation);
    assert.deepEqual(cases.map((trace) => trace.status).sort(), ["Error", "Unset"]);
    const roots = yield* query("traces", "--service", service, "--span-name", operation).pipe(
      Effect.flatMap(search),
      Effect.map(({ spans }) =>
        spans.filter((span) => span.spanName === operation && span.serviceName === service),
      ),
      Effect.repeat({
        until: (spans) => spans.length >= cases.length,
        schedule: Schedule.spaced("250 millis"),
      }),
      Effect.timeout("30 seconds"),
    );
    assert.equal(roots.length, cases.length);
    for (const { status, children } of cases) {
      const root = roots.find((span) => span.statusCode === status);
      assert.ok(root, `Missing ${operation} ${status} trace`);
      ids.add(root.traceId);
      const tree = yield* detail(yield* query("trace", root.traceId));
      assert.equal(tree.traceId, root.traceId);
      assert.equal(tree.spans.length, 1);
      const parent = tree.spans[0];
      assert.ok(parent);
      assert.equal(parent.spanName, operation);
      assert.equal(parent.serviceName, service);
      assert.equal(parent.spanId, root.spanId);
      assert.equal(parent.statusCode, status);
      for (const child of parent.children) {
        assert.equal(child.serviceName, service);
        assert.equal(child.statusCode, status);
      }
      const summary = checkChildren(
        root.spanId,
        parent.children.map((child) => ({ ...child, name: child.spanName })),
        children,
      );
      yield* Console.log(
        `Maple ${root.traceId} ${status} ${operation} ${root.spanId}${summary}, disclosure check passed`,
      );
    }
  }
  assert.equal(ids.size, traces.length);
}, Effect.scoped);

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Config.String("PATH");
  const directory = yield* fs.realPath(
    yield* fs.makeTempDirectoryScoped({ prefix: "dotai-traces-" }),
  );
  const port = yield* checkExport(directory, path);
  yield* checkStored(directory, path, port);
});

NodeRuntime.runMain(
  main.pipe(
    Effect.scoped,
    Effect.timeout("3 minutes"),
    Effect.provide(Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer)),
  ),
);
