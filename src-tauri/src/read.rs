//! Run folders -> `model.rs`. Read-only; every JSON file may be missing, broken or have unknown fields.
use crate::model::*;
use base64::Engine;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

const QUIET: [&str; 6] = ["planned", "approved", "paused", "handover", "review", "waiting"];
const IMAGE_EXT: [&str; 4] = ["png", "jpg", "jpeg", "webp"];

pub fn data_root() -> PathBuf {
    if let Some(h) = std::env::var_os("BLOODHOUND_HOME") {
        return PathBuf::from(h);
    }
    home_dir().unwrap_or_default().join(".claude").join("bloodhound")
}

/// Where the plugin keeps `stop-request.json` and `kennel.json`. Ignores `BLOODHOUND_HOME` on purpose:
/// the plugin's own root only knows `USERPROFILE`/`HOME`.
pub fn plugin_root() -> PathBuf {
    home_dir().unwrap_or_default().join(".claude").join("bloodhound")
}

pub fn home_dir() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from)
}

/// `<project>\.claude\worktrees\bh-x` -> `<project>` (either slash); other paths come back as they are.
pub fn project_dir(cwd: &str) -> String {
    let is_sep = |c: char| c == '\\' || c == '/';
    let at = cwd.char_indices().filter(|&(_, c)| is_sep(c)).map(|(i, _)| i).find(|&i| {
        let mut it = cwd[i + 1..].splitn(3, is_sep);
        it.next() == Some(".claude") && it.next() == Some("worktrees") && it.next().is_some()
    });
    at.map_or_else(|| cwd.to_string(), |i| cwd[..i].to_string())
}

const MAX_TEXT: u64 = 4 << 20;
const MAX_IMAGE: u64 = 20 << 20;
const MAX_LOG_LINES: usize = 2000;
const MAX_RUNS: usize = 500;

/// Text of a file up to `cap` bytes; bigger or unreadable is None.
fn read_capped(p: &Path, cap: u64) -> Option<String> {
    if fs::metadata(p).ok()?.len() > cap {
        return None;
    }
    fs::read_to_string(p).ok()
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Epoch ms -> `2026-11-29T21:05:31.138Z`.
pub fn iso(ms: i64) -> String {
    let z = ms.div_euclid(86_400_000) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    let t = ms.rem_euclid(86_400_000);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z", t / 3_600_000, t / 60_000 % 60, t / 1000 % 60, t % 1000)
}

/// The last `cap` bytes of a file, from the start of a whole line (a cut line or multi-byte character is dropped).
fn read_tail(p: &Path, cap: u64) -> Option<String> {
    use std::io::{Read, Seek, SeekFrom};
    let mut file = fs::File::open(p).ok()?;
    let len = file.metadata().ok()?.len();
    let cut = len > cap;
    if cut {
        file.seek(SeekFrom::Start(len - cap)).ok()?;
    }
    let mut buf = Vec::new();
    file.take(cap).read_to_end(&mut buf).ok()?;
    if cut {
        buf.drain(..buf.iter().position(|&b| b == b'\n').map_or(buf.len(), |i| i + 1));
    }
    Some(String::from_utf8_lossy(&buf).into_owned())
}

/// `^[0-9A-Za-z][0-9A-Za-z._-]*$`
pub fn valid_id(id: &str) -> bool {
    let mut c = id.chars();
    c.next().is_some_and(|f| f.is_ascii_alphanumeric()) && c.all(|x| x.is_ascii_alphanumeric() || matches!(x, '.' | '_' | '-'))
}

/// `2026-11-29T21:05:31.138Z` (any number of fraction digits) -> epoch ms.
pub fn parse_iso(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if b.len() < 20 || b[4] != b'-' || b[7] != b'-' || b[10] != b'T' || b[13] != b':' || b[16] != b':' {
        return None;
    }
    let n = |a: usize, l: usize| s.get(a..a + l)?.parse::<i64>().ok();
    let (y, mo, d, h, mi, sec) = (n(0, 4)?, n(5, 2)?, n(8, 2)?, n(11, 2)?, n(14, 2)?, n(17, 2)?);
    let mut rest = s.get(19..)?;
    let mut ms = 0;
    if let Some(r) = rest.strip_prefix('.') {
        let digits: String = r.chars().take_while(|c| c.is_ascii_digit()).collect();
        ms = format!("{:0<3}", &digits[..digits.len().min(3)]).parse().ok()?;
        rest = &r[digits.len()..];
    }
    if rest != "Z" {
        return None;
    }
    let y2 = if mo <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * (mo + if mo > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let days = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
    Some(((days * 24 + h) * 60 + mi) * 60_000 + sec * 1000 + ms)
}

/// The plugin writes `<file>.tmp` and then the file (no rename): a torn file falls back to its `.tmp`.
fn read_json(p: &Path) -> Option<Value> {
    let parse = |p: &Path| serde_json::from_str(read_capped(p, MAX_TEXT)?.trim_start_matches('\u{feff}')).ok();
    let mut tmp = p.as_os_str().to_owned();
    tmp.push(".tmp");
    parse(p).or_else(|| parse(Path::new(&tmp)))
}

/// A limit like the plugin's `cleanLimits`: only a finite number in bounds counts, else the default.
fn limit(l: Option<&Value>, k: &str, (lo, hi): (f64, f64), default: f64, whole: bool) -> f64 {
    l.and_then(|l| f(l, k)).filter(|v| v.is_finite() && (lo..=hi).contains(v) && (!whole || v.fract() == 0.0)).unwrap_or(default)
}

fn s(v: &Value, k: &str) -> Option<String> {
    v.get(k)?.as_str().map(str::to_string)
}
fn f(v: &Value, k: &str) -> Option<f64> {
    v.get(k)?.as_f64()
}
fn u(v: &Value, k: &str) -> u32 {
    v.get(k).and_then(Value::as_u64).unwrap_or(0) as u32
}
fn strings(v: &Value, k: &str) -> Vec<String> {
    v.get(k).and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default()
}
fn slash(p: &Path) -> String {
    p.to_string_lossy().replace('\\', "/")
}

struct Loaded {
    id: String,
    dir: PathBuf,
    run: Option<Value>,
    alpha: Option<Value>,
    /// (file stem, parsed pack file); pack files that do not parse are left out.
    packs: Vec<(String, Value)>,
    log: Vec<LogLine>,
    live: bool,
    current: bool,
}

fn load(root: &Path, id: &str, now: i64, current: &str) -> Loaded {
    let dir = root.join("runs").join(id);
    let run = read_json(&dir.join("run.json"));
    let alpha = read_json(&dir.join("alpha.json"));
    let mut packs: Vec<(String, Value)> = fs::read_dir(dir.join("pack"))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let p = e.path();
            if p.extension()? != "json" {
                return None;
            }
            let v = read_json(&p).filter(Value::is_object)?;
            Some((p.file_stem()?.to_string_lossy().into_owned(), v))
        })
        .collect();
    packs.sort_by(|a, b| a.0.cmp(&b.0));
    let names: Vec<String> = packs.iter().map(|(n, _)| n.clone()).collect();
    let log_text = read_tail(&dir.join("log.md"), MAX_TEXT); // reads the whole file when it is small, so a growing log never reads as empty
    let log = parse_log(&log_text.unwrap_or_default(), &names);
    let alive_ms = limit(run.as_ref().and_then(|r| r.get("limits")), "aliveMs", (90_000.0, 3_600_000.0), 180_000.0, false) as i64;
    let beat = alpha.as_ref().and_then(|a| s(a, "heartbeat")).and_then(|h| parse_iso(&h));
    let is_current = current.trim() == id;
    let live = is_current && beat.is_some_and(|b| now - b < alive_ms);
    Loaded { id: id.to_string(), dir, run, alpha, packs, log, live, current: is_current }
}

