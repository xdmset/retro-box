// Iconos de trazo (sin dependencias). Todos heredan el color del texto.

type P = { size?: number };
const s = (size = 24) => ({ width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true });

export const IconHome = ({ size }: P) => <svg {...s(size)}><path d="M3 10.5L12 3l9 7.5" /><path d="M5 9v11h5v-6h4v6h5V9" /></svg>;
export const IconGear = ({ size }: P) => <svg {...s(size)} strokeWidth={1.8}><path d="M10.3 2.6h3.4l.5 2.6a7.6 7.6 0 0 1 1.9 1.1l2.5-.9 1.7 2.9-2 1.7a7.7 7.7 0 0 1 0 2.2l2 1.7-1.7 2.9-2.5-.9a7.6 7.6 0 0 1-1.9 1.1l-.5 2.6h-3.4l-.5-2.6a7.6 7.6 0 0 1-1.9-1.1l-2.5.9-1.7-2.9 2-1.7a7.7 7.7 0 0 1 0-2.2l-2-1.7 1.7-2.9 2.5.9a7.6 7.6 0 0 1 1.9-1.1z" /><circle cx="12" cy="12" r="3" /></svg>;
export const IconPad = ({ size }: P) => <svg {...s(size)} strokeWidth={1.8}><rect x="2" y="7" width="20" height="11" rx="5" /><path d="M7 10.5v4M5 12.5h4" /><circle cx="16" cy="11.5" r="1" /><circle cx="18" cy="13.5" r="1" /></svg>;
/** Consola de sobremesa: cuerpo con ranura de disco y dos puertos de control. */
export const IconConsole = ({ size }: P) => <svg {...s(size)} strokeWidth={1.8}><rect x="2.5" y="8" width="19" height="10" rx="2.5" /><path d="M6 11.5h7" /><circle cx="17" cy="11.5" r="1.2" fill="currentColor" stroke="none" /><path d="M6 15h2M10 15h2" /><path d="M5 18v1.5M19 18v1.5" /></svg>;
export const IconDownload = ({ size }: P) => <svg {...s(size)}><path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M4 19h16" /></svg>;
export const IconPower = ({ size }: P) => <svg {...s(size)}><path d="M12 3v8" /><path d="M6.3 6.5a8 8 0 1 0 11.4 0" /></svg>;
export const IconPeople = ({ size }: P) => <svg {...s(size)} strokeWidth={1.8}><circle cx="8" cy="8" r="3" /><circle cx="16.5" cy="9" r="2.5" /><path d="M2.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" /><path d="M14 14.5c3 0 7.5 1 7.5 4.5" /></svg>;
export const IconSun = ({ size }: P) => <svg {...s(size)}><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>;
export const IconMoon = ({ size }: P) => <svg {...s(size)}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>;
export const IconSearch = ({ size }: P) => <svg {...s(size)}><circle cx="11" cy="11" r="7" /><path d="M20 20l-4-4" /></svg>;
export const IconGrid = ({ size }: P) => <svg {...s(size)} fill="currentColor" stroke="none"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
export const IconList = ({ size }: P) => <svg {...s(size)} strokeWidth={2.4}><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
export const IconHeart = ({ size, filled }: P & { filled?: boolean }) => <svg {...s(size)} fill={filled ? "currentColor" : "none"}><path d="M12 21s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 6-8 11-8 11z" /></svg>;
export const IconLeft = ({ size }: P) => <svg {...s(size)} strokeWidth={2.5}><path d="M15 5l-7 7 7 7" /></svg>;
export const IconRight = ({ size }: P) => <svg {...s(size)} strokeWidth={2.5}><path d="M9 5l7 7-7 7" /></svg>;
export const IconFlip = ({ size }: P) => <svg {...s(size)}><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16" /><path d="M3 21v-5h5" /></svg>;
export const IconCamera = ({ size }: P) => <svg {...s(size)} strokeWidth={1.8}><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg>;
export const IconFolder = ({ size }: P) => <svg {...s(size)}><path d="M3 6h6l2 2h10v11H3z" /></svg>;
export const IconX = ({ size }: P) => <svg {...s(size)}><path d="M6 6l12 12M18 6L6 18" /></svg>;
export const IconPlay = ({ size }: P) => <svg {...s(size)} fill="currentColor" stroke="none"><path d="M7 4l13 8-13 8z" /></svg>;
export const IconDown = ({ size }: P) => <svg {...s(size)} strokeWidth={2.5}><path d="M5 9l7 7 7-7" /></svg>;
export const IconCheck = ({ size }: P) => <svg {...s(size)} strokeWidth={2.6}><path d="M4.5 12.5l5 5 10-11" /></svg>;
export const IconFilter = ({ size }: P) => <svg {...s(size)}><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.6" /><circle cx="8" cy="17" r="2.6" /></svg>;
/** Caja abierta con un disco asomando. */
export const IconBoxOpen = ({ size }: P) => <svg {...s(size)} strokeWidth={1.9}><path d="M4 5.5l7 1.6v13.4l-7-1.6z" /><path d="M11 7.1l9-2.6v13.4l-9 2.6" /><circle cx="15.6" cy="12.4" r="2.7" /></svg>;
/** Libros en una repisa. */
export const IconShelf = ({ size }: P) => <svg {...s(size)} strokeWidth={2}><path d="M5 4v13M9 4v13M13 6v11" /><path d="M16.5 6.5l3 10" /><path d="M3 20h18" /></svg>;
export const IconDice = ({ size }: P) => <svg {...s(size)} strokeWidth={1.9}><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><g fill="currentColor" stroke="none"><circle cx="8.4" cy="8.4" r="1.4" /><circle cx="15.6" cy="8.4" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="8.4" cy="15.6" r="1.4" /><circle cx="15.6" cy="15.6" r="1.4" /></g></svg>;
export const IconExpand = ({ size }: P) => <svg {...s(size)}><path d="M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6" /></svg>;
