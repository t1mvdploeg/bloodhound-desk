//! Tauri commands: thin wrappers over `read` and `launch`. Async so file reading stays off the main thread.
use crate::launch;
use crate::model::*;
use crate::read;
use crate::write;
use std::path::{Path, PathBuf};

/// What a button should run: the PowerShell text and the folder to run it in.
pub fn attach_plan(d: &RunDetail, pack: &str) -> Result<(String, PathBuf), String> {
    let p = d.packs.iter().find(|p| p.name == pack).ok_or_else(|| format!("No pack called '{pack}' in this hunt."))?;
    let cmd = launch::attach_command(p.session_id.as_deref().unwrap_or(""))?;
    // The session only needs a folder to start in: a removed worktree falls back to its project.
    let cwd = p.cwd.as_deref().unwrap_or("");
    Ok((cmd, launch::validate_dir(cwd).or_else(|_| launch::validate_dir(&read::project_dir(cwd)))?))
}

pub fn resume_plan(d: &RunDetail) -> Result<(String, PathBuf), String> {
    if d.summary.state == RunState::Live {
        return Err("The hunt is live: the alpha is the session you started it in.".into());
    }
    let cmd = launch::resume_command(d.alpha.as_ref().and_then(|a| a.session_id.as_deref()).unwrap_or(""))?;
    let dir = d.packs.iter().filter_map(|p| p.cwd.as_deref()).find_map(|c| launch::validate_dir(&read::project_dir(c)).ok());
    Ok((cmd, dir.ok_or("No project folder of this hunt exists any more.")?))
}

/// A stop request only works while the hunt is live and the plugin reads the same folder as the desk.
pub fn stop_allowed(d: &RunDetail, data_root: &Path, plugin_root: &Path) -> Result<(), String> {
    if d.summary.state != RunState::Live {
        return Err("This hunt is not live any more.".into());
    }
    same_root(data_root, plugin_root)
}

fn same_root(data_root: &Path, plugin_root: &Path) -> Result<(), String> {
    if data_root != plugin_root {
        return Err("Stop only works for hunts in ~/.claude/bloodhound: the plugin does not read BLOODHOUND_HOME.".into());
    }
    Ok(())
}

/// A hunt that died while still the current one: a fresh session can take the stop (and write the run's end).
pub fn stop_plan(d: &RunDetail, data_root: &Path, plugin_root: &Path) -> Result<(String, PathBuf), String> {
    if d.summary.state == RunState::Live || !d.current {
        return Err("This hunt is not waiting for a stop.".into());
    }
    same_root(data_root, plugin_root)?;
    // /bloodhound-stop needs no project: without a pack folder the home folder will do
    let dir = d.packs.iter().filter_map(|p| p.cwd.as_deref()).find_map(|c| launch::validate_dir(&read::project_dir(c)).ok())
        .or_else(|| launch::validate_dir(&read::home_dir().unwrap_or_default().to_string_lossy()).ok());
    Ok((launch::STOP_COMMAND.into(), dir.ok_or("No project folder of this hunt exists any more.")?))
}

#[tauri::command]
pub async fn list_runs() -> Result<Vec<RunSummary>, String> {
    Ok(read::list_runs_in(&read::data_root(), read::now_ms()))
}

#[tauri::command]
pub async fn get_run(id: String) -> Result<RunDetail, String> {
    let mut d = read::get_run_in(&read::data_root(), &id, read::now_ms())?;
    d.stop_asked_at = read::stop_asked_at(&read::plugin_root(), &id);
    Ok(d)
}

#[tauri::command]
pub async fn read_image(run_id: String, pack: String, path: String) -> Result<String, String> {
    read::read_image_in(&read::data_root(), &run_id, &pack, &path, read::now_ms())
}

#[tauri::command]
pub async fn attach_pack(run_id: String, pack: String) -> Result<(), String> {
    let (cmd, dir) = attach_plan(&read::get_run_in(&read::data_root(), &run_id, read::now_ms())?, &pack)?;
    launch::launch_terminal(&dir, &cmd)
}

#[tauri::command]
pub async fn resume_alpha(run_id: String) -> Result<(), String> {
    let (cmd, dir) = resume_plan(&read::get_run_in(&read::data_root(), &run_id, read::now_ms())?)?;
    launch::launch_terminal(&dir, &cmd)?;
    let plugin = read::plugin_root();
    if read::stop_asked_at(&plugin, &run_id).is_some() {
        let _ = write::clear_stop_in(&plugin);
    }
    Ok(())
}

#[tauri::command]
pub async fn start_run(dir: String, mode: String, goal: String) -> Result<(), String> {
    let dir = launch::validate_dir(&dir)?;
    let cmd = launch::start_command(&mode, &goal)?;
    launch::launch_terminal(&dir, &cmd)
}

#[tauri::command]
pub async fn open_folder(run_id: String) -> Result<(), String> {
    let root = read::data_root();
    read::get_run_in(&root, &run_id, read::now_ms())?;
    launch::open_explorer(&root.join("runs").join(&run_id))
}

#[tauri::command]
pub async fn recent_folders() -> Result<Vec<String>, String> {
    Ok(read::recent_folders_in(&read::data_root(), read::now_ms()))
}

#[tauri::command]
pub async fn request_stop(run_id: String) -> Result<(), String> {
    let (data, plugin) = (read::data_root(), read::plugin_root());
    stop_allowed(&read::get_run_in(&data, &run_id, read::now_ms())?, &data, &plugin)?;
    write::request_stop_in(&plugin, &run_id, &read::iso(read::now_ms()))
}

