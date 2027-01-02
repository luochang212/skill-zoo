use crate::config;
use crate::error::AppError;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

pub const SUPPORTED_LOCK_VERSION: i32 = 3;

const MAX_HASH_DEPTH: usize = 20;

const IGNORED_BASELINE_FILES: &[&str] = &[".DS_Store", "Thumbs.db"];

static LOCK_WRITE: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillLockEntry {
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
    pub source: Option<String>,
    #[serde(default, rename = "sourceType")]
    pub source_type: Option<String>,
    #[serde(default, rename = "sourceUrl")]
    pub source_url: Option<String>,
    #[serde(default, rename = "ref")]
    pub branch: Option<String>,
    #[serde(default, rename = "skillPath")]
    pub skill_path: Option<String>,
    #[serde(default, rename = "skillFolderHash")]
    pub skill_folder_hash: Option<String>,
    #[serde(default, rename = "installedAt")]
    pub installed_at: Option<String>,
    #[serde(default, rename = "updatedAt")]
    pub updated_at: Option<String>,
    #[serde(default, rename = "commitSha")]
    pub commit_sha: Option<String>,
    #[serde(default, rename = "contentDigest")]
    pub content_digest: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillLock {
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
    #[serde(default = "default_version")]
    pub version: i32,
    #[serde(default)]
    pub skills: BTreeMap<String, SkillLockEntry>,
    #[serde(default)]
    pub dismissed: serde_json::Value,
}

fn default_version() -> i32 {
    SUPPORTED_LOCK_VERSION
}

impl SkillLock {
    pub fn update<F, R>(f: F) -> Result<R, AppError>
    where
        F: FnOnce(&mut SkillLock) -> Result<R, AppError>,
    {
        let _guard = LOCK_WRITE.lock().map_err(|e| {
            AppError::Io(std::io::Error::other(format!("lock mutex poisoned: {e}")))
        })?;
        let mut lock = Self::read()?;
        let result = f(&mut lock)?;
        lock.write()?;
        Ok(result)
    }

    pub fn read() -> Result<Self, AppError> {
        let path = config::get_agent_lock_file();
        if !path.try_exists().map_err(AppError::Io)? {
            return Ok(Self {
                extra: BTreeMap::new(),
                version: SUPPORTED_LOCK_VERSION,
                skills: BTreeMap::new(),
                dismissed: serde_json::Value::Object(Default::default()),
            });
        }
        let content = std::fs::read_to_string(&path).map_err(|e| {
            AppError::Io(std::io::Error::other(format!(
                "Failed to read lock file {}: {e}",
                path.display()
            )))
        })?;
        serde_json::from_str(&content).map_err(|e| AppError::Parse(e.to_string()))
    }

    pub fn write(&self) -> Result<(), AppError> {
        self.write_to(&config::get_agent_lock_file())
    }

    pub(crate) fn restore_snapshot(snapshot: Option<&Self>) -> Result<(), AppError> {
        let _guard = LOCK_WRITE.lock().map_err(|e| {
            AppError::Io(std::io::Error::other(format!("lock mutex poisoned: {e}")))
        })?;
        if let Some(snapshot) = snapshot {
            snapshot.write()
        } else {
            match std::fs::remove_file(config::get_agent_lock_file()) {
                Ok(()) => Ok(()),
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
                Err(e) => Err(AppError::Io(e)),
            }
        }
    }

    pub fn write_to(&self, path: &Path) -> Result<(), AppError> {
        if self.version > SUPPORTED_LOCK_VERSION {
            return Err(AppError::BadRequest(format!(
                "Lock file version {} is newer than this desktop app supports. Upgrade Skill Zoo before writing.",
                self.version
            )));
        }
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(AppError::Io)?;
        }
        let content =
            serde_json::to_string_pretty(self).map_err(|e| AppError::Parse(e.to_string()))?;
        crate::persistence::atomic_write(path, &content).map_err(AppError::Io)?;
        Ok(())
    }
}

impl SkillLockEntry {
    pub fn remote_changed(&self, latest_sha: &str, latest_digest: Option<&str>) -> Option<bool> {
        let installed_sha = self.commit_sha.as_deref()?;
        Some(match (self.content_digest.as_deref(), latest_digest) {
            (Some(old), Some(new)) => old != new,
            _ => installed_sha != latest_sha,
        })
    }

