//! The data the frontend sees. Serialized as camelCase JSON; mirrored by `src/types.ts`.
//! Everything is read-only: built from a run folder, never written back.
use serde::Serialize;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum RunState {
    /// `current` names this run and the alpha's heartbeat is younger than `aliveMs`.
    Live,
    /// `log.md` has a `run stopped` line.
    Stopped,
    /// Neither: the run went quiet without a stop.
    Ended,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum RunKind {
    Build,
    Check,
    Research,
    Mixed,
    Unknown,
}

/// The newest usage measurement of a run (alpha or pack), with the alpha's reset times.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub five_hour_pct: Option<f64>,
    pub week_pct: Option<f64>,
    pub at: Option<String>,
    pub five_resets_at: Option<String>,
    pub week_resets_at: Option<String>,
}

/// The plugin's limits from `kennel.json`; `None` = not set or out of bounds, i.e. the plugin's default.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Kennel {
    pub max_pack: Option<u32>,
    pub max_pups: Option<u32>,
    pub max_heavy: Option<u32>,
    pub no_new_at: f64,
    pub pause5h_at: f64,
    pub pause_week_at: f64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RunSummary {
    pub id: String,
    pub goal: String,
    pub created_at: Option<String>,
    pub state: RunState,
    pub kind: RunKind,
    pub packs: u32,
    /// Sum of `usd + before` over the packs.
    pub pack_cost_usd: f64,
    /// `before + usd` of the alpha; None in runs from before the plugin recorded it.
    pub alpha_cost_usd: Option<f64>,
    /// Full project path (`project_dir` of the first pack's cwd).
    pub project: Option<String>,
    pub usage: Option<Usage>,
    pub needs_you: u32,
    /// Timestamp of the last log line, or `created_at`.
    pub last_event_at: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Alpha {
    pub session_id: Option<String>,
    pub heartbeat: Option<String>,
    pub context_pct: Option<f64>,
    pub five_hour_pct: Option<f64>,
    pub week_pct: Option<f64>,
    pub resets_at: Option<String>,
    pub paused: bool,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Verdict {
    pub approved: bool,
    pub notes: String,
    pub round: Option<u32>,
    pub at: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Finding {
    pub id: String,
    pub title: String,
    #[serde(rename = "where")]
    pub where_: Option<String>,
    /// `low`, `medium`, `high` or `critical`; anything else is passed through as is.
    pub severity: Option<String>,
    pub evidence: Option<String>,
    pub scenario: Option<String>,
    pub confirmed: Option<bool>,
    pub confirm_note: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Findings {
    pub scope: Option<String>,
    pub items: Vec<Finding>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum NeedKind {
    Stuck,
    Howl,
    Question,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Need {
    pub kind: NeedKind,
    pub what: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Pack {
    pub name: String,
    /// `build`, `check`, `research`, or null in old runs.
    pub kind: Option<String>,
    /// The plugin's status word: planned, working, waiting, review, rejected, approved, stuck, paused, pups, handover.
    pub status: String,
    pub model: Option<String>,
    pub cwd: Option<String>,
    pub session_id: Option<String>,
    pub branch: Option<String>,
    pub context_pct: Option<f64>,
    pub last_step: Option<String>,
    pub question: Option<String>,
    pub last_from_alpha: Option<String>,
    pub cost_usd: f64,
    pub pups: u32,
    pub pups_running: u32,
    pub updated_at: Option<String>,
    pub last_progress_at: Option<String>,
    pub rejections: u32,
    pub verdict: Option<Verdict>,
    /// The pack's report path as registered (relative to `cwd`).
    pub report: Option<String>,
    pub findings: Option<Findings>,
    /// Absolute paths of image files (.png .jpg .jpeg .webp) in the report's folder and its subfolders.
    pub screens: Vec<String>,
    pub needs: Option<Need>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LogLine {
    pub at: String,
    /// `alpha`, `run`, or a pack name; null when the line names nobody known.
    pub who: Option<String>,
    pub text: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RunDetail {
    pub summary: RunSummary,
    pub mandate: Option<String>,
    pub decisions: Vec<String>,
    pub criteria: Vec<String>,
    pub alpha: Option<Alpha>,
    pub packs: Vec<Pack>,
    pub log: Vec<LogLine>,
    /// `report.md` (or the older `rapport.md`) as text.
    pub report: Option<String>,
    pub followup: Option<String>,
    /// Absolute path of the run folder.
    pub folder: String,
    /// `current` names this run.
    pub current: bool,
    /// When the desk asked this run to stop and the plugin has not yet answered; filled by the `get_run` command.
    pub stop_asked_at: Option<String>,
    /// Text of the sniff `overview.md`.
    pub overview: Option<String>,
}