#[tauri::command]
pub async fn stop_dead_run(run_id: String) -> Result<(), String> {
    let (data, plugin) = (read::data_root(), read::plugin_root());
    let (cmd, dir) = stop_plan(&read::get_run_in(&data, &run_id, read::now_ms())?, &data, &plugin)?;
    launch::launch_terminal(&dir, &cmd)
}

#[tauri::command]
pub async fn get_kennel() -> Result<Kennel, String> {
    Ok(read::kennel_in(&read::plugin_root()))
}

#[tauri::command]
pub async fn set_kennel(max_pack: u32, max_pups: u32, max_heavy: u32) -> Result<(), String> {
    write::set_kennel_in(&read::plugin_root(), max_pack, max_pups, max_heavy)
}

#[tauri::command]
pub async fn reset_kennel() -> Result<(), String> {
    write::reset_kennel_in(&read::plugin_root())
}

const MAX_EXPORT: usize = 200 * 1024 * 1024;

#[tauri::command]
pub async fn export_report(run_id: String, html: String) -> Result<String, String> {
    read::get_run_in(&read::data_root(), &run_id, read::now_ms())?;
    if html.len() > MAX_EXPORT {
        return Err("The report is too big to save.".into());
    }
    Ok(write::write_export_in(&write::export_dir(), &run_id, &html)?.to_string_lossy().replace('\\', "/"))
}

#[tauri::command]
pub async fn reveal_export(run_id: String) -> Result<(), String> {
    let path = write::export_file(&write::export_dir(), &run_id)?;
    if !path.is_file() {
        return Err("This report was not saved yet.".into());
    }
    launch::reveal(&path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::testfix::materialize;

    #[test]
    fn resume_refused_while_live_and_attach_checks_pack() {
        let (root, _) = materialize("plan");
        let now = read::now_ms();
        let live = read::get_run_in(&root, "20261130-0900-add-dark-mode-to-the-settings", now).unwrap();
        assert_eq!(resume_plan(&live).unwrap_err(), "The hunt is live: the alpha is the session you started it in.");
        let (cmd, dir) = attach_plan(&live, "store").unwrap();
        assert_eq!(cmd, "claude attach 22222222");
        assert!(dir.is_dir());
        assert!(attach_plan(&live, "nope").is_err());
        let sniff = read::get_run_in(&root, "20261129-2105-sniff-test-of-the-whole", now).unwrap();
        assert_eq!(resume_plan(&sniff).unwrap().0, "claude --resume 55555555-5555-4555-8555-555555555555");
    }

    #[test]
    fn stop_plan_only_for_a_dead_current_hunt() {
        let (root, base) = materialize("stopplan");
        let now = read::now_ms();
        let live = read::get_run_in(&root, "20261130-0900-add-dark-mode-to-the-settings", now).unwrap();
        assert!(stop_plan(&live, &root, &root).is_err());
        let mut sniff = read::get_run_in(&root, "20261129-2105-sniff-test-of-the-whole", now).unwrap();
        assert!(!sniff.current);
        assert_eq!(stop_plan(&sniff, &root, &root).unwrap_err(), "This hunt is not waiting for a stop.");
        sniff.current = true;
        assert_eq!(stop_plan(&sniff, &root, &root).unwrap(), ("claude '/bloodhound-stop'".to_string(), base.join("projects").join("demo-shop")));
        assert_eq!(
            stop_plan(&sniff, &root, Path::new("elsewhere")).unwrap_err(),
            "Stop only works for hunts in ~/.claude/bloodhound: the plugin does not read BLOODHOUND_HOME."
        );
    }

    #[test]
    fn stop_refused_outside_the_plugin_root() {
        let (root, _) = materialize("stopallowed");
        let now = read::now_ms();
        let live = read::get_run_in(&root, "20261130-0900-add-dark-mode-to-the-settings", now).unwrap();
        let sniff = read::get_run_in(&root, "20261129-2105-sniff-test-of-the-whole", now).unwrap();
        assert!(stop_allowed(&live, &root, &root).is_ok());
        assert_eq!(
            stop_allowed(&live, &root, Path::new("elsewhere")).unwrap_err(),
            "Stop only works for hunts in ~/.claude/bloodhound: the plugin does not read BLOODHOUND_HOME."
        );
        assert_eq!(stop_allowed(&sniff, &root, &root).unwrap_err(), "This hunt is not live any more.");
    }

    #[test]
    fn worktrees_fall_back_to_the_project() {
        let (root, base) = materialize("wt");
        let mut d = read::get_run_in(&root, "20261129-2105-sniff-test-of-the-whole", read::now_ms()).unwrap();
        let project = base.join("projects").join("demo-shop");
        let gone = format!(r"{}\.claude\worktrees\bh-x", project.display());
        for p in &mut d.packs {
            p.cwd = Some(gone.clone());
        }
        assert_eq!(resume_plan(&d).unwrap().1, project);
        assert_eq!(attach_plan(&d, "bugs").unwrap().1, project);
        for p in &mut d.packs {
            p.cwd = Some(format!("{}/nope/.claude/worktrees/x", base.display()));
        }
        assert_eq!(resume_plan(&d).unwrap_err(), "No project folder of this hunt exists any more.");
    }
}
