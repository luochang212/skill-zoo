use skill_zoo_lib::persistence::{ArchiveManifest, ExternalImports};
use skill_zoo_lib::services::lock::{skill_folder_needs_update_confirmation, SkillLock};
use std::fs;
use std::path::PathBuf;

#[test]
fn test_desktop_reads_current_protocol_fixtures() {
    let lock: SkillLock = read_fixture_json("lock-v3-full.json");
    let manifest: ArchiveManifest = read_fixture_json("archive-v1-full.json");
    let imports: ExternalImports = read_fixture_json("imports-v1-full.json");

    assert_eq!(lock.version, 3);
    let lock_entry = lock.skills.get("demo").expect("lock entry");
    assert_eq!(lock_entry.source.as_deref(), Some("owner/repo"));
    assert_eq!(lock_entry.source_type.as_deref(), Some("github"));
    assert_eq!(
        lock_entry.source_url.as_deref(),
        Some("https://github.com/owner/repo")
    );
    assert_eq!(lock_entry.branch.as_deref(), Some("main"));
    assert_eq!(lock_entry.skill_path.as_deref(), Some("skills/demo"));
    assert_eq!(lock_entry.commit_sha.as_deref(), Some("abc123"));
    assert_eq!(
        lock_entry.skill_folder_hash.as_deref(),
        Some("8293db63637957643abb559a59c1122ef387e21f61b60e8b0b3b2dfda73bae36")
    );
    assert!(lock_entry.content_baseline().is_some());
    assert_eq!(
        lock.extra.get("futureTop").and_then(|v| v.as_str()),
        Some("keep-me")
    );
    assert_eq!(
        lock_entry
            .extra
            .get("futureOptional")
            .and_then(|v| v.as_str()),
        Some("keep-me")
    );

    assert_eq!(manifest.version, 1);
    let archived = manifest.skills.get("demo-abc123").expect("archive entry");
    assert_eq!(archived.archive_id, "demo-abc123");
    assert_eq!(archived.original_skill_id, "repo:owner/repo:demo");
    assert_eq!(archived.name, "demo");
    assert_eq!(archived.lock_key.as_deref(), Some("demo"));
    assert_eq!(archived.archived_by_version.as_deref(), Some("0.2.9"));
    assert_eq!(archived.apps.get("codex"), Some(&true));
    assert_eq!(
        archived
            .lock_entry
            .as_ref()
            .and_then(|entry| entry.source.as_deref()),
        Some("owner/repo")
    );
    assert_eq!(
        archived
            .extra
            .get("futureOptional")
            .and_then(|v| v.as_str()),
        Some("keep-me")
    );

    assert_eq!(imports.version, 1);
    let import = imports
        .imports
        .get("external:demo-a1b2c3d4")
        .expect("external import");
    assert_eq!(
        import.extra.get("futureOptional").and_then(|v| v.as_str()),
        Some("keep-me")
    );
    assert_eq!(import.directory, "skills/demo");
    assert_eq!(
        import.source_path,
        "/Users/example/private-skills/skills/demo"
    );
}

#[test]
fn test_legacy_lock_fixture_requires_confirmation_for_existing_folders() {
    let lock: SkillLock = read_fixture_json("lock-v3-legacy-folder-hash.json");
    let root = tempfile::tempdir().expect("tempdir");

    for (name, expected_hash) in [("missing", None), ("empty", Some(""))] {
        let entry = &lock.skills[name];
        let dir = root.path().join(name);
        assert_eq!(entry.skill_folder_hash.as_deref(), expected_hash);
        assert!(!skill_folder_needs_update_confirmation(&dir, entry));

        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("SKILL.md"), "# Locally edited").unwrap();
        assert!(skill_folder_needs_update_confirmation(&dir, entry));
    }
}

