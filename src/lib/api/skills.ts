import { invoke } from "@tauri-apps/api/core";
import type {
  CatalogKind,
  SkillCatalog,
  AgentPathInfo,
  AgentConfig,
  ArchivedSkill,
  BatchUnlinkSkillsResult,
  Banner,
  DiscoverRepo,
  DiscoverableSkill,
  ExternalImportCandidate,
  ExternalImportInfo,
  ExternalImportSelection,
  InstallSkillsResult,
  InstalledSkill,
  RepoSkillsResult,
  SkillAudit,
  SkillFileNode,
  SymlinkStatus,
} from "@/types/skills";

export const skillsApi = {
  getSkillCatalog: (kind: CatalogKind) => invoke<SkillCatalog>("get_skill_catalog", { kind }),

  listExternalImports: () => invoke<ExternalImportInfo[]>("list_external_imports"),

  pickFolder: () => invoke<string | null>("pick_folder"),

  scanExternalImportFolder: (path: string) =>
    invoke<ExternalImportCandidate[]>("scan_external_import_folder", { path }),

  importExternalSkills: (selections: ExternalImportSelection[], agents: string[]) =>
    invoke<InstalledSkill[]>("import_external_skills", { selections, agents }),

  removeExternalImport: (importId: string) => invoke<void>("remove_external_import", { importId }),

  cleanExternalImportLinks: (importId?: string | null) =>
    invoke<number>("clean_external_import_links", { importId: importId ?? null }),

  installSkills: (repoUrl: string, skillNames: string[], agents: string[]) =>
    invoke<InstallSkillsResult>("install_skills", { repoUrl, skillNames, agents }),

  getInstalledSkills: (force?: boolean) =>
    invoke<InstalledSkill[]>("get_installed_skills", { force }),

  updateSkill: (skillId: string, force?: boolean) =>
    invoke<SingleSkillUpdateResult>("update_skill", { skillId, force: force ?? null }),

  updateAllSkills: (checkedUpdates?: CheckedSkillUpdate[]) =>
    invoke<UpdateAllResult>("update_all_skills", { checkedUpdates: checkedUpdates ?? null }),

  getSkillUpdateHistory: () => invoke<SkillUpdateHistoryRecord[]>("get_skill_update_history"),

  deleteSkillUpdateHistoryRecord: (id: string) =>
    invoke<void>("delete_skill_update_history_record", { id }),

  clearSkillUpdateHistory: () => invoke<void>("clear_skill_update_history"),

  removeSkills: (skillIds: string[]) => invoke<RemoveSkillsResult>("remove_skills", { skillIds }),

  archiveSkills: (skillIds: string[]) =>
    invoke<ArchiveSkillsResult>("archive_skills", { skillIds }),

  restoreArchivedSkills: (archiveIds: string[]) =>
    invoke<RestoreArchivedSkillsResult>("restore_archived_skills", { archiveIds }),

  getArchivedSkills: () => invoke<ArchivedSkill[]>("get_archived_skills"),

  readArchivedSkillMd: (archiveId: string) =>
    invoke<string>("read_archived_skill_md", { archiveId }),

  listSkillFiles: (skillId: string, parentPath?: string | null) =>
    invoke<SkillFileNode[]>("list_skill_files", { skillId, parentPath }),

  readSkillText: (skillId: string, relativePath: string) =>
    invoke<string>("read_skill_text", { skillId, relativePath }),

  readSkillImage: (skillId: string, relativePath: string) =>
    invoke<string>("read_skill_image", { skillId, relativePath }),

  writeSkillText: (skillId: string, relativePath: string, content: string) =>
    invoke<void>("write_skill_text", { skillId, relativePath, content }),

  getSymlinkStatus: (skillId: string) => invoke<SymlinkStatus[]>("get_symlink_status", { skillId }),

  toggleSymlink: (skillId: string, agent: string, enabled: boolean) =>
    invoke<void>("toggle_symlink", { skillId, agent, enabled }),

  batchUnlinkSkills: (skillIds: string[], agent: string) =>
    invoke<BatchUnlinkSkillsResult>("batch_unlink_skills", { skillIds, agent }),

  openSkillsDir: (agent: string) => invoke<void>("open_skills_dir", { agent }),

  openSkillDir: (directory: string) => invoke<void>("open_skill_dir", { directory }),

  openSkillPath: (skillId: string, relativePath?: string | null) =>
    invoke<void>("open_skill_path", { skillId, relativePath }),

  getAgentPaths: () => invoke<AgentPathInfo[]>("get_agent_paths"),

  getAgentConfigs: () => invoke<AgentConfig[]>("get_agent_configs"),

  getBanners: () => invoke<Banner[]>("get_banners"),

  getRecommendedRepos: () => invoke<DiscoverRepo[]>("get_recommended_repos"),

  searchRepo: (query: string) => invoke<DiscoverRepo>("search_repo", { query }),

  getRepoSkills: (owner: string, name: string, branch?: string, force?: boolean, path?: string) =>
    invoke<RepoSkillsResult>("get_repo_skills", { owner, name, branch, force, path }),

  cancelRepoSkills: (owner: string, name: string, branch?: string, path?: string) =>
    invoke<void>("cancel_repo_skills", { owner, name, branch, path }),

  previewSkillMd: (owner: string, name: string, branch: string | undefined, skillDir: string) =>
    invoke<string>("preview_skill_md", { owner, name, branch, skillDir }),

  getRepoMetadata: (owner: string, name: string, force?: boolean) =>
    invoke<DiscoverRepo>("get_repo_metadata", { owner, name, force }),

  getRepoReadme: (owner: string, name: string, branch?: string, force?: boolean) =>
    invoke<string>("get_repo_readme", { owner, name, branch, force }),

  searchSkillsSh: (query: string, limit?: number) =>
    invoke<DiscoverableSkill[]>("search_skills_sh", { query, limit }),

  getSkillAudit: (owner: string, repo: string, slug: string) =>
    invoke<SkillAudit[]>("get_skill_audit", { owner, repo, slug }),

  setSkillStarred: (skillId: string, starred: boolean) =>
    invoke<void>("set_skill_starred", { skillId, starred }),

  setSkillIsMine: (skillId: string, isMine: boolean) =>
    invoke<void>("set_skill_is_mine", { skillId, isMine }),

  createSkill: (name: string, content: string) =>
    invoke<InstalledSkill>("create_skill", { name, content }),

  mergeDuplicatesToSsot: (skillName: string) =>
    invoke<void>("merge_duplicates_to_ssot", { skillName }),

  clearDownloadCache: () => invoke<number>("clear_download_cache"),

  getCacheSize: () => invoke<number>("get_cache_size"),

  openCacheDir: () => invoke<void>("open_cache_dir"),

  checkSkillUpdates: () => invoke<CheckUpdatesResult>("check_skill_updates"),
};

