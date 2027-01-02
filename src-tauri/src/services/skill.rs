mod merge;

use crate::config;
use crate::error::{self, AppError};
#[cfg(test)]
use crate::persistence::metadata::SkillMetadata;
use crate::persistence::{
    ExternalImportEntry, ExternalImports, MetadataStore, Settings, SkillCache, SkillCacheEntry,
};
use crate::services::cli::CliService;
use crate::services::lock::{SkillLock, SkillLockEntry};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::RwLock;
use tauri::Emitter;

/// Cache-keyed hash reuse: keys are normalized home paths, values are
/// (content_hash, hash_fingerprint) from the previous scan.
pub type PriorHashMap = HashMap<String, (Option<String>, Option<String>)>;

pub(crate) fn prior_hashes(cache: &SkillCache) -> PriorHashMap {
    cache
        .skills()
        .iter()
        .filter_map(|e| {
            e.home_path.as_ref().map(|hp| {
                (
                    hp.clone(),
                    (e.content_hash.clone(), e.hash_fingerprint.clone()),
                )
            })
        })
        .collect()
}

pub(crate) fn normalize_repo_skill_path(path: &str) -> String {
    let normalized = path
        .replace('\\', "/")
        .trim_end_matches("/SKILL.md")
        .trim_end_matches("SKILL.md")
        .trim_end_matches('/')
        .to_string();
    if normalized == "." {
        String::new()
    } else {
        normalized
    }
}

fn commit_cache_entries(
    cache: &mut SkillCache,
    entries: Vec<SkillCacheEntry>,
    persist: impl FnOnce(&SkillCache) -> Result<(), AppError>,
) -> Result<(), AppError> {
    let previous = cache.clone();
    for entry in entries {
        cache.upsert(entry);
    }
    if let Err(error) = persist(cache) {
        *cache = previous;
        return Err(error);
    }
    Ok(())
}

