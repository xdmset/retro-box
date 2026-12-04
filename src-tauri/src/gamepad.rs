//! Lee los controles con gilrs (XInput/Windows Gaming Input en Windows, evdev en Linux)
//! y manda eventos "pad" a la interfaz para navegarla.

use gilrs::{Axis, Button, EventType, Gilrs};
use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Clone, Serialize)]
struct PadPress {
    button: &'static str,
    pad: usize,
}

#[derive(Clone, Serialize, PartialEq, Debug)]
pub struct PadInfo {
    pub id: usize,
    pub name: String,
    /// GUID estilo SDL (32 caracteres hex): identifica el modelo para la configuración de los emuladores.
    pub guid: String,
}

/// Controles conectados ahora mismo (lo lee la interfaz al arrancar y `launch_game`).
pub type Pads = Arc<Mutex<Vec<PadInfo>>>;

fn list(g: &Gilrs) -> Vec<PadInfo> {
    g.gamepads()
        .filter(|(_, gp)| gp.is_connected())
        .map(|(id, gp)| PadInfo {
            id: usize::from(id),
            name: gp.name().to_string(),
            guid: gp.uuid().iter().map(|b| format!("{b:02x}")).collect(),
        })
        .collect()
}

/// Nombre "neutral" de cada botón físico (estilo control de Xbox), para asignar botones en los emuladores.
pub fn raw_button(b: Button) -> Option<&'static str> {
    Some(match b {
        Button::South => "A",
        Button::East => "B",
        Button::West => "X",
        Button::North => "Y",
        Button::LeftTrigger => "LB",
        Button::RightTrigger => "RB",
        Button::LeftTrigger2 => "LT",
        Button::RightTrigger2 => "RT",
        Button::Select => "Back",
        Button::Start => "Start",
        Button::Mode => "Guide",
        Button::LeftThumb => "LS",
        Button::RightThumb => "RS",
        Button::DPadUp => "Up",
        Button::DPadDown => "Down",
        Button::DPadLeft => "Left",
        Button::DPadRight => "Right",
        _ => return None,
    })
}

#[derive(Clone, Serialize)]
struct RawPress {
    button: &'static str,
    pad: usize,
}

fn map_button(b: Button) -> Option<&'static str> {
    Some(match b {
        Button::South => "A",
        Button::East => "B",
        Button::West => "X",
        Button::North => "Y",
        Button::DPadUp => "Up",
        Button::DPadDown => "Down",
        Button::DPadLeft => "Left",
        Button::DPadRight => "Right",
        Button::LeftTrigger => "LB",
        Button::RightTrigger => "RB",
        Button::Start => "Start",
        Button::Select => "Select",
        _ => return None,
    })
}

/// Repetición al mantener una dirección: primero espera, luego repite más rápido.
const FIRST_REPEAT: Duration = Duration::from_millis(380);
const NEXT_REPEAT: Duration = Duration::from_millis(110);
const DEADZONE: f32 = 0.55;

pub fn spawn(app: AppHandle, paused: Arc<AtomicBool>, pads: Pads) {
    std::thread::spawn(move || {
        let mut gilrs = match Gilrs::new() {
            Ok(g) => g,
            Err(e) => {
                eprintln!("Sin soporte de controles: {e}");
                return;
            }
        };
        // La lista se guarda (para que la interfaz la pida al arrancar) y se avisa solo si cambia.
        // También se revisa cada segundo: algunos sistemas no mandan "conectado" de los controles
        // que ya estaban puestos al abrir la app.
        let sync = |g: &Gilrs, app: &AppHandle| {
            let now = list(g);
            let mut cur = pads.lock().unwrap();
            if *cur != now {
                *cur = now.clone();
                let _ = app.emit("pads", now);
            }
        };
        sync(&gilrs, &app);
        let mut last_sync = Instant::now();
        // Dirección mantenida por cada control (botón, inicio, último disparo).
        let mut held: HashMap<(usize, &'static str), (Instant, Instant)> = HashMap::new();
        let mut stick: HashMap<usize, Option<&'static str>> = HashMap::new();
        loop {
            while let Some(ev) = gilrs.next_event() {
                let pad = usize::from(ev.id);
                match ev.event {
                    EventType::Connected | EventType::Disconnected => sync(&gilrs, &app),
                    _ if paused.load(Ordering::Relaxed) => {}
                    EventType::ButtonPressed(b, _) => {
                        // Botón físico tal cual (para la pantalla de asignar botones).
                        if let Some(raw) = raw_button(b) {
                            let _ = app.emit("pad-raw", RawPress { button: raw, pad });
                        }
                        if let Some(name) = map_button(b) {
                            let _ = app.emit("pad", PadPress { button: name, pad });
                            if matches!(name, "Up" | "Down" | "Left" | "Right") {
                                let n = Instant::now();
                                held.insert((pad, name), (n, n));
                            }
                        }
                    }
                    EventType::ButtonReleased(b, _) => {
                        if let Some(name) = map_button(b) {
                            held.remove(&(pad, name));
                        }
                    }
                    EventType::AxisChanged(axis, v, _) if matches!(axis, Axis::LeftStickX | Axis::LeftStickY) => {
                        let dir = match axis {
                            Axis::LeftStickX if v > DEADZONE => Some("Right"),
                            Axis::LeftStickX if v < -DEADZONE => Some("Left"),
                            Axis::LeftStickY if v > DEADZONE => Some("Up"),
                            Axis::LeftStickY if v < -DEADZONE => Some("Down"),
                            _ => None,
                        };
                        let prev = stick.get(&pad).copied().flatten();
                        // Solo cambia si este eje generó la dirección anterior o si aparece una nueva.
                        let same_axis = |d: &str| match axis {
                            Axis::LeftStickX => d == "Left" || d == "Right",
                            _ => d == "Up" || d == "Down",
                        };
                        if dir != prev && (dir.is_some() || prev.map(same_axis).unwrap_or(false)) {
                            if let Some(p) = prev {
                                held.remove(&(pad, p));
                            }
                            if let Some(d) = dir {
                                let _ = app.emit("pad", PadPress { button: d, pad });
                                let n = Instant::now();
                                held.insert((pad, d), (n, n));
                            }
                            stick.insert(pad, dir);
                        }
                    }
                    _ => {}
                }
            }
            if last_sync.elapsed() >= Duration::from_secs(1) {
                sync(&gilrs, &app);
                last_sync = Instant::now();
            }
            if !paused.load(Ordering::Relaxed) {
                let n = Instant::now();
                for ((pad, name), (start, last)) in held.iter_mut() {
                    let wait = if last == start { FIRST_REPEAT } else { NEXT_REPEAT };
                    if n.duration_since(*last) >= wait {
                        *last = n;
                        let _ = app.emit("pad", PadPress { button: name, pad: *pad });
                    }
                }
            } else {
                held.clear();
            }
            std::thread::sleep(Duration::from_millis(12));
        }
    });
}
