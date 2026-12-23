import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "@fontsource/chakra-petch/700.css";
import "@fontsource/press-start-2p/400.css";
import "./styles.css";
import { api, watchThumbs } from "./api";
import { t } from "./i18n";
import { watchRefresh } from "./refresh";
import { AppProvider } from "./state";
import App from "./App";
import type { Snapshot } from "./types";

function Boot() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.getState().then(setSnap).catch((e) => setError(String(e)));
  }, []);
  if (error) return <div className="boot">{t("No se pudo iniciar Retro Box: {error}", { error })}</div>;
  if (!snap) return <div className="boot"><span className="boot-logo">RETRO BOX</span></div>;
  return (
    <AppProvider initial={snap}>
      <App />
    </AppProvider>
  );
}

watchThumbs();
watchRefresh();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Boot />
  </StrictMode>,
);
