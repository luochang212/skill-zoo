pub mod agent_transaction;
pub mod agents;
pub mod archive;
pub mod external_imports;
pub mod llm_providers;
pub mod metadata;
pub mod update_history;

pub use archive::{ArchiveManifest, ArchivedSkill};
pub use external_imports::{ExternalImportEntry, ExternalImports};
pub use metadata::MetadataStore;
pub use update_history::{SkillUpdateHistory, SkillUpdateHistoryRecord};

use crate::config;
use crate::error::{self, AppError};
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::collections::HashMap;
use std::path::Path;

#[cfg(any(test, feature = "test-helpers"))]
static BLOCKED_WRITES: std::sync::Mutex<Vec<std::path::PathBuf>> =
    std::sync::Mutex::new(Vec::new());

#[cfg(any(test, feature = "test-helpers"))]
#[must_use]
pub fn block_writes_to(path: std::path::PathBuf) -> impl Drop {
    struct Block(std::path::PathBuf);
    impl Drop for Block {
        fn drop(&mut self) {
            BLOCKED_WRITES
                .lock()
                .unwrap()
                .retain(|path| path != &self.0);
        }
    }
    BLOCKED_WRITES.lock().unwrap().push(path.clone());
    Block(path)
}

pub(crate) fn atomic_write(path: &Path, data: impl AsRef<[u8]>) -> std::io::Result<()> {
    let mut builder = tempfile::Builder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        builder.permissions(std::fs::Permissions::from_mode(0o666));
    }
    persist_bytes(path, data.as_ref(), &mut builder)
}

pub(crate) fn atomic_write_private(path: &Path, data: impl AsRef<[u8]>) -> std::io::Result<()> {
    persist_bytes(path, data.as_ref(), &mut tempfile::Builder::new())
}

fn persist_bytes(
    path: &Path,
    data: &[u8],
    builder: &mut tempfile::Builder<'_, '_>,
) -> std::io::Result<()> {
    use std::io::Write;
    let parent = path.parent().unwrap_or(Path::new("."));
    let mut file = builder.suffix(".tmp").tempfile_in(parent)?;
    file.write_all(data)?;
    file.as_file().sync_all()?;
    #[cfg(any(test, feature = "test-helpers"))]
    if BLOCKED_WRITES
        .lock()
        .unwrap()
        .iter()
        .any(|blocked| blocked == path)
    {
        return Err(std::io::Error::other("write blocked by test"));
    }
    file.persist(path).map_err(|error| error.error)?;
    Ok(())
}

pub fn normalize_path_separators(path: &str) -> String {
    path.replace('\\', "/")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillCacheEntry {
    pub id: String,
    pub name: String,
    pub yaml_name: Option<String>,
    pub description: Option<String>,
    pub directory: String,
    pub repo_owner: Option<String>,
    pub repo_name: Option<String>,
    pub source_url: Option<String>,
    pub origin: String,
    pub home_path: Option<String>,
    pub content_hash: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hash_fingerprint: Option<String>,
    pub home_agent: Option<String>,
    #[serde(default)]
    pub apps: HashMap<String, bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plugin_source: Option<String>,
    pub installed_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone)]
pub struct SkillCache {
    skills: Vec<SkillCacheEntry>,
    by_id: HashMap<String, usize>,
}

impl SkillCache {
    pub fn empty() -> Self {
        Self::from_entries(Vec::new())
    }

    pub fn from_entries(skills: Vec<SkillCacheEntry>) -> Self {
        let mut cache = Self {
            skills: skills
                .into_iter()
                .map(|mut e| {
                    if let Some(ref home) = e.home_path {
                        let normalized = normalize_path_separators(home);
                        if normalized != *home {
                            e.home_path = Some(normalized);
                        }
                    }
                    e
                })
                .collect(),
            by_id: HashMap::new(),
        };
        cache.rebuild_index();
        cache
    }

    pub fn load() -> Result<Self, AppError> {
        let path = config::get_app_config_dir().join("skills-cache.json");
        if !path.exists() {
            return Ok(Self::empty());
        }
        let content = std::fs::read_to_string(&path).map_err(|e| error::io(&path, e))?;
        serde_json::from_str(&content)
            .map_err(|e| AppError::Parse(format!("skills-cache.json: {e}")))
    }

    pub fn skills(&self) -> &[SkillCacheEntry] {
        &self.skills
    }