#[test]
fn test_desktop_applies_defaults_for_minimal_protocol_fixtures() {
    let lock: SkillLock = read_fixture_json("lock-v3-minimal.json");
    let manifest: ArchiveManifest = read_fixture_json("archive-v1-minimal.json");
    let imports: ExternalImports = read_fixture_json("imports-v1-minimal.json");

    assert_eq!(lock.version, 3);
    assert!(lock.skills.is_empty());
    assert_eq!(manifest.version, 1);
    assert!(manifest.skills.is_empty());
    assert_eq!(imports.version, 1);
    assert!(imports.imports.is_empty());
}

#[test]
fn test_desktop_migrates_legacy_metadata_fixture_keys() {
    let source = fixture_path("metadata-legacy-repo-keys.json");
    let original = fs::read_to_string(&source).expect("read metadata fixture");
    let input: serde_json::Value = serde_json::from_str(&original).expect("parse fixture");
    assert!(input["entries"]
        .as_object()
        .unwrap()
        .keys()
        .any(|key| key.starts_with("repo:")));
    let dir = tempfile::tempdir().expect("tempdir");
    let path = dir.path().join("metadata.json");
    fs::copy(&source, &path).expect("copy metadata fixture");
    let store = skill_zoo_lib::persistence::metadata::MetadataStore::load_from(&path)
        .expect("load metadata fixture");

    assert!(store.get("ssot:demo").starred);
    assert!(store.get("ssot:demo").is_mine);
    assert!(store.get("ssot:category/nested").is_mine);
    assert!(!store.get("ssot:category/nested").starred);
    assert!(store.get("ssot:kept").starred);
    assert!(
        store
            .get("agent:codex:/Users/example/.codex/skills/local-skill")
            .is_mine
    );
    assert!(store.get("external:demo-a1b2c3d4").is_mine);
    assert!(store.get("ssot:foo:bar").starred);
    assert!(store.get("ssot:foo:bar").is_mine);
    assert!(!store.entries.keys().any(|key| key.starts_with("repo:")));
    let persisted: skill_zoo_lib::persistence::metadata::MetadataStore =
        serde_json::from_str(&fs::read_to_string(&path).expect("read migrated metadata"))
            .expect("parse migrated metadata");
    assert_eq!(persisted.entries, store.entries);
    assert_eq!(
        fs::read_to_string(source).expect("reread fixture"),
        original
    );
}

fn read_fixture_json<T: serde::de::DeserializeOwned>(name: &str) -> T {
    let content = fs::read_to_string(fixture_path(name)).expect("read fixture");
    serde_json::from_str(&content).expect("parse fixture")
}

fn fixture_path(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("repo root")
        .join("fixtures")
        .join("local-protocol")
        .join(name)
}

#[test]
fn unknown_installed_version_survives_lock_roundtrip() {
    let lock: SkillLock = read_fixture_json("lock-v3-unknown-version.json");
    assert!(lock.skills["demo"].commit_sha.is_none());
    assert!(lock.skills["demo"].content_baseline().is_some());
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("lock.json");
    lock.write_to(&path).unwrap();
    let restored: SkillLock = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
    assert_eq!(restored.skills["demo"], lock.skills["demo"]);
}

#[test]
fn desktop_refuses_writes_for_future_protocol_fixtures() {
    let tmp = tempfile::tempdir().unwrap();

    let lock: SkillLock = read_fixture_json("lock-v4-future.json");
    let error = lock
        .write_to(&tmp.path().join("skills-lock.json"))
        .expect_err("future lock version must be refused");
    assert!(
        error
            .to_string()
            .contains("Lock file version 4 is newer than this desktop app supports"),
        "{error}"
    );

    let manifest: ArchiveManifest = read_fixture_json("archive-v2-future.json");
    let error = manifest
        .save_to(&tmp.path().join("archive-manifest.json"))
        .expect_err("future archive version must be refused");
    assert!(
        error
            .to_string()
            .contains("Archive manifest version 2 is newer than this desktop app supports"),
        "{error}"
    );

    let imports: ExternalImports = read_fixture_json("imports-v2-future.json");
    let error = imports
        .save_to(&tmp.path().join("external-imports.json"))
        .expect_err("future imports version must be refused");
    assert!(
        error
            .to_string()
            .contains("External imports version 2 is newer than this desktop app supports"),
        "{error}"
    );
}
