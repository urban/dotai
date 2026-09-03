type AgentSkillManifest = import("../source/AgentSkillManifest").AgentSkillManifest;
type NormalizedSource = import("../source/Source").NormalizedSource;

export interface DiscoveredSkill {
  readonly skillName: string;
  readonly skillPath: string;
  readonly manifest: AgentSkillManifest;
  readonly source: NormalizedSource;
}

export interface SourceInventory {
  readonly allSkills: ReadonlyArray<DiscoveredSkill>;
  readonly visibleSkills: ReadonlyArray<DiscoveredSkill>;
}

export interface InstalledSkill {
  readonly skillName: string;
  readonly skillPath: string;
  readonly manifest: AgentSkillManifest;
}
