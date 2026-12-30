//! Buttons that open a terminal or Explorer/Finder. Nothing here is a shell string: arguments are always a list;
//! the PowerShell text goes through `-EncodedCommand`, the macOS command is one `osascript` argument.
//! Only `launch_terminal`, `open_explorer` and `reveal` spawn anything.
use base64::Engine;
use std::path::{Path, PathBuf};

pub const MODES: [&str; 6] = ["alpha", "sniff", "dig", "fetch", "sniff code", "sniff app"];

/// PowerShell single-quoted string. PowerShell also reads the typographic single quotes as quotes, so every
/// kind becomes an escaped ASCII quote (`''`); the typographic mark turns into a plain apostrophe.
pub fn ps_quote(s: &str) -> String {
    let body: String = s.chars().map(|c| if matches!(c, '\'' | '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}') { "''".to_string() } else { c.to_string() }).collect();
    format!("'{body}'")
}

/// POSIX sh single-quoted string: only `'` needs care, written as `'\''`.
pub fn sh_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', r"'\''"))
}

/// The quoting of the shell the terminal runs: PowerShell on Windows, sh elsewhere.
pub fn quote(s: &str) -> String {
    if cfg!(windows) { ps_quote(s) } else { sh_quote(s) }
}

/// An existing absolute folder whose name cannot break out of the `wt` command line.
pub fn validate_dir(dir: &str) -> Result<PathBuf, String> {
    if dir.chars().any(|c| matches!(c, '"' | ';' | '\n' | '\r')) {
        return Err("That folder name has a character that is not allowed here (a quote, a semicolon or a line break).".into());
    }
    let p = PathBuf::from(dir);
    if !crate::read::local_path(&p) {
        return Err("Give the full path of a folder on a local drive.".into());
    }
    if !p.is_dir() {
        return Err(format!("The folder does not exist (any more): {dir}"));
    }
    Ok(p)
}

fn uuid_shaped(s: &str) -> bool {
    let parts: Vec<&str> = s.split('-').collect();
    parts.len() == 5 && parts.iter().zip([8, 4, 4, 4, 12]).all(|(p, n)| p.len() == n && p.chars().all(|c| c.is_ascii_hexdigit()))
}

pub fn attach_command(session_id: &str) -> Result<String, String> {
    if !uuid_shaped(session_id) {
        return Err("This pack has no usable session id.".into());
    }
    Ok(format!("claude attach {}", &session_id[..8]))
}

pub fn resume_command(session_id: &str) -> Result<String, String> {
    if !uuid_shaped(session_id) {
        return Err("This hunt has no usable alpha session id.".into());
    }
    Ok(format!("claude --resume {session_id}"))
}

pub fn start_command(mode: &str, goal: &str) -> Result<String, String> {
    if !MODES.contains(&mode) {
        return Err(format!("Unknown kind of hunt: {mode}"));
    }
    // On Windows claude is a PowerShell shim that passes the text on to a native process: keep ASCII double quotes and
    // trailing backslashes out of that command line (a typographic quote reads the same to the alpha).
    let goal = goal.trim().replace("\r\n", " ").replace(['\n', '\r'], " ").replace('"', "\u{201D}");
    let goal = goal.trim_end_matches('\\').trim_end();
    let n = goal.chars().count();
    if n == 0 || n > 2000 {
        return Err("Write a goal of 1 to 2000 characters.".into());
    }
    Ok(format!("claude {}", quote(&format!("/bloodhound:{mode} {goal}"))))
}

/// Base64 of the UTF-16LE text, as `pwsh -EncodedCommand` wants it.
pub fn encode_command(ps: &str) -> String {
    let bytes: Vec<u8> = ps.encode_utf16().flat_map(u16::to_le_bytes).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// `pwsh` if it is on PATH, else Windows PowerShell 5.1 (which takes the same arguments).
pub fn shell() -> &'static str {
    let found = std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join("pwsh.exe").is_file()));
    if found { "pwsh" } else { "powershell.exe" }
}

pub fn wt_args(dir: &Path, ps: &str, shell: &str) -> Vec<String> {
    ["new-tab", "-d", &dir.to_string_lossy(), shell, "-NoExit", "-EncodedCommand", &encode_command(ps)].map(String::from).to_vec()
}

#[cfg(windows)]
pub fn launch_terminal(dir: &Path, ps: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;
    if Command::new("wt.exe").args(wt_args(dir, ps, shell())).spawn().is_ok() {
        return Ok(());
    }
    const CREATE_NEW_CONSOLE: u32 = 0x10;
    Command::new(shell())
        .args(["-NoExit", "-EncodedCommand", &encode_command(ps)])
        .current_dir(dir)
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open a terminal (wt.exe and PowerShell both failed): {e}"))
}

/// Arguments for `osascript`. The command travels as a script argument (`item 1 of argv`), never inside
/// AppleScript text, so it needs no AppleScript escaping. A new Terminal window runs the user's login shell.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))] // only spawned on macOS; the tests run it everywhere
pub fn osascript_args(dir: &Path, cmd: &str) -> Vec<String> {
    let line = format!("cd {} && {cmd}", sh_quote(&dir.to_string_lossy()));
    ["-e", "on run argv", "-e", "tell application \"Terminal\"", "-e", "activate", "-e", "do script (item 1 of argv)", "-e", "end tell", "-e", "end run"]
        .map(String::from).into_iter().chain([line]).collect()
}