pub fn parse_log(text: &str, packs: &[String]) -> Vec<LogLine> {
    let mut out: Vec<LogLine> = Vec::new();
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let (at, mut body) = match line.split_once(char::is_whitespace) {
            Some((t, rest)) if parse_iso(t).is_some() => (t.to_string(), rest.trim().to_string()),
            // A line without a timestamp (the alpha appends notes by hand): keep it, under the previous time.
            _ => (out.last().map(|l| l.at.clone()).unwrap_or_default(), line.trim().to_string()),
        };
        let who = if let Some(r) = body.strip_prefix("alpha:") {
            body = r.trim().to_string();
            Some("alpha".to_string())
        } else if body.starts_with("verdict ") || body.starts_with("message to ") {
            Some("alpha".to_string())
        } else if body.starts_with("run started") || body.starts_with("run stopped") {
            Some("run".to_string())
        } else {
            let rest = body.strip_prefix("pack ").unwrap_or(&body);
            packs.iter().find(|n| rest.starts_with(&format!("{n} "))).cloned()
        };
        out.push(LogLine { at, who, text: body });
    }
    out
}

fn goal_from_id(id: &str) -> String {
    let b = id.as_bytes();
    let dated = b.len() > 14 && b[..8].iter().all(u8::is_ascii_digit) && b[8] == b'-' && b[9..13].iter().all(u8::is_ascii_digit) && b[13] == b'-';
    id[if dated { 14 } else { 0 }..].replace('-', " ")
}

fn created_from_id(id: &str) -> Option<String> {
    let d = id.get(..13)?;
    let iso = format!("{}-{}-{}T{}:{}:00Z", &d[..4], &d[4..6], &d[6..8], &d[9..11], &d[11..13]);
    parse_iso(&iso).map(|_| iso)
}

fn needs(status: &str, rejections: u32, question: Option<&str>, last: Option<i64>, now: i64, silent_min: f64) -> Option<Need> {
    if status == "stuck" {
        let what = if rejections > 0 { format!("rejected {} time{}", rejections, if rejections == 1 { "" } else { "s" }) } else { "needs a decision".into() };
        return Some(Need { kind: NeedKind::Stuck, what });
    }
    if let Some(l) = last
        && !QUIET.contains(&status)
        && (now - l) as f64 >= silent_min * 60_000.0
    {
        return Some(Need { kind: NeedKind::Howl, what: format!("silent {} min", (now - l) / 60_000) });
    }
    match question {
        Some(q) if status == "waiting" && !q.is_empty() => Some(Need { kind: NeedKind::Question, what: q.to_string() }),
        _ => None,
    }
}

fn pack_base(v: &Value, stem: &str, l: &Loaded, now: i64) -> Pack {
    let silent_min = limit(l.run.as_ref().and_then(|r| r.get("limits")), "silentMin", (1.0, 1440.0), 30.0, true);
    let status = s(v, "status").unwrap_or_else(|| "planned".into());
    let question = s(v, "question").filter(|q| !q.is_empty());
    let rejections = u(v, "rejections");
    let last_progress_at = s(v, "lastProgressAt");
    let cost = v.get("cost").cloned().unwrap_or(Value::Null);
    let need = if l.live { needs(&status, rejections, question.as_deref(), last_progress_at.as_deref().and_then(parse_iso), now, silent_min) } else { None };
    Pack {
        name: s(v, "name").unwrap_or_else(|| stem.to_string()),
        kind: s(v, "kind"),
        status,
        model: s(v, "model"),
        cwd: s(v, "cwd"),
        session_id: s(v, "sessionId"),
        branch: s(v, "branch"),
        context_pct: f(v, "contextPct"),
        last_step: s(v, "lastStep"),
        question,
        last_from_alpha: s(v, "lastFromAlpha"),
        cost_usd: f(&cost, "usd").unwrap_or(0.0) + f(&cost, "before").unwrap_or(0.0),
        pups: u(&cost, "pups"),
        pups_running: u(&cost, "running"),
        updated_at: s(v, "updatedAt"),
        last_progress_at,
        rejections,
        verdict: None,
        report: s(v, "report"),
        findings: None,
        screens: vec![],
        needs: need,
    }
}

/// The newest usage measurement of the alpha or a pack; the reset times always come from the alpha.
fn usage_of(l: &Loaded) -> Option<Usage> {
    let au = l.alpha.as_ref().and_then(|a| a.get("usage"));
    let beat = l.alpha.as_ref().and_then(|a| s(a, "heartbeat")).filter(|h| !h.starts_with("1970-01-01"));
    let alpha_at = au.and_then(|u| s(u, "at")).or(beat);
    let cands = std::iter::once((alpha_at, au)).chain(l.packs.iter().map(|(_, p)| (p.get("usage").and_then(|u| s(u, "at")), p.get("usage"))));
    let mut best: Option<(i64, String, &Value)> = None;
    for (at, u) in cands {
        let (Some(at), Some(u)) = (at, u) else { continue };
        let Some(t) = parse_iso(&at) else { continue };
        if best.as_ref().is_none_or(|b| t > b.0) {
            best = Some((t, at, u));
        }
    }
    let (_, at, u) = best?;
    Some(Usage {
        five_hour_pct: f(u, "fiveHour"),
        week_pct: f(u, "week"),
        at: Some(at),
        five_resets_at: au.and_then(|a| s(a, "fiveResetsAt").or_else(|| s(a, "resetsAt"))),
        week_resets_at: au.and_then(|a| s(a, "weekResetsAt")),
    })
}