    pub fn iter(&self) -> std::slice::Iter<'_, SkillCacheEntry> {
        self.skills.iter()
    }

    pub fn is_empty(&self) -> bool {
        self.skills.is_empty()
    }

    pub fn find_by_id(&self, id: &str) -> Option<&SkillCacheEntry> {
        self.by_id.get(id).and_then(|index| self.skills.get(*index))
    }

    pub fn replace_and_save(&mut self, skills: Vec<SkillCacheEntry>) -> Result<(), AppError> {
        let next = Self::from_entries(skills);
        next.save()?;
        *self = next;
        Ok(())
    }

    pub fn upsert(&mut self, entry: SkillCacheEntry) {
        let mut entry = entry;
        if let Some(ref home) = entry.home_path {
            let normalized = normalize_path_separators(home);
            if normalized != *home {
                entry.home_path = Some(normalized);
            }
        }
        if let Some(index) = self.by_id.get(&entry.id).copied() {
            let installed_at = self.skills[index].installed_at;
            self.skills[index] = entry;
            self.skills[index].installed_at = installed_at;
            return;
        }
        let stale_index = if let Some(ref home) = entry.home_path {
            self.skills
                .iter()
                .position(|e| e.home_path.as_ref() == Some(home))
        } else {
            let dir = &entry.directory;
            self.skills.iter().position(|e| &e.directory == dir)
        };
        if let Some(idx) = stale_index {
            let installed_at = self.skills[idx].installed_at;
            self.skills[idx] = entry;
            self.skills[idx].installed_at = installed_at;
            self.rebuild_index();
            return;
        }
        let index = self.skills.len();
        self.by_id.insert(entry.id.clone(), index);
        self.skills.push(entry);
    }

    pub fn remove(&mut self, id: &str) {
        self.skills.retain(|entry| entry.id != id);
        self.rebuild_index();
    }

    pub fn remove_where(&mut self, mut predicate: impl FnMut(&SkillCacheEntry) -> bool) {
        self.skills.retain(|entry| !predicate(entry));
        self.rebuild_index();
    }

    pub fn save(&self) -> Result<(), AppError> {
        let path = config::get_app_config_dir().join("skills-cache.json");
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| error::io(parent, e))?;
        }
        let json = serde_json::to_string_pretty(self)
            .map_err(|e| AppError::Parse(format!("skills-cache.json: {e}")))?;
        atomic_write(&path, json).map_err(|e| error::io(&path, e))
    }

    fn rebuild_index(&mut self) {
        self.by_id.clear();
        for (index, entry) in self.skills.iter().enumerate() {
            self.by_id.insert(entry.id.clone(), index);
        }
    }
}

impl Serialize for SkillCache {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        #[derive(Serialize)]
        struct SkillCacheDisk<'a> {
            skills: &'a [SkillCacheEntry],
        }

        SkillCacheDisk {
            skills: &self.skills,
        }
        .serialize(serializer)
    }
}

impl<'de> Deserialize<'de> for SkillCache {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        #[derive(Deserialize)]
        struct SkillCacheDisk {
            #[serde(default)]
            skills: Vec<SkillCacheEntry>,
        }

        let disk = SkillCacheDisk::deserialize(deserializer)?;
        Ok(Self::from_entries(disk.skills))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    pub values: HashMap<String, String>,
}

impl Settings {
    pub fn plugins_discovery_enabled(&self) -> bool {
        self.get("plugins_discovery_enabled")
            .map(|value| value == "true")
            .unwrap_or(false)
    }

    pub fn load() -> Result<Self, AppError> {
        let path = config::get_app_config_dir().join("settings.json");
        if !path.exists() {
            return Ok(Self {
                values: HashMap::new(),
            });
        }
        let content = std::fs::read_to_string(&path).map_err(|e| error::io(&path, e))?;
        if content.trim().is_empty() {
            return Ok(Self {
                values: HashMap::new(),
            });
        }
        serde_json::from_str(&content).map_err(|e| AppError::Parse(format!("settings.json: {e}")))
    }

    pub fn load_preserving_corrupt() -> Result<Self, AppError> {
        match Self::load() {
            Ok(settings) => Ok(settings),
            Err(AppError::Parse(_)) => {
                let path = config::get_app_config_dir().join("settings.json");
                let backup = path.with_file_name(format!(
                    "settings.json.corrupt-{}",
                    chrono::Utc::now().timestamp()
                ));
                std::fs::rename(&path, &backup).map_err(|e| error::io(&path, e))?;
                eprintln!(
                    "settings.json could not be parsed; preserved at {} and starting with defaults",
                    backup.display()
                );
                Ok(Self {
                    values: HashMap::new(),
                })
            }
            Err(error) => Err(error),
        }
    }