#[cfg(target_os = "macos")]
pub fn launch_terminal(dir: &Path, cmd: &str) -> Result<(), String> {
    std::process::Command::new("osascript").args(osascript_args(dir, cmd)).spawn().map(|_| ()).map_err(|e| format!("Could not open Terminal: {e}"))
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn launch_terminal(_dir: &Path, _cmd: &str) -> Result<(), String> {
    Err("Launching a terminal is only built for Windows and macOS so far.".into())
}

#[cfg(windows)]
pub fn open_explorer(path: &Path) -> Result<(), String> {
    std::process::Command::new("explorer.exe").arg(path).spawn().map(|_| ()).map_err(|e| format!("Could not open Explorer: {e}"))
}

pub const STOP_COMMAND: &str = "claude '/bloodhound-stop'";

/// Explorer with the file selected. `raw_arg` because Explorer wants `/select,"path"` as one argument.
#[cfg(windows)]
pub fn reveal(path: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{}\"", path.display()))
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not open Explorer: {e}"))
}

#[cfg(target_os = "macos")]
pub fn reveal(path: &Path) -> Result<(), String> {
    std::process::Command::new("open").arg("-R").arg(path).spawn().map(|_| ()).map_err(|e| format!("Could not open Finder: {e}"))
}

#[cfg(target_os = "macos")]
pub fn open_explorer(path: &Path) -> Result<(), String> {
    std::process::Command::new("open").arg(path).spawn().map(|_| ()).map_err(|e| format!("Could not open Finder: {e}"))
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn reveal(_path: &Path) -> Result<(), String> {
    Err("Showing a file is only built for Windows and macOS so far.".into())
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn open_explorer(_path: &Path) -> Result<(), String> {
    Err("Opening a folder is only built for Windows and macOS so far.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ps_quote_doubles_all_quote_kinds() {
        assert_eq!(ps_quote("it's \u{2018}x\u{2019}"), "'it''s ''x'''");
        assert_eq!(ps_quote("\u{201A}\u{201B}"), "''''''");
        assert_eq!(ps_quote("a; $(x) \"q\" `t"), "'a; $(x) \"q\" `t'");
    }

    #[test]
    fn sh_quote_escapes_single_quotes() {
        assert_eq!(sh_quote("it's"), r"'it'\''s'");
        assert_eq!(sh_quote("a; $(x) `t' 'q'"), r"'a; $(x) `t'\'' '\''q'\'''");
    }

    #[test]
    fn osascript_runs_cd_then_command() {
        let a = osascript_args(Path::new("/work/my 'app'"), "claude");
        assert_eq!(a.last().unwrap(), r"cd '/work/my '\''app'\''' && claude");
        assert!(a.contains(&"do script (item 1 of argv)".to_string()) && a.contains(&"tell application \"Terminal\"".to_string()));
    }

    #[test]
    fn validate_dir_rejects_semicolon_and_missing() {
        let ok = std::env::temp_dir();
        assert!(validate_dir(&ok.to_string_lossy()).is_ok());
        for bad in [format!("{};calc", ok.display()), format!("{}\"x", ok.display()), format!("{}\nx", ok.display()), "relative/dir".to_string(), ok.join("no-such-folder-xyz").to_string_lossy().into_owned()] {
            assert!(validate_dir(&bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn start_rejects_bad_mode_and_empty_goal() {
        assert!(start_command("rm", "x").is_err());
        assert!(start_command("sniff", "  \n ").is_err());
        assert!(start_command("sniff", &"x".repeat(2001)).is_err());
        assert_eq!(start_command("sniff", " fix it's\r\nnow ").unwrap(), format!("claude {}", quote("/bloodhound:sniff fix it's now")));
        assert!(start_command("alpha", "a; $(calc) \u{2019}").unwrap().ends_with(&quote("a; $(calc) \u{2019}")[1..]));
        assert_eq!(start_command("sniff code", "say \"hi\" \\\\").unwrap(), format!("claude {}", quote("/bloodhound:sniff code say \u{201D}hi\u{201D}")));
    }

    #[cfg(windows)]
    #[test]
    fn only_local_drive_folders() {
        for bad in [r"\\server\share", "//server/share", r"\\?\UNC\server\share", r"\\.\pipe\x", "/srv/x", r"\srv\x"] {
            assert!(!crate::read::local_path(Path::new(bad)), "{bad}");
            assert!(validate_dir(bad).is_err(), "{bad}");
        }
        assert!(crate::read::local_path(Path::new(r"C:\x")));
        assert!(crate::read::local_path(Path::new(r"\\?\C:\x")));
    }

    #[test]
    fn session_ids_and_encoding() {
        let id = "44444444-4444-4444-8444-444444444444";
        assert_eq!(attach_command(id).unwrap(), "claude attach 44444444");
        assert_eq!(resume_command(id).unwrap(), format!("claude --resume {id}"));
        assert!(attach_command("44444444; calc").is_err());
        assert!(resume_command("").is_err());
        assert_eq!(encode_command("a"), "YQA=");
        let a = wt_args(Path::new("C:/x y"), "claude", "pwsh");
        assert_eq!(&a[..6], ["new-tab", "-d", "C:/x y", "pwsh", "-NoExit", "-EncodedCommand"]);
    }
}
