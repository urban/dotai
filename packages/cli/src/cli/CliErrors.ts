import { Runtime, Schema } from "effect";

export class CliInputError extends Schema.TaggedError<CliInputError>()("CliInputError", {
  reason: Schema.String,
}) {
  override readonly [Runtime.errorExitCode] = 2;
  override get message(): string {
    return this.reason;
  }
}

export class CliParseError extends Schema.TaggedError<CliParseError>()("CliParseError", {}) {
  override readonly [Runtime.errorExitCode] = 2;
  override readonly [Runtime.errorReported] = false;
}

export class CliReportedError extends Schema.TaggedError<CliReportedError>()("CliReportedError", {
  exitCode: Schema.Literals([1, 2]),
}) {
  override get [Runtime.errorExitCode](): number {
    return this.exitCode;
  }
  override readonly [Runtime.errorReported] = false;
}
