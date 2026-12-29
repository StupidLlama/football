// 線條圖示（v3.3 新外觀）：全站同一種粗細、方角。只是裝飾，旁邊一定要有文字或 aria-label。
const PATHS = {
  me: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.6-6 8-6s8 2 8 6",
  home: "M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5",
  players: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20c0-3.5 3-5.5 7-5.5s7 2 7 5.5M16 4.2a3.5 3.5 0 0 1 0 6.6M18 14.8c2.4.6 4 2.4 4 5.2",
  form: "M9 3h6v3H9zM7 4.5H5V21h14V4.5h-2M8 11h8M8 15h8",
  lineup: "M2 5h20v14H2zM12 5v14M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5M2 9h3v6H2M22 9h-3v6h3",
  matches: "M4 6h16v15H4zM4 10h16M8 3v5M16 3v5",
  video: "M3 5h18v14H3zM10 9l5 3-5 3z",
  chat: "M4 5h16v11H9l-5 4z",
  practice: "M10 4h4l5 15H5zM7.5 11.5h9M3 19h18",
  coach: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  settings: "M10.1 5.3L10.3 2.4L13.7 2.4L13.9 5.3L15.4 5.9L17.6 4.1L19.9 6.4L18.1 8.6L18.7 10.1L21.6 10.3L21.6 13.7L18.7 13.9L18.1 15.4L19.9 17.6L17.6 19.9L15.4 18.1L13.9 18.7L13.7 21.6L10.3 21.6L10.1 18.7L8.6 18.1L6.4 19.9L4.1 17.6L5.9 15.4L5.3 13.9L2.4 13.7L2.4 10.3L5.3 10.1L5.9 8.6L4.1 6.4L6.4 4.1L8.6 5.9zM15 12a3 3 0 1 1-6 0a3 3 0 1 1 6 0z",
  updates: "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5",
  phone: "M7 2h10v20H7zM11 19h2",
  feedback: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  logout: "M10 4H5v16h5M14 8l4 4-4 4M18 12H9",
  menu: "M4 6h16M4 12h16M4 18h16",
  close: "M6 6l12 12M18 6L6 18",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  plus: "M12 5v14M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  pin: "M9 3h6l-1 6 4 4H6l4-4zM12 13v8",
  trash: "M6 7l1 14h10l1-14|M4 7h16M9 7V4h6v3",   // | 後面是蓋子，滑鼠停著時會掀開
  edit: "M4 20l1-4L16 5l3 3L8 19z",
  eye: "M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12zM12 9.2a2.8 2.8 0 1 1 0 5.6 2.8 2.8 0 0 1 0-5.6",
  lock: "M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  share: "M12 15V3M7.5 7.5L12 3l4.5 4.5M5 12v9h14v-9",
  download: "M12 3v12M7.5 10.5L12 15l4.5-4.5M4 17v4h16v-4",
  reply: "M10 5l-6 6 6 6M4 11h10a6 6 0 0 1 6 6v2",
  undo: "M4 4v5h5M4.6 9A8 8 0 1 1 4 13",
  sort: "M12 4v16M6 14l6 6 6-6",
  up: "M5 15l7-7 7 7",
  expand: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  shrink: "M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5",
  zoom: "M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM15.5 15.5L21 21M10.5 7.5v6M7.5 10.5h6",
  swap: "M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, width = 1.75 }: { name: IconName; size?: number; width?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width}
      strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" focusable="false" style={{ flex: "none", display: "block" }}>
      {PATHS[name].split("|").map((d, i) => <path key={i} d={d} className={i ? "lid" : undefined} />)}
    </svg>
  );
}

/** 下拉選單、可以展開的東西旁邊的倒三角形。 */
export function Caret({ up = false }: { up?: boolean }) {
  return (
    <svg className={up ? "caret up" : "caret"} width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" focusable="false">
      <path d="M1 3h10L6 9z" fill="currentColor" />
    </svg>
  );
}