    pub fn save(&self) -> Result<(), AppError> {
        let path = config::get_app_config_dir().join("settings.json");
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| error::io(parent, e))?;
        }
        let json = serde_json::to_string_pretty(self)
            .map_err(|e| AppError::Parse(format!("settings.json: {e}")))?;
        atomic_write_private(&path, json).map_err(|e| error::io(&path, e))
    }

    pub fn get(&self, key: &str) -> Option<&String> {
        self.values.get(key)
    }

    pub fn set(&mut self, key: String, value: String) {
        self.values.insert(key, value);
    }
}

#[cfg(test)]
mod settings_recovery_tests {
    use super::*;

    #[test]
    fn empty_settings_file_loads_as_default() {
        let home = tempfile::tempdir().unwrap();
        crate::config::with_test_home(home.path(), || {
            let path = config::get_app_config_dir().join("settings.json");
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, " \n").unwrap();
            assert!(Settings::load().unwrap().values.is_empty());
        });
    }

    #[test]
    fn corrupt_settings_are_preserved_before_defaults_replace_them() {
        let home = tempfile::tempdir().unwrap();
        crate::config::with_test_home(home.path(), || {
            let dir = config::get_app_config_dir();
            std::fs::create_dir_all(&dir).unwrap();
            let path = dir.join("settings.json");
            std::fs::write(&path, "{not json").unwrap();

            let settings = Settings::load_preserving_corrupt().unwrap();
            assert!(settings.values.is_empty());
            assert!(!path.exists());

            let backups: Vec<_> = std::fs::read_dir(&dir)
                .unwrap()
                .flatten()
                .filter(|entry| {
                    entry
                        .file_name()
                        .to_string_lossy()
                        .starts_with("settings.json.corrupt-")
                })
                .collect();
            assert_eq!(backups.len(), 1);
            assert_eq!(
                std::fs::read_to_string(backups[0].path()).unwrap(),
                "{not json"
            );

            settings.save().unwrap();
            assert!(Settings::load().unwrap().values.is_empty());
        });
    }
}

#[cfg(all(test, unix))]
mod credential_file_permissions_tests {
    use super::*;
    use std::collections::BTreeMap;
    use std::os::unix::fs::PermissionsExt;

    fn owner_only(path: &Path) -> bool {
        let mode = std::fs::metadata(path)
            .unwrap_or_else(|e| panic!("metadata({}) failed: {e}", path.display()))
            .permissions()
            .mode();
        mode & 0o077 == 0
    }

    #[test]
    fn atomic_writes_leave_neighboring_user_files_alone() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("SKILL.md");
        let neighbor = dir.path().join("SKILL.md.tmp");
        std::fs::write(&neighbor, "draft").unwrap();
        atomic_write(&path, "published").unwrap();
        assert_eq!(std::fs::read_to_string(&neighbor).unwrap(), "draft");
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "published");
    }

    #[test]
    fn credential_bearing_writes_are_owner_only() {
        let home = tempfile::tempdir().unwrap();
        crate::config::with_test_home(home.path(), || {
            let settings = Settings {
                values: HashMap::new(),
            };
            settings.save().unwrap();
            let settings_path = config::get_app_config_dir().join("settings.json");
            assert!(owner_only(&settings_path));

            let tmp_path = settings_path.with_file_name("settings.json.tmp");
            std::fs::write(&tmp_path, b"stale").unwrap();
            std::fs::set_permissions(&tmp_path, std::fs::Permissions::from_mode(0o666)).unwrap();
            settings.save().unwrap();
            assert!(owner_only(&settings_path));
            assert_eq!(std::fs::read(&tmp_path).unwrap(), b"stale");

            let tx_dir = home.path().join("tx");
            std::fs::create_dir(&tx_dir).unwrap();
            agent_transaction::commit(
                &tx_dir,
                BTreeMap::from([(
                    "settings.json".to_string(),
                    Some("{\"values\":{}}".to_string()),
                )]),
            )
            .unwrap();
            assert!(owner_only(&tx_dir.join("settings.json")));
        });
    }
}
