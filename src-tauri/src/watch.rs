//! Watches the live hunts, shows a tray icon and sends a notification when a hunt needs you.
//! Read-only: it only reads the run folders (like the rest of the app) and writes nothing.
use crate::model::{NeedKind, RunDetail, RunState, Usage};
use crate::read::{data_root, get_run_in, list_runs_in, now_ms};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

#[derive(Clone, Debug, PartialEq)]
pub struct LiveRun {
    pub id: String,
    pub goal: String,
    pub paused: bool,
    /// (pack, key): the question text for a question, `"stuck"` for stuck. A howl never asks.
    pub asks: Vec<(String, String)>,
}

pub fn live_run(d: &RunDetail) -> LiveRun {
    let asks = d
        .packs
        .iter()
        .filter_map(|p| {
            let n = p.needs.as_ref()?;
            let key = match n.kind {
                NeedKind::Question => n.what.clone(),
                NeedKind::Stuck => "stuck".to_string(),
                NeedKind::Howl => return None,
            };
            Some((p.name.clone(), key))
        })
        .collect();
    LiveRun { id: d.summary.id.clone(), goal: d.summary.goal.clone(), paused: d.alpha.as_ref().is_some_and(|a| a.paused), asks }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Note {
    pub title: String,
    pub body: String,
}

#[derive(Default)]
pub struct Watch {
    started: bool,
    asks: HashSet<(String, String, String)>,
    paused: HashSet<String>,
}

impl Watch {
    pub fn step(&mut self, live: &[LiveRun]) -> Vec<Note> {
        let mut notes = vec![];
        let mut asks = HashSet::new();
        let mut paused = HashSet::new();
        for r in live {
            let title = short(&r.goal, 60);
            for (pack, key) in &r.asks {
                let k = (r.id.clone(), pack.clone(), key.clone());
                if self.started && !self.asks.contains(&k) {
                    notes.push(Note { title: title.clone(), body: format!("{pack}: {key}") });
                }
                asks.insert(k);
            }
            if r.paused {
                paused.insert(r.id.clone());
            }
            if self.started && r.paused != self.paused.contains(&r.id) {
                let body = if r.paused { "Hunt paused: usage limit" } else { "Hunt resumed" };
                notes.push(Note { title, body: body.into() });
            }
        }
        self.asks = asks;
        self.paused = paused;
        self.started = true;
        notes
    }
}

/// At most `max` chars; longer text is cut to `max - 1` plus an ellipsis.
pub fn short(goal: &str, max: usize) -> String {
    if goal.chars().count() <= max {
        return goal.to_string();
    }
    goal.chars().take(max.saturating_sub(1)).chain(std::iter::once('…')).collect()
}

/// The 5-hour percent, unless it was measured before the reset it has since passed.
pub fn five_hour_now(u: &Usage, now: i64) -> Option<f64> {
    let pct = u.five_hour_pct?;
    let reset = u.five_resets_at.as_deref().and_then(crate::read::parse_iso);
    let at = u.at.as_deref().and_then(crate::read::parse_iso);
    match (reset, at) {
        (Some(r), Some(t)) if r <= now && t < r => None,
        _ => Some(pct),
    }
}

pub fn tray_text(live: &[LiveRun], five_hour: Option<f64>) -> String {
    let m: usize = live.iter().map(|r| r.asks.len()).sum();
    let mut t = format!("Bloodhound · {} live · {} need you", live.len(), m);
    if let Some(p) = five_hour {
        t.push_str(&format!(" · 5-hour {}%", p.round()));
    }
    t
}

/// The tray icon, plain and with the red dot. macOS has its own pair: the window icon is a dark square
/// that turns to noise at menu bar size, and a dot in its corner would cover the blood drop.
#[cfg(target_os = "macos")]
fn tray_icons(_: &AppHandle) -> Option<(Image<'static>, Image<'static>)> {
    Some((tauri::include_image!("./icons/tray-mac.png"), tauri::include_image!("./icons/tray-mac-dot.png")))
}

#[cfg(not(target_os = "macos"))]
fn tray_icons(app: &AppHandle) -> Option<(Image<'static>, Image<'static>)> {
    let i = app.default_window_icon()?;
    let (w, h) = (i.width(), i.height());
    Some((Image::new_owned(i.rgba().to_vec(), w, h), Image::new_owned(with_dot(i.rgba(), w, h), w, h)))
}

/// The icon with a red disc in the bottom right corner.
#[cfg(any(not(target_os = "macos"), test))]
pub fn with_dot(rgba: &[u8], w: u32, h: u32) -> Vec<u8> {
    let mut out = rgba.to_vec();
    let (cx, cy, r) = (0.75 * w as f64, 0.75 * h as f64, 0.22 * w.min(h) as f64);
    for y in 0..h {
        for x in 0..w {
            let (dx, dy) = (x as f64 + 0.5 - cx, y as f64 + 0.5 - cy);
            if dx * dx + dy * dy <= r * r {
                let i = ((y * w + x) * 4) as usize;
                if let Some(px) = out.get_mut(i..i + 4) {
                    px.copy_from_slice(&[0xf8, 0x51, 0x49, 255]);
                }
            }
        }
    }
    out
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn notify(app: &AppHandle, n: &Note) {
    let _ = app.notification().builder().title(&n.title).body(&n.body).show();
}

/// First close in this process: hide to the tray and say so once.
pub fn hide_to_tray(app: &AppHandle) {
    static TOLD: AtomicBool = AtomicBool::new(false);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    if !TOLD.swap(true, Ordering::Relaxed) {
        notify(app, &Note { title: "Bloodhound keeps running in the tray".into(), body: "Use Quit in the tray menu to close it.".into() });
    }
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let menu = Menu::with_items(app, &[&MenuItem::with_id(app, "open", "Open", true, None::<&str>)?, &MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?])?;
    let icons = tray_icons(app);
    let tray = TrayIconBuilder::new()
        .tooltip("Bloodhound")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, e| match e.id().as_ref() {
            "open" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|t, e| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                show_main(t.app_handle());
            }
        });
    let tray = match &icons {
        Some((plain, _)) => tray.icon(plain.clone()),
        None => tray,
    }
    .build(app)?;

    let app = app.clone();
    std::thread::spawn(move || {
        let mut watch = Watch::default();
        let (mut last_tip, mut last_dot) = (String::new(), false);
        loop {
            let root = data_root();
            let now = now_ms();
            let runs = list_runs_in(&root, now);
            let live: Vec<LiveRun> = runs
                .iter()
                .filter(|r| r.state == RunState::Live)
                .filter_map(|r| get_run_in(&root, &r.id, now).ok())
                .map(|d| live_run(&d))
                .collect();
            for n in watch.step(&live) {
                notify(&app, &n);
            }
            let newest = runs.iter().filter_map(|r| r.usage.as_ref()).filter(|u| u.at.is_some()).max_by_key(|u| crate::read::parse_iso(u.at.as_deref().unwrap_or("")));
            let tip = tray_text(&live, newest.and_then(|u| five_hour_now(u, now)));
            if tip != last_tip {
                let _ = tray.set_tooltip(Some(&tip));
                last_tip = tip;
            }
            let dot = live.iter().any(|r| !r.asks.is_empty());
            if dot != last_dot {
                if let Some((plain, dotted)) = &icons {
                    let _ = tray.set_icon(Some(if dot { dotted } else { plain }.clone()));
                }
                last_dot = dot;
            }
            std::thread::sleep(Duration::from_secs(5));
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::*;

    fn run(asks: &[(&str, &str)], paused: bool) -> LiveRun {
        LiveRun { id: "r1".into(), goal: "Add dark mode to the settings".into(), paused, asks: asks.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect() }
    }

    fn pack(name: &str, needs: Option<Need>) -> Pack {
        Pack {
            name: name.into(), kind: None, status: "working".into(), model: None, cwd: None, session_id: None, branch: None, context_pct: None,
            last_step: None, question: None, last_from_alpha: None, cost_usd: 0.0, pups: 0, pups_running: 0, updated_at: None,
            last_progress_at: None, rejections: 0, verdict: None, report: None, findings: None, screens: vec![], needs,
        }
    }

    fn detail(packs: Vec<Pack>) -> RunDetail {
        RunDetail {
            summary: RunSummary {
                id: "r1".into(), goal: "g".into(), created_at: None, state: RunState::Live, kind: RunKind::Unknown, packs: 0, pack_cost_usd: 0.0,
                alpha_cost_usd: None, project: None, usage: None, needs_you: 0, last_event_at: None,
            },
            mandate: None, decisions: vec![], criteria: vec![], alpha: None, packs, log: vec![], report: None, followup: None,
            folder: String::new(), current: true, stop_asked_at: None, overview: None,
        }
    }

    #[test]
    fn first_step_is_silent() {
        assert!(Watch::default().step(&[run(&[("a", "x"), ("b", "stuck")], true)]).is_empty());
    }

    #[test]
    fn new_question_notifies_once() {
        let mut w = Watch::default();
        w.step(&[run(&[("a", "x")], false)]);
        let r = run(&[("a", "x"), ("theme", "Use CSS variables?")], false);
        let n = w.step(&[r.clone()]);
        assert_eq!(n, vec![Note { title: short(&r.goal, 60), body: "theme: Use CSS variables?".into() }]);
        assert!(w.step(&[r]).is_empty());
    }

    #[test]
    fn gone_and_back_notifies_again() {
        let mut w = Watch::default();
        w.step(&[run(&[("a", "x")], false)]);
        assert!(w.step(&[run(&[], false)]).is_empty());
        assert_eq!(w.step(&[run(&[("a", "x")], false)]).len(), 1);
    }

    #[test]
    fn stuck_does_not_renotify_on_more_rejections() {
        let stuck = |what: &str| live_run(&detail(vec![pack("a", Some(Need { kind: NeedKind::Stuck, what: what.into() }))]));
        let mut w = Watch::default();
        w.step(&[stuck("rejected 1 time")]);
        assert!(w.step(&[stuck("rejected 2 times")]).is_empty());
        assert_eq!(stuck("rejected 2 times").asks, vec![("a".to_string(), "stuck".to_string())]);
    }

    #[test]
    fn howl_never_notifies() {
        let d = detail(vec![pack("a", Some(Need { kind: NeedKind::Howl, what: "silent 40 min".into() }))]);
        assert!(live_run(&d).asks.is_empty());
    }

    #[test]
    fn pause_and_resume() {
        let mut w = Watch::default();
        w.step(&[run(&[], false)]);
        assert_eq!(w.step(&[run(&[], true)])[0].body, "Hunt paused: usage limit");
        assert!(w.step(&[run(&[], true)]).is_empty());
        assert_eq!(w.step(&[run(&[], false)])[0].body, "Hunt resumed");
    }

    #[test]
    fn hunt_going_live_later_notifies() {
        let mut w = Watch::default();
        assert!(w.step(&[]).is_empty());
        assert_eq!(w.step(&[run(&[("a", "x")], false)]).len(), 1);
    }

    #[test]
    fn five_hour_ignores_a_measurement_from_before_the_reset() {
        let u = |at: &str, reset: &str| Usage { five_hour_pct: Some(92.0), week_pct: None, at: Some(at.into()), five_resets_at: Some(reset.into()), week_resets_at: None };
        let now = crate::read::parse_iso("2026-11-30T12:00:00.000Z").unwrap();
        assert_eq!(five_hour_now(&u("2026-11-30T09:00:00.000Z", "2026-11-30T10:00:00.000Z"), now), None);
        assert_eq!(five_hour_now(&u("2026-11-30T10:30:00.000Z", "2026-11-30T10:00:00.000Z"), now), Some(92.0));
        assert_eq!(five_hour_now(&u("2026-11-30T09:00:00.000Z", "2026-11-30T13:00:00.000Z"), now), Some(92.0));
    }

    #[test]
    fn tray_text_format() {
        let l = [run(&[("a", "x"), ("b", "stuck")], false)];
        assert_eq!(tray_text(&l, Some(41.4)), "Bloodhound · 1 live · 2 need you · 5-hour 41%");
        assert_eq!(tray_text(&l, None), "Bloodhound · 1 live · 2 need you");
    }

    #[test]
    fn dot_paints_the_corner_only() {
        let grey = vec![0x80u8; 32 * 32 * 4];
        let o = with_dot(&grey, 32, 32);
        assert_eq!(o.len(), 32 * 32 * 4);
        let px = |x: usize, y: usize| o[(y * 32 + x) * 4..][..4].to_vec();
        assert_eq!(px(24, 24), vec![0xf8, 0x51, 0x49, 255]);
        assert_eq!(px(4, 4), vec![0x80; 4]);
    }

    #[test]
    fn short_counts_chars() {
        assert_eq!(short("łłłł", 3), "łł…");
        assert_eq!(short("łłł", 3), "łłł");
    }
}
