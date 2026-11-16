type SkillSnapshot = import("./SkillSnapshot").SkillSnapshot;
type SkillOrigin = import("./SkillSnapshot").SkillOrigin;

type SkillSource = import("../../Registry").SkillSource;
type SkillVersion = import("../../Registry").SkillVersion;

export const describeSource = (origin: SkillOrigin): SkillSource =>
  origin.kind === "local"
    ? { kind: "local", path: origin.path, skillName: origin.skillName }
    : { kind: "git", url: origin.url, skillName: origin.skillName };
export const describeVersion = (snapshot: SkillSnapshot): SkillVersion =>
  snapshot.kind === "local"
    ? {
        kind: "local",
        path: snapshot.path,
        skillName: snapshot.skillName,
        digest: { sha256: snapshot.digest.sha256 },
      }
    : {
        kind: "git",
        url: snapshot.url,
        skillName: snapshot.skillName,
        digest: { sha256: snapshot.digest.sha256 },
        commit: snapshot.commit,
      };