    pub fn parse_source_owner_name(&self) -> (Option<String>, Option<String>) {
        let src = match &self.source {
            Some(s) => s.as_str(),
            None => return (None, None),
        };
        let parts: Vec<&str> = src.split('/').collect();
        (
            parts.first().map(|s| s.to_string()),
            parts.get(1).map(|s| s.to_string()),
        )
    }

    pub fn content_baseline(&self) -> Option<&str> {
        match self.skill_folder_hash.as_deref() {
            Some(hash)
                if hash.len() == 64
                    && hash.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) =>
            {
                Some(hash)
            }
            _ => None,
        }
    }

    pub fn effective_url(&self) -> Option<String> {
        if let Some(url) = &self.source_url {
            if !url.is_empty() {
                return Some(url.clone());
            }
        }
        if let Some(src) = &self.source {
            if src.contains('/') && self.source_type.as_deref().unwrap_or("github") == "github" {
                return Some(format!("https://github.com/{src}"));
            }
        }
        None
    }

    pub fn to_repo_info(&self) -> (Option<String>, Option<String>, Option<String>) {
        let (owner, name) = self.parse_source_owner_name();
        let url = self.effective_url();
        (owner, name, url)
    }
}

pub fn compute_skill_folder_hash(dir: &Path) -> Result<String, AppError> {
    folder_hash(dir, false)
}

pub(super) fn installed_folder_matches(dir: &Path, expected: &str) -> bool {
    folder_hash(dir, true).is_ok_and(|current| current == expected)
}

fn folder_hash(dir: &Path, reject_special: bool) -> Result<String, AppError> {
    use sha2::Digest;

    let mut files = Vec::new();
    collect_regular_files(dir, dir, 0, &mut files, reject_special)?;
    files.sort_by(|a, b| {
        a.0.as_os_str()
            .as_encoded_bytes()
            .cmp(b.0.as_os_str().as_encoded_bytes())
    });
    let mut hasher = sha2::Sha256::new();
    for (rel, abs) in files {
        hasher.update(rel.as_os_str().as_encoded_bytes());
        hasher.update([0u8]);
        let mut file = std::fs::File::open(&abs).map_err(AppError::Io)?;
        let mut buf = [0u8; 8192];
        loop {
            let read = file.read(&mut buf).map_err(AppError::Io)?;
            if read == 0 {
                break;
            }
            hasher.update(&buf[..read]);
        }
    }
    let digest = hasher.finalize();
    Ok(digest.iter().map(|b| format!("{:02x}", b)).collect())
}

pub fn skill_folder_needs_update_confirmation(dir: &Path, entry: &SkillLockEntry) -> bool {
    if matches!(
        std::fs::symlink_metadata(dir),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound
    ) {
        return false;
    }
    let Some(baseline) = entry.content_baseline() else {
        return true;
    };
    match compute_skill_folder_hash(dir) {
        Ok(current) => current != baseline,
        Err(_) => true,
    }
}

fn collect_regular_files(
    root: &Path,
    dir: &Path,
    depth: usize,
    out: &mut Vec<(PathBuf, PathBuf)>,
    reject_special: bool,
) -> Result<(), AppError> {
    if depth > MAX_HASH_DEPTH {
        return Err(AppError::BadRequest(format!(
            "Skill folder nesting exceeds the maximum depth of {MAX_HASH_DEPTH}: {}",
            dir.display()
        )));
    }
    for entry in std::fs::read_dir(dir).map_err(AppError::Io)? {
        let entry = entry.map_err(AppError::Io)?;
        let file_type = entry.file_type().map_err(AppError::Io)?;
        if !(file_type.is_file() || file_type.is_dir())
            || (cfg!(windows) && crate::services::skill::is_symlink_or_junction(&entry.path()))
        {
            if reject_special {
                return Err(AppError::BadRequest(format!(
                    "Unexpected link or special file: {}",
                    entry.path().display()
                )));
            }
            continue;
        }
        let path = entry.path();
        if file_type.is_dir() {
            collect_regular_files(root, &path, depth + 1, out, reject_special)?;
        } else if file_type.is_file() {
            let ignored = entry
                .file_name()
                .to_str()
                .is_some_and(|name| IGNORED_BASELINE_FILES.contains(&name));
            if ignored {
                continue;
            }
            let rel = path.strip_prefix(root).unwrap_or(&path).to_path_buf();
            out.push((rel, path));
        }
    }
    Ok(())
}
