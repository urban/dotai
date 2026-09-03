export interface ResolvedTarget {
  readonly targetKind: "local" | "global";
  readonly rootPath: string;
  readonly skillsPath: string;
  readonly lockfilePath: string;
  readonly stagingPath: string;
}
