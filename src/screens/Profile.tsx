import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, fileUrl, fmtTime } from "../api";
import { useApp } from "../state";
import { t } from "../i18n";
import { IconCamera } from "../components/Icons";

export const PROFILE_COLORS = ["#FF5FA2", "#5CE1E6", "#FFB547", "#2FBF71", "#9C8CFF", "#F7F7F5"];

export function ProfileScreen() {
  const app = useApp();
  const p = app.snap.data.profile;
  const [name, setName] = useState(p.name);
  const timer = useRef<number>(0);
  const photo = fileUrl(p.photo);

  // Guarda el nombre medio segundo después de dejar de escribir.
  useEffect(() => {
    window.clearTimeout(timer.current);
    if (name === p.name) return;
    timer.current = window.setTimeout(() => {
      api.setProfile(name, p.color).then(() => app.setProfileLocal({ name }));
    }, 500);
    return () => window.clearTimeout(timer.current);
  }, [name]);

  const pickPhoto = async () => {
    const f = await open({ title: t("Elige tu foto de perfil"), filters: [{ name: t("Imágenes"), extensions: ["png", "jpg", "jpeg", "webp", "gif"] }] });
    if (typeof f !== "string") return;
    try {
      const saved = await api.setProfilePhoto(f);
      app.setProfileLocal({ photo: saved });
      app.toast(t("Foto de perfil actualizada"));
    } catch (e) {
      app.toast(String(e));
    }
  };

  const stats = Object.values(app.snap.data.stats);
  const total = stats.reduce((a, s) => a + s.play_secs, 0);

  return (
    <div className="profile">
      <div className="col center gap16">
        <button className="avatar" style={{ background: PROFILE_COLORS[p.color] }} onClick={pickPhoto} aria-label={t("Cambiar foto de perfil")}>
          {photo ? <img src={photo} alt="" /> : <span>{(name.trim()[0] ?? "P").toUpperCase()}</span>}
          <span className="avatar-ov"><IconCamera size={34} />{t("Cambiar foto")}</span>
        </button>
        <div className="row">
          <button className="btn" onClick={pickPhoto}>{t("Subir imagen")}</button>
          {p.photo && (
            <button className="btn" onClick={async () => { await api.setProfilePhoto(null); app.setProfileLocal({ photo: null }); app.toast(t("Foto de perfil quitada")); }}>{t("Quitar")}</button>
          )}
        </div>
      </div>
      <div className="col gap18 w460">
        <label className="field">
          <span>{t("Nombre del jugador")}</span>
          <input className="big-input" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="col gap8">
          <span className="muted small">{t("Color")}</span>
          <div className="row">
            {PROFILE_COLORS.map((c, i) => (
              <button key={c} className={`swatch${p.color === i ? " on" : ""}`} style={{ background: c }} aria-label={t("Color {n}", { n: i + 1 })}
                onClick={() => { api.setProfile(name, i); app.setProfileLocal({ color: i }); }} />
            ))}
          </div>
        </div>
        <div className="stats3">
          <div className="pill"><span className="muted small">{t("Tiempo total")}</span><b>{fmtTime(total)}</b></div>
          <div className="pill"><span className="muted small">{t("Juegos")}</span><b>{app.games.length}</b></div>
          <div className="pill"><span className="muted small">{t("Favoritos")}</span><b>{app.snap.data.favorites.length}</b></div>
        </div>
      </div>
    </div>
  );
}
