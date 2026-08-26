import "effect/unstable/cli/Param";

// Effect RC.108 exports this runtime helper but omits it from Param.d.ts.
// Keep the compatibility declaration with the package because dependency patches are root-only in Bun.
declare module "effect/unstable/cli/Param" {
  export const getParamMetadata: <Kind extends ParamKind, A>(
    param: Param<Kind, A>,
  ) => {
    readonly isOptional: boolean;
    readonly isVariadic: boolean;
    readonly variadicMin: import("effect/Option").Option<number>;
    readonly variadicMax: import("effect/Option").Option<number>;
  };
}