fn commit_cache_removal(
    cache: &mut SkillCache,
    skill_ids: &[String],
    persist: impl FnOnce(&SkillCache) -> Result<(), AppError>,
) -> Result<(), AppError> {
    let previous = cache.clone();
    let ids: HashSet<&String> = skill_ids.iter().collect();
    cache.remove_where(|entry| ids.contains(&entry.id));
    if let Err(error) = persist(cache) {
        *cache = previous;
        return Err(error);
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledSkill {
    pub id: String,
    pub name: String,
    pub yaml_name: Option<String>,
    pub description: Option<String>,
    pub directory: String,
    pub repo_owner: Option<String>,
    pub repo_name: Option<String>,
    pub source_url: Option<String>,
    pub apps: HashMap<String, bool>,
    pub origin: String,
    pub home_path: Option<String>,
    pub content_hash: Option<String>,
    pub home_agent: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plugin_source: Option<String>,
    pub starred: bool,
    pub is_mine: bool,
    pub installed_at: i64,
    pub updated_at: i64,
}

pub(crate) struct StagedAgentSymlinkRemoval {
    moved_links: Vec<(PathBuf, PathBuf)>,
    staging_dirs: Vec<tempfile::TempDir>,
    pub(crate) skipped_unowned_links: usize,
}

impl StagedAgentSymlinkRemoval {
    pub(crate) fn rollback(self) -> Result<(), AppError> {
        let mut errors = Vec::new();
        for (original, staged) in self.moved_links.iter().rev() {
            if std::fs::symlink_metadata(staged).is_err() {
                if std::fs::symlink_metadata(original).is_err() {
                    errors.push(format!(
                        "cannot restore {} because its staged backup is missing",
                        original.display()
                    ));
                }
                continue;
            }
            if std::fs::symlink_metadata(original).is_ok() {
                errors.push(format!(
                    "cannot restore {} because the destination now exists",
                    original.display()
                ));
                continue;
            }
            if let Err(error) = std::fs::rename(staged, original) {
                errors.push(format!(
                    "restore {} from {}: {error}",
                    original.display(),
                    staged.display()
                ));
            }
        }

        if errors.is_empty() {
            return Ok(());
        }

        let retained = self
            .staging_dirs
            .into_iter()
            .map(|dir| dir.keep().display().to_string())
            .collect::<Vec<_>>();
        Err(AppError::Cli(format!(
            "Failed to restore agent links: {}. Backups retained at: {}",
            errors.join("; "),
            retained.join(", ")
        )))
    }

    pub(crate) fn commit(self) {
        for dir in self.staging_dirs {
            let path = dir.path().to_path_buf();
            if let Err(error) = dir.close() {
                eprintln!(
                    "Failed to remove staged agent links at {}: {error}",
                    path.display()
                );
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoverableSkill {
    pub key: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frontmatter_name: Option<String>,
    pub description: Option<String>,
    pub directory: String,
    pub repo_owner: String,
    pub repo_name: String,
    pub install_status: DiscoverableSkillInstallStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub installed_skill_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub installs: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DiscoverableSkillInstallStatus {
    Available,
    Installed,
    Conflict,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoSkillsResult {
    pub skills: Vec<DiscoverableSkill>,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SymlinkStatus {
    pub skill_id: String,
    pub skill_name: String,
    pub agent: String,
    pub symlink_path: String,
    pub target_path: String,
    pub exists: bool,
    pub is_valid: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillFileNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_skill_md: bool,
    pub children: Option<Vec<SkillFileNode>>,
}

pub fn plugin_read_only_error(skill_name: &str, plugin_source: Option<&str>) -> String {
    match plugin_source {
        Some(source) => {
            format!("{skill_name} is read-only: it belongs to a coding-agent plugin ({source}).")
        }
        None => format!("{skill_name} belongs to a coding-agent plugin and is read-only."),
    }
}

#[derive(Debug)]
pub struct ManagedSkill {
    pub entry: SkillCacheEntry,
    pub root: PathBuf,
}

impl ManagedSkill {
    pub fn resolve(cache: &SkillCache, skill_id: &str, writable: bool) -> Result<Self, AppError> {
        let entry = cache
            .find_by_id(skill_id)
            .cloned()
            .ok_or_else(|| AppError::NotFound(format!("Skill not found: {skill_id}")))?;
        if writable && entry.origin == "external" {
            return Err(AppError::BadRequest(
                "External imported skills are read-only in Skill Zoo.".into(),
            ));
        }
        if writable && entry.origin == "plugin" {
            return Err(AppError::BadRequest(plugin_read_only_error(
                &entry.name,
                entry.plugin_source.as_deref(),
            )));
        }
        let home = PathBuf::from(
            entry
                .home_path
                .as_ref()
                .ok_or_else(|| AppError::BadRequest("Skill has no physical home path".into()))?,
        );
        let root = home.canonicalize().map_err(|e| error::io(&home, e))?;
        if !root.is_dir() {
            return Err(AppError::BadRequest(
                "Skill home path is not a directory".into(),
            ));
        }
        Ok(Self { entry, root })
    }

    fn relative_path(relative: &str) -> Result<&Path, AppError> {
        let path = Path::new(relative);
        if relative.contains('\0')
            || relative.contains('\\')
            || path.is_absolute()
            || path
                .components()
                .any(|part| !matches!(part, std::path::Component::Normal(_)))
        {
            return Err(AppError::BadRequest("Invalid relative skill path".into()));
        }
        Ok(path)
    }

    pub fn existing_path(&self, relative: &str) -> Result<PathBuf, AppError> {
        if relative.is_empty() {
            return Ok(self.root.clone());
        }
        let path = self.root.join(Self::relative_path(relative)?);
        let real = path.canonicalize().map_err(|e| error::io(&path, e))?;
        if real != self.root && !real.starts_with(&self.root) {
            return Err(AppError::BadRequest(
                "Path escapes the requested skill directory".into(),
            ));
        }
        Ok(real)
    }

    pub fn writable_path(&self, relative: &str) -> Result<PathBuf, AppError> {
        let relative = Self::relative_path(relative)?;
        let path = self.root.join(relative);
        let parent = path
            .parent()
            .ok_or_else(|| AppError::BadRequest("Invalid relative skill path".into()))?;
        let real_parent = parent.canonicalize().map_err(|e| error::io(parent, e))?;
        if real_parent != self.root && !real_parent.starts_with(&self.root) {
            return Err(AppError::BadRequest(
                "Path escapes the requested skill directory".into(),
            ));
        }
        if path.exists() {
            let real = path.canonicalize().map_err(|e| error::io(&path, e))?;
            if real != self.root && !real.starts_with(&self.root) {
                return Err(AppError::BadRequest(
                    "Path escapes the requested skill directory".into(),
                ));
            }
        }
        Ok(path)
    }
}

impl From<SkillCacheEntry> for InstalledSkill {
    fn from(e: SkillCacheEntry) -> Self {
        InstalledSkill {
            id: e.id,
            name: e.name,
            yaml_name: e.yaml_name,
            description: e.description,
            directory: e.directory,
            repo_owner: e.repo_owner,
            repo_name: e.repo_name,
            source_url: e.source_url,
            apps: e.apps,
            origin: e.origin,
            home_path: e.home_path,
            content_hash: e.content_hash,
            home_agent: e.home_agent,
            plugin_source: e.plugin_source,
            starred: false,
            is_mine: false,
            installed_at: e.installed_at,
            updated_at: e.updated_at,
        }
    }
}

#[inline]
pub fn is_symlink_or_junction(path: &std::path::Path) -> bool {
    if path.is_symlink() {
        return true;
    }
    #[cfg(windows)]
    {
        junction::exists(path).unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        false
    }
}

fn canonical_paths_eq(a: &std::path::Path, b: &std::path::Path) -> bool {
    a.canonicalize()
        .ok()
        .zip(b.canonicalize().ok())
        .is_some_and(|(a, b)| a == b)
}

pub fn home_is_disposable(home: &std::path::Path) -> bool {
    home.exists() && !is_symlink_or_junction(home) && home.join("SKILL.md").is_file()
}

fn dispose_home(home: &std::path::Path) -> Result<(), AppError> {
    #[cfg(feature = "test-helpers")]
    std::fs::remove_dir_all(home).map_err(|e| error::io(home, e))?;
    #[cfg(not(feature = "test-helpers"))]
    trash::delete(home).map_err(|e| {
        AppError::Io(std::io::Error::other(format!(
            "move {} to system trash: {e}",
            home.display()
        )))
    })?;
    Ok(())
}

pub fn dispose_skill_homes(homes: &[(String, PathBuf)]) -> Vec<(String, String)> {
    #[cfg(not(feature = "test-helpers"))]
    {
        if homes.is_empty() || trash::delete_all(homes.iter().map(|(_, home)| home)).is_ok() {
            return Vec::new();
        }
    }

    let mut failed = Vec::new();
    for (id, home) in homes {
        #[cfg(not(feature = "test-helpers"))]
        if !home_is_disposable(home) {
            continue;
        }
        if let Err(error) = dispose_home(home) {
            failed.push((id.clone(), error.to_string()));
        }
    }
    failed
}

fn resolve_link_target(
    link_path: &std::path::Path,
    target: std::path::PathBuf,
) -> std::path::PathBuf {
    if target.is_relative() {
        link_path
            .parent()
            .unwrap_or(std::path::Path::new("."))
            .join(&target)
    } else {
        target
    }
}

fn can_clean_missing_ssot_link(link: &Path) -> bool {
    let Ok(raw) = std::fs::read_link(link) else {
        return false;
    };
    let target = resolve_link_target(link, raw);
    if !target.starts_with(config::get_agents_skills_dir()) {
        return false;
    }
    let (Some(parent), Some(name)) = (target.parent(), target.file_name().and_then(|n| n.to_str()))
    else {
        return false;
    };
    let prefix = format!(".{name}.backup.");
    let Ok(mut entries) = std::fs::read_dir(parent) else {
        return false;
    };
    entries.all(|entry| entry.is_ok_and(|e| !e.file_name().to_string_lossy().starts_with(&prefix)))
        && matches!(link.try_exists(), Ok(false))
}

pub(crate) fn is_app_owned_link(
    link_path: &std::path::Path,
    ssot_root: &std::path::Path,
    known_home_paths: &[PathBuf],
) -> bool {
    let Ok(target) = std::fs::read_link(link_path) else {
        return false;
    };
    let resolved = resolve_link_target(link_path, target);
    resolved.starts_with(ssot_root) || known_home_paths.contains(&resolved)
}

pub(crate) fn directory_identity(path: &Path) -> Option<String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let metadata = std::fs::metadata(path).ok()?;
        metadata
            .is_dir()
            .then(|| format!("unix:{}:{}", metadata.dev(), metadata.ino()))
    }
    #[cfg(windows)]
    {
        path.is_dir()
            .then(|| {
                path.canonicalize()
                    .ok()
                    .map(|p| p.to_string_lossy().to_lowercase())
            })
            .flatten()
    }
}

pub(crate) fn same_directory(left: &Path, right: &Path) -> bool {
    directory_identity(left)
        .zip(directory_identity(right))
        .is_some_and(|(a, b)| a == b)
}

pub(crate) fn symlink_target_matches(
    link_path: &std::path::Path,
    expected_target: &std::path::Path,
) -> bool {
    match std::fs::read_link(link_path) {
        Ok(target) => canonical_paths_eq(&resolve_link_target(link_path, target), expected_target),
        Err(_) => canonical_paths_eq(link_path, expected_target),
    }
}

pub(crate) fn raw_symlink_target_matches(
    link_path: &std::path::Path,
    expected_target: &std::path::Path,
) -> bool {
    let Ok(target) = std::fs::read_link(link_path) else {
        return false;
    };
    resolve_link_target(link_path, target) == expected_target
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LinkTargetState {
    Matches,
    Different,
    Unknown,
}

fn symlink_target_state(
    link_path: &std::path::Path,
    expected_target: &std::path::Path,
) -> LinkTargetState {
    match std::fs::read_link(link_path) {
        Ok(target) => {
            let resolved = resolve_link_target(link_path, target);
            if canonical_paths_eq(&resolved, expected_target) {
                LinkTargetState::Matches
            } else if resolved.exists() || expected_target.exists() {
                LinkTargetState::Different
            } else {
                LinkTargetState::Unknown
            }
        }
        Err(_) => {
            if canonical_paths_eq(link_path, expected_target) {
                LinkTargetState::Matches
            } else {
                LinkTargetState::Unknown
            }
        }
    }
}

fn external_source_under_ssot(source_path: &Path) -> bool {
    let Ok(source_path) = source_path.canonicalize() else {
        return false;
    };
    config::get_agents_skills_dir()
        .canonicalize()
        .ok()
        .is_some_and(|root| source_path == root || source_path.starts_with(root))
}

#[derive(Clone)]
struct DiscoveredPlugin {
    agent_id: String,
    name: String,
    mtime: std::time::SystemTime,
    path: PathBuf,
}

fn keep_newest_duplicates(discovered: Vec<DiscoveredPlugin>) -> Vec<DiscoveredPlugin> {
    let mut newest: HashMap<(&str, &str), &DiscoveredPlugin> = HashMap::new();
    for plugin in &discovered {
        newest
            .entry((plugin.agent_id.as_str(), plugin.name.as_str()))
            .and_modify(|current| {
                if plugin.mtime > current.mtime
                    || (plugin.mtime == current.mtime && plugin.path < current.path)
                {
                    *current = plugin;
                }
            })
            .or_insert(plugin);
    }
    let mut kept: Vec<DiscoveredPlugin> = newest.into_values().cloned().collect();
    kept.sort_by(|a, b| a.path.cmp(&b.path));
    kept
}

pub struct SkillService;

impl SkillService {
    pub(crate) fn agent_link_name(skill_dir: &str) -> &str {
        std::path::Path::new(skill_dir)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(skill_dir)
    }

    fn duplicates_have_verified_matching_content(entries: &[SkillCacheEntry]) -> bool {
        let Some(first_hash) = entries
            .first()
            .and_then(|entry| entry.content_hash.as_deref())
        else {
            return false;
        };
        entries
            .iter()
            .all(|entry| entry.content_hash.as_deref() == Some(first_hash))
    }

    #[cfg(feature = "test-helpers")]
    pub fn duplicates_have_verified_matching_content_for_test(entries: &[SkillCacheEntry]) -> bool {
        Self::duplicates_have_verified_matching_content(entries)
    }

    pub fn detect_agents(skill_dir: &str, home_path: &Option<String>) -> HashMap<String, bool> {
        let mut enabled = HashMap::new();
        let home = home_path.as_ref().map(std::path::Path::new);
        for agent in config::agents().iter() {
            if let Some(agent_dir) = config::agent_skills_dir(agent) {
                if let Some(h) = home {
                    if h.starts_with(&agent_dir) {
                        enabled.insert(agent.id.to_string(), true);
                        continue;
                    }
                }
                let symlink_path = agent_dir.join(Self::agent_link_name(skill_dir));
                if is_symlink_or_junction(&symlink_path) {
                    let matched = home.is_some_and(|h| symlink_target_matches(&symlink_path, h));
                    enabled.insert(agent.id.to_string(), matched);
                } else {
                    enabled.insert(agent.id.to_string(), false);
                }
            }
        }
        enabled
    }

    fn detect_origin(skill_dir: &str) -> &'static str {
        let agents_dir = config::get_agents_skills_dir();
        let ssot_path = agents_dir.join(skill_dir);
        if ssot_path.is_dir() && !is_symlink_or_junction(&ssot_path) {
            "ssot"
        } else {
            "agent"
        }
    }

    fn detect_home_path(skill_dir: &str, origin: &str) -> Option<String> {
        let agents_dir = config::get_agents_skills_dir();
        if origin == "ssot" {
            let ssot_path = agents_dir.join(skill_dir);
            if ssot_path.is_dir() && !is_symlink_or_junction(&ssot_path) {
                return Some(crate::persistence::normalize_path_separators(
                    ssot_path.to_str()?,
                ));
            }
        }
        for agent in config::agents().iter() {
            if let Some(agent_dir) = config::agent_skills_dir(agent) {
                let path = agent_dir.join(skill_dir);
                if path.exists() && !is_symlink_or_junction(&path) {
                    return Some(crate::persistence::normalize_path_separators(
                        path.to_str()?,
                    ));
                }
            }
        }
        let ssot_path = agents_dir.join(skill_dir);
        if ssot_path.exists() {
            return Some(crate::persistence::normalize_path_separators(
                ssot_path.to_str()?,
            ));
        }
        None
    }

    fn detect_home_agent(home_path: &Option<String>, origin: &str) -> Option<String> {
        if origin == "ssot" {
            return None;
        }
        let hp = std::path::Path::new(home_path.as_deref()?);
        for agent in config::agents().iter() {
            if let Some(agent_dir) = config::agent_skills_dir(agent) {
                if hp.starts_with(&agent_dir) {
                    return Some(agent.id.to_string());
                }
            }
        }
        None
    }

    fn make_skill_id(origin: &str, dir: &str, agent_id: Option<&str>) -> String {
        if origin == "ssot" {
            format!("ssot:{dir}")
        } else {
            format!(
                "agent:{aid}:{dir}",
                aid = agent_id.expect("non-ssot skill must have an agent_id")
            )
        }
    }

    #[cfg(test)]
    fn compute_content_hash(home_path: &str) -> Option<String> {
        let root = std::path::Path::new(home_path);
        let mut files: Vec<std::path::PathBuf> = Vec::new();
        if !Self::collect_skill_files(root, &mut files) {
            return None;
        }
        Self::content_hash_from_files(root, &files)
    }

    fn collect_skill_files(root: &std::path::Path, files: &mut Vec<std::path::PathBuf>) -> bool {
        if !root.is_dir() {
            return false;
        }
        if !Self::collect_files_recursive(root, root, 0, files) {
            return false;
        }
        if files.is_empty() {
            return false;
        }
        files.sort();
        true
    }

    /// Stat-only fingerprint (path, len, mtime) of every skill file. Two
    /// walks with the same fingerprint cannot have different content in any
    /// realistic scenario, so a match lets scans skip re-reading file bytes.
    fn hash_fingerprint_from_files(
        root: &std::path::Path,
        files: &[std::path::PathBuf],
    ) -> Option<String> {
        use sha2::{Digest, Sha256};
        let mut hasher = Sha256::new();
        for rel_path in files {
            hasher.update(rel_path.to_str()?);
            hasher.update(b"\0");
            let full_path = root.join(rel_path);
            match std::fs::metadata(&full_path) {
                Ok(meta) => {
                    hasher.update(meta.len().to_le_bytes());
                    let (secs, nanos) = match meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    {
                        Some(d) => (d.as_secs(), d.subsec_nanos()),
                        None => (0, 0),
                    };
                    hasher.update(secs.to_le_bytes());
                    hasher.update(nanos.to_le_bytes());
                }
                Err(_) => hasher.update(b"missing"),
            }
            hasher.update(b"\0");
        }
        let result = hasher.finalize();
        Some(result.iter().map(|b| format!("{:02x}", b)).collect())
    }

    fn content_hash_from_files(
        root: &std::path::Path,
        files: &[std::path::PathBuf],
    ) -> Option<String> {
        use sha2::{Digest, Sha256};
        let mut hasher = Sha256::new();
        for rel_path in files {
            hasher.update(rel_path.to_str()?);
            hasher.update(b"\0");
            let full_path = root.join(rel_path);
            match std::fs::File::open(&full_path) {
                Ok(mut file) => {
                    use std::io::Read;
                    let mut buf = [0u8; 8192];
                    let mut failed = false;
                    loop {
                        match file.read(&mut buf) {
                            Ok(0) => break,
                            Ok(read) => hasher.update(&buf[..read]),
                            Err(_) => {
                                failed = true;
                                break;
                            }
                        }
                    }
                    if failed {
                        continue;
                    }
                }
                Err(_) => continue,
            }
            hasher.update(b"\0");
        }
        let result = hasher.finalize();
        Some(result.iter().map(|b| format!("{:02x}", b)).collect())
    }

    fn resolve_content_hash(
        prior: &PriorHashMap,
        home_path: &str,
    ) -> (Option<String>, Option<String>) {
        let root = std::path::Path::new(home_path);
        let mut files: Vec<std::path::PathBuf> = Vec::new();
        if !Self::collect_skill_files(root, &mut files) {
            return (None, None);
        }
        let fingerprint = Self::hash_fingerprint_from_files(root, &files);
        if let (Some(fp), Some((hash, Some(prior_fp)))) =
            (fingerprint.as_ref(), prior.get(home_path))
        {
            if prior_fp == fp {
                return (hash.clone(), fingerprint);
            }
        }
        (Self::content_hash_from_files(root, &files), fingerprint)
    }

    fn collect_files_recursive(
        dir: &std::path::Path,
        root: &std::path::Path,
        depth: usize,
        files: &mut Vec<std::path::PathBuf>,
    ) -> bool {
        if depth > Self::MAX_SCAN_DEPTH {
            return false;
        }
        let Ok(entries) = std::fs::read_dir(dir) else {
            return true;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if is_symlink_or_junction(&path) {
                if path.is_file() {
                    if let Ok(rel) = path.strip_prefix(root) {
                        files.push(rel.to_path_buf());
                    }
                }
            } else if path.is_dir() {
                if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                    if crate::config::SKIP_DIRS.contains(&name) {
                        continue;
                    }
                }
                if !Self::collect_files_recursive(&path, root, depth + 1, files) {
                    return false;
                }
            } else if path.is_file() {
                if let Ok(rel) = path.strip_prefix(root) {
                    files.push(rel.to_path_buf());
                }
            }
        }
        true
    }

    pub fn get_cached_skills(
        cache: &SkillCache,
        metadata: &MetadataStore,
    ) -> Result<Vec<InstalledSkill>, AppError> {
        let mut skills = Vec::with_capacity(cache.skills().len());
        for entry in cache.skills() {
            let mut skill: InstalledSkill = entry.clone().into();
            let meta = metadata.get(&entry.id);
            skill.starred = meta.starred;
            skill.is_mine = meta.is_mine;
            skills.push(skill);
        }
        Ok(skills)
    }

    pub fn read_all_skills(
        skill_cache: &RwLock<SkillCache>,
        metadata: &RwLock<MetadataStore>,
    ) -> Result<Vec<InstalledSkill>, AppError> {
        Ok({
            let cache = skill_cache
                .read()
                .map_err(|e: std::sync::PoisonError<_>| AppError::Cli(e.to_string()))?;
            let meta = metadata
                .read()
                .map_err(|e: std::sync::PoisonError<_>| AppError::Cli(e.to_string()))?;
            Self::get_cached_skills(&cache, &meta)?
        })
    }

    fn reload_metadata(metadata: &RwLock<MetadataStore>) -> Result<(), AppError> {
        let mut m = metadata
            .write()
            .map_err(|e| AppError::Parse(format!("Metadata lock: {e}")))?;
        *m = MetadataStore::load()?;
        Ok(())
    }

    pub async fn rebuild_cache(
        cache: &RwLock<SkillCache>,
        metadata: &RwLock<MetadataStore>,
        refresh_lock: &tokio::sync::Mutex<()>,
    ) -> Result<Vec<InstalledSkill>, AppError> {
        let _refresh_guard = refresh_lock.lock().await;

        let snapshot = config::agents();
        let test_home = config::current_test_home();
        let prior: PriorHashMap = {
            let cache = cache
                .read()
                .map_err(|e: std::sync::PoisonError<_>| AppError::Cli(e.to_string()))?;
            prior_hashes(&cache)
        };
        let entries = tokio::task::spawn_blocking(move || {
            config::with_restored_context(test_home, snapshot, || {
                let mut entries: Vec<SkillCacheEntry> = Vec::new();
                Self::scan_filesystem_into(&mut entries, &prior)?;
                Self::scan_plugin_skills_into(&mut entries);
                Ok::<_, AppError>(entries)
            })
        })
        .await
        .map_err(|e| AppError::Parse(format!("Cache rebuild panicked: {e}")))??;

        let mut new_cache = cache
            .write()
            .map_err(|e| AppError::Parse(format!("Cache lock: {e}")))?;

        Self::reload_metadata(metadata)?;
        new_cache.replace_and_save(entries)?;
        let m = metadata
            .read()
            .map_err(|e| AppError::Parse(format!("Metadata lock: {e}")))?;
        Self::get_cached_skills(&new_cache, &m)
    }

    pub async fn refresh_installed_skills(
        cache: &RwLock<SkillCache>,
        metadata: &RwLock<MetadataStore>,
        refresh_lock: &tokio::sync::Mutex<()>,
        skill_dirs: Vec<String>,
    ) -> Result<Vec<InstalledSkill>, AppError> {
        let _refresh_guard = refresh_lock.lock().await;
        let snapshot = config::agents();
        let test_home = config::current_test_home();
        let prior: PriorHashMap = {
            let cache = cache
                .read()
                .map_err(|e: std::sync::PoisonError<_>| AppError::Cli(e.to_string()))?;
            prior_hashes(&cache)
        };
        let (entries, failed) = tokio::task::spawn_blocking(move || {
            config::with_restored_context(test_home, snapshot, || {
                Self::scan_skills_batch_with_prior(&skill_dirs, &prior)
            })
        })
        .await
        .map_err(|e| AppError::Parse(format!("Installed skill scan panicked: {e}")))?;

        if !failed.is_empty() {
            return Err(AppError::Parse(format!(
                "Failed to scan installed skills: {}",
                failed.join(", ")
            )));
        }

        Self::upsert_cache_entries(cache, entries)?;

        Self::reload_metadata(metadata)?;
        Self::read_all_skills(cache, metadata)
    }

    fn scan_filesystem_into(
        entries: &mut Vec<SkillCacheEntry>,
        prior: &PriorHashMap,
    ) -> Result<(), AppError> {
        let mut scan_dirs: Vec<(PathBuf, Option<String>)> = Vec::new();
        let agents_dir = config::get_agents_skills_dir();
        if agents_dir
            .try_exists()
            .map_err(|e| error::io(&agents_dir, e))?
        {
            scan_dirs.push((agents_dir, None));
        }
        for agent in config::agents().iter() {
            if let Some(agent_dir) = config::agent_skills_dir(agent) {
                if agent_dir.exists() {
                    scan_dirs.push((agent_dir, Some(agent.id.clone())));
                }
            }
        }
        let lock = SkillLock::read()?;
        let imports = ExternalImports::load()?;
        let imports_by_source = Self::imports_by_source(&imports);

        let mut seen_ids: HashSet<String> = HashSet::new();
        for (scan_dir, agent_id) in &scan_dirs {
            Self::scan_dir_recursive_into(
                scan_dir,
                entries,
                &mut seen_ids,
                scan_dir,
                (&imports_by_source, &lock, prior),
                agent_id.as_deref(),
            )?;
        }
        for import in imports.imports.values() {
            if external_source_under_ssot(Path::new(&import.source_path)) {
                continue;
            }
            let Ok(entry) = Self::scan_external_import_with_lock(import, prior) else {
                continue;
            };
            if seen_ids.insert(entry.id.clone()) {
                entries.push(entry);
            }
        }
        Ok(())
    }

    fn imports_by_source(imports: &ExternalImports) -> HashMap<String, &ExternalImportEntry> {
        imports
            .imports
            .values()
            .filter_map(|entry| {
                directory_identity(Path::new(&entry.source_path)).map(|key| (key, entry))
            })
            .collect()
    }

    fn scan_plugin_skills_into(entries: &mut Vec<SkillCacheEntry>) {
        let enabled = Settings::load()
            .map(|settings| settings.plugins_discovery_enabled())
            .unwrap_or(false);
        if !enabled {
            return;
        }
        let agents = config::agents();
        let mut homes: Vec<(&str, PathBuf, PathBuf)> = agents
            .iter()
            .filter_map(|agent| {
                let skills_dir = config::agent_skills_dir(agent)?;
                let home = skills_dir.parent()?.to_path_buf();
                home.is_dir()
                    .then_some((agent.id.as_str(), home, skills_dir))
            })
            .collect();
        homes.sort_by_key(|home| std::cmp::Reverse(home.1.components().count()));

        let ssot_dir = config::get_agents_skills_dir();
        let mut pruned: Vec<PathBuf> = vec![ssot_dir];
        pruned.extend(homes.iter().map(|(_, _, skills_dir)| skills_dir.clone()));

        let mut claimed: HashSet<PathBuf> = HashSet::new();
        let mut discovered: Vec<DiscoveredPlugin> = Vec::new();
        for (agent_id, home, _) in &homes {
            let mut owned: Vec<DiscoveredPlugin> = Vec::new();
            Self::collect_plugin_skill_dirs(agent_id, home, &pruned, 0, &mut claimed, &mut owned);
            discovered.extend(owned);
        }

        let mut seen_ids: HashSet<String> = entries.iter().map(|e| e.id.clone()).collect();
        let kept = keep_newest_duplicates(discovered);
        for plugin in kept {
            let Some((_, home, _)) = homes.iter().find(|(id, _, _)| *id == plugin.agent_id) else {
                continue;
            };
            let Ok(relative) = plugin.path.strip_prefix(home) else {
                continue;
            };
            let directory = relative.to_string_lossy().replace('\\', "/").to_string();
            let id = format!("plugin:{}:{directory}", plugin.agent_id);
            if !seen_ids.insert(id.clone()) {
                continue;
            }
            if let Some(entry) =
                Self::build_plugin_skill_entry(&id, &directory, &plugin.agent_id, &plugin.path)
            {
                entries.push(entry);
            }
        }
    }

    fn collect_plugin_skill_dirs(
        agent_id_of: &str,
        dir: &Path,
        pruned: &[PathBuf],
        depth: usize,
        claimed: &mut HashSet<PathBuf>,
        out: &mut Vec<DiscoveredPlugin>,
    ) {
        const MAX_PLUGIN_DEPTH: usize = 6;
        if depth > MAX_PLUGIN_DEPTH {
            return;
        }
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let path = entry.path();
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            if !file_type.is_dir() || (cfg!(windows) && is_symlink_or_junction(&path)) {
                continue;
            }
            if pruned
                .iter()
                .any(|root| path == *root || path.starts_with(root))
            {
                continue;
            }
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if crate::config::SKIP_DIRS.contains(&name) || SkillService::is_app_temp_dir(name) {
                continue;
            }
            if path.join("SKILL.md").is_file() {
                if claimed.insert(path.canonicalize().unwrap_or_else(|_| path.clone())) {
                    let mtime = std::fs::metadata(&path)
                        .and_then(|m| m.modified())
                        .unwrap_or(std::time::UNIX_EPOCH);
                    out.push(DiscoveredPlugin {
                        agent_id: agent_id_of.to_string(),
                        name: name.to_string(),
                        mtime,
                        path: path.clone(),
                    });
                }
                continue;
            }
            Self::collect_plugin_skill_dirs(agent_id_of, &path, pruned, depth + 1, claimed, out);
        }
    }

    fn build_plugin_skill_entry(
        id: &str,
        directory: &str,
        agent_id: &str,
        path: &Path,
    ) -> Option<SkillCacheEntry> {
        let (parsed_name, description) = Self::parse_skill_md(&path.join("SKILL.md")).ok()?;
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(directory)
            .to_string();
        let yaml_name = if parsed_name == name {
            None
        } else {
            Some(parsed_name)
        };
        let home_path = crate::persistence::normalize_path_separators(path.to_str()?);
        let now = chrono::Utc::now().timestamp();
        let (installed_at, updated_at) = Self::resolve_timestamps(None, &home_path, now);
        let mut apps = HashMap::new();
        apps.insert(agent_id.to_string(), true);
        let content_hash = None;
        Some(SkillCacheEntry {
            id: id.to_string(),
            name,
            yaml_name,
            description,
            directory: directory.to_string(),
            repo_owner: None,
            repo_name: None,
            source_url: None,
            origin: "plugin".to_string(),
            home_path: Some(home_path),
            content_hash,
            hash_fingerprint: None,
            home_agent: Some(agent_id.to_string()),
            apps,
            plugin_source: Some(directory.to_string()),
            installed_at,
            updated_at,
        })
    }

    fn resolve_timestamps(
        lock_entry: Option<&SkillLockEntry>,
        skill_home_path: &str,
        now: i64,
    ) -> (i64, i64) {
        let parse_rfc3339 = |s: &str| -> Option<i64> {
            chrono::DateTime::parse_from_rfc3339(s)
                .ok()
                .map(|dt| dt.timestamp())
        };

        if let Some(entry) = lock_entry {
            let installed_at = entry
                .installed_at
                .as_deref()
                .and_then(parse_rfc3339)
                .unwrap_or(now);
            let updated_at = entry
                .updated_at
                .as_deref()
                .and_then(parse_rfc3339)
                .unwrap_or(now);
            return (installed_at, updated_at);
        }

        let fs_installed = std::fs::metadata(skill_home_path)
            .ok()
            .and_then(|m| m.created().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64);

        let fs_updated = std::fs::metadata(skill_home_path)
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64);

        let installed_at = fs_installed.unwrap_or(now);
        let updated_at = fs_updated.unwrap_or(now);

        (installed_at, updated_at)
    }

    pub(crate) fn is_app_temp_dir(name: &str) -> bool {
        name.starts_with('.')
            && [".install.", ".backup.", ".update."]
                .iter()
                .any(|marker| name.contains(marker))
    }

    fn scan_dir_recursive_into(
        dir: &PathBuf,
        entries: &mut Vec<SkillCacheEntry>,
        seen_ids: &mut HashSet<String>,
        scan_root: &PathBuf,
        scan_sources: (
            &HashMap<String, &ExternalImportEntry>,
            &SkillLock,
            &PriorHashMap,
        ),
        agent_id: Option<&str>,
    ) -> Result<(), AppError> {
        let (imports_by_source, lock, prior) = scan_sources;
        let dir_entries = match std::fs::read_dir(dir) {
            Ok(entries) => entries,
            Err(_) if agent_id.is_some() => return Ok(()),
            Err(e) => return Err(error::io(dir, e)),
        };
        for entry in dir_entries {
            let path = match entry {
                Ok(entry) => entry.path(),
                Err(_) if agent_id.is_some() => continue,
                Err(e) => return Err(error::io(dir, e)),
            };
            if is_symlink_or_junction(&path) {
                match path.try_exists() {
                    Ok(true) => {}
                    Ok(false) => {
                        if can_clean_missing_ssot_link(&path) {
                            let _ = Self::remove_link(&path);
                        }
                        continue;
                    }
                    Err(_) => continue,
                }
                if let Some(target) = directory_identity(&path) {
                    if let Some(import) = imports_by_source.get(&target) {
                        if let Ok(ext_entry) = Self::scan_external_import_with_lock(import, prior) {
                            if seen_ids.insert(ext_entry.id.clone()) {
                                entries.push(ext_entry);
                            }
                        }
                    }
                }
                continue;
            }
            if !path.is_dir() {
                continue;
            }
            let dir_name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("unknown");
            if crate::config::SKIP_DIRS.contains(&dir_name) || Self::is_app_temp_dir(dir_name) {
                continue;
            }
            if !imports_by_source.is_empty() {
                if let Some(import) =
                    directory_identity(&path).and_then(|key| imports_by_source.get(&key))
                {
                    if let Ok(entry) = Self::scan_external_import_with_lock(import, prior) {
                        if seen_ids.insert(entry.id.clone()) {
                            entries.push(entry);
                        }
                    }
                    continue;
                }
            }
            if path.join("SKILL.md").exists() {
                let Ok(entry) =
                    Self::scan_skill_root_with_lock(&path, scan_root, agent_id, lock, prior)
                else {
                    continue;
                };
                if !seen_ids.insert(entry.id.clone()) {
                    continue;
                }
                entries.push(entry);
            } else {
                Self::scan_dir_recursive_into(
                    &path,
                    entries,
                    seen_ids,
                    scan_root,
                    scan_sources,
                    agent_id,
                )?;
            }
        }
        Ok(())
    }

    /// Only the YAML frontmatter at the very top of SKILL.md is used for
    /// name/description. Scans read a bounded head slice instead of whole
    /// files, falling back to a full read only when the frontmatter opener
    /// exists but is not closed within the slice.
    const FRONTMATTER_HEAD_BYTES: u64 = 64 * 1024;

    pub fn parse_skill_md(path: &std::path::Path) -> Result<(String, Option<String>), AppError> {
        let fallback_name = path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();
        let file = std::fs::File::open(path).map_err(|e| error::io(path, e))?;
        let mut head = Vec::new();
        {
            use std::io::Read;
            let mut limited = file.take(Self::FRONTMATTER_HEAD_BYTES);
            limited
                .read_to_end(&mut head)
                .map_err(|e| error::io(path, e))?;
        }
        let head = String::from_utf8_lossy(&head).into_owned();
        let trimmed = head.strip_prefix('\u{feff}').unwrap_or(&head).trim_start();
        if trimmed.starts_with("---") && Self::extract_frontmatter(&head).is_none() {
            let content = std::fs::read_to_string(path).map_err(|e| error::io(path, e))?;
            return Ok(Self::parse_skill_md_content(&content, &fallback_name));
        }
        Ok(Self::parse_skill_md_content(&head, &fallback_name))
    }

    pub(crate) fn parse_skill_md_content(
        content: &str,
        fallback_name: &str,
    ) -> (String, Option<String>) {
        let mut name = fallback_name.to_string();
        let mut description: Option<String> = None;
        if let Some(frontmatter) = Self::extract_frontmatter(content) {
            if let Ok(meta) = serde_yaml::from_str::<serde_yaml::Value>(&frontmatter) {
                if let Some(n) = meta.get("name") {
                    let n_str = Self::yaml_value_to_string(n);
                    name = n_str;
                }
                if let Some(d) = meta.get("description") {
                    description = Some(Self::yaml_value_to_string(d));
                }
            }
        }
        (name, description)
    }

    pub fn extract_frontmatter(content: &str) -> Option<String> {
        let content = content.strip_prefix('\u{feff}').unwrap_or(content).trim();
        let body = content.strip_prefix("---")?;
        for (offset, _) in body.match_indices("\n---") {
            let line = body[offset + 1..].lines().next()?;
            if line.trim_end() == "---" {
                return Some(body[..offset].trim().to_string());
            }
        }
        None
    }

    pub(crate) const MAX_SCAN_DEPTH: usize = 20;

    fn yaml_value_to_string(v: &serde_yaml::Value) -> String {
        if let Some(s) = v.as_str() {
            return s.to_string();
        }
        if let Some(i) = v.as_i64() {
            return i.to_string();
        }
        if let Some(f) = v.as_f64() {
            return f.to_string();
        }
        if let Some(b) = v.as_bool() {
            return b.to_string();
        }
        String::new()
    }

    fn is_safe_skill_directory_name(name: &str) -> bool {
        let windows_stem = name.split('.').next().unwrap_or(name).to_ascii_uppercase();
        let windows_reserved = matches!(windows_stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || (windows_stem.len() == 4
                && (windows_stem.starts_with("COM") || windows_stem.starts_with("LPT"))
                && windows_stem
                    .chars()
                    .last()
                    .is_some_and(|c| matches!(c, '1'..='9')));
        !name.is_empty()
            && name.len() <= 255
            && !name.ends_with('.')
            && !windows_reserved
            && name
                .chars()
                .next()
                .is_some_and(|c| c.is_ascii_alphanumeric())
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    }

    fn slugify_skill_name(name: &str) -> String {
        let mut slug = String::new();
        let mut pending_separator = false;

        for character in name.chars() {
            if character.is_ascii_alphanumeric() || matches!(character, '.' | '_' | '-') {
                if pending_separator && !slug.is_empty() {
                    slug.push('-');
                }
                slug.push(character.to_ascii_lowercase());
                pending_separator = false;
            } else {
                pending_separator = true;
            }
        }

        let truncated: String = slug.trim_matches(['.', '-']).chars().take(255).collect();
        truncated.trim_matches(['.', '-']).to_string()
    }

    pub(crate) fn safe_skill_name_or_fallback(name: &str, fallback: &str) -> String {
        if Self::is_safe_skill_directory_name(name) {
            return name.to_string();
        }

        let slug = Self::slugify_skill_name(name);
        if Self::is_safe_skill_directory_name(&slug) {
            return slug;
        }
        if Self::is_safe_skill_directory_name(fallback) {
            return fallback.to_string();
        }

        let trimmed = fallback.trim_matches(['.', '-']);
        let prefixed = format!("skill-{trimmed}");
        if Self::is_safe_skill_directory_name(&prefixed) {
            prefixed
        } else {
            "repo-skill".to_string()
        }
    }

    pub(crate) fn normalized_repo_root_skill_name(
        content: &str,
        repo_name: &str,
    ) -> Option<String> {
        let frontmatter = Self::extract_frontmatter(content)?;
        let meta = serde_yaml::from_str::<serde_yaml::Value>(&frontmatter).ok()?;
        let name = meta.get("name")?.as_str()?.trim();
        let description = meta.get("description")?.as_str()?.trim();
        if name.is_empty() || description.is_empty() {
            return None;
        }
        Some(Self::safe_skill_name_or_fallback(name, repo_name))
    }

    pub(crate) fn normalized_repo_root_skill_name_bytes(
        content: &[u8],
        repo_name: &str,
    ) -> Option<String> {
        let content = std::str::from_utf8(content).ok()?;
        Self::normalized_repo_root_skill_name(content, repo_name)
    }

    pub(crate) fn read_normalized_repo_root_skill_name(
        skill_md: &Path,
        repo_name: &str,
    ) -> Option<String> {
        let content = std::fs::read(skill_md).ok()?;
        Self::normalized_repo_root_skill_name_bytes(&content, repo_name)
    }

    pub(crate) fn has_valid_repo_root_skill(skill_md: &Path) -> bool {
        Self::read_normalized_repo_root_skill_name(skill_md, "repo-skill").is_some()
    }

    pub(crate) fn normalize_extracted_repo_root(
        root_dir: &Path,
        repo_name: &str,
    ) -> Result<PathBuf, AppError> {
        let Some(fallback_name) = root_dir.file_name().and_then(|n| n.to_str()) else {
            return Ok(root_dir.to_path_buf());
        };
        let skill_md = root_dir.join("SKILL.md");
        if !skill_md.is_file() {
            return Ok(root_dir.to_path_buf());
        }

        let Some(normalized_name) =
            Self::read_normalized_repo_root_skill_name(&skill_md, repo_name)
        else {
            return Ok(root_dir.to_path_buf());
        };
        if normalized_name == fallback_name {
            return Ok(root_dir.to_path_buf());
        }

        let Some(parent) = root_dir.parent() else {
            return Ok(root_dir.to_path_buf());
        };
        let normalized_root = parent.join(normalized_name);
        if std::fs::symlink_metadata(&normalized_root).is_ok() {
            return Err(AppError::Cli(format!(
                "Cannot normalize repository root because {} already exists",
                normalized_root.display()
            )));
        }

        std::fs::rename(root_dir, &normalized_root).map_err(AppError::Io)?;
        Ok(normalized_root)
    }

    async fn discover_from_repo(
        owner: &str,
        name: &str,
        branch: Option<&str>,
        path: Option<&str>,
        force: bool,
        app_handle: Option<&tauri::AppHandle>,
    ) -> Result<Vec<DiscoverableSkill>, AppError> {
        let result: Result<Vec<DiscoverableSkill>, AppError> = async {
            let _ = app_handle.map(|h| {
                h.emit(
                    "repo-load-stage",
                    serde_json::json!({
                        "owner": owner, "repo": name, "branch": branch, "path": path, "stage": "downloading"
                    }),
                )
            });

            let zip_path =
                CliService::ensure_cached_zip_with_progress(owner, name, branch, force, app_handle.map(|app| (app, path)))
                    .await?;

            let _ = app_handle.map(|h| {
                h.emit(
                    "repo-load-stage",
                    serde_json::json!({
                        "owner": owner, "repo": name, "branch": branch, "path": path, "stage": "extracting"
                    }),
                )
            });

            let file = std::fs::File::open(&zip_path)?;
            let zip_len = file.metadata().map(|m| m.len()).unwrap_or(0);
            if zip_len > config::MAX_DOWNLOAD_BYTES {
                return Err(AppError::BadRequest(format!(
                    "Repository ZIP exceeds {}MB limit",
                    config::MAX_DOWNLOAD_BYTES / (1024 * 1024)
                )));
            }

            let mut archive = zip::ZipArchive::new(file)?;
            CliService::validate_archive_scale(
                &mut archive,
                zip_len,
                config::MAX_EXTRACT_RATIO,
                config::MIN_EXTRACT_LIMIT_BYTES,
                config::MAX_EXTRACT_FILES,
            )?;

            let temp_dir = tempfile::tempdir()?;
            archive.extract(temp_dir.path())?;

            let _ = app_handle.map(|h| {
                h.emit(
                    "repo-load-stage",
                    serde_json::json!({
                        "owner": owner, "repo": name, "branch": branch, "path": path, "stage": "scanning"
                    }),
                )
            });

            let root_dir = std::fs::read_dir(temp_dir.path())?
                .flatten()
                .find(|e| e.path().is_dir())
                .map(|e| e.path());
            let Some(root_dir) = root_dir else {
                return Ok(Vec::new());
            };
            let root_dir = Self::normalize_extracted_repo_root(&root_dir, name)?;
            Ok(Self::scan_for_skills(&root_dir, owner, name))
        }
        .await;

        result
    }

    pub(crate) fn repo_skill_roots(root: &Path) -> Vec<PathBuf> {
        fn visit(dir: &Path, depth: usize, skills: &mut Vec<PathBuf>) {
            if depth > SkillService::MAX_SCAN_DEPTH || !dir.is_dir() {
                return;
            }
            let skill_md = dir.join("SKILL.md");
            let valid_root = depth == 0 && SkillService::has_valid_repo_root_skill(&skill_md);
            if skill_md.exists() && (depth != 0 || valid_root) {
                skills.push(dir.to_path_buf());
                if valid_root {
                    return;
                }
            }
            let Ok(entries) = std::fs::read_dir(dir) else {
                return;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                if is_symlink_or_junction(&path) || !path.is_dir() {
                    continue;
                }
                let name = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or("");
                if !config::SKIP_DIRS.contains(&name) {
                    visit(&path, depth + 1, skills);
                }
            }
        }
        let mut skills = Vec::new();
        visit(root, 0, &mut skills);
        skills
    }

    fn scan_for_skills(root: &Path, owner: &str, repo: &str) -> Vec<DiscoverableSkill> {
        Self::repo_skill_roots(root)
            .into_iter()
            .map(|dir| {
                let name = dir
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or("unknown")
                    .to_string();
                let (frontmatter_name, description) =
                    match Self::parse_skill_md(&dir.join("SKILL.md")) {
                        Ok((name, description)) => (Some(name), description),
                        Err(_) => (None, None),
                    };
                let relative = dir.strip_prefix(root).unwrap_or(&dir);
                let key = if relative.as_os_str().is_empty() {
                    ".".into()
                } else {
                    relative.to_string_lossy().replace('\\', "/")
                };
                DiscoverableSkill {
                    key,
                    name: name.clone(),
                    frontmatter_name,
                    description,
                    directory: name,
                    repo_owner: owner.to_string(),
                    repo_name: repo.to_string(),
                    install_status: DiscoverableSkillInstallStatus::Available,
                    installed_skill_id: None,
                    installs: None,
                }
            })
            .collect()
    }

    pub async fn discover_from_repo_capped(
        owner: &str,
        name: &str,
        branch: Option<&str>,
        max_skills: usize,
        path: Option<&str>,
        force: bool,
        app_handle: Option<&tauri::AppHandle>,
    ) -> Result<(Vec<DiscoverableSkill>, usize), AppError> {
        let mut skills =
            Self::discover_from_repo(owner, name, branch, path, force, app_handle).await?;
        if let Some(path) = path {
            let prefix = format!("{path}/");
            skills.retain(|skill| skill.key == path || skill.key.starts_with(&prefix));
        }
        let total = skills.len();
        skills.truncate(max_skills);
        Ok((skills, total))
    }

    pub fn find_in_cache(
        cache: &RwLock<SkillCache>,
        skill_id: &str,
    ) -> Result<Option<SkillCacheEntry>, AppError> {
        let c = cache
            .read()
            .map_err(|e| AppError::Parse(format!("Cache lock: {e}")))?;
        Ok(c.find_by_id(skill_id).cloned())
    }

    pub fn classify_discoverable_skill(
        cache: &SkillCache,
        lock: &SkillLock,
        install_directory: &str,
        repo_skill_path: &str,
        repo_owner: &str,
        repo_name: &str,
        branch: Option<&str>,
    ) -> (DiscoverableSkillInstallStatus, Option<String>) {
        let mut matches: Vec<&SkillCacheEntry> = cache
            .skills()
            .iter()
            .filter(|entry| {
                entry.directory == install_directory
                    && entry.origin != "external"
                    && entry.origin != "plugin"
            })
            .collect();

        if matches.is_empty() && repo_skill_path == "." {
            matches = cache
                .skills()
                .iter()
                .filter(|entry| {
                    entry.origin == "ssot"
                        && entry
                            .repo_owner
                            .as_deref()
                            .is_some_and(|owner| owner.eq_ignore_ascii_case(repo_owner))
                        && entry
                            .repo_name
                            .as_deref()
                            .is_some_and(|name| name.eq_ignore_ascii_case(repo_name))
                        && lock
                            .skills
                            .get(&entry.directory)
                            .and_then(|lock_entry| lock_entry.skill_path.as_deref())
                            .map(normalize_repo_skill_path)
                            .is_some_and(|path| path.is_empty())
                })
                .collect();
        }

        if matches.is_empty() {
            return (DiscoverableSkillInstallStatus::Available, None);
        }
        if matches.len() != 1 {
            return (DiscoverableSkillInstallStatus::Conflict, None);
        }

        let installed = matches[0];
        let lock_entry = lock
            .skills
            .get(&installed.directory)
            .or_else(|| lock.skills.get(install_directory));
        let same_repo = installed.origin == "ssot"
            && installed
                .repo_owner
                .as_deref()
                .is_some_and(|owner| owner.eq_ignore_ascii_case(repo_owner))
            && installed
                .repo_name
                .as_deref()
                .is_some_and(|name| name.eq_ignore_ascii_case(repo_name));
        let same_branch = branch.is_none_or(|expected| {
            lock_entry.and_then(|entry| entry.branch.as_deref()) == Some(expected)
        });
        let same_path = repo_skill_path == install_directory
            || lock_entry
                .and_then(|entry| entry.skill_path.as_deref())
                .map(normalize_repo_skill_path)
                .as_deref()
                == Some(normalize_repo_skill_path(repo_skill_path).as_str());

        if same_repo && same_branch && same_path {
            (
                DiscoverableSkillInstallStatus::Installed,
                Some(installed.id.clone()),
            )
        } else {
            (DiscoverableSkillInstallStatus::Conflict, None)
        }
    }

    pub fn scan_single_skill(
        skill_dir: &str,
        prior: Option<&PriorHashMap>,
    ) -> Result<SkillCacheEntry, AppError> {
        let origin = Self::detect_origin(skill_dir);
        let home_path = Self::detect_home_path(skill_dir, origin).ok_or_else(|| {
            AppError::NotFound(format!("SKILL.md not found for skill: {skill_dir}"))
        })?;
        let home_agent = Self::detect_home_agent(&Some(home_path.clone()), origin);
        let scan_root = if origin == "ssot" {
            config::get_agents_skills_dir()
        } else {
            home_agent
                .as_deref()
                .and_then(config::get_agent_skills_dir)
                .ok_or_else(|| {
                    AppError::NotFound(format!(
                        "Skill directory '{skill_dir}' cannot be attributed to the SSOT store or an agent directory"
                    ))
                })?
        };
        Self::scan_skill_root(
            Path::new(&home_path),
            &scan_root,
            home_agent.as_deref(),
            prior,
        )
    }

    pub fn scan_skill_roots_batch_with_prior(
        skill_roots: &[(PathBuf, PathBuf, Option<String>)],
        prior: &PriorHashMap,
    ) -> Result<Vec<SkillCacheEntry>, AppError> {
        let lock = SkillLock::read()?;
        let imports = ExternalImports::load()?;
        let imports_by_source = Self::imports_by_source(&imports);
        let mut entries = Vec::with_capacity(skill_roots.len());
        for (skill_root, scan_root, agent_id) in skill_roots {
            if skill_root
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(Self::is_app_temp_dir)
            {
                continue;
            }
            if !imports_by_source.is_empty() {
                if let Some(import) =
                    directory_identity(skill_root).and_then(|key| imports_by_source.get(&key))
                {
                    entries.push(Self::scan_external_import_with_lock(import, prior)?);
                    continue;
                }
            }
            entries.push(Self::scan_skill_root_with_lock(
                skill_root,
                scan_root,
                agent_id.as_deref(),
                &lock,
                prior,
            )?);
        }
        Ok(entries)
    }

    pub fn scan_external_import(
        import: &ExternalImportEntry,
        prior: Option<&PriorHashMap>,
    ) -> Result<SkillCacheEntry, AppError> {
        let empty = PriorHashMap::new();
        Self::scan_external_import_with_lock(import, prior.unwrap_or(&empty))
    }

    fn scan_skill_identity(
        skill_root: &Path,
        kind: &str,
    ) -> Result<(String, Option<String>, Option<String>), AppError> {
        let skill_md = skill_root.join("SKILL.md");
        if !skill_md.exists() {
            return Err(AppError::NotFound(format!(
                "SKILL.md not found for {kind}: {}",
                skill_root.display()
            )));
        }
        let dir_name = skill_root
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| AppError::Parse(format!("Invalid {kind}: {}", skill_root.display())))?;
        let (parsed_name, description) =
            Self::parse_skill_md(&skill_md).unwrap_or((dir_name.to_string(), None));
        let yaml_name = (parsed_name != dir_name).then_some(parsed_name);
        Ok((dir_name.to_string(), yaml_name, description))
    }

    fn scan_external_import_with_lock(
        import: &ExternalImportEntry,
        prior: &PriorHashMap,
    ) -> Result<SkillCacheEntry, AppError> {
        let skill_root = PathBuf::from(&import.source_path);
        if external_source_under_ssot(&skill_root) {
            return Err(AppError::BadRequest(
                "External import source is inside a Skill Zoo-managed skill directory.".to_string(),
            ));
        }
        let (dir_name, yaml_name, description) =
            Self::scan_skill_identity(&skill_root, "external import")?;
        let home_path = Some(import.source_path.clone());
        let (content_hash, hash_fingerprint) =
            Self::resolve_content_hash(prior, &import.source_path);
        let apps = Self::detect_agents(&import.directory, &home_path);

        let mut apps = apps;
        for agent in config::agents().iter() {
            if apps.get(&agent.id) == Some(&true) {
                continue;
            }
            if let Some(root) = config::agent_skills_dir(agent) {
                if skill_root
                    .ancestors()
                    .any(|parent| same_directory(parent, &root))
                {
                    apps.insert(agent.id.clone(), true);
                }
            }
        }

        Ok(SkillCacheEntry {
            id: import.id.clone(),
            name: dir_name,
            yaml_name,
            description,
            directory: import.directory.clone(),
            repo_owner: None,
            repo_name: None,
            source_url: None,
            origin: "external".to_string(),
            home_path,
            content_hash,
            hash_fingerprint,
            home_agent: None,
            apps,
            plugin_source: None,
            installed_at: import.imported_at,
            updated_at: import.updated_at,
        })
    }

    pub fn scan_skill_root(
        skill_root: &Path,
        scan_root: &Path,
        agent_id: Option<&str>,
        prior: Option<&PriorHashMap>,
    ) -> Result<SkillCacheEntry, AppError> {
        let lock = SkillLock::read()?;
        let empty = PriorHashMap::new();
        Self::scan_skill_root_with_lock(
            skill_root,
            scan_root,
            agent_id,
            &lock,
            prior.unwrap_or(&empty),
        )
    }

    fn scan_skill_root_with_lock(
        skill_root: &Path,
        scan_root: &Path,
        agent_id: Option<&str>,
        lock: &SkillLock,
        prior: &PriorHashMap,
    ) -> Result<SkillCacheEntry, AppError> {
        let (dir_name, yaml_name, description) =
            Self::scan_skill_identity(skill_root, "skill root")?;
        let relative_dir = skill_root
            .strip_prefix(scan_root)
            .unwrap_or(skill_root)
            .to_str()
            .ok_or_else(|| {
                AppError::Parse(format!("Invalid skill path: {}", skill_root.display()))
            })?
            .to_string();
        let relative_dir = relative_dir.replace('\\', "/");

        let lock_entry = if agent_id.is_none() {
            lock.skills.get(&relative_dir)
        } else {
            None
        };

        let (repo_owner, repo_name, source_url) = lock_entry
            .map(|e| e.to_repo_info())
            .unwrap_or((None, None, None));

        let origin = if agent_id.is_some() { "agent" } else { "ssot" };
        let id = Self::make_skill_id(origin, &relative_dir, agent_id);
        let home_path = skill_root
            .to_str()
            .map(crate::persistence::normalize_path_separators);
        let (content_hash, hash_fingerprint) = home_path
            .as_ref()
            .map(|p| Self::resolve_content_hash(prior, p))
            .unwrap_or((None, None));
        let home_agent = if origin == "agent" {
            agent_id
                .map(str::to_string)
                .or_else(|| Self::detect_home_agent(&home_path, origin))
        } else {
            None
        };
        let apps = Self::detect_agents(&relative_dir, &home_path);
        let now = chrono::Utc::now().timestamp();
        let (installed_at, updated_at) = Self::resolve_timestamps(
            lock_entry,
            home_path.as_deref().unwrap_or(&relative_dir),
            now,
        );

        Ok(SkillCacheEntry {
            id,
            name: dir_name.to_string(),
            yaml_name,
            description,
            directory: relative_dir,
            repo_owner,
            repo_name,
            source_url,
            origin: origin.to_string(),
            home_path,
            content_hash,
            hash_fingerprint,
            home_agent,
            apps,
            plugin_source: None,
            installed_at,
            updated_at,
        })
    }

    #[cfg(feature = "test-helpers")]
    pub fn scan_skill_root_for_test(
        skill_root: &Path,
        scan_root: &Path,
        agent_id: Option<&str>,
    ) -> Result<SkillCacheEntry, AppError> {
        Self::scan_skill_root(skill_root, scan_root, agent_id, None)
    }

    pub fn upsert_cache_entry(
        cache: &RwLock<SkillCache>,
        entry: SkillCacheEntry,
    ) -> Result<(), AppError> {
        Self::upsert_cache_entries(cache, vec![entry])
    }

    pub fn upsert_cache_entries(
        cache: &RwLock<SkillCache>,
        entries: Vec<SkillCacheEntry>,
    ) -> Result<(), AppError> {
        let mut current = cache
            .write()
            .map_err(|e| AppError::Parse(format!("Cache lock: {e}")))?;
        commit_cache_entries(&mut current, entries, SkillCache::save)
    }

    pub fn remove_cache_entry(cache: &RwLock<SkillCache>, skill_id: &str) -> Result<(), AppError> {
        let mut c = cache
            .write()
            .map_err(|e| AppError::Parse(format!("Cache lock: {e}")))?;
        c.remove(skill_id);
        c.save()
    }

    pub fn remove_cache_entries(
        cache: &RwLock<SkillCache>,
        skill_ids: &[String],
    ) -> Result<(), AppError> {
        let mut current = cache
            .write()
            .map_err(|e| AppError::Parse(format!("Cache lock: {e}")))?;
        commit_cache_removal(&mut current, skill_ids, SkillCache::save)
    }

    pub fn scan_skills_batch_with_prior(
        skill_dirs: &[String],
        prior: &PriorHashMap,
    ) -> (Vec<SkillCacheEntry>, Vec<String>) {
        let mut entries = Vec::with_capacity(skill_dirs.len());
        let mut failed = Vec::new();
        for dir in skill_dirs {
            match Self::scan_single_skill(dir, Some(prior)) {
                Ok(entry) => entries.push(entry),
                Err(_) => failed.push(dir.clone()),
            }
        }
        (entries, failed)
    }

    pub fn get_visible_agents(settings: &Settings) -> HashMap<String, bool> {
        let mut map: HashMap<String, bool> = config::agents()
            .iter()
            .map(|a| (a.id.to_string(), config::default_visibility(&a.id)))
            .collect();
        if let Some(json) = settings.get("visible_agents") {
            if let Ok(parsed) = serde_json::from_str::<HashMap<String, bool>>(json) {
                for (k, v) in parsed {
                    if let Some(visible) = map.get_mut(&k) {
                        *visible = v;
                    }
                }
            }
        }
        map
    }

    pub fn is_visible_local_skill(
        skill: &SkillCacheEntry,
        visible_agents: &HashMap<String, bool>,
        include_external: bool,
    ) -> bool {
        match skill.origin.as_str() {
            "ssot" => true,
            "external" => include_external,
            "agent" => skill.home_agent.as_deref().is_some_and(|agent| {
                visible_agents
                    .get(agent)
                    .copied()
                    .unwrap_or_else(|| config::default_visibility(agent))
            }),
            _ => false,
        }
    }

    pub fn get_symlink_status(
        cache: &SkillCache,
        settings: &Settings,
        skill_id: &str,
    ) -> Vec<SymlinkStatus> {
        let Some(skill) = cache.find_by_id(skill_id) else {
            return Vec::new();
        };
        if skill.origin == "plugin" {
            return Vec::new();
        }
        let agents_dir = config::get_agents_skills_dir();
        let visible_agents = Self::get_visible_agents(settings);
        let mut statuses = Vec::new();

        let target_path = if let Some(ref hp) = skill.home_path {
            std::path::PathBuf::from(hp)
        } else {
            agents_dir.join(&skill.directory)
        };
        let target_path = std::fs::canonicalize(&target_path).unwrap_or(target_path);
        for agent in config::agents().iter() {
            if !visible_agents
                .get(&agent.id)
                .copied()
                .unwrap_or_else(|| config::default_visibility(&agent.id))
            {
                continue;
            }
            if let Some(agent_dir) = config::agent_skills_dir(agent) {
                let symlink_path = agent_dir.join(Self::agent_link_name(&skill.directory));
                let exists = symlink_path.exists();
                let is_valid = if exists {
                    symlink_target_matches(&symlink_path, &target_path)
                } else {
                    false
                };
                statuses.push(SymlinkStatus {
                    skill_id: skill.id.clone(),
                    skill_name: skill.name.clone(),
                    agent: agent.id.to_string(),
                    symlink_path: symlink_path.display().to_string(),
                    target_path: target_path.display().to_string(),
                    exists,
                    is_valid,
                });
            }
        }
        statuses
    }

    pub(crate) fn remove_link(path: &Path) -> Result<(), AppError> {
        if !is_symlink_or_junction(path) {
            return Err(AppError::BadRequest(format!(
                "Refusing to unlink a non-link: {}",
                path.display()
            )));
        }
        #[cfg(unix)]
        let result = std::fs::remove_file(path);
        #[cfg(windows)]
        let result = std::fs::remove_dir(path);
        result.map_err(|e| error::io(path, e))
    }

    fn create_link_to_target(
        target_path: &std::path::Path,
        symlink_path: &std::path::Path,
    ) -> Result<(), AppError> {
        let parent = symlink_path.parent().ok_or_else(|| {
            AppError::BadRequest(format!(
                "Cannot create link without a parent directory: {}",
                symlink_path.display()
            ))
        })?;
        std::fs::create_dir_all(parent).map_err(|e| error::io(parent, e))?;

        #[cfg(unix)]
        std::os::unix::fs::symlink(target_path, symlink_path)
            .map_err(|e| error::io(symlink_path, e))?;
        #[cfg(windows)]
        {
            if target_path.is_dir() {
                junction::create(target_path, symlink_path)
                    .map_err(|e| error::io(symlink_path, e))?;
            } else {
                std::os::windows::fs::symlink_file(target_path, symlink_path)
                    .map_err(|e| error::io(symlink_path, e))?;
            }
        }

        Ok(())
    }

    #[cfg(test)]
    pub(crate) fn create_link_to_target_for_test(
        target_path: &std::path::Path,
        symlink_path: &std::path::Path,
    ) -> Result<(), AppError> {
        Self::create_link_to_target(target_path, symlink_path)
    }

    pub fn remove_agent_links_for_target(
        skill_name: &str,
        target_path: &std::path::Path,
    ) -> Result<usize, AppError> {
        let mut removed = 0;
        for agent in config::agents().iter() {
            if let Some(agent_dir) = config::agent_skills_dir(agent) {
                let symlink_path = agent_dir.join(Self::agent_link_name(skill_name));
                if is_symlink_or_junction(&symlink_path)
                    && (symlink_target_matches(&symlink_path, target_path)
                        || raw_symlink_target_matches(&symlink_path, target_path))
                {
                    Self::remove_link(&symlink_path)?;
                    removed += 1;
                }
            }
        }
        Ok(removed)
    }

    pub fn toggle_symlink(
        skill_dir: &str,
        home_path: &str,
        agent: &str,
        enabled: bool,
    ) -> Result<(), AppError> {
        let target_path = std::path::PathBuf::from(home_path);
        let agent_skills_dir = config::get_agent_skills_dir(agent)
            .ok_or_else(|| AppError::NotFound(format!("Unknown agent: {agent}")))?;
        let symlink_path = agent_skills_dir.join(Self::agent_link_name(skill_dir));

        if enabled {
            if !target_path.exists() {
                return Err(AppError::NotFound(format!(
                    "Target path does not exist: {}",
                    target_path.display()
                )));
            }
            if is_symlink_or_junction(&symlink_path) {
                match symlink_target_state(&symlink_path, &target_path) {
                    LinkTargetState::Matches => return Ok(()),
                    LinkTargetState::Different | LinkTargetState::Unknown => {
                        return Err(AppError::BadRequest(format!(
                            "Cannot create link: {} already points to a different or unknown target.",
                            symlink_path.display()
                        )));
                    }
                }
            } else if symlink_path.exists() {
                if canonical_paths_eq(&symlink_path, &target_path) {
                    return Ok(());
                }
                return Err(AppError::BadRequest(format!(
                    "Cannot create link: {} already exists and is not a symlink.",
                    symlink_path.display()
                )));
            }
            Self::create_link_to_target(&target_path, &symlink_path)?;
        } else if is_symlink_or_junction(&symlink_path) {
            if symlink_target_state(&symlink_path, &target_path) == LinkTargetState::Matches {
                Self::remove_link(&symlink_path)?;
            }
        } else if symlink_path.exists() {
            return Err(AppError::BadRequest(format!(
                "Cannot remove: {} is a real directory, not a symlink.",
                symlink_path.display()
            )));
        }
        Ok(())
    }

    #[cfg(any(test, feature = "test-helpers"))]
    pub fn remove_skill_dir(skill_name: &str, home_path: &str) -> Result<(), AppError> {
        let home = std::path::Path::new(home_path);
        let staged = Self::stage_agent_links_for_home(skill_name, home)?;
        if home_is_disposable(home) {
            if let Err(error) = dispose_home(home) {
                staged.rollback()?;
                return Err(error);
            }
        }
        staged.commit();
        Ok(())
    }

    pub(crate) fn stage_agent_links_for_home(
        skill_name: &str,
        home: &std::path::Path,
    ) -> Result<StagedAgentSymlinkRemoval, AppError> {
        let mut groups = Vec::new();
        let mut seen = HashSet::new();
        for agent in config::agents().iter() {
            if let Some(agent_dir) = config::agent_skills_dir(agent) {
                let link = agent_dir.join(Self::agent_link_name(skill_name));
                if is_symlink_or_junction(&link)
                    && symlink_target_state(&link, home) == LinkTargetState::Matches
                    && seen.insert(
                        agent_dir
                            .canonicalize()
                            .unwrap_or_else(|_| agent_dir.clone()),
                    )
                {
                    groups.push((agent_dir, vec![link]));
                }
            }
        }
        Self::stage_agent_link_groups(groups, ".links.backup.", 0, |source, destination| {
            std::fs::rename(source, destination)
        })
    }

    pub(crate) fn stage_agent_symlink_removal_in_dirs(
        agent_dirs: &[PathBuf],
        known_home_paths: &[PathBuf],
    ) -> Result<StagedAgentSymlinkRemoval, AppError> {
        Self::stage_agent_symlink_removal_in_dirs_with(
            agent_dirs,
            known_home_paths,
            |source, destination| std::fs::rename(source, destination),
        )
    }

    fn stage_agent_symlink_removal_in_dirs_with(
        agent_dirs: &[PathBuf],
        known_home_paths: &[PathBuf],
        mut rename_link: impl FnMut(&Path, &Path) -> std::io::Result<()>,
    ) -> Result<StagedAgentSymlinkRemoval, AppError> {
        let ssot_root = config::get_agents_skills_dir();
        let mut skipped_unowned_links = 0;
        let mut link_groups = Vec::new();
        for agent_dir in agent_dirs {
            if !agent_dir.exists() {
                continue;
            }
            let entries = std::fs::read_dir(agent_dir).map_err(|e| error::io(agent_dir, e))?;
            let mut links = Vec::new();
            for entry in entries {
                let entry = entry.map_err(|e| error::io(agent_dir, e))?;
                let path = entry.path();
                if is_symlink_or_junction(&path) {
                    if is_app_owned_link(&path, &ssot_root, known_home_paths) {
                        links.push(path);
                    } else {
                        skipped_unowned_links += 1;
                    }
                }
            }
            if !links.is_empty() {
                let parent = agent_dir.parent().ok_or_else(|| {
                    AppError::BadRequest(format!(
                        "Agent skills directory has no parent: {}",
                        agent_dir.display()
                    ))
                })?;
                link_groups.push((parent.to_path_buf(), links));
            }
        }

        Self::stage_agent_link_groups(
            link_groups,
            ".skill-zoo-hide-",
            skipped_unowned_links,
            &mut rename_link,
        )
    }

    fn stage_agent_link_groups(
        link_groups: Vec<(PathBuf, Vec<PathBuf>)>,
        prefix: &str,
        skipped_unowned_links: usize,
        mut rename_link: impl FnMut(&Path, &Path) -> std::io::Result<()>,
    ) -> Result<StagedAgentSymlinkRemoval, AppError> {
        let mut staged = StagedAgentSymlinkRemoval {
            moved_links: Vec::new(),
            staging_dirs: Vec::new(),
            skipped_unowned_links,
        };
        let mut moves_to_make = Vec::new();
        for (staging_root, links) in link_groups {
            let staging_dir = tempfile::Builder::new()
                .prefix(prefix)
                .tempdir_in(&staging_root)
                .map_err(|e| error::io(&staging_root, e))?;
            let staging_path = staging_dir.path().to_path_buf();
            staged.staging_dirs.push(staging_dir);
            for original in links {
                let file_name = original.file_name().ok_or_else(|| {
                    AppError::BadRequest(format!(
                        "Agent link has no file name: {}",
                        original.display()
                    ))
                })?;
                let destination = staging_path.join(file_name);
                moves_to_make.push((original, destination));
            }
        }

        for (original, destination) in moves_to_make {
            if let Err(error) = rename_link(&original, &destination) {
                let original_error = error::io(&original, error);
                return match staged.rollback() {
                    Ok(()) => Err(original_error),
                    Err(rollback_error) => Err(AppError::Cli(format!(
                        "{original_error}. Recovery incomplete: {rollback_error}"
                    ))),
                };
            }
            staged.moved_links.push((original, destination));
        }
        Ok(staged)
    }

    #[cfg(test)]
    pub(crate) fn stage_agent_symlink_removal_in_dirs_for_test(
        agent_dirs: &[PathBuf],
        known_home_paths: &[PathBuf],
    ) -> Result<StagedAgentSymlinkRemoval, AppError> {
        Self::stage_agent_symlink_removal_in_dirs(agent_dirs, known_home_paths)
    }

    pub fn list_skill_file_children_at(
        skill_dir: &std::path::Path,
        parent_path: Option<&str>,
    ) -> Result<Vec<SkillFileNode>, AppError> {
        let target_dir = if let Some(parent_path) = parent_path {
            let relative = ManagedSkill::relative_path(parent_path)?;
            let target = skill_dir.join(relative);
            let target_real = target
                .canonicalize()
                .map_err(|e| crate::error::io(&target, e))?;
            if target_real != skill_dir && !target_real.starts_with(skill_dir) {
                return Err(AppError::BadRequest(
                    "Path escapes the requested skill directory".into(),
                ));
            }
            if !target_real.is_dir() || is_symlink_or_junction(&target) {
                return Err(AppError::BadRequest("Path is not a directory".into()));
            }
            target_real
        } else {
            skill_dir.to_path_buf()
        };

        let mut nodes = Vec::new();
        Self::build_file_tree_level(skill_dir, &target_dir, &mut nodes)?;
        Self::sort_nodes(&mut nodes);
        Ok(nodes)
    }

    fn build_file_tree_level(
        root: &std::path::Path,
        dir: &std::path::Path,
        nodes: &mut Vec<SkillFileNode>,
    ) -> Result<(), AppError> {
        let entries = std::fs::read_dir(dir).map_err(|e| crate::error::io(dir, e))?;

        for entry in entries.flatten() {
            let path = entry.path();

            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if crate::config::SKIP_DIRS.contains(&name) {
                    continue;
                }
            }

            if path.is_dir() && !is_symlink_or_junction(&path) {
                nodes.push(SkillFileNode {
                    name: path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_string(),
                    path: path
                        .strip_prefix(root)
                        .unwrap_or(&path)
                        .to_string_lossy()
                        .to_string(),
                    is_dir: true,
                    is_skill_md: false,
                    children: None,
                });
            } else if path.is_file() || (is_symlink_or_junction(&path) && path.is_file()) {
                let file_name = path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_string();

                nodes.push(SkillFileNode {
                    is_skill_md: file_name == "SKILL.md",
                    name: file_name,
                    path: path
                        .strip_prefix(root)
                        .unwrap_or(&path)
                        .to_string_lossy()
                        .to_string(),
                    is_dir: false,
                    children: None,
                });
            }
        }

        Ok(())
    }

    #[cfg(feature = "test-helpers")]
    pub fn build_file_tree_level_for_test(
        dir: &std::path::Path,
    ) -> Result<Vec<SkillFileNode>, AppError> {
        let mut nodes = Vec::new();
        Self::build_file_tree_level(dir, dir, &mut nodes)?;
        Self::sort_nodes(&mut nodes);
        Ok(nodes)
    }

    fn sort_nodes(nodes: &mut [SkillFileNode]) {
        nodes.sort_by(|a, b| match (a.is_dir, b.is_dir) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        });
    }
}

#[cfg(test)]
mod tests {
    #[cfg(unix)]
    #[test]
    fn imported_directory_alias_keeps_one_external_record_after_agent_registration() {
        let tmp = tempfile::tempdir().unwrap();
        crate::config::with_test_home(tmp.path(), || {
            let root = tmp.path().join("tool/skills");
            let source = root.join("demo");
            std::fs::create_dir_all(&source).unwrap();
            std::fs::write(source.join("SKILL.md"), "# Demo").unwrap();
            let alias = tmp.path().join("alias");
            std::os::unix::fs::symlink(&root, &alias).unwrap();
            let id = "custom-00000000-0000-4000-a000-000000000000";
            crate::config::publish_agents(crate::persistence::agents::AgentRegistry {
                version: 1,
                agents: vec![crate::persistence::agents::CustomAgent {
                    id: id.into(),
                    label: "Tool".into(),
                    skills_dir: root.canonicalize().unwrap(),
                }],
            });
            let mut imports = crate::persistence::ExternalImports::default();
            imports.imports.insert(
                "external:demo".into(),
                crate::persistence::ExternalImportEntry {
                    extra: Default::default(),
                    id: "external:demo".into(),
                    source_path: alias.join("demo").to_string_lossy().into(),
                    directory: "demo".into(),
                    imported_at: 1,
                    updated_at: 1,
                },
            );
            imports.save().unwrap();
            let mut entries = Vec::new();
            let prior = super::PriorHashMap::new();
            super::SkillService::scan_filesystem_into(&mut entries, &prior).unwrap();
            assert_eq!(entries.len(), 1);
            assert_eq!(entries[0].id, "external:demo");
            assert_eq!(entries[0].origin, "external");
            assert!(entries[0].apps[id]);
            assert_eq!(
                std::fs::read_to_string(source.join("SKILL.md")).unwrap(),
                "# Demo"
            );
        });
    }
    use super::*;
    use crate::services::lock::SUPPORTED_LOCK_VERSION;

    #[test]
    fn single_and_root_scans_agree_for_nested_skills() {
        let tmp = tempfile::tempdir().unwrap();
        config::with_test_home(tmp.path(), || {
            let mut lock = SkillLock::read().unwrap();
            lock.skills
                .insert("demo".into(), test_lock_entry("owner/repo", "skills/demo"));
            lock.write().unwrap();
            for (agent, scan_root) in [
                (
                    Some("codex"),
                    config::get_agent_skills_dir("codex").unwrap(),
                ),
                (None, config::get_agents_skills_dir()),
            ] {
                let root = scan_root.join("category/demo");
                std::fs::create_dir_all(&root).unwrap();
                for content in [b"---\nname: demo\n---\n".as_slice(), &[0xff]] {
                    std::fs::write(root.join("SKILL.md"), content).unwrap();
                    let single = SkillService::scan_single_skill("category/demo", None).unwrap();
                    let concrete =
                        SkillService::scan_skill_root(&root, &scan_root, agent, None).unwrap();
                    assert_eq!(single.id, concrete.id);
                    assert_eq!(single.origin, concrete.origin);
                    assert_eq!(single.home_agent, concrete.home_agent);
                    assert_eq!(single.repo_owner, concrete.repo_owner);
                    assert!(concrete.repo_owner.is_none());
                    assert_eq!(single.yaml_name, concrete.yaml_name);
                    assert_eq!(single.content_hash, concrete.content_hash);
                }
            }
        });
    }

    #[test]
    fn cache_upsert_preserves_memory_and_disk_when_save_fails() {
        let tmp = tempfile::tempdir().unwrap();
        config::with_test_home(tmp.path(), || {
            let original = test_cache_entry("ssot:original", "original", "owner", "repo");
            let cache = RwLock::new(SkillCache::from_entries(vec![original]));
            let cache_path = config::get_app_config_dir().join("skills-cache.json");
            std::fs::create_dir_all(&cache_path).unwrap();
            let added = test_cache_entry("ssot:added", "added", "owner", "repo");

            assert!(SkillService::upsert_cache_entry(&cache, added).is_err());
            assert!(cache_path.is_dir());
            let current = cache.read().unwrap();
            assert!(current.find_by_id("ssot:original").is_some());
            assert!(current.find_by_id("ssot:added").is_none());
        });
    }

    #[test]
    fn repo_root_normalization_uses_safe_skill_name() {
        let repo = tempfile::tempdir().expect("tempdir");
        let repo_root = repo.path().join("identity-skill-deadbeef");
        std::fs::create_dir_all(&repo_root).expect("create repo root");
        std::fs::write(
            repo_root.join("SKILL.md"),
            "---\nname: identity-skill\ndescription: Demo\n---\n",
        )
        .expect("write skill");
        let nested = repo_root.join("skills").join("child");
        std::fs::create_dir_all(&nested).expect("create nested skill");
        std::fs::write(
            nested.join("SKILL.md"),
            "---\nname: child\ndescription: Demo\n---\n",
        )
        .expect("write nested skill");

        let normalized = SkillService::normalize_extracted_repo_root(&repo_root, "identity-skill")
            .expect("normalize repo root");

        assert_eq!(
            normalized.file_name().and_then(|n| n.to_str()),
            Some("identity-skill")
        );
        assert!(!repo_root.exists());
    }

    #[test]
    fn repo_root_normalization_slugifies_unsafe_skill_name() {
        let repo = tempfile::tempdir().expect("tempdir");
        let repo_root = repo.path().join("identity-skill-deadbeef");
        std::fs::create_dir_all(&repo_root).expect("create repo root");
        std::fs::write(
            repo_root.join("SKILL.md"),
            "---\nname: My Skill\ndescription: Demo\n---\n",
        )
        .expect("write skill");

        let normalized = SkillService::normalize_extracted_repo_root(&repo_root, "identity-skill")
            .expect("normalize repo root");

        assert_eq!(
            normalized.file_name().and_then(|n| n.to_str()),
            Some("my-skill")
        );
        assert!(!repo_root.exists());
    }

    #[test]
    fn unsafe_skill_name_falls_back_to_repo_name_when_slug_is_empty_or_reserved() {
        assert_eq!(
            SkillService::safe_skill_name_or_fallback("foo/bar", "identity-skill"),
            "foo-bar"
        );
        assert_eq!(
            SkillService::safe_skill_name_or_fallback("中文技能", "identity-skill"),
            "identity-skill"
        );
        assert_eq!(
            SkillService::safe_skill_name_or_fallback("CON", "identity-skill"),
            "identity-skill"
        );
    }

    #[test]
    fn repo_discovery_scans_nested_skills_when_root_metadata_is_invalid() {
        let repo = tempfile::tempdir().expect("tempdir");
        let repo_root = repo.path().join("skills-repo-deadbeef");
        let nested = repo_root.join("skills").join("child");
        std::fs::create_dir_all(&nested).expect("create nested skill");
        std::fs::write(repo_root.join("SKILL.md"), "---\nname: root-only\n---\n")
            .expect("write invalid root skill");
        std::fs::write(
            nested.join("SKILL.md"),
            "---\nname: child\ndescription: Demo\n---\n",
        )
        .expect("write nested skill");

        let skills = SkillService::scan_for_skills(&repo_root, "owner", "repo");

        assert_eq!(skills.len(), 1);
        assert_eq!(skills[0].key, "skills/child");
    }

    #[test]
    #[cfg(unix)]
    fn repo_discovery_skips_symlinked_skill_directories() {
        let repo = tempfile::tempdir().expect("tempdir");
        let repo_root = repo.path().join("skills-repo");
        let skill_dir = repo_root.join("skills").join("demo");
        let agent_dir = repo_root.join(".agents");
        std::fs::create_dir_all(&skill_dir).expect("create skill");
        std::fs::create_dir_all(&agent_dir).expect("create agent dir");
        std::fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: demo\ndescription: Demo\n---\n",
        )
        .expect("write skill");
        std::os::unix::fs::symlink("../skills", agent_dir.join("skills"))
            .expect("create skills symlink");

        let skills = SkillService::scan_for_skills(&repo_root, "owner", "repo");

        assert_eq!(skills.len(), 1);
        assert_eq!(skills[0].key, "skills/demo");
    }

    #[test]
    fn repo_discovery_uses_directory_name_as_root_skill_key() {
        let repo = tempfile::tempdir().expect("tempdir");
        let repo_root = repo.path().join("identity-skill-deadbeef");
        std::fs::create_dir_all(&repo_root).expect("create repo root");
        std::fs::write(
            repo_root.join("SKILL.md"),
            "---\nname: identity-skill\ndescription: Demo\n---\n",
        )
        .expect("write skill");

        let repo_root = SkillService::normalize_extracted_repo_root(&repo_root, "identity-skill")
            .expect("normalize repo root");

        let skills = SkillService::scan_for_skills(&repo_root, "Sac-Y", "identity-skill");

        assert_eq!(skills.len(), 1);
        assert_eq!(skills[0].key, ".");
        assert_eq!(
            skills[0].frontmatter_name.as_deref(),
            Some("identity-skill")
        );
    }

    #[test]
    fn repo_discovery_carries_frontmatter_name_when_it_differs_from_directory() {
        let repo = tempfile::tempdir().expect("tempdir");
        let skill_dir = repo.path().join("skills").join("taste-skill");
        std::fs::create_dir_all(&skill_dir).expect("create skill dir");
        std::fs::write(
            skill_dir.join("SKILL.md"),
            "---\nname: design-taste-frontend\ndescription: Demo\n---\n",
        )
        .expect("write skill");

        let repo_root = SkillService::normalize_extracted_repo_root(repo.path(), "taste-skill")
            .expect("normalize repo root");

        let skills = SkillService::scan_for_skills(&repo_root, "leonxlnx", "taste-skill");

        assert_eq!(skills.len(), 1);
        assert_eq!(skills[0].name, "taste-skill");
        assert_eq!(
            skills[0].frontmatter_name.as_deref(),
            Some("design-taste-frontend")
        );
    }

    #[test]
    fn agent_link_name_uses_directory_leaf() {
        assert_eq!(
            SkillService::agent_link_name(".system/openai-docs"),
            "openai-docs"
        );
        assert_eq!(SkillService::agent_link_name("openai-docs"), "openai-docs");
    }

    #[test]
    #[cfg(unix)]
    fn scan_preserves_agent_links_after_update_stops_between_renames() {
        let root = tempfile::tempdir().unwrap();
        let skill = root.path().join(".agents/skills/demo");
        let link = root.path().join(".claude/skills/demo");
        std::fs::create_dir_all(&skill).unwrap();
        std::fs::create_dir_all(link.parent().unwrap()).unwrap();
        std::fs::write(skill.join("SKILL.md"), "original").unwrap();
        std::os::unix::fs::symlink(&skill, &link).unwrap();
        let backup = skill.with_file_name(".demo.backup.1.2.0");
        std::fs::rename(&skill, &backup).unwrap();
        crate::config::with_test_home(root.path(), || {
            SkillService::scan_filesystem_into(&mut Vec::new(), &PriorHashMap::new()).unwrap();
        });
        std::fs::rename(backup, skill).unwrap();
        assert_eq!(
            std::fs::read_to_string(link.join("SKILL.md")).unwrap(),
            "original"
        );
    }

    #[test]
    #[cfg(unix)]
    fn scan_keeps_foreign_dangling_links_but_cleans_app_owned_ones() {
        let root = tempfile::tempdir().expect("tempdir");
        let home = root.path();
        let demo = home.join(".agents").join("skills").join("demo");
        std::fs::create_dir_all(&demo).expect("create ssot skill");
        std::fs::write(demo.join("SKILL.md"), "# Demo").expect("write skill");

        let claude = home.join(".claude").join("skills");
        std::fs::create_dir_all(&claude).expect("create agent dir");
        let loop_path = home.join(".agents/skills/loop");
        std::os::unix::fs::symlink(&loop_path, &loop_path).unwrap();
        std::os::unix::fs::symlink(home.join("elsewhere").join("notes"), claude.join("foreign"))
            .expect("foreign link");
        std::os::unix::fs::symlink(
            home.join(".agents").join("skills").join("deleted"),
            claude.join("app-owned"),
        )
        .expect("app link");

        crate::config::with_test_home(home, || {
            let mut entries = Vec::new();
            let prior = PriorHashMap::new();
            SkillService::scan_filesystem_into(&mut entries, &prior).unwrap();
            assert!(
                entries.iter().any(|e| e.id == "ssot:demo"),
                "real SSOT skill should be scanned"
            );
        });

        assert!(loop_path.symlink_metadata().is_ok());
        assert!(
            claude.join("foreign").symlink_metadata().is_ok(),
            "foreign dangling link must survive the scan"
        );
        assert!(
            claude.join("app-owned").symlink_metadata().is_err(),
            "app-owned dangling link should be cleaned up"
        );
    }

    #[test]
    #[cfg(unix)]
    fn scan_single_skill_fails_cleanly_for_symlinked_ssot_dir() {
        let root = tempfile::tempdir().expect("tempdir");
        let home = root.path();
        let real = home.join("elsewhere").join("demo");
        std::fs::create_dir_all(&real).expect("create real dir");
        std::fs::write(real.join("SKILL.md"), "# Demo").expect("write skill");
        std::fs::create_dir_all(home.join(".agents").join("skills")).expect("create ssot root");
        std::os::unix::fs::symlink(&real, home.join(".agents").join("skills").join("demo"))
            .expect("symlink ssot entry");

        crate::config::with_test_home(home, || {
            let result = SkillService::scan_single_skill("demo", None);
            assert!(
                result.is_err(),
                "a skill unattributable to SSOT or an agent must error, not panic"
            );
        });
    }

    #[test]
    fn prior_hash_reuse_matches_fresh_scan_and_detects_content_changes() {
        let root = tempfile::tempdir().expect("tempdir");
        let scan_root = root.path().join("skills");
        let skill = scan_root.join("demo");
        std::fs::create_dir_all(&skill).expect("skill dir");
        std::fs::write(skill.join("SKILL.md"), "# Demo").expect("write skill");
        std::fs::write(skill.join("ref.md"), "body").expect("write ref");

        let first = SkillService::scan_skill_root(&skill, &scan_root, None, None).unwrap();
        assert!(first.hash_fingerprint.is_some());

        let prior = prior_hashes(&SkillCache::from_entries(vec![first.clone()]));
        let second = SkillService::scan_skill_root(&skill, &scan_root, None, Some(&prior)).unwrap();
        assert_eq!(second.content_hash, first.content_hash);
        assert_eq!(second.hash_fingerprint, first.hash_fingerprint);

        std::fs::write(skill.join("ref.md"), "changed body").expect("mutate ref");
        let third = SkillService::scan_skill_root(&skill, &scan_root, None, Some(&prior)).unwrap();
        assert_ne!(third.content_hash, first.content_hash);
        assert_ne!(third.hash_fingerprint, first.hash_fingerprint);
        assert_eq!(
            third.content_hash,
            SkillService::compute_content_hash(third.home_path.as_deref().expect("home path"))
        );
    }

    #[test]
    fn content_hash_rejects_trees_beyond_depth_20() {
        let root = tempfile::tempdir().expect("tempdir");
        std::fs::write(root.path().join("SKILL.md"), "# Demo").expect("write skill");
        let mut boundary = root.path().to_path_buf();
        for _ in 0..20 {
            boundary.push("d");
        }
        std::fs::create_dir_all(&boundary).expect("create boundary");
        std::fs::write(boundary.join("file.txt"), "boundary").expect("write boundary");
        let root_path = root.path().to_str().expect("utf-8 temp path");
        assert!(SkillService::compute_content_hash(root_path).is_some());
        std::fs::create_dir(boundary.join("d")).expect("exceed depth cap");
        assert!(SkillService::compute_content_hash(root_path).is_none());
    }

    #[test]
    fn content_hash_matches_the_pinned_cross_runtime_vector() {
        let vector_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../fixtures/local-protocol/content-hash-vector");
        let expected: serde_json::Value = serde_json::from_str(
            &std::fs::read_to_string(
                vector_dir.with_file_name("content-hash-vector-expected.json"),
            )
            .expect("read expected"),
        )
        .expect("parse expected");
        let digest =
            SkillService::compute_content_hash(vector_dir.to_str().expect("utf-8 fixture path"))
                .expect("hash fixture tree");
        assert_eq!(
            digest,
            expected["expectedDigests"][if cfg!(windows) { "windows" } else { "unix" }]
                .as_str()
                .expect("platform digest field"),
            "the cache content hash must match the vector pinned in fixtures/local-protocol"
        );
    }

    #[test]
    fn is_app_temp_dir_matches_temp_backup_but_not_namespaces() {
        assert!(SkillService::is_app_temp_dir(".demo.install.abc"));
        assert!(SkillService::is_app_temp_dir(".demo.update.abc"));
        assert!(SkillService::is_app_temp_dir(".demo.backup.123.0"));
        assert!(!SkillService::is_app_temp_dir(".system"));
        assert!(!SkillService::is_app_temp_dir(".claude"));
        assert!(!SkillService::is_app_temp_dir("demo"));
    }

    #[test]
    fn create_link_to_target_uses_flat_agent_link_name_for_nested_skill() {
        let dir = tempfile::tempdir().expect("tempdir");
        let target_path = dir
            .path()
            .join("openai")
            .join("skills")
            .join(".system")
            .join("openai-docs");
        std::fs::create_dir_all(&target_path).expect("create target");

        let symlink_path = dir
            .path()
            .join(".opencode")
            .join("skills")
            .join(SkillService::agent_link_name(".system/openai-docs"));

        SkillService::create_link_to_target(&target_path, &symlink_path).expect("create link");

        assert!(symlink_path.parent().expect("parent").is_dir());
        assert_eq!(
            symlink_path.file_name().and_then(|name| name.to_str()),
            Some("openai-docs")
        );
        assert!(!dir
            .path()
            .join(".opencode")
            .join("skills")
            .join(".system")
            .exists());
        assert!(is_symlink_or_junction(&symlink_path));
        assert!(symlink_target_matches(&symlink_path, &target_path));
    }

    #[test]
    fn staged_agent_link_removal_rolls_back_all_agents_and_ignores_real_directories() {
        let root = tempfile::tempdir().expect("tempdir");
        let first_agent = root.path().join("first-agent/skills");
        let second_agent = root.path().join("second-agent/skills");
        let first_target = root.path().join("targets/first");
        let second_target = root.path().join("targets/second");
        std::fs::create_dir_all(&first_target).unwrap();
        std::fs::create_dir_all(&second_target).unwrap();
        std::fs::create_dir_all(first_agent.join("local-skill")).unwrap();
        let first_link = first_agent.join("first");
        let second_link = second_agent.join("second");
        SkillService::create_link_to_target(&first_target, &first_link).unwrap();
        SkillService::create_link_to_target(&second_target, &second_link).unwrap();

        let staged = SkillService::stage_agent_symlink_removal_in_dirs_for_test(
            &[first_agent.clone(), second_agent],
            &[first_target.clone(), second_target.clone()],
        )
        .unwrap();

        assert!(std::fs::symlink_metadata(&first_link).is_err());
        assert!(std::fs::symlink_metadata(&second_link).is_err());
        assert!(first_agent.join("local-skill").is_dir());

        staged.rollback().unwrap();

        assert!(symlink_target_matches(&first_link, &first_target));
        assert!(symlink_target_matches(&second_link, &second_target));
        assert!(first_agent.join("local-skill").is_dir());
    }

    #[test]
    fn staged_agent_link_removal_restores_earlier_links_when_a_later_move_fails() {
        let root = tempfile::tempdir().expect("tempdir");
        let first_agent = root.path().join("first-agent/skills");
        let second_agent = root.path().join("second-agent/skills");
        let first_target = root.path().join("targets/first");
        let second_target = root.path().join("targets/second");
        std::fs::create_dir_all(&first_target).unwrap();
        std::fs::create_dir_all(&second_target).unwrap();
        let first_link = first_agent.join("first");
        let second_link = second_agent.join("second");
        SkillService::create_link_to_target(&first_target, &first_link).unwrap();
        SkillService::create_link_to_target(&second_target, &second_link).unwrap();
        let mut moves = 0;

        let result = SkillService::stage_agent_symlink_removal_in_dirs_with(
            &[first_agent, second_agent],
            &[first_target.clone(), second_target.clone()],
            |source, destination| {
                moves += 1;
                if moves == 2 {
                    return Err(std::io::Error::new(
                        std::io::ErrorKind::PermissionDenied,
                        "injected move failure",
                    ));
                }
                std::fs::rename(source, destination)
            },
        );

        assert!(result.is_err());
        assert!(symlink_target_matches(&first_link, &first_target));
        assert!(symlink_target_matches(&second_link, &second_target));
    }

    #[test]
    fn link_cleanup_refuses_a_replacement_directory() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("demo");
        std::fs::create_dir(&path).unwrap();
        std::fs::write(path.join("notes"), "mine").unwrap();
        assert!(SkillService::remove_link(&path).is_err());
        assert_eq!(std::fs::read_to_string(path.join("notes")).unwrap(), "mine");
    }

    #[test]
    fn staged_agent_link_removal_reports_a_missing_backup() {
        let root = tempfile::tempdir().expect("tempdir");
        let agent_dir = root.path().join("agent/skills");
        let target = root.path().join("target");
        std::fs::create_dir_all(&target).unwrap();
        let link = agent_dir.join("demo");
        SkillService::create_link_to_target(&target, &link).unwrap();
        let staged = SkillService::stage_agent_symlink_removal_in_dirs_for_test(
            &[agent_dir],
            std::slice::from_ref(&target),
        )
        .unwrap();
        let backup = staged.moved_links[0].1.clone();
        SkillService::remove_link(&backup).unwrap();

        let error = staged.rollback().unwrap_err().to_string();

        assert!(error.contains("staged backup is missing"));
        assert!(error.contains("Backups retained at"));
        assert!(std::fs::symlink_metadata(&link).is_err());
        assert!(target.is_dir());
    }

    #[test]
    fn committed_agent_link_removal_deletes_links_without_deleting_targets() {
        let root = tempfile::tempdir().expect("tempdir");
        let agent_dir = root.path().join("agent/skills");
        let target = root.path().join("target");
        std::fs::create_dir_all(&target).unwrap();
        let link = agent_dir.join("demo");
        SkillService::create_link_to_target(&target, &link).unwrap();

        let staged = SkillService::stage_agent_symlink_removal_in_dirs_for_test(
            &[agent_dir],
            std::slice::from_ref(&target),
        )
        .unwrap();
        staged.commit();

        assert!(std::fs::symlink_metadata(&link).is_err());
        assert!(target.is_dir());
    }

    #[test]
    fn staging_collects_only_app_owned_links_and_counts_skipped() {
        let root = tempfile::tempdir().expect("tempdir");
        let agent_dir = root.path().join("openclaw/skills");
        let home = root.path().join("agents-store/mine");
        let foreign = root.path().join("foreign/thing");
        std::fs::create_dir_all(&agent_dir).unwrap();
        std::fs::create_dir_all(&home).unwrap();
        std::fs::create_dir_all(&foreign).unwrap();
        SkillService::create_link_to_target(&home, &agent_dir.join("mine")).unwrap();
        SkillService::create_link_to_target(&foreign, &agent_dir.join("theirs")).unwrap();

        let staged = SkillService::stage_agent_symlink_removal_in_dirs_for_test(
            std::slice::from_ref(&agent_dir),
            std::slice::from_ref(&home),
        )
        .unwrap();

        assert_eq!(staged.moved_links.len(), 1);
        assert_eq!(staged.skipped_unowned_links, 1);
        assert!(std::fs::symlink_metadata(agent_dir.join("mine")).is_err());
        assert!(std::fs::symlink_metadata(agent_dir.join("theirs")).is_ok());

        staged.rollback().unwrap();

        assert!(symlink_target_matches(&agent_dir.join("mine"), &home));
        assert!(std::fs::symlink_metadata(agent_dir.join("theirs")).is_ok());
    }

    #[test]
    #[cfg(unix)]
    fn staging_stages_dangling_link_pointing_at_known_home() {
        let root = tempfile::tempdir().expect("tempdir");
        let agent_dir = root.path().join("openclaw/skills");
        std::fs::create_dir_all(&agent_dir).unwrap();
        let home = root.path().join("agents-store/gone");
        std::os::unix::fs::symlink(&home, agent_dir.join("gone")).unwrap();

        let staged = SkillService::stage_agent_symlink_removal_in_dirs_for_test(
            std::slice::from_ref(&agent_dir),
            std::slice::from_ref(&home),
        )
        .unwrap();

        assert_eq!(staged.moved_links.len(), 1);
        staged.rollback().unwrap();
        assert!(raw_symlink_target_matches(&agent_dir.join("gone"), &home));
    }

    #[test]
    #[cfg(unix)]
    fn is_app_owned_link_classifies_by_ssot_prefix_and_known_home() {
        let root = tempfile::tempdir().expect("tempdir");
        let ssot_root = root.path().join("agents-store");
        let home = root.path().join("hermes/skills/foo");
        let dir = root.path().join("links");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir_all(&home).unwrap();
        std::os::unix::fs::symlink(ssot_root.join("pdf-tools"), dir.join("ssot")).unwrap();
        std::os::unix::fs::symlink(&home, dir.join("local")).unwrap();
        std::os::unix::fs::symlink(root.path().join("elsewhere"), dir.join("foreign")).unwrap();

        assert!(super::is_app_owned_link(
            &dir.join("ssot"),
            &ssot_root,
            std::slice::from_ref(&home)
        ));
        assert!(super::is_app_owned_link(
            &dir.join("local"),
            &ssot_root,
            std::slice::from_ref(&home)
        ));
        assert!(!super::is_app_owned_link(
            &dir.join("foreign"),
            &ssot_root,
            std::slice::from_ref(&home)
        ));
        assert!(!super::is_app_owned_link(
            &dir.join("local"),
            &ssot_root,
            &[]
        ));
    }

    #[test]
    #[cfg(unix)]
    fn rollback_reports_recreated_link_collision() {
        let root = tempfile::tempdir().expect("tempdir");
        let agent_dir = root.path().join("openclaw/skills");
        let home = root.path().join("agents-store/mine");
        std::fs::create_dir_all(&agent_dir).unwrap();
        std::fs::create_dir_all(&home).unwrap();
        SkillService::create_link_to_target(&home, &agent_dir.join("mine")).unwrap();

        let staged = SkillService::stage_agent_symlink_removal_in_dirs_for_test(
            std::slice::from_ref(&agent_dir),
            std::slice::from_ref(&home),
        )
        .unwrap();
        let backup = staged.moved_links[0].1.clone();
        SkillService::create_link_to_target(&home, &agent_dir.join("mine")).unwrap();

        let error = staged.rollback().unwrap_err().to_string();

        assert!(error.contains("destination now exists"), "{error}");
        assert!(error.contains(&backup.parent().unwrap().display().to_string()));
        assert!(symlink_target_matches(&backup, &home));
        assert!(symlink_target_matches(&agent_dir.join("mine"), &home));
    }

    #[test]
    #[cfg(unix)]
    fn symlink_target_state_treats_dangling_link_as_unknown() {
        let dir = tempfile::tempdir().expect("tempdir");
        let link_path = dir.path().join("imagegen");
        let missing_target = dir.path().join("missing-target");
        let expected_target = dir.path().join("expected-target");

        std::os::unix::fs::symlink(&missing_target, &link_path).expect("create dangling symlink");

        assert_eq!(
            symlink_target_state(&link_path, &expected_target),
            LinkTargetState::Unknown
        );
    }

    #[test]
    #[cfg(unix)]
    fn toggle_symlink_does_not_remove_dangling_unknown_link() {
        let dir = tempfile::tempdir().expect("tempdir");
        let link_path = dir.path().join("imagegen");
        let missing_target = dir.path().join("missing-target");
        let expected_target = dir.path().join("expected-target");

        std::os::unix::fs::symlink(&missing_target, &link_path).expect("create dangling symlink");

        if symlink_target_state(&link_path, &expected_target) == LinkTargetState::Matches {
            SkillService::remove_link(&link_path).expect("remove link");
        }

        assert!(is_symlink_or_junction(&link_path));
    }

    #[test]
    fn discoverable_classification_reports_available_when_cache_is_empty() {
        let cache = SkillCache::empty();
        let lock = SkillLock {
            extra: Default::default(),
            version: SUPPORTED_LOCK_VERSION,
            skills: Default::default(),
            dismissed: serde_json::json!({}),
        };

        let (status, installed_id) = SkillService::classify_discoverable_skill(
            &cache,
            &lock,
            "recap",
            ".codex/skills/recap",
            "anthropics",
            "skills",
            None,
        );

        assert_eq!(status, DiscoverableSkillInstallStatus::Available);
        assert_eq!(installed_id, None);
    }

    #[test]
    fn discoverable_classification_uses_repo_path_for_installed_match() {
        let cache = SkillCache::from_entries(vec![test_cache_entry(
            "repo:anthropics/skills:recap",
            "recap",
            "anthropics",
            "skills",
        )]);
        let mut lock = SkillLock {
            extra: Default::default(),
            version: SUPPORTED_LOCK_VERSION,
            skills: Default::default(),
            dismissed: serde_json::json!({}),
        };
        lock.skills.insert(
            "recap".to_string(),
            test_lock_entry("anthropics/skills", ".claude/skills/recap"),
        );

        let (installed_status, installed_id) = SkillService::classify_discoverable_skill(
            &cache,
            &lock,
            "recap",
            ".claude/skills/recap",
            "anthropics",
            "skills",
            None,
        );
        let (conflict_status, conflict_id) = SkillService::classify_discoverable_skill(
            &cache,
            &lock,
            "recap",
            ".codex/skills/recap",
            "anthropics",
            "skills",
            None,
        );

        assert_eq!(installed_status, DiscoverableSkillInstallStatus::Installed);
        assert_eq!(
            installed_id.as_deref(),
            Some("repo:anthropics/skills:recap")
        );
        assert_eq!(conflict_status, DiscoverableSkillInstallStatus::Conflict);
        assert_eq!(conflict_id, None);
    }

    #[test]
    fn discoverable_classification_matches_legacy_root_install_by_root_lock_path() {
        let cache = SkillCache::from_entries(vec![test_cache_entry(
            "repo:owner/repo:legacy-root",
            "repo-deadbeef",
            "owner",
            "repo",
        )]);
        let mut lock = SkillLock {
            extra: Default::default(),
            version: SUPPORTED_LOCK_VERSION,
            skills: Default::default(),
            dismissed: serde_json::json!({}),
        };
        for lock_path in ["", ".", "SKILL.md", "./SKILL.md"] {
            lock.skills.insert(
                "repo-deadbeef".to_string(),
                test_lock_entry("owner/repo", lock_path),
            );

            let (status, installed_id) = SkillService::classify_discoverable_skill(
                &cache, &lock, "repo", ".", "owner", "repo", None,
            );

            assert_eq!(status, DiscoverableSkillInstallStatus::Installed);
            assert_eq!(installed_id.as_deref(), Some("repo:owner/repo:legacy-root"));
        }
    }

    #[test]
    fn discoverable_classification_ignores_external_imports() {
        let mut external = test_cache_entry("external:demo", "demo", "owner", "repo");
        external.origin = "external".to_string();
        let cache = SkillCache::from_entries(vec![external]);
        let lock = SkillLock {
            extra: Default::default(),
            version: SUPPORTED_LOCK_VERSION,
            skills: Default::default(),
            dismissed: serde_json::json!({}),
        };

        let (status, installed_id) = SkillService::classify_discoverable_skill(
            &cache, &lock, "demo", "demo", "owner", "repo", None,
        );

        assert_eq!(status, DiscoverableSkillInstallStatus::Available);
        assert_eq!(installed_id, None);
    }

    #[test]
    fn visible_local_scope_includes_ssot_external_and_visible_agent_home() {
        let mut visible_agents = std::collections::HashMap::new();
        visible_agents.insert("claude-code".to_string(), true);
        visible_agents.insert("codex".to_string(), false);

        let ssot = test_cache_entry("ssot:demo", "demo", "owner", "repo");
        let mut visible_agent = test_cache_entry("agent:claude-code:demo", "demo", "owner", "repo");
        visible_agent.origin = "agent".to_string();
        visible_agent.home_agent = Some("claude-code".to_string());
        let mut hidden_agent = test_cache_entry("agent:codex:demo", "demo", "owner", "repo");
        hidden_agent.origin = "agent".to_string();
        hidden_agent.home_agent = Some("codex".to_string());
        let mut external = test_cache_entry("external:demo", "demo", "owner", "repo");
        external.origin = "external".to_string();

        assert!(SkillService::is_visible_local_skill(
            &ssot,
            &visible_agents,
            false
        ));
        assert!(SkillService::is_visible_local_skill(
            &visible_agent,
            &visible_agents,
            false
        ));
        assert!(!SkillService::is_visible_local_skill(
            &hidden_agent,
            &visible_agents,
            false
        ));
        assert!(!SkillService::is_visible_local_skill(
            &external,
            &visible_agents,
            false
        ));
        assert!(SkillService::is_visible_local_skill(
            &external,
            &visible_agents,
            true
        ));
    }

    fn test_cache_entry(
        id: &str,
        directory: &str,
        repo_owner: &str,
        repo_name: &str,
    ) -> SkillCacheEntry {
        SkillCacheEntry {
            id: id.to_string(),
            name: directory.to_string(),
            yaml_name: None,
            description: None,
            directory: directory.to_string(),
            repo_owner: Some(repo_owner.to_string()),
            repo_name: Some(repo_name.to_string()),
            source_url: Some(format!("https://github.com/{repo_owner}/{repo_name}")),
            origin: "ssot".to_string(),
            home_path: None,
            content_hash: None,
            hash_fingerprint: None,
            home_agent: None,
            apps: Default::default(),
            plugin_source: None,
            installed_at: 0,
            updated_at: 0,
        }
    }

    fn set_plugin_discovery(enabled: bool) {
        crate::persistence::Settings {
            values: [("plugins_discovery_enabled".to_string(), enabled.to_string())]
                .into_iter()
                .collect(),
        }
        .save()
        .unwrap();
    }

    #[test]
    fn cache_batch_commit_restores_memory_when_persistence_fails() {
        let original = test_cache_entry("ssot:original", "original", "owner", "repo");
        let added = test_cache_entry("ssot:added", "added", "owner", "repo");
        let mut cache = SkillCache::from_entries(vec![original]);

        let result = commit_cache_entries(&mut cache, vec![added], |_| {
            Err(AppError::Cli("save failed".to_string()))
        });

        assert!(result.is_err());
        assert!(cache.find_by_id("ssot:original").is_some());
        assert!(cache.find_by_id("ssot:added").is_none());
    }

    #[test]
    fn cache_batch_commit_persists_all_entries_once() {
        let mut cache = SkillCache::empty();
        let entries = vec![
            test_cache_entry("ssot:first", "first", "owner", "repo"),
            test_cache_entry("ssot:second", "second", "owner", "repo"),
        ];
        let mut saves = 0;

        commit_cache_entries(&mut cache, entries, |_| {
            saves += 1;
            Ok(())
        })
        .unwrap();

        assert_eq!(saves, 1);
        assert!(cache.find_by_id("ssot:first").is_some());
        assert!(cache.find_by_id("ssot:second").is_some());
    }

    #[test]
    fn cache_batch_removal_persists_once_for_all_ids() {
        let mut cache = SkillCache::from_entries(vec![
            test_cache_entry("ssot:first", "first", "owner", "repo"),
            test_cache_entry("ssot:second", "second", "owner", "repo"),
            test_cache_entry("ssot:third", "third", "owner", "repo"),
        ]);
        let mut saves = 0;

        commit_cache_removal(
            &mut cache,
            &["ssot:first".to_string(), "ssot:second".to_string()],
            |_| {
                saves += 1;
                Ok(())
            },
        )
        .unwrap();

        assert_eq!(saves, 1);
        assert!(cache.find_by_id("ssot:first").is_none());
        assert!(cache.find_by_id("ssot:second").is_none());
        assert!(cache.find_by_id("ssot:third").is_some());
    }

    #[test]
    fn cache_batch_removal_restores_memory_when_persistence_fails() {
        let kept = test_cache_entry("ssot:kept", "kept", "owner", "repo");
        let removed = test_cache_entry("ssot:removed", "removed", "owner", "repo");
        let mut cache = SkillCache::from_entries(vec![kept, removed]);

        let result = commit_cache_removal(&mut cache, &["ssot:removed".to_string()], |_| {
            Err(AppError::Cli("save failed".to_string()))
        });

        assert!(result.is_err());
        assert!(cache.find_by_id("ssot:kept").is_some());
        assert!(cache.find_by_id("ssot:removed").is_some());
    }

    #[tokio::test]
    async fn installed_skill_refresh_waits_for_an_active_cache_refresh() {
        let cache = RwLock::new(SkillCache::empty());
        let metadata = RwLock::new(MetadataStore {
            entries: HashMap::new(),
        });
        let refresh_lock = tokio::sync::Mutex::new(());
        let guard = refresh_lock.lock().await;

        let blocked = tokio::time::timeout(
            std::time::Duration::from_millis(20),
            SkillService::refresh_installed_skills(
                &cache,
                &metadata,
                &refresh_lock,
                vec!["missing-skill-for-refresh-lock-test".to_string()],
            ),
        )
        .await;
        assert!(blocked.is_err());

        drop(guard);
        let result = tokio::time::timeout(
            std::time::Duration::from_secs(1),
            SkillService::refresh_installed_skills(
                &cache,
                &metadata,
                &refresh_lock,
                vec!["missing-skill-for-refresh-lock-test".to_string()],
            ),
        )
        .await
        .expect("refresh should proceed after the lock is released");
        assert!(result.is_err());
    }

    fn test_lock_entry(source: &str, skill_path: &str) -> SkillLockEntry {
        SkillLockEntry {
            extra: Default::default(),
            source: Some(source.to_string()),
            source_type: Some("github".to_string()),
            source_url: Some(format!("https://github.com/{source}")),
            branch: None,
            skill_path: Some(skill_path.to_string()),
            skill_folder_hash: None,
            installed_at: None,
            updated_at: None,
            commit_sha: None,
            content_digest: None,
        }
    }

    fn managed_skill(root: &Path, origin: &str) -> ManagedSkill {
        let mut entry = test_cache_entry("skill-1", "skill-1", "owner", "repo");
        entry.origin = origin.to_string();
        entry.home_path = Some(root.to_string_lossy().to_string());
        let cache = SkillCache::from_entries(vec![entry]);
        ManagedSkill::resolve(&cache, "skill-1", false).expect("resolve managed skill")
    }

    #[test]
    fn managed_skill_rejects_untrusted_relative_paths() {
        let dir = tempfile::tempdir().expect("tempdir");
        let skill = managed_skill(dir.path(), "ssot");

        for path in ["../secret", "/tmp/secret", "C:\\secret", "a\\b", "a\0b"] {
            assert!(skill.existing_path(path).is_err(), "accepted {path:?}");
        }
    }

    #[test]
    fn managed_skill_allows_paths_inside_root() {
        let dir = tempfile::tempdir().expect("tempdir");
        let nested = dir.path().join("references");
        std::fs::create_dir(&nested).expect("create nested");
        std::fs::write(nested.join("guide.md"), "guide").expect("write guide");
        let skill = managed_skill(dir.path(), "ssot");

        assert_eq!(
            skill.existing_path("references/guide.md").unwrap(),
            nested.join("guide.md").canonicalize().unwrap()
        );
        assert_eq!(
            skill.writable_path("references/new.md").unwrap(),
            dir.path().canonicalize().unwrap().join("references/new.md")
        );
    }

    #[test]
    fn external_managed_skill_is_read_only() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut entry = test_cache_entry("skill-1", "skill-1", "owner", "repo");
        entry.origin = "external".to_string();
        entry.home_path = Some(dir.path().to_string_lossy().to_string());
        let cache = SkillCache::from_entries(vec![entry]);

        assert!(ManagedSkill::resolve(&cache, "skill-1", false).is_ok());
        assert!(ManagedSkill::resolve(&cache, "skill-1", true).is_err());
    }

    #[test]
    #[cfg(unix)]
    fn managed_skill_rejects_symlink_escape() {
        let skill_dir = tempfile::tempdir().expect("skill tempdir");
        let outside = tempfile::tempdir().expect("outside tempdir");
        let secret = outside.path().join("secret.txt");
        std::fs::write(&secret, "secret").expect("write secret");
        std::os::unix::fs::symlink(&secret, skill_dir.path().join("secret.txt"))
            .expect("create symlink");
        let skill = managed_skill(skill_dir.path(), "ssot");

        assert!(skill.existing_path("secret.txt").is_err());
        assert!(skill.writable_path("secret.txt").is_err());
    }

    #[test]
    fn extract_frontmatter_strips_leading_bom() {
        let body = "---\nname: demo\ndescription: hi\n---\nbody";
        let bom_body = format!("\u{feff}{body}");

        assert_eq!(
            SkillService::extract_frontmatter(&bom_body),
            SkillService::extract_frontmatter(body)
        );
        assert_eq!(
            SkillService::extract_frontmatter(&bom_body),
            Some("name: demo\ndescription: hi".to_string())
        );
    }

    #[test]
    fn extract_frontmatter_preserves_dashes_in_values() {
        let fields = "description: Use --- to separate\r\nname: demo";
        assert_eq!(
            SkillService::extract_frontmatter(&format!("---\r\n{fields}\r\n---\r\nbody")),
            Some(fields.to_string())
        );
    }

    #[test]
    fn extract_frontmatter_without_bom_unchanged() {
        assert_eq!(
            SkillService::extract_frontmatter("---\nname: demo\n---\nbody"),
            Some("name: demo".to_string())
        );
        assert_eq!(
            SkillService::extract_frontmatter("\u{feff}# no frontmatter"),
            None
        );
        assert_eq!(
            SkillService::extract_frontmatter("---\u{feff}\nname: demo\n---\nbody"),
            Some("\u{feff}\nname: demo".to_string())
        );
    }

    #[test]
    fn discover_caps_results_after_selecting_the_subtree() {
        let tmp = tempfile::tempdir().unwrap();
        config::with_test_home(tmp.path(), || {
            let zip_path = CliService::cache_zip_path("owner", "subtrees", None);
            std::fs::create_dir_all(zip_path.parent().unwrap()).unwrap();
            let mut zip = zip::ZipWriter::new(std::fs::File::create(zip_path).unwrap());
            for folder in ["plugins/tool", "plugins/toolbox"] {
                zip.start_file(
                    format!("subtrees-main/{folder}/SKILL.md"),
                    zip::write::SimpleFileOptions::default(),
                )
                .unwrap();
                std::io::Write::write_all(&mut zip, b"---\nname: demo\n---\n").unwrap();
            }
            zip.finish().unwrap();

            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            rt.block_on(async {
                let (first, total) = SkillService::discover_from_repo_capped(
                    "owner", "subtrees", None, 1, None, false, None,
                )
                .await
                .unwrap();
                assert_eq!(total, 2);
                let target = if first[0].key == "plugins/tool" {
                    "plugins/toolbox"
                } else {
                    "plugins/tool"
                };
                let (scoped, total) = SkillService::discover_from_repo_capped(
                    "owner",
                    "subtrees",
                    None,
                    1,
                    Some(target),
                    false,
                    None,
                )
                .await
                .unwrap();
                assert_eq!(total, 1);
                assert_eq!(scoped[0].key, target);
            });
        });
    }

    #[test]
    fn discover_rejects_archive_scale_limits_before_extraction() {
        let tmp = tempfile::tempdir().unwrap();
        let zip_bytes = {
            let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
            let options = zip::write::SimpleFileOptions::default();
            for i in 0..=(crate::config::MAX_EXTRACT_FILES as u32) {
                writer.start_file(format!("f-{i}"), options).unwrap();
                std::io::Write::write_all(&mut writer, &[]).unwrap();
            }
            writer.finish().unwrap().into_inner()
        };
        config::with_test_home(tmp.path(), || {
            let cache_path = CliService::cache_zip_path("bomb-owner", "flood-repo", None);
            std::fs::create_dir_all(cache_path.parent().unwrap()).unwrap();
            std::fs::write(&cache_path, zip_bytes).unwrap();

            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            let result = rt.block_on(SkillService::discover_from_repo(
                "bomb-owner",
                "flood-repo",
                None,
                None,
                false,
                None,
            ));
            let err = result.unwrap_err();
            assert!(
                err.to_string().contains("exceeding the limit"),
                "expected scale-limit rejection, got: {err}"
            );
        });
    }

    #[test]
    fn reload_metadata_pulls_disk_state_into_memory() {
        let tmp = tempfile::tempdir().unwrap();
        config::with_test_home(tmp.path(), || {
            MetadataStore {
                entries: HashMap::from([(
                    "ssot:demo".to_string(),
                    SkillMetadata {
                        starred: true,
                        is_mine: false,
                    },
                )]),
            }
            .save()
            .unwrap();

            let metadata = RwLock::new(MetadataStore {
                entries: HashMap::new(),
            });
            SkillService::reload_metadata(&metadata).unwrap();
            assert!(metadata.read().unwrap().get("ssot:demo").starred);
        });
    }

    #[test]
    #[ignore = "read-only local plugin scan timing; run explicitly"]
    fn plugin_scan_local_performance() {
        let snapshot: Vec<_> = config::agents()
            .iter()
            .cloned()
            .map(|mut agent| {
                agent.skills_dir = config::agent_skills_dir(&agent);
                agent
            })
            .collect();
        let tmp = tempfile::tempdir().unwrap();
        config::with_test_home(tmp.path(), || {
            set_plugin_discovery(true);
            config::with_agent_snapshot(std::sync::Arc::new(snapshot), || {
                let mut timings = Vec::new();
                for _ in 0..7 {
                    let started = std::time::Instant::now();
                    let mut entries = Vec::new();
                    SkillService::scan_plugin_skills_into(&mut entries);
                    timings.push(started.elapsed().as_secs_f64() * 1000.0);
                    println!(
                        "plugin entries={}, scan_ms={:.2}",
                        entries.len(),
                        timings.last().unwrap()
                    );
                }
                timings.sort_by(f64::total_cmp);
                println!(
                    "plugin scan median_ms={:.2}, max_ms={:.2}",
                    timings[3], timings[6]
                );
            });
        });
    }

    #[test]
    fn plugin_discovery_walks_agent_homes_with_one_generic_rule() {
        let tmp = tempfile::tempdir().unwrap();
        crate::config::with_test_home(tmp.path(), || {
            set_plugin_discovery(true);
            let skills_dir = tmp.path().join("custom-tool/skills");
            let home = tmp.path().join("custom-tool");
            std::fs::create_dir_all(&skills_dir).unwrap();

            std::fs::create_dir_all(home.join("marketplace/skills/beta")).unwrap();
            std::fs::write(home.join("marketplace/skills/beta/SKILL.md"), "# beta").unwrap();
            std::fs::create_dir_all(home.join("bundled/skills/grok-like")).unwrap();
            std::fs::write(home.join("bundled/skills/grok-like/SKILL.md"), "# grok").unwrap();
            std::fs::create_dir_all(home.join("connectors/connector-one/skills")).unwrap();
            std::fs::write(
                home.join("connectors/connector-one/skills/SKILL.md"),
                "# connector",
            )
            .unwrap();
            for copy in ["cache/mp/plug/1.0.0", "cache/mp/plug/0.9.0"] {
                std::fs::create_dir_all(home.join(copy).join("skills/alpha")).unwrap();
                std::fs::write(home.join(copy).join("skills/alpha/SKILL.md"), "# alpha").unwrap();
            }
            std::fs::create_dir_all(home.join("node_modules/pkg")).unwrap();
            std::fs::write(home.join("node_modules/pkg/SKILL.md"), "# junk").unwrap();
            std::fs::create_dir_all(skills_dir.join("flat")).unwrap();
            std::fs::write(skills_dir.join("flat/SKILL.md"), "# flat").unwrap();

            crate::config::publish_agents(crate::persistence::agents::AgentRegistry {
                version: 1,
                agents: vec![crate::persistence::agents::CustomAgent {
                    id: "dsh-test-agent".into(),
                    label: "Test Agent".into(),
                    skills_dir: skills_dir.canonicalize().unwrap(),
                }],
            });

            let mut entries = Vec::new();
            SkillService::scan_plugin_skills_into(&mut entries);

            let names = |needle: &str| entries.iter().filter(|e| e.id.contains(needle)).count();
            assert_eq!(names("marketplace/skills/beta"), 1);
            assert_eq!(names("bundled/skills/grok-like"), 1);
            assert_eq!(names("connectors/connector-one/skills"), 1);
            assert_eq!(names("skills/alpha"), 1);
            assert!(!entries.iter().any(|e| e.id.contains("node_modules")));
            assert!(!entries.iter().any(|e| e.id.contains("skills/flat")));
            assert!(
                entries
                    .iter()
                    .all(|e| e.origin == "plugin"
                        && e.home_agent.as_deref() == Some("dsh-test-agent"))
            );
        });
    }

    #[test]
    fn plugin_duplicate_names_keep_newest_copy() {
        let base = std::time::SystemTime::UNIX_EPOCH;
        let mk = |agent: &str, name: &str, secs: u64| DiscoveredPlugin {
            agent_id: agent.to_string(),
            name: name.to_string(),
            mtime: base + std::time::Duration::from_secs(secs),
            path: PathBuf::from(format!("/{agent}/{name}")),
        };

        let kept = keep_newest_duplicates(vec![
            mk("agent-a", "alpha", 100),
            mk("agent-a", "alpha", 300),
            mk("agent-a", "beta", 100),
            mk("agent-b", "alpha", 50),
        ]);

        let mut names: Vec<(String, String)> = kept
            .iter()
            .map(|p| (p.agent_id.clone(), p.name.clone()))
            .collect();
        names.sort();
        assert_eq!(
            names,
            vec![
                ("agent-a".to_string(), "alpha".to_string()),
                ("agent-a".to_string(), "beta".to_string()),
                ("agent-b".to_string(), "alpha".to_string()),
            ]
        );
        let alpha = kept
            .iter()
            .find(|p| p.agent_id == "agent-a" && p.name == "alpha")
            .unwrap();
        assert_eq!(alpha.mtime, base + std::time::Duration::from_secs(300));
    }

    #[test]
    fn plugin_discovery_respects_the_feature_switch() {
        let tmp = tempfile::tempdir().unwrap();
        crate::config::with_test_home(tmp.path(), || {
            let home = tmp.path().join(".claude");
            std::fs::create_dir_all(home.join("plugins/marketplaces/repo/skills/beta")).unwrap();
            std::fs::write(
                home.join("plugins/marketplaces/repo/skills/beta/SKILL.md"),
                "# beta",
            )
            .unwrap();

            let mut entries = Vec::new();
            SkillService::scan_plugin_skills_into(&mut entries);
            assert!(entries.is_empty());

            set_plugin_discovery(true);
            let mut entries = Vec::new();
            SkillService::scan_plugin_skills_into(&mut entries);
            assert_eq!(entries.len(), 1);

            set_plugin_discovery(false);
            let mut entries = Vec::new();
            SkillService::scan_plugin_skills_into(&mut entries);
            assert!(entries.is_empty());
        });
    }

    #[test]
    fn symlink_status_only_checks_the_requested_skill() {
        let tmp = tempfile::tempdir().unwrap();
        crate::config::with_test_home(tmp.path(), || {
            let cache = SkillCache::from_entries(vec![
                test_cache_entry("one", "one", "o", "r"),
                test_cache_entry("two", "two", "o", "r"),
            ]);
            let settings = crate::persistence::Settings {
                values: Default::default(),
            };
            let rows = SkillService::get_symlink_status(&cache, &settings, "two");
            assert!(!rows.is_empty());
            assert!(rows.iter().all(|row| row.skill_id == "two"));
            assert!(SkillService::get_symlink_status(&cache, &settings, "missing").is_empty());
        });
    }

    #[test]
    fn plugin_skills_stay_outside_conflict_scope_and_refuse_writes() {
        let tmp = tempfile::tempdir().unwrap();
        crate::config::with_test_home(tmp.path(), || {
            set_plugin_discovery(true);
            let skill_dir = tmp
                .path()
                .join(".claude/plugins/marketplaces/repo/skills/beta");
            std::fs::create_dir_all(&skill_dir).unwrap();
            std::fs::write(skill_dir.join("SKILL.md"), "# beta").unwrap();

            let mut entries = Vec::new();
            SkillService::scan_plugin_skills_into(&mut entries);
            assert_eq!(entries.len(), 1);
            let entry = entries.remove(0);

            let visible_agents = HashMap::from([("claude-code".to_string(), true)]);
            assert!(!SkillService::is_visible_local_skill(
                &entry,
                &visible_agents,
                false
            ));

            let cache = crate::persistence::SkillCache::from_entries(vec![entry.clone()]);
            let error = ManagedSkill::resolve(&cache, &entry.id, true)
                .expect_err("plugin writes must be refused");
            assert!(error.to_string().contains("read-only"));
            ManagedSkill::resolve(&cache, &entry.id, false).expect("read resolve");
        });
    }

    #[test]
    fn plugin_duplicate_names_collapse_even_when_mtimes_tie() {
        let tie = std::time::UNIX_EPOCH + std::time::Duration::from_secs(100);
        let mk = |path: &str| DiscoveredPlugin {
            agent_id: "agent-a".to_string(),
            name: "alpha".to_string(),
            mtime: tie,
            path: PathBuf::from(path),
        };

        let kept = keep_newest_duplicates(vec![mk("/z/alpha"), mk("/a/alpha")]);
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].path, PathBuf::from("/a/alpha"));
    }

    #[test]
    fn plugin_skills_stay_out_of_symlink_status() {
        let tmp = tempfile::tempdir().unwrap();
        crate::config::with_test_home(tmp.path(), || {
            let mut entry = test_cache_entry("plugin:claude-code:plugins/x", "plugins/x", "o", "r");
            entry.origin = "plugin".to_string();
            entry.home_agent = Some("claude-code".to_string());
            entry.home_path = Some(tmp.path().join("plugins/x").to_string_lossy().to_string());
            let cache = SkillCache::from_entries(vec![entry]);

            let statuses = SkillService::get_symlink_status(
                &cache,
                &crate::persistence::Settings {
                    values: Default::default(),
                },
                "plugin:claude-code:plugins/x",
            );
            assert!(statuses.is_empty());
        });
    }
    #[test]
    fn repository_candidates_preserve_skip_depth_and_nested_skill_rules() {
        let tmp = tempfile::tempdir().unwrap();
        for relative in [
            ".system/demo",
            ".system/demo/child",
            "node_modules/ignored",
            ".git/ignored",
        ] {
            let path = tmp.path().join(relative);
            std::fs::create_dir_all(&path).unwrap();
            std::fs::write(path.join("SKILL.md"), "# skill").unwrap();
        }
        let mut deep = tmp.path().to_path_buf();
        for _ in 0..20 {
            deep.push("level");
        }
        std::fs::create_dir_all(deep.join("too-deep")).unwrap();
        std::fs::write(deep.join("SKILL.md"), "# boundary").unwrap();
        std::fs::write(deep.join("too-deep/SKILL.md"), "# excluded").unwrap();
        let mut roots = SkillService::repo_skill_roots(tmp.path());
        roots.sort();
        let mut expected = vec![
            tmp.path().join(".system/demo"),
            tmp.path().join(".system/demo/child"),
            deep,
        ];
        expected.sort();
        assert_eq!(roots, expected);
    }
}
