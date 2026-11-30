//! The only module that writes files: `stop-request.json` and `kennel.json` in the plugin root, and the report export.
//! Every write goes to `<file>.tmp` first, then a rename. Nothing here ever writes inside `runs/`.
use serde_json::{Map, Value, json};
use std::fs;
use std::path::{Path, PathBuf};

pub fn write_atomic(path: &Path, text: &str) -> Result<(), String> {
    // without USERPROFILE/HOME the roots come out relative: never write relative to the working directory
    if !path.is_absolute() {
        return Err("No home folder found (USERPROFILE or HOME is not set).".into());
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    fs::write(&tmp, text).map_err(|e| format!("Could not write {}: {e}", path.display()))?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Could not write {}: {e}", path.display())
    })
}

pub fn request_stop_in(plugin_root: &Path, run_id: &str, at: &str) -> Result<(), String> {
    fs::create_dir_all(plugin_root).map_err(|e| format!("Could not create {}: {e}", plugin_root.display()))?;
    let text = json!({ "run": run_id, "at": at, "by": "bloodhound-desk" }).to_string();
    write_atomic(&plugin_root.join("stop-request.json"), &text)
}

/// Empties a stop request left behind, so a resumed alpha does not stop on its first tick. The plugin empties it the same way.
pub fn clear_stop_in(plugin_root: &Path) -> Result<(), String> {
    write_atomic(&plugin_root.join("stop-request.json"), "")
}

const BROKEN: &str = "kennel.json is not valid JSON. Fix or remove it first.";

/// The existing `kennel.json` as an object; missing is `{}`, anything else that is not an object is an error.
fn load_kennel(file: &Path) -> Result<Option<Map<String, Value>>, String> {
    let text = match fs::read_to_string(file) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Could not read kennel.json: {e}")),
    };
    match serde_json::from_str::<Value>(text.trim_start_matches('\u{feff}')) {
        Ok(Value::Object(m)) => Ok(Some(m)),
        _ => Err(BROKEN.into()),
    }
}

fn save_kennel(plugin_root: &Path, file: &Path, m: Map<String, Value>) -> Result<(), String> {
    fs::create_dir_all(plugin_root).map_err(|e| format!("Could not create {}: {e}", plugin_root.display()))?;
    write_atomic(file, &serde_json::to_string_pretty(&Value::Object(m)).map_err(|e| e.to_string())?)
}

pub fn set_kennel_in(plugin_root: &Path, max_pack: u32, max_pups: u32, max_heavy: u32) -> Result<(), String> {
    for (k, v, hi) in [("maxPack", max_pack, 12), ("maxPups", max_pups, 16), ("maxHeavy", max_heavy, 12)] {
        if !(1..=hi).contains(&v) {
            return Err(format!("{k} must be a whole number from 1 to {hi}."));
        }
    }
    let file = plugin_root.join("kennel.json");
    let mut m = load_kennel(&file)?.unwrap_or_default();
    if !m.get("limits").is_some_and(Value::is_object) {
        m.insert("limits".into(), json!({}));
    }
    let limits = m.get_mut("limits").and_then(Value::as_object_mut).expect("limits is an object");
    limits.insert("maxPack".into(), max_pack.into());
    limits.insert("maxPups".into(), max_pups.into());
    m.insert("maxHeavy".into(), max_heavy.into());
    save_kennel(plugin_root, &file, m)
}

pub fn reset_kennel_in(plugin_root: &Path) -> Result<(), String> {
    let file = plugin_root.join("kennel.json");
    let Some(mut m) = load_kennel(&file)? else { return Ok(()) };
    m.remove("maxHeavy");
    if let Some(l) = m.get_mut("limits").and_then(Value::as_object_mut) {
        l.remove("maxPack");
        l.remove("maxPups");
    }
    save_kennel(plugin_root, &file, m)
}

pub fn export_file(dir: &Path, run_id: &str) -> Result<PathBuf, String> {
    if !crate::read::valid_id(run_id) {
        return Err(format!("There is no hunt {run_id}."));
    }
    Ok(dir.join(format!("bloodhound-{run_id}.html")))
}

