type SkillSnapshot = import("./SkillSnapshot.js").SkillSnapshot;
type SkillOrigin = import("./SkillSnapshot.js").SkillOrigin;

type SkillSource = import("../../Registry.js").SkillSource;
type SkillVersion = import("../../Registry.js").SkillVersion;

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
