import type { QueryClient } from "@tanstack/react-query";

const links = [
  ["skills", "installed"],
  ["skills", "symlinks"],
] as const;
const catalog = [...links, ["repos", "skills"], ["skills.sh", "search"]] as const;
const library = [...catalog, ["skills", "archived"]] as const;
const imports = [
  ...links,
  ["skills", "externalImports"],
  ["skills", "content"],
  ["skills", "fileChildren"],
  ["skills", "file"],
  ["skills", "image"],
] as const;

export const INVALIDATION_MAP = {
  links,
  library,
  externalImports: imports,
  rescanSkills: [...imports, ["skills", "archived"], ["repos", "skills"]],
  installSkills: [...catalog, ["skills", "updateCheck"]],
  removeSkill: [...library, ["skills", "externalImports"], ["skills", "updateCheck"]],
  saveSkillContent: [
    ["skills", "content"],
    ["skills", "installed"],
  ],
  saveSkillFileContent: [["skills", "installed"]],
  updateHistory: [["skills", "updateHistory"]],
} as const;

export type MutationName = keyof typeof INVALIDATION_MAP;

export function invalidateFor(queryClient: QueryClient, mutation: MutationName) {
  for (const queryKey of INVALIDATION_MAP[mutation]) {
    queryClient.invalidateQueries({ queryKey });
  }
}