export interface SingleSkillUpdateResult {
  skill: InstalledSkill;
  updated: boolean;
}

export interface UpdateAllResult {
  skills: InstalledSkill[];
  successCount: number;
  failCount: number;
  errors: string[];
  updated: string[];
  skippedDrifted: string[];
}

export interface CheckedSkillUpdate {
  skillName: string;
  currentSha: string;
  latestSha: string;
  contentDigest?: string | null;
  force?: boolean;
}

export interface SkillUpdateStatus {
  skillName: string;
  hasUpdate: boolean;
  currentSha: string | null;
  latestSha: string | null;
  contentDigest: string | null;
  repo: string;
  locallyModified: boolean;
  checkErrorCode?: string | null;
  checkError?: string | null;
}

export interface RemoveSkillsResult {
  removed: string[];
  failed: RemoveSkillFailure[];
}

export interface RemoveSkillFailure {
  skillId: string;
  error: string;
}

export interface ArchiveSkillsResult {
  archived: string[];
  failed: ArchiveSkillFailure[];
}

export interface ArchiveSkillFailure {
  skillId: string;
  error: string;
}

export interface RestoreArchivedSkillsResult {
  skippedAgents?: string[];
  restored: { archiveId: string; skill: InstalledSkill }[];
  failed: RestoreArchivedSkillFailure[];
}

export interface RestoreArchivedSkillFailure {
  archiveId: string;
  error: string;
}

export interface CheckUpdatesResult {
  skills: SkillUpdateStatus[];
  totalRepos: number;
  checkedRepos: number;
  rateLimited: boolean;
}

export type SkillUpdateHistoryStatus = "success" | "partial" | "failed" | "noop";

export interface SkillUpdateHistoryRecord {
  id: string;
  startedAt: string;
  finishedAt: string;
  mode: string;
  requestedSkills: string[];
  updatedSkills: string[];
  failedSkills: string[];
  errors: string[];
  status: SkillUpdateHistoryStatus;
}
