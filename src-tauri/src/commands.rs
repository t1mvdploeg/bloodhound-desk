//! Tauri commands: thin wrappers over `read` and `launch`. Async so file reading stays off the main thread.
use crate::launch;
use crate::model::*;
use crate::read;
use std::path::PathBuf;

/// What a button should run: the PowerShell text and the folder to run it in.
pub fn attach_plan(d: &RunDetail, pack: &str) -> Result<(String, PathBuf), String> {
    let p = d.packs.iter().find(|p| p.name == pack).ok_or_else(|| format!("No pack called '{pack}' in this run."))?;
    let cmd = launch::attach_command(p.session_id.as_deref().unwrap_or(""))?;
    // The session only needs a folder to start in: a removed worktree falls back to its project.
    let cwd = p.cwd.as_deref().unwrap_or("");
    Ok((cmd, launch::validate_dir(cwd).or_else(|_| launch::validate_dir(&read::project_dir(cwd)))?))
}

pub fn resume_plan(d: &RunDetail) -> Result<(String, PathBuf), String> {
    if d.summary.state == RunState::Live {
        return Err("The run is live: the alpha is the session you started it in.".into());
    }
    let cmd = launch::resume_command(d.alpha.as_ref().and_then(|a| a.session_id.as_deref()).unwrap_or(""))?;
    let dir = d.packs.iter().filter_map(|p| p.cwd.as_deref()).find_map(|c| launch::validate_dir(&read::project_dir(c)).ok());
    Ok((cmd, dir.ok_or("No project folder of this run exists any more.")?))
}

#[tauri::command]
pub async fn list_runs() -> Result<Vec<RunSummary>, String> {
    Ok(read::list_runs_in(&read::data_root(), read::now_ms()))
}

#[tauri::command]
pub async fn get_run(id: String) -> Result<RunDetail, String> {
    read::get_run_in(&read::data_root(), &id, read::now_ms())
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
    launch::launch_terminal(&dir, &cmd)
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::read::testfix::materialize;

    #[test]
    fn resume_refused_while_live_and_attach_checks_pack() {
        let (root, _) = materialize("plan");
        let now = read::now_ms();
        let live = read::get_run_in(&root, "20261130-0900-add-dark-mode-to-the-settings", now).unwrap();
        assert_eq!(resume_plan(&live).unwrap_err(), "The run is live: the alpha is the session you started it in.");
        let (cmd, dir) = attach_plan(&live, "store").unwrap();
        assert_eq!(cmd, "claude attach 22222222");
        assert!(dir.is_dir());
        assert!(attach_plan(&live, "nope").is_err());
        let sniff = read::get_run_in(&root, "20261129-2105-sniff-test-of-the-whole", now).unwrap();
        assert_eq!(resume_plan(&sniff).unwrap().0, "claude --resume 55555555-5555-4555-8555-555555555555");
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
        assert_eq!(resume_plan(&d).unwrap_err(), "No project folder of this run exists any more.");
    }
}