pub fn write_export_in(dir: &Path, run_id: &str, html: &str) -> Result<PathBuf, String> {
    let path = export_file(dir, run_id)?;
    fs::create_dir_all(dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
    write_atomic(&path, html)?;
    Ok(path)
}

pub fn export_dir() -> PathBuf {
    // shortcut: a moved Downloads folder is not followed; upgrade with the known-folder API if someone asks
    crate::read::home_dir().unwrap_or_default().join("Downloads")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("bh-write-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn relative_paths_and_failed_renames_are_refused() {
        assert!(write_atomic(Path::new(".claude/bloodhound/kennel.json"), "{}").is_err());
        let d = tmp("rename");
        fs::create_dir_all(d.join("target")).unwrap(); // renaming a file onto a folder fails
        assert!(write_atomic(&d.join("target"), "x").is_err());
        assert!(!d.join("target.tmp").exists());
    }

    #[test]
    fn a_stop_request_can_be_emptied() {
        let d = tmp("clear");
        request_stop_in(&d, "run-1", "2026-11-30T10:00:00.000Z").unwrap();
        clear_stop_in(&d).unwrap();
        assert_eq!(fs::read_to_string(d.join("stop-request.json")).unwrap(), "");
        assert_eq!(crate::read::stop_asked_at(&d, "run-1"), None);
    }

    #[test]
    fn stop_request_is_written_whole() {
        let d = tmp("stop");
        request_stop_in(&d, "run-1", "2026-11-30T10:00:00.000Z").unwrap();
        let v: Value = serde_json::from_str(&fs::read_to_string(d.join("stop-request.json")).unwrap()).unwrap();
        assert_eq!(v, json!({ "run": "run-1", "at": "2026-11-30T10:00:00.000Z", "by": "bloodhound-desk" }));
        assert!(!d.join("stop-request.json.tmp").exists());
    }

    #[test]
    fn kennel_save_keeps_other_keys() {
        let d = tmp("keep");
        fs::write(d.join("kennel.json"), r#"{"limits":{"noNewAt":80,"x":1},"y":true}"#).unwrap();
        set_kennel_in(&d, 6, 8, 2).unwrap();
        let v: Value = serde_json::from_str(&fs::read_to_string(d.join("kennel.json")).unwrap()).unwrap();
        assert_eq!(v, json!({ "limits": { "maxPack": 6, "maxPups": 8, "noNewAt": 80, "x": 1 }, "maxHeavy": 2, "y": true }));
        assert!(!d.join("kennel.json.tmp").exists());
    }

    #[test]
    fn kennel_refuses_out_of_bounds() {
        let d = tmp("bounds");
        let text = r#"{"y":true}"#;
        fs::write(d.join("kennel.json"), text).unwrap();
        for (a, b, c) in [(0, 4, 2), (13, 4, 2), (3, 17, 2), (3, 4, 13), (3, 4, 0)] {
            assert!(set_kennel_in(&d, a, b, c).is_err());
        }
        assert_eq!(set_kennel_in(&d, 0, 4, 2).unwrap_err(), "maxPack must be a whole number from 1 to 12.");
        assert_eq!(fs::read_to_string(d.join("kennel.json")).unwrap(), text);
    }

    #[test]
    fn kennel_refuses_a_broken_file() {
        let d = tmp("broken");
        fs::write(d.join("kennel.json"), "{ nope").unwrap();
        assert!(set_kennel_in(&d, 3, 4, 2).unwrap_err().starts_with("kennel.json is not valid JSON"));
        assert!(reset_kennel_in(&d).is_err());
        assert_eq!(fs::read_to_string(d.join("kennel.json")).unwrap(), "{ nope");
    }

    #[test]
    fn kennel_reset_removes_only_the_three() {
        let d = tmp("reset");
        fs::write(d.join("kennel.json"), r#"{"limits":{"maxPack":6,"maxPups":8,"noNewAt":80},"maxHeavy":2,"y":true}"#).unwrap();
        reset_kennel_in(&d).unwrap();
        let v: Value = serde_json::from_str(&fs::read_to_string(d.join("kennel.json")).unwrap()).unwrap();
        assert_eq!(v, json!({ "limits": { "noNewAt": 80 }, "y": true }));
        let e = tmp("reset-missing");
        reset_kennel_in(&e).unwrap();
        assert!(!e.join("kennel.json").exists());
    }

    #[test]
    fn export_lands_in_the_folder() {
        let d = tmp("export");
        let p = write_export_in(&d, "20261130-0900-x", "<p>x</p>").unwrap();
        assert_eq!(p, d.join("bloodhound-20261130-0900-x.html"));
        assert_eq!(fs::read_to_string(&p).unwrap(), "<p>x</p>");
        assert!(write_export_in(&d, "../x", "<p>x</p>").is_err());
    }
}