fn summary(l: &Loaded, now: i64) -> RunSummary {
    let packs: Vec<Pack> = l.packs.iter().map(|(n, v)| pack_base(v, n, l, now)).collect();
    let mut kinds: Vec<RunKind> = packs
        .iter()
        .filter_map(|p| match p.kind.as_deref() {
            Some("build") => Some(RunKind::Build),
            Some("check") => Some(RunKind::Check),
            Some("research") => Some(RunKind::Research),
            _ => None,
        })
        .collect();
    kinds.dedup();
    let kind = match kinds.as_slice() {
        [] => RunKind::Unknown,
        [k] => k.clone(),
        _ if kinds.iter().all(|k| *k == kinds[0]) => kinds[0].clone(),
        _ => RunKind::Mixed,
    };
    let created_at = l.run.as_ref().and_then(|r| s(r, "createdAt")).or_else(|| created_from_id(&l.id));
    let state = if l.live {
        RunState::Live
    } else if l.log.iter().rev().find(|x| x.text.starts_with("run stopped") || x.text.starts_with("run started") || x.text == "resumed").is_some_and(|x| x.text.starts_with("run stopped")) {
        RunState::Stopped
    } else {
        RunState::Ended
    };
    RunSummary {
        id: l.id.clone(),
        goal: l.run.as_ref().and_then(|r| s(r, "goal")).filter(|g| !g.trim().is_empty()).unwrap_or_else(|| goal_from_id(&l.id)),
        last_event_at: l.log.iter().rev().find(|x| parse_iso(&x.at).is_some()).map(|x| x.at.clone()).or_else(|| created_at.clone()),
        created_at,
        state,
        kind,
        packs: packs.len() as u32,
        pack_cost_usd: packs.iter().map(|p| p.cost_usd).sum(),
        alpha_cost_usd: l.alpha.as_ref().and_then(|a| a.get("cost")).filter(|c| c.is_object()).and_then(|c| Some(f(c, "usd")? + f(c, "before").unwrap_or(0.0))), // no usd reading yet: not recorded, like the plugin's costTotal
        project: packs.iter().find_map(|p| p.cwd.as_deref()).map(project_dir),
        usage: usage_of(l),
        needs_you: packs.iter().filter(|p| p.needs.is_some()).count() as u32,
    }
}

fn run_ids(root: &Path) -> Vec<String> {
    let mut ids: Vec<String> = fs::read_dir(root.join("runs"))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir())
        .filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| valid_id(n))
        .collect();
    ids.sort_by(|a, b| b.cmp(a));
    ids.truncate(MAX_RUNS);
    ids
}

fn current_run(root: &Path) -> String {
    fs::read_to_string(root.join("current")).unwrap_or_default()
}

pub fn list_runs_in(root: &Path, now: i64) -> Vec<RunSummary> {
    let current = current_run(root);
    run_ids(root).iter().map(|id| summary(&load(root, id, now, &current), now)).collect()
}

fn load_findings(cwd: &str, report: &str) -> Option<Findings> {
    let path = Path::new(cwd).join(report).with_extension("findings.json");
    // The findings file itself must be a plain file, not a link (the folders above it are checked by no_links).
    if !fs::symlink_metadata(&path).is_ok_and(|m| m.file_type().is_file()) {
        return None;
    }
    // No `.tmp` fallback here: a pack writes this file itself (not the plugin's tmp-then-write), and the fallback
    // would open a second path that was never checked for links.
    let v: Value = serde_json::from_str(read_capped(&path, MAX_TEXT)?.trim_start_matches('\u{feff}')).ok()?;
    let items = v
        .get("items")?
        .as_array()?
        .iter()
        .enumerate()
        .filter(|(_, i)| i.is_object())
        .map(|(n, i)| Finding {
            id: s(i, "id").unwrap_or_else(|| format!("#{}", n + 1)),
            title: s(i, "title").unwrap_or_default(),
            where_: s(i, "where"),
            severity: s(i, "severity"),
            evidence: s(i, "evidence"),
            scenario: s(i, "scenario"),
            confirmed: i.get("confirmed").and_then(Value::as_bool),
            confirm_note: s(i, "confirmNote"),
        })
        .collect();
    Some(Findings { scope: s(&v, "scope"), items })
}

fn collect_images(dir: &Path, depth: u32, skip: &[String], out: &mut Vec<String>) {
    let mut entries: Vec<_> = fs::read_dir(dir).into_iter().flatten().flatten().collect();
    entries.sort_by_key(|e| e.file_name());
    for e in entries {
        let p = e.path();
        // DirEntry::file_type does not follow links; on Windows a junction counts as a link too. Skip them all.
        let Ok(t) = e.file_type() else { continue };
        if t.is_symlink() {
            continue;
        }
        if t.is_dir() {
            let name = e.file_name().to_string_lossy().into_owned();
            if depth < 3 && !skip.contains(&name) {
                collect_images(&p, depth + 1, &[], out);
            }
        } else if out.len() < 40 && p.extension().is_some_and(|x| IMAGE_EXT.contains(&x.to_string_lossy().to_lowercase().as_str())) {
            out.push(slash(&p));
        }
    }
}

/// No link or junction anywhere from `base` down to `base/rel` (checked without following links).
fn no_links(base: &Path, rel: &Path) -> bool {
    let mut p = base.to_path_buf();
    let mut steps = vec![p.clone()];
    for c in rel.components() {
        p.push(c);
        steps.push(p.clone());
    }
    steps.iter().all(|s| fs::symlink_metadata(s).map(|m| !m.file_type().is_symlink()).unwrap_or(true))
}

fn safe_relative(p: &str) -> bool {
    use std::path::Component::{CurDir, Normal};
    Path::new(p).components().all(|c| matches!(c, Normal(_) | CurDir))
}

/// A relative path to a `.md` file in at least one folder (a report always sits in its own folder).
fn report_ok(p: &str) -> bool {
    use std::path::Component::Normal;
    safe_relative(p) && p.ends_with(".md") && Path::new(p).components().filter(|c| matches!(c, Normal(_))).count() >= 2
}

