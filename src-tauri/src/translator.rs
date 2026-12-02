//! Traductor sin internet (inglés → español) para las descripciones de los juegos.
//! El motor es Bergamot, el de Firefox (WASM v0.6.0, va dentro de la app en `public/bergamot/`).
//! El modelo en→es (~37 MB) se descarga una vez del CDN de Mozilla a `<datos>/traduccion/enes/` y se
//! verifica con su SHA-256. La traducción corre en la interfaz (un Web Worker) y aquí solo se guardan
//! los archivos y los textos traducidos.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

const RECORDS: &str = "https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models/records";
const CDN: &str = "https://firefox-settings-attachments.cdn.mozilla.net/";
/// El motor v0.6.0 usa modelos de la versión 2.x.
const MODEL_MAJOR: &str = "2";

/// Archivos del modelo: (tipo en el registro, nombre local).
pub const FILES: &[(&str, &str)] = &[
    ("model", "model.enes.intgemm.alphas.bin"),
    ("lex", "lex.50.50.enes.s2t.bin"),
    ("vocab", "vocab.enes.spm"),
];

/// Respaldo si no se puede leer el registro: modelo en→es v2.1 (ubicación, tamaño, sha256).
const FALLBACK: &[(&str, &str, u64, &str)] = &[
    ("model", "main-workspace/translations-models/a4ba0e94-16de-4058-9a44-5bbbbb3c8640.bin", 31_561_787, "3b1c399511c01c84c36fae5c0524df44096288efdc8236e182b5c97d7ad2244c"),
    ("lex", "main-workspace/translations-models/1834a61e-0331-4c4a-bbc0-dda02afa8188.bin", 4_198_436, "7d51237c0a07027dcd61643cfbbb0f8c48597d19907ef53d2cae9d6bec2cf25c"),
    ("vocab", "main-workspace/translations-models/170634fd-511a-4a28-b723-0a1025c67feb.spm", 816_054, "5ae254fa9b15aa182e70fd2a6186b1333c63a29a48043a9224c6aa4fcac058ad"),
];

pub fn dir(data_dir: &Path) -> PathBuf {
    data_dir.join("traduccion").join("enes")
}

pub fn ready(data_dir: &Path) -> bool {
    FILES.iter().all(|(_, f)| dir(data_dir).join(f).is_file())
}

#[derive(Serialize)]
pub struct Status {
    pub ready: bool,
    pub bytes: u64,
}

pub fn status(data_dir: &Path) -> Status {
    let bytes = FILES.iter().filter_map(|(_, f)| std::fs::metadata(dir(data_dir).join(f)).ok()).map(|m| m.len()).sum();
    Status { ready: ready(data_dir), bytes }
}

struct Remote {
    kind: String,
    location: String,
    size: u64,
    hash: String,
}

/// Versión "2.1" → (2, 1) para comparar.
fn ver(v: &str) -> (u32, u32) {
    let mut it = v.split('.').map(|x| x.parse::<u32>().unwrap_or(0));
    (it.next().unwrap_or(0), it.next().unwrap_or(0))
}

/// Del registro de Firefox, la versión más nueva compatible del modelo en→es.
pub fn pick(records: &serde_json::Value) -> Option<Vec<(String, String, u64, String)>> {
    let list = records.get("data")?.as_array()?;
    let ours: Vec<&serde_json::Value> = list
        .iter()
        .filter(|r| r["fromLang"] == "en" && r["toLang"] == "es" && r["version"].as_str().map(|v| v.split('.').next() == Some(MODEL_MAJOR)).unwrap_or(false))
        .collect();
    let best = ours.iter().filter_map(|r| r["version"].as_str()).max_by_key(|v| ver(v))?;
    let files: Vec<(String, String, u64, String)> = FILES
        .iter()
        .filter_map(|(kind, _)| {
            let r = ours.iter().find(|r| r["version"] == best && r["fileType"] == *kind)?;
            let a = &r["attachment"];
            Some((kind.to_string(), a["location"].as_str()?.to_string(), a["size"].as_u64()?, a["hash"].as_str().unwrap_or("").to_string()))
        })
        .collect();
    (files.len() == FILES.len()).then_some(files)
}

/// Descarga el modelo. `progress(hecho, total)` en bytes.
pub async fn download(data_dir: &Path, progress: impl Fn(u64, u64)) -> Result<(), String> {
    let client = crate::covers::client()?;
    let remote: Vec<Remote> = match client.get(RECORDS).send().await {
        Ok(r) => r.json::<serde_json::Value>().await.ok().and_then(|j| pick(&j)),
        Err(_) => None,
    }
    .map(|v| v.into_iter().map(|(kind, location, size, hash)| Remote { kind, location, size, hash }).collect())
    .unwrap_or_else(|| FALLBACK.iter().map(|(k, l, s, h)| Remote { kind: k.to_string(), location: l.to_string(), size: *s, hash: h.to_string() }).collect());

    let d = dir(data_dir);
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let total: u64 = remote.iter().map(|r| r.size).sum();
    let mut done = 0u64;
    for r in &remote {
        let local = FILES.iter().find(|(k, _)| *k == r.kind).map(|(_, f)| *f).unwrap();
        let mut resp = client
            .get(format!("{CDN}{}", r.location))
            .timeout(Duration::from_secs(1800))
            .send()
            .await
            .map_err(|e| format!("No se pudo descargar el traductor: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("No se pudo descargar el traductor: {}", resp.status()));
        }
        let tmp = d.join(format!("{local}.part"));
        let mut f = std::fs::File::create(&tmp).map_err(|e| e.to_string())?;
        let mut hasher = Sha256::new();
        while let Some(chunk) = resp.chunk().await.map_err(|e| format!("No se pudo descargar el traductor: {e}"))? {
            hasher.update(&chunk);
            f.write_all(&chunk).map_err(|e| e.to_string())?;
            done += chunk.len() as u64;
            progress(done, total);
        }
        drop(f);
        let got = format!("{:x}", hasher.finalize());
        if !r.hash.is_empty() && got != r.hash {
            let _ = std::fs::remove_file(&tmp);
            return Err("El archivo del traductor está dañado. Vuelve a intentarlo.".into());
        }
        std::fs::rename(&tmp, d.join(local)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Bytes de un archivo del modelo para el Web Worker (solo los tres archivos conocidos).
pub fn read_file(data_dir: &Path, name: &str) -> Result<Vec<u8>, String> {
    if !FILES.iter().any(|(_, f)| *f == name) {
        return Err("Archivo no válido.".into());
    }
    std::fs::read(dir(data_dir).join(name)).map_err(|_| "Primero descarga el traductor.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_newest_compatible() {
        let rec = |v: &str, k: &str| serde_json::json!({"fromLang":"en","toLang":"es","version":v,"fileType":k,"attachment":{"location":format!("x/{v}-{k}"),"size":1,"hash":"h"}});
        let mut data = vec![];
        for v in ["1.0", "2.0", "2.1", "3.0"] {
            for k in ["model", "lex", "vocab"] {
                data.push(rec(v, k));
            }
        }
        data.push(serde_json::json!({"fromLang":"es","toLang":"en","version":"2.9","fileType":"model","attachment":{"location":"no","size":1,"hash":"h"}}));
        let p = pick(&serde_json::json!({ "data": data })).unwrap();
        assert_eq!(p[0].1, "x/2.1-model");
        assert_eq!(p.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), vec!["model", "lex", "vocab"]);
    }
}
