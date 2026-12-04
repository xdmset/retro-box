//! Juego en línea con código para los juegos que corren en RetroArch (PS1).
//!
//! RetroArch ya trae juego en red con servidores de enlace públicos (no hace falta abrir puertos) y un
//! lobby público. Retro Box lo usa así:
//! - El anfitrión abre el juego con `--host`, anunciado en el lobby con el nombre `RetroBox-<CÓDIGO>`
//!   y el código como contraseña (así solo entra quien lo tiene).
//! - El invitado escribe el código: Retro Box busca ese nombre en el lobby
//!   (`http://lobby.libretro.com/list/`) y abre RetroArch conectado a esa partida a través del enlace.
//! Los dos necesitan el mismo juego (mismo archivo) y RetroArch con el mismo núcleo.

use serde::Deserialize;
use std::time::Duration;

const LOBBY: &str = "http://lobby.libretro.com/list/";
/// Servidor de enlace de RetroArch (el más cercano a México).
const RELAY: &str = "nyc";
const PREFIX: &str = "RetroBox-";

#[derive(Clone, Debug)]
pub enum Online {
    None,
    Host { code: String },
    Join { code: String, ip: String, port: u16, session: Option<String> },
}

/// Código de 6 caracteres fácil de dictar (sin 0/O ni 1/I).
pub fn new_code() -> String {
    const ABC: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let mut seed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(7) as u64;
    (0..6)
        .map(|_| {
            // xorshift: suficiente para un código de sala, no es criptográfico.
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            ABC[(seed % ABC.len() as u64) as usize] as char
        })
        .collect()
}

/// Deja el código en mayúsculas y sin espacios/guiones ("abc-123" → "ABC123").
pub fn clean_code(code: &str) -> String {
    code.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase()).collect()
}

/// Líneas extra para la configuración de RetroArch según el modo.
pub fn cfg_lines(online: &Online) -> Vec<String> {
    match online {
        Online::None => vec![],
        Online::Host { code } => vec![
            "netplay_use_mitm_server = \"true\"".into(),
            format!("netplay_mitm_server = \"{RELAY}\""),
            "netplay_public_announce = \"true\"".into(),
            format!("netplay_nickname = \"{PREFIX}{code}\""),
            format!("netplay_password = \"{code}\""),
        ],
        Online::Join { code, .. } => vec![
            format!("netplay_nickname = \"{PREFIX}{code}-2\""),
            format!("netplay_password = \"{code}\""),
        ],
    }
}

/// Argumentos extra de la línea de comandos de RetroArch.
pub fn args(online: &Online) -> Vec<String> {
    match online {
        Online::None => vec![],
        Online::Host { .. } => vec!["--host".into()],
        Online::Join { ip, port, session, .. } => {
            let mut a = vec![format!("--connect={ip}"), format!("--port={port}")];
            if let Some(s) = session {
                a.push(format!("--mitm-session={s}"));
            }
            a
        }
    }
}

#[derive(Deserialize)]
struct Entry {
    fields: Fields,
}

#[derive(Deserialize)]
struct Fields {
    username: String,
    #[serde(default)]
    ip: String,
    #[serde(default)]
    port: u16,
    #[serde(default)]
    host_method: u8,
    #[serde(default)]
    mitm_ip: String,
    #[serde(default)]
    mitm_port: u16,
    #[serde(default)]
    mitm_session: String,
    #[serde(default)]
    game_name: String,
}

/// Una partida encontrada en el lobby.
pub struct Found {
    pub online: Online,
    pub game_name: String,
}

/// Busca en el lobby público la partida con ese código.
pub fn find_in(list: &str, code: &str) -> Option<Found> {
    let entries: Vec<Entry> = serde_json::from_str(list).ok()?;
    let want = format!("{PREFIX}{code}");
    let f = entries.into_iter().map(|e| e.fields).find(|f| f.username.eq_ignore_ascii_case(&want))?;
    // host_method 3 = a través del servidor de enlace.
    let online = if f.host_method == 3 && !f.mitm_ip.is_empty() {
        Online::Join { code: code.into(), ip: f.mitm_ip, port: f.mitm_port, session: Some(f.mitm_session).filter(|s| !s.is_empty()) }
    } else {
        Online::Join { code: code.into(), ip: f.ip, port: f.port, session: None }
    };
    Some(Found { online, game_name: f.game_name })
}

pub async fn find(code: &str) -> Result<Found, String> {
    let client = crate::covers::client()?;
    let text = client
        .get(LOBBY)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .map_err(|_| "No se pudo conectar con el lobby de RetroArch. Revisa tu internet.".to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    find_in(&text, code).ok_or_else(|| "No encontré una partida con ese código. Revisa que tu amigo ya esté jugando (tarda unos segundos en aparecer) y que el código sea correcto.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_and_lobby() {
        let c = new_code();
        assert_eq!(c.len(), 6);
        assert!(c.chars().all(|x| x.is_ascii_uppercase() || x.is_ascii_digit()));
        assert_eq!(clean_code(" ab-c 12 3 "), "ABC123");
        let list = r#"[{"fields":{"username":"Otro","ip":"1.2.3.4","port":55435,"host_method":0,"mitm_ip":"","mitm_port":0,"mitm_session":"","game_name":"X"}},
          {"fields":{"username":"RetroBox-ABC123","ip":"9.9.9.9","port":55435,"host_method":3,"mitm_ip":"us-east1.relay.retroarch.com","mitm_port":55435,"mitm_session":"s3cr3t","game_name":"Crash Bandicoot (USA)"}}]"#;
        let f = find_in(list, "ABC123").unwrap();
        assert_eq!(f.game_name, "Crash Bandicoot (USA)");
        assert_eq!(args(&f.online), vec!["--connect=us-east1.relay.retroarch.com", "--port=55435", "--mitm-session=s3cr3t"]);
        assert!(find_in(list, "ZZZZZZ").is_none());
        assert!(cfg_lines(&Online::Host { code: "ABC123".into() }).contains(&"netplay_password = \"ABC123\"".to_string()));
    }
}