/// An absolute path on a local drive. Refuses UNC and device paths, so reading a pack's cwd never reaches
/// out to a network share (which on Windows would send the user's credentials).
pub fn local_path(p: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        p.is_absolute() && matches!(p.components().next(), Some(Component::Prefix(x)) if matches!(x.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
    }
    #[cfg(not(windows))]
    {
        p.is_absolute()
    }
}

/// `<project>/.claude/worktrees/reports-<run>` -> `<project>`: the report worktree that plugin 0.8 makes per hunt.
fn report_project(cwd: &str) -> Option<PathBuf> {
    let wt = Path::new(cwd);
    let trees = wt.parent()?;
    let claude = trees.parent()?;
    let ok = wt.file_name()?.to_string_lossy().starts_with("reports-") && trees.file_name()? == "worktrees" && claude.file_name()? == ".claude";
    if ok { claude.parent().map(Path::to_path_buf) } else { None }
}

/// The folder a pack's report is in: its cwd, or the project once the alpha moved the report out of the report
/// worktree: the pack is approved, or the worktree is gone (an early stop). None when a path check fails.
fn report_base(v: &Value, cwd: &str, report: &str) -> Option<String> {
    let ok = |b: &Path| local_path(b) && no_links(b, Path::new(report));
    let wt = Path::new(cwd);
    if !report_ok(report) || !ok(wt) {
        return None;
    }
    let gone = |p: &Path| fs::symlink_metadata(p).is_err();
    match report_project(cwd) {
        Some(project) if gone(&wt.join(report)) && (s(v, "status").as_deref() == Some("approved") || gone(wt)) => ok(&project).then(|| project.to_string_lossy().into_owned()),
        _ => Some(cwd.to_string()),
    }
}

fn full_pack(v: &Value, stem: &str, l: &Loaded, now: i64) -> Pack {
    let mut p = pack_base(v, stem, l, now);
    p.verdict = read_json(&l.dir.join("verdicts").join(format!("{stem}.json"))).map(|x| Verdict {
        approved: x.get("approved").and_then(Value::as_bool).unwrap_or(false),
        notes: s(&x, "notes").unwrap_or_default(),
        round: x.get("round").and_then(Value::as_u64).map(|r| r as u32),
        at: s(&x, "at"),
    });
    if let (Some(cwd), Some(report)) = (p.cwd.clone(), p.report.clone())
        && let Some(base) = report_base(v, &cwd, &report)
    {
        p.findings = load_findings(&base, &report);
        // Packs of one run may share a report folder: leave out the subfolders named after the other packs.
        let skip: Vec<String> = l.packs.iter().map(|(n, _)| n.clone()).filter(|n| *n != p.name && *n != stem).collect();
        if let Some(folder) = Path::new(&base).join(&report).parent() {
            collect_images(folder, 0, &skip, &mut p.screens);
        }
    }
    p
}

/// `overview.md` in the report folder of the first pack whose cwd and report pass the path checks.
fn overview_of(l: &Loaded) -> Option<String> {
    l.packs.iter().find_map(|(_, v)| {
        let (cwd, report) = (s(v, "cwd")?, s(v, "report")?);
        let base = report_base(v, &cwd, &report)?;
        let p = Path::new(&base).join(&report).parent()?.join("overview.md");
        // Plain file only, and no `.tmp` fallback: the pack's folder is not the plugin's.
        if !fs::symlink_metadata(&p).is_ok_and(|m| m.file_type().is_file()) {
            return None;
        }
        read_capped(&p, MAX_TEXT)
    })
}

/// The desk's pending stop request for this run, if `stop-request.json` names it. No `.tmp` fallback (see `read_json`):
/// a leftover `.tmp` is a request the plugin never saw.
pub fn stop_asked_at(plugin_root: &Path, id: &str) -> Option<String> {
    let v: Value = serde_json::from_str(read_capped(&plugin_root.join("stop-request.json"), MAX_TEXT)?.trim_start_matches('\u{feff}')).ok()?;
    if !v.is_object() || s(&v, "run").as_deref() != Some(id) {
        return None;
    }
    s(&v, "at").filter(|at| parse_iso(at).is_some())
}

/// `kennel.json` like the plugin's `cleanLimits`: out of bounds or missing is None (the default) for the counts.
pub fn kennel_in(plugin_root: &Path) -> Kennel {
    let v = read_json(&plugin_root.join("kennel.json")).unwrap_or(Value::Null);
    let l = v.get("limits");
    let count = |l: Option<&Value>, k: &str, hi: f64| Some(limit(l, k, (1.0, hi), f64::NAN, true)).filter(|x| !x.is_nan()).map(|x| x as u32);
    let pct = |k: &str, d: f64| limit(l, k, (10.0, 100.0), d, false);
    Kennel {
        max_pack: count(l, "maxPack", 12.0),
        max_pups: count(l, "maxPups", 16.0),
        max_heavy: count(Some(&v), "maxHeavy", 12.0),
        no_new_at: pct("noNewAt", 85.0),
        pause5h_at: pct("pause5hAt", 95.0),
        pause_week_at: pct("pauseWeekAt", 98.0),
    }
}

pub fn get_run_in(root: &Path, id: &str, now: i64) -> Result<RunDetail, String> {
    if !valid_id(id) || !root.join("runs").join(id).is_dir() {
        return Err(format!("No hunt called '{id}'."));
    }
    let l = load(root, id, now, &current_run(root));
    let text = |n: &str| read_capped(&l.dir.join(n), MAX_TEXT);
    let alpha = l.alpha.as_ref().map(|a| {
        let usage = a.get("usage").cloned().unwrap_or(Value::Null);
        Alpha {
            session_id: s(a, "sessionId").or_else(|| s(a, "sessionName")),
            // stop writes the epoch as heartbeat so packs see a dead alpha; that is "no heartbeat", not a time.
            heartbeat: s(a, "heartbeat").filter(|h| !h.starts_with("1970-01-01")),
            context_pct: f(a, "contextPct"),
            five_hour_pct: f(&usage, "fiveHour"),
            week_pct: f(&usage, "week"),
            resets_at: s(&usage, "resetsAt"),
            paused: !matches!(a.get("paused"), None | Some(Value::Null) | Some(Value::Bool(false))),
        }
    });
    let run = l.run.clone().unwrap_or(Value::Null);
    Ok(RunDetail {
        summary: summary(&l, now),
        mandate: s(&run, "mandate"),
        decisions: strings(&run, "decisions"),
        criteria: strings(&run, "criteria"),
        alpha,
        packs: l.packs.iter().map(|(n, v)| full_pack(v, n, &l, now)).collect(),
        log: l.log[l.log.len().saturating_sub(MAX_LOG_LINES)..].to_vec(),
        report: text("report.md").or_else(|| text("rapport.md")),
        followup: text("followup.md"),
        folder: slash(&l.dir),
        current: l.current,
        stop_asked_at: None,
        overview: overview_of(&l),
    })
}

pub fn read_image_in(root: &Path, run_id: &str, pack: &str, path: &str, now: i64) -> Result<String, String> {
    if !valid_id(run_id) || !root.join("runs").join(run_id).is_dir() {
        return Err(format!("No hunt called '{run_id}'."));
    }
    // Only the asked pack is built, not the whole run.
    let l = load(root, run_id, now, &current_run(root));
    let (stem, v) = l.packs.iter().find(|(n, v)| s(v, "name").as_deref().unwrap_or(n) == pack).ok_or_else(|| format!("No pack called '{pack}' in this hunt."))?;
    let p = full_pack(v, stem, &l, now);
    if !p.screens.iter().any(|x| x == path) {
        return Err("That image is not one of this pack's screens.".into());
    }
    // `screens` only holds plain files reached without links; check the file itself again right before reading.
    // shortcut: a link swapped in between this check and the read is not caught; fine for the user's own folders.
    if fs::symlink_metadata(path).map(|m| !m.file_type().is_file()).unwrap_or(true) {
        return Err("That image is not a plain file.".into());
    }
    if fs::metadata(path).map(|m| m.len() > MAX_IMAGE).unwrap_or(true) {
        return Err("That image is too big to show (over 20 MiB).".into());
    }
    let bytes = fs::read(path).map_err(|e| format!("Could not read the image: {e}"))?;
    let ext = Path::new(path).extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "webp" => "image/webp",
        _ => "image/jpeg",
    };
    Ok(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

/// Folders of earlier runs that still exist, newest run first.
pub fn recent_folders_in(root: &Path, now: i64) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    let current = current_run(root);
    for id in run_ids(root) {
        for (_, v) in load(root, &id, now, &current).packs {
            if let Some(c) = s(&v, "cwd").map(|c| project_dir(&c))
                && local_path(Path::new(&c))
                && Path::new(&c).is_dir()
                && !out.contains(&c)
            {
                out.push(c);
            }
        }
    }
    out
}

#[cfg(test)]
pub mod testfix {
    //! Copies `fixtures/` to a temp folder and fills in `${FIXTURE}` and `${NOW[+-]nM|S}`.
    use super::*;

    fn fill(text: &str, base: &str, now: i64) -> String {
        let mut text = text.replace("${FIXTURE}", base);
        while let Some(i) = text.find("${NOW") {
            let j = text[i..].find('}').map(|j| i + j).expect("unclosed ${NOW");
            let spec = &text[i + 5..j];
            let delta = if spec.is_empty() {
                0
            } else {
                let n: i64 = spec[1..spec.len() - 1].parse().unwrap();
                let unit = if spec.ends_with('M') { 60_000 } else { 1000 };
                if spec.starts_with('-') { -n * unit } else { n * unit }
            };
            text.replace_range(i..=j, &iso(now + delta));
        }
        text
    }

    fn copy(from: &Path, to: &Path, base: &str, now: i64) {
        fs::create_dir_all(to).unwrap();
        for e in fs::read_dir(from).unwrap().flatten() {
            let (a, b) = (e.path(), to.join(e.file_name()));
            let name = e.file_name().to_string_lossy().into_owned();
            if a.is_dir() {
                copy(&a, &b, base, now);
            } else if name.ends_with(".json") || name.ends_with(".md") || name == "current" {
                fs::write(b, fill(&fs::read_to_string(a).unwrap(), base, now)).unwrap();
            } else {
                fs::copy(a, b).unwrap();
            }
        }
    }

    /// Returns (data root, base folder with the demo project).
    pub fn materialize(name: &str) -> (PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("bhdesk-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("fixtures");
        let b = slash(&base);
        let now = now_ms();
        copy(&src.join("runs"), &base.join("home").join("runs"), &b, now);
        copy(&src.join("projects"), &base.join("projects"), &b, now);
        fs::write(base.join("home").join("current"), fs::read_to_string(src.join("current")).unwrap()).unwrap();
        (base.join("home"), base)
    }
}

#[cfg(test)]
mod tests {
    use super::testfix::materialize;
    use super::*;

    #[test]
    fn lists_fixture_runs() {
        let (root, _) = materialize("list");
        let runs = list_runs_in(&root, now_ms());
        assert_eq!(runs.len(), 4);
        let ids: Vec<_> = runs.iter().map(|r| r.id.as_str()).collect();
        let mut sorted = ids.clone();
        sorted.sort_by(|a, b| b.cmp(a));
        assert_eq!(ids, sorted);
        let live = &runs[0];
        assert_eq!(live.state, RunState::Live);
        assert!(live.needs_you >= 2, "needs_you = {}", live.needs_you);
        assert_eq!(live.kind, RunKind::Mixed);
    }

    #[test]
    fn sniff_run_detail() {
        let (root, _) = materialize("sniff");
        let d = get_run_in(&root, "20261129-2105-sniff-test-of-the-whole", now_ms()).unwrap();
        assert_eq!(d.packs.len(), 3);
        assert_eq!(d.packs.iter().map(|p| p.findings.as_ref().map_or(0, |f| f.items.len())).sum::<usize>(), 6);
        let ot = d.packs.iter().find(|p| p.name == "order-total").unwrap();
        assert_eq!(ot.screens.len(), 3);
        assert!(d.packs.iter().find(|p| p.name == "bugs").unwrap().screens.is_empty());
        assert!(d.packs.iter().all(|p| p.verdict.as_ref().is_some_and(|v| v.approved)));
        assert_eq!(d.summary.state, RunState::Stopped);
        assert_eq!(d.summary.kind, RunKind::Check);
        assert!((d.summary.pack_cost_usd - 2.384).abs() < 0.01, "{}", d.summary.pack_cost_usd);
        assert!(d.report.is_some() && d.followup.is_some());
        assert_eq!(d.alpha.unwrap().five_hour_pct, Some(29.0));
        let img = read_image_in(&root, &d.summary.id, "order-total", &ot.screens[0], now_ms()).unwrap();
        assert!(img.starts_with("data:image/jpeg;base64,"));
    }

    #[test]
    fn broken_pack_file_skips_pack() {
        let (root, _) = materialize("broken");
        let id = "20261129-2105-sniff-test-of-the-whole";
        fs::write(root.join("runs").join(id).join("pack").join("bugs.json"), "{ not json").unwrap();
        let runs = list_runs_in(&root, now_ms());
        let r = runs.iter().find(|r| r.id == id).unwrap();
        assert_eq!(r.packs, 2);
        assert_eq!(get_run_in(&root, id, now_ms()).unwrap().packs.len(), 2);
    }

    #[test]
    fn run_without_packs_or_run_json() {
        let (root, _) = materialize("bare");
        let dir = root.join("runs").join("20261201-0800-fix-the-login-form");
        fs::create_dir_all(&dir).unwrap();
        let d = get_run_in(&root, "20261201-0800-fix-the-login-form", now_ms()).unwrap();
        assert_eq!(d.summary.goal, "fix the login form");
        assert_eq!(d.summary.packs, 0);
        assert_eq!(d.summary.kind, RunKind::Unknown);
        assert_eq!(d.summary.state, RunState::Ended);
        assert_eq!(d.summary.created_at.as_deref(), Some("2026-12-01T08:00:00Z"));
        assert!(d.alpha.is_none() && d.report.is_none());
    }

    #[test]
    fn log_who_parsing() {
        let names = vec!["bugs".to_string()];
        let log = parse_log(
            "2026-11-29T21:05:48.0567893Z alpha: x\n2026-11-29T21:15:20.476Z verdict bugs: approved (round 1)\n2026-11-29T21:14:05.818Z bugs signed off (commit none)\n2026-11-29T21:05:31.138Z run stopped\n2026-11-29T21:06:55.579Z pack bugs registered (check)\n- 23:35 hand written note\n",
            &names,
        );
        let who: Vec<_> = log.iter().map(|l| l.who.as_deref()).collect();
        assert_eq!(who, [Some("alpha"), Some("alpha"), Some("bugs"), Some("run"), Some("bugs"), None]);
        assert_eq!(log[0].text, "x");
        assert_eq!(log[5].at, log[4].at);
    }

    #[test]
    fn read_image_refuses_unknown_path() {
        let (root, base) = materialize("img");
        let id = "20261129-2105-sniff-test-of-the-whole";
        let other = slash(&base.join("home").join("runs").join(id).join("run.json"));
        assert!(read_image_in(&root, id, "order-total", &other, now_ms()).is_err());
        assert!(read_image_in(&root, id, "nope", &other, now_ms()).is_err());
        let sibling = format!("{}/projects/demo-shop/docs/release/sniff-probe/order-total/../bugs.findings.json", slash(&base));
        assert!(read_image_in(&root, id, "order-total", &sibling, now_ms()).is_err());
        let d = get_run_in(&root, id, now_ms()).unwrap();
        let shot = d.packs.iter().find(|p| p.name == "order-total").unwrap().screens[0].clone();
        assert!(read_image_in(&root, id, "order-total", &shot, now_ms()).unwrap().starts_with("data:image/jpeg;base64,"));
    }

    #[cfg(windows)]
    #[test]
    fn junctions_in_the_report_folder_are_not_followed() {
        let (root, base) = materialize("junction");
        let id = "20261129-2105-sniff-test-of-the-whole";
        let outside = base.join("outside");
        fs::create_dir_all(&outside).unwrap();
        fs::write(outside.join("secret.jpg"), b"x").unwrap();
        let link = base.join("projects/demo-shop/docs/release/sniff-probe/order-total/linked");
        let win = |p: &Path| p.to_string_lossy().replace('/', "\\");
        let ok = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(win(&link)).arg(win(&outside)).output().unwrap().status.success();
        assert!(ok, "mklink /J failed");
        let d = get_run_in(&root, id, now_ms()).unwrap();
        let shots = &d.packs.iter().find(|p| p.name == "order-total").unwrap().screens;
        assert_eq!(shots.len(), 3);
        assert!(shots.iter().all(|s| !s.contains("secret")));
        let via_link = slash(&link.join("secret.jpg"));
        assert!(read_image_in(&root, id, "order-total", &via_link, now_ms()).is_err());

        // Only the findings file is a link. A file symlink needs admin rights, so a junction named like the file
        // stands in: the rule is that anything but a plain file is refused.
        let findings = base.join("projects/demo-shop/docs/release/sniff-probe/bugs.findings.json");
        fs::remove_file(&findings).unwrap();
        let ok = std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(win(&findings)).arg(win(&outside)).output().unwrap().status.success();
        assert!(ok, "mklink /J failed");
        let d = get_run_in(&root, id, now_ms()).unwrap();
        assert!(d.packs.iter().find(|p| p.name == "bugs").unwrap().findings.is_none());
    }

    #[test]
    fn findings_never_fall_back_to_tmp() {
        let (root, base) = materialize("findings-tmp");
        let id = "20261129-2105-sniff-test-of-the-whole";
        let f = base.join("projects/demo-shop/docs/release/sniff-probe/bugs.findings.json");
        let good = fs::read_to_string(&f).unwrap();
        fs::write(&f, "{ broken").unwrap();
        fs::write(base.join("projects/demo-shop/docs/release/sniff-probe/bugs.findings.json.tmp"), good).unwrap();
        let d = get_run_in(&root, id, now_ms()).unwrap();
        assert!(d.packs.iter().find(|p| p.name == "bugs").unwrap().findings.is_none());
    }

    #[test]
    fn a_moved_report_is_read_from_the_project_once_approved() {
        let (root, base) = materialize("moved");
        let project = slash(&base.join("projects/demo-shop"));
        let wt = format!("{project}/.claude/worktrees/reports-{SNIFF}");
        let packs = root.join("runs").join(SNIFF).join("pack");
        let set = |status: &str| {
            for e in fs::read_dir(&packs).unwrap().flatten() {
                let mut v: Value = serde_json::from_str(&fs::read_to_string(e.path()).unwrap()).unwrap();
                v["cwd"] = wt.clone().into();
                v["status"] = status.into();
                fs::write(e.path(), v.to_string()).unwrap();
            }
        };
        let bugs = |d: &RunDetail| d.packs.iter().find(|p| p.name == "bugs").unwrap().findings.is_some();
        set("approved");
        let d = get_run_in(&root, SNIFF, now_ms()).unwrap();
        assert!(bugs(&d) && d.overview.is_some());
        assert_eq!(d.packs.iter().find(|p| p.name == "order-total").unwrap().screens.len(), 3);
        // Not approved, but the worktree is gone: an early stop moved its report too.
        set("working");
        assert!(bugs(&get_run_in(&root, SNIFF, now_ms()).unwrap()));
        // Not approved while the worktree is there: a report in the project is not this pack's.
        fs::create_dir_all(&wt).unwrap();
        let d = get_run_in(&root, SNIFF, now_ms()).unwrap();
        assert!(!bugs(&d) && d.overview.is_none());
        // Approved but not moved yet: the worktree's own report wins.
        set("approved");
        let dir = Path::new(&wt).join("docs/release/sniff-probe");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("bugs.md"), "new").unwrap();
        assert!(!bugs(&get_run_in(&root, SNIFF, now_ms()).unwrap()));
    }

    #[test]
    fn only_a_report_worktree_has_a_project_behind_it() {
        let p = |c: &str| report_project(c).map(|p| slash(&p));
        assert_eq!(p("/p/.claude/worktrees/reports-r1/").as_deref(), Some("/p"));
        // A project that is itself a worktree: its own folder, not the main checkout.
        assert_eq!(p("/p/.claude/worktrees/foo/.claude/worktrees/reports-r1").as_deref(), Some("/p/.claude/worktrees/foo"));
        for c in ["/p", "/p/.claude/worktrees/bh-x", "/p/worktrees/reports-r1", "/p/.claude/worktrees/reports-r1/sub"] {
            assert_eq!(p(c), None, "{c}");
        }
    }

    #[test]
    fn report_paths_must_be_plain_relative() {
        for bad in ["/srv/x/r.md", "../r.md"] {
            assert!(!safe_relative(bad), "{bad}");
        }
        // Elsewhere `\` and `C:` are plain file name characters, so these stay inside the folder.
        #[cfg(windows)]
        for bad in [r"\srv\x\r.md", "C:r.md", r"C:\r.md"] {
            assert!(!safe_relative(bad), "{bad}");
        }
        assert!(safe_relative("docs/release/x/r.md"));
    }

    #[test]
    fn report_needs_md_and_a_folder() {
        for bad in ["", ".", "r.md", "docs/x/r.txt", "../x/r.md"] {
            assert!(!report_ok(bad), "{bad:?}");
        }
        assert!(report_ok("docs/x/r.md") && report_ok("x/r.md"));
    }

    #[test]
    fn worktree_cwds_become_the_project() {
        assert_eq!(project_dir(r"C:\p\app\.claude\worktrees\bh-x"), r"C:\p\app");
        assert_eq!(project_dir("C:/p/app/.claude/worktrees/bh-x/sub"), "C:/p/app");
        assert_eq!(project_dir(r"C:\p\app"), r"C:\p\app");
        assert_eq!(project_dir(r"C:\p\app\.claude\worktrees"), r"C:\p\app\.claude\worktrees");
    }

    #[test]
    fn limits_are_clamped_and_tmp_is_a_fallback() {
        let v: Value = serde_json::json!({"aliveMs": 5, "silentMin": 1.5, "a": 120000, "b": 99999999});
        assert_eq!(limit(Some(&v), "aliveMs", (90_000.0, 3_600_000.0), 180_000.0, false), 180_000.0);
        assert_eq!(limit(Some(&v), "silentMin", (1.0, 1440.0), 30.0, true), 30.0);
        assert_eq!(limit(Some(&v), "a", (90_000.0, 3_600_000.0), 1.0, false), 120_000.0);
        assert_eq!(limit(Some(&v), "b", (90_000.0, 3_600_000.0), 1.0, false), 1.0);
        let (root, _) = materialize("tmp");
        let id = "20261129-2105-sniff-test-of-the-whole";
        let f = root.join("runs").join(id).join("pack").join("bugs.json");
        fs::copy(&f, root.join("runs").join(id).join("pack").join("bugs.json.tmp")).unwrap();
        fs::write(&f, "{ torn").unwrap();
        assert_eq!(get_run_in(&root, id, now_ms()).unwrap().packs.len(), 3);
    }

    #[test]
    fn files_and_folders_vanishing_mid_read_do_not_panic() {
        // The watcher thread reads every live hunt every 5 s while the alpha cleans up: nothing may unwind.
        let (root, _) = materialize("vanish");
        let id = "20261129-2105-sniff-test-of-the-whole";
        let run = root.join("runs").join(id);
        let _ = fs::remove_file(run.join("pack").join("bugs.json"));
        let _ = get_run_in(&root, id, now_ms());
        let _ = fs::remove_file(run.join("log.md"));
        let _ = fs::remove_file(root.join("current"));
        let _ = list_runs_in(&root, now_ms());
        fs::remove_dir_all(&run).unwrap();
        assert!(get_run_in(&root, id, now_ms()).is_err());
        let _ = list_runs_in(&root, now_ms());
        fs::remove_dir_all(root.join("runs")).unwrap();
        assert!(list_runs_in(&root, now_ms()).is_empty());
    }

    #[test]
    fn stopped_only_if_stop_is_the_last_start_or_stop() {
        let (root, _) = materialize("stop");
        let id = "20261129-2105-sniff-test-of-the-whole";
        let log = root.join("runs").join(id).join("log.md");
        let old = fs::read_to_string(&log).unwrap();
        assert_eq!(get_run_in(&root, id, now_ms()).unwrap().summary.state, RunState::Stopped);
        fs::write(&log, format!("{old}\n2026-11-30T10:00:00.000Z resumed\n")).unwrap();
        assert_eq!(get_run_in(&root, id, now_ms()).unwrap().summary.state, RunState::Ended);
        fs::write(&log, format!("{old}\n2026-11-30T10:00:00.000Z resumed\n2026-11-30T11:00:00.000Z run stopped\n")).unwrap();
        assert_eq!(get_run_in(&root, id, now_ms()).unwrap().summary.state, RunState::Stopped);
    }

    #[test]
    fn log_is_capped_but_summary_sees_the_last_line() {
        let (root, _) = materialize("biglog");
        let id = "20261129-2105-sniff-test-of-the-whole";
        let lines: String = (0..2500).map(|i| format!("2026-11-30T10:{:02}:{:02}.000Z alpha: n{i}\n", i / 60 % 60, i % 60)).collect();
        fs::write(root.join("runs").join(id).join("log.md"), lines).unwrap();
        let d = get_run_in(&root, id, now_ms()).unwrap();
        assert_eq!(d.log.len(), 2000);
        assert_eq!(d.log[1999].text, "n2499");
        assert_eq!(d.summary.last_event_at.as_deref(), Some(d.log[1999].at.as_str()));
    }

    #[test]
    fn rejects_bad_ids() {
        let (root, _) = materialize("ids");
        for bad in ["..", "../x", "a/b", "", ".hidden", "a b"] {
            assert!(get_run_in(&root, bad, now_ms()).is_err(), "{bad}");
        }
    }

    #[test]
    fn needs_rules() {
        let n = needs("stuck", 2, None, None, 0, 30.0).unwrap();
        assert_eq!((n.kind, n.what.as_str()), (NeedKind::Stuck, "rejected 2 times"));
        assert_eq!(needs("working", 0, None, Some(0), 40 * 60_000, 30.0).unwrap().what, "silent 40 min");
        assert!(needs("review", 0, None, Some(0), 40 * 60_000, 30.0).is_none());
        assert_eq!(needs("waiting", 0, Some("why?"), Some(0), 0, 30.0).unwrap().kind, NeedKind::Question);
    }

    const LIVE: &str = "20261130-0900-add-dark-mode-to-the-settings";
    const SNIFF: &str = "20261129-2105-sniff-test-of-the-whole";

    #[test]
    fn costs_project_and_old_runs() {
        let (root, _) = materialize("costs");
        let runs = list_runs_in(&root, now_ms());
        let live = runs.iter().find(|r| r.id == LIVE).unwrap();
        assert!((live.alpha_cost_usd.unwrap() - 0.23).abs() < 0.001);
        // theme: 0.91 + 0.1 before, plus the other packs
        let packs_only = get_run_in(&root, LIVE, now_ms()).unwrap().packs.iter().map(|p| p.cost_usd).sum::<f64>();
        assert!((live.pack_cost_usd - packs_only).abs() < 1e-9);
        let theme = get_run_in(&root, LIVE, now_ms()).unwrap().packs.into_iter().find(|p| p.name == "theme").unwrap();
        assert!((theme.cost_usd - 1.01).abs() < 0.001);
        assert!(live.project.as_deref().unwrap().ends_with("demo-shop"));
        let sniff = runs.iter().find(|r| r.id == SNIFF).unwrap();
        assert_eq!(sniff.alpha_cost_usd, None);
        assert!((sniff.pack_cost_usd - 2.384).abs() < 0.01);
        let text_utils = runs.iter().find(|r| r.id.contains("text-utils")).unwrap();
        assert!((text_utils.alpha_cost_usd.unwrap() - 0.31).abs() < 0.001);
    }

    #[test]
    fn usage_is_the_newest_measurement() {
        let (root, _) = materialize("usage");
        let now = now_ms();
        let u = get_run_in(&root, LIVE, now).unwrap().summary.usage.unwrap();
        let alpha: Value = read_json(&root.join("runs").join(LIVE).join("alpha.json")).unwrap();
        assert_eq!(u.at, s(&alpha["usage"], "at"));
        assert_eq!(u.five_hour_pct, Some(41.0));
        assert!(u.five_resets_at.is_some() && u.week_resets_at.is_some());
        let old = get_run_in(&root, SNIFF, now).unwrap().summary.usage.unwrap();
        assert_eq!(old.at.as_deref(), Some("2026-11-29T21:29:03.611Z"));
        assert_eq!(old.five_hour_pct, Some(29.0));
        assert_eq!(old.five_resets_at.as_deref(), Some("2026-11-30T00:10:00.000Z"));
        // a pack measured later wins, the reset times stay the alpha's
        let pf = root.join("runs").join(LIVE).join("pack").join("store.json");
        let mut p: Value = read_json(&pf).unwrap();
        p["usage"] = serde_json::json!({"fiveHour": 50, "week": 13, "at": iso(now)});
        fs::write(&pf, p.to_string()).unwrap();
        let u2 = get_run_in(&root, LIVE, now).unwrap().summary.usage.unwrap();
        assert_eq!(u2.five_hour_pct, Some(50.0));
        assert_eq!(u2.five_resets_at, u.five_resets_at);
    }

    #[test]
    fn log_tail_starts_at_a_whole_line() {
        let dir = std::env::temp_dir().join(format!("bhdesk-tail-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("log.md");
        let lines: String = (0..40).map(|i| format!("2026-11-30T10:00:{:02}.000Z alpha: \u{142}\u{142}\u{142} n{i}\n", i % 60)).collect();
        fs::write(&f, &lines).unwrap();
        // every cap, so the cut falls inside a multi-byte character for some of them
        for cap in 100..140 {
            let t = read_tail(&f, cap).unwrap();
            assert!(t.starts_with('2') && !t.contains('\u{fffd}'), "cap {cap}: {t:?}");
            assert!(t.trim_end().ends_with("n39"));
        }
        let (root, _) = materialize("bigtail");
        let big: String = (0..140_000).map(|i| format!("2026-11-30T10:00:00.000Z alpha: \u{142}\u{142}\u{142} n{i}\n")).collect();
        assert!(big.len() as u64 > MAX_TEXT);
        fs::write(root.join("runs").join(SNIFF).join("log.md"), big).unwrap();
        let d = get_run_in(&root, SNIFF, now_ms()).unwrap();
        assert_eq!(d.log.last().unwrap().text, "\u{142}\u{142}\u{142} n139999");
    }

    #[test]
    fn stopped_by_the_desk_reads_as_stopped() {
        let (root, _) = materialize("deskstop");
        let log = root.join("runs").join(SNIFF).join("log.md");
        let old = fs::read_to_string(&log).unwrap();
        fs::write(&log, format!("{old}\n2026-11-30T10:00:00.000Z resumed\n2026-11-30T11:00:00.000Z run stopped (asked from bloodhound-desk)\n")).unwrap();
        assert_eq!(get_run_in(&root, SNIFF, now_ms()).unwrap().summary.state, RunState::Stopped);
    }

    #[test]
    fn stop_request_only_counts_for_its_run() {
        let dir = std::env::temp_dir().join(format!("bhdesk-stopreq-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("stop-request.json");
        assert_eq!(stop_asked_at(&dir, "r1"), None);
        for bad in ["", "garbage", r#"{"run":"other","at":"2026-11-30T10:00:00.000Z"}"#, r#"{"run":"r1","at":"not a time"}"#, r#"["r1"]"#] {
            fs::write(&f, bad).unwrap();
            assert_eq!(stop_asked_at(&dir, "r1"), None, "{bad}");
        }
        fs::write(&f, r#"{"run":"r1","at":"2026-11-30T10:00:00.000Z","by":"bloodhound-desk"}"#).unwrap();
        assert_eq!(stop_asked_at(&dir, "r1").as_deref(), Some("2026-11-30T10:00:00.000Z"));
        // a leftover .tmp is not a request
        fs::remove_file(&f).unwrap();
        fs::write(dir.join("stop-request.json.tmp"), r#"{"run":"r1","at":"2026-11-30T10:00:00.000Z"}"#).unwrap();
        assert_eq!(stop_asked_at(&dir, "r1"), None);
    }

    #[test]
    fn kennel_reads_bounds_and_defaults() {
        let dir = std::env::temp_dir().join(format!("bhdesk-kennel-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let d = kennel_in(&dir);
        assert_eq!((d.max_pack, d.max_pups, d.max_heavy, d.no_new_at, d.pause5h_at, d.pause_week_at), (None, None, None, 85.0, 95.0, 98.0));
        fs::write(dir.join("kennel.json"), r#"{"limits":{"maxPack":6,"maxPups":99,"noNewAt":80},"maxHeavy":1.5}"#).unwrap();
        let k = kennel_in(&dir);
        assert_eq!((k.max_pack, k.max_pups, k.max_heavy, k.no_new_at), (Some(6), None, None, 80.0));
    }

    #[test]
    fn sniff_overview_and_current() {
        let (root, _) = materialize("overview");
        let sniff = get_run_in(&root, SNIFF, now_ms()).unwrap();
        assert!(sniff.overview.as_deref().unwrap().starts_with("Not ready:"));
        assert!(!sniff.current && sniff.stop_asked_at.is_none());
        assert!(get_run_in(&root, LIVE, now_ms()).unwrap().current);
    }

    /// Reads the real data root of this machine (BLOODHOUND_HOME or ~/.claude/bloodhound).
    #[test]
    #[ignore]
    fn all_real_runs_parse() {
        let root = data_root();
        let ids = run_ids(&root);
        assert!(!ids.is_empty(), "no runs under {}", root.display());
        let now = now_ms();
        let all = list_runs_in(&root, now);
        assert_eq!(all.len(), ids.len());
        for id in &ids {
            let d = get_run_in(&root, id, now).unwrap_or_else(|e| panic!("{id}: {e}"));
            assert_eq!(&d.summary.id, id);
            let mut raw = 0;
            if let Ok(rd) = fs::read_dir(root.join("runs").join(id).join("pack")) {
                raw = rd.flatten().filter(|e| e.path().extension().is_some_and(|x| x == "json")).count();
            }
            // Report where tolerance was needed.
            let sum = &d.summary;
            let notes: Vec<&str> = [
                (!root.join("runs").join(id).join("run.json").exists()).then_some("no run.json"),
                d.alpha.is_none().then_some("no alpha.json"),
                (d.packs.len() < raw).then_some("pack file skipped"),
                (sum.kind == RunKind::Unknown && !d.packs.is_empty()).then_some("pack kinds missing"),
                d.report.is_none().then_some("no report"),
                d.packs.iter().any(|p| p.verdict.is_none()).then_some("pack without verdict"),
            ]
            .into_iter()
            .flatten()
            .collect();
            println!("{id}: {:?} {:?} packs={} {}", sum.state, sum.kind, sum.packs, notes.join(", "));
        }
    }

    /// `WRITE_DEMO=1 cargo test write_demo_json` regenerates `public/fixtures/demo.json`.
    #[test]
    fn write_demo_json() {
        if std::env::var("WRITE_DEMO").is_err() {
            return;
        }
        let (root, base) = materialize("demo");
        let now = now_ms();
        let runs = list_runs_in(&root, now);
        let mut details = serde_json::Map::new();
        let mut images = serde_json::Map::new();
        for r in &runs {
            let d = get_run_in(&root, &r.id, now).unwrap();
            for p in &d.packs {
                for path in &p.screens {
                    images.insert(path.clone(), read_image_in(&root, &r.id, &p.name, path, now).unwrap().into());
                }
            }
            details.insert(r.id.clone(), serde_json::to_value(&d).unwrap());
        }
        let doc = serde_json::json!({ "runs": runs, "details": details, "images": images });
        // Keep the temp folder out of the file: the demo lives at /demo.
        let text = serde_json::to_string_pretty(&doc).unwrap().replace(&format!("{}/home", slash(&base)), "/demo/data").replace(&slash(&base), "/demo");
        assert!(!text.contains("Users"));
        let out = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("public").join("fixtures").join("demo.json");
        fs::create_dir_all(out.parent().unwrap()).unwrap();
        fs::write(out, text).unwrap();
    }
}
