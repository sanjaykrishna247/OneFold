/** One line-icon set, drawn on a 20 px grid to match the office objects they stand for. */
const PATHS = {
  dashboard: "M3 16V6h5l2 2h7v8zM3 11h14",
  boardroom: "M4 3h11a1 1 0 0 1 1 1v13H5.5a1.5 1.5 0 0 1 0-3H16M7 3v11",
  approvals: "M4 17h12M5 14h10v-2.5H12c-.8-2 .7-3 .7-5a2.7 2.7 0 0 0-5.4 0c0 2 1.5 3 .7 5H5z",
  documents: "M6 5V3h10v12h-2M4 5h10v12H4zM7 9h4M7 12h4",
  pitch: "M3 4h14M4 4v8h12V4M10 12v2M10 14l-3 3M10 14l3 3",
  schemes: "M10 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM7.5 11.5 6 17l4-2 4 2-1.5-5.5",
  investor: "M6 9V4h8v5M4 8v5h12V8M6 13v4M14 13v4",
  ask: "M3 4h14v10H9l-4 3v-3H3zM7 8h6M7 11h3",
  download: "M10 3v9M6.5 8.5 10 12l3.5-3.5M4 16h12",
  print: "M6 7V3h8v4M6 14H3V7h14v7h-3M6 12h8v5H6z",
  history: "M3.5 10a6.5 6.5 0 1 0 2-4.7L3.5 7M3.5 3.5V7H7M10 6.5V10l2.5 1.5",
  edit: "m4 16 .8-3.2L13.5 4 16 6.5l-8.8 8.7z",
  close: "m5 5 10 10M15 5 5 15",
  plus: "M10 4v12M4 10h12",
  left: "m12 4-6 6 6 6",
  right: "m8 4 6 6-6 6",
  screen: "M3 7V3h4M13 3h4v4M17 13v4h-4M7 17H3v-4",
  search: "M9 14A5 5 0 1 0 9 4a5 5 0 0 0 0 10zM12.7 12.7 17 17",
  food: "M4 9h12a6 6 0 0 1-12 0zM3 17h14M8 6c0-1.5 1-1.5 1-3M12 6c0-1.5 1-1.5 1-3",
  tech: "M3 4h14v9H3zM7 17h6M10 13v4",
  crown: "M3 7l3.5 3.2L10 4l3.5 6.2L17 7l-1.4 8.5H4.4zM4.4 15.5h11.2",
  target: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM10 13.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM10 10.6a.6.6 0 1 0 0-1.2.6.6 0 0 0 0 1.2z",
  people: "M7.5 9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM2.5 16.5c0-2.8 2.2-4.8 5-4.8s5 2 5 4.8M13.3 4.2a2.5 2.5 0 0 1 0 4.6M14.8 11.9c1.7.5 2.7 2.1 2.7 4.6",
  scales: "M10 3.5v13M6.5 16.5h7M4 6.5h12M10 3.5v3M4 6.5l-2.2 5h4.4zM16 6.5l-2.2 5h4.4zM1.8 11.5a2.2 2.2 0 0 0 4.4 0M13.8 11.5a2.2 2.2 0 0 0 4.4 0",
  megaphone: "M3 8v4h2.5l6.5 4V4L5.5 8zM5.5 12l1 4h2l-.8-3.4M15 7.2a3.5 3.5 0 0 1 0 5.6",
  growth: "M3 16.5h14M4.5 13l3.8-4.2 3.2 2.6L16 6.5M12.8 6.5H16v3.2",
  network: "M10 6.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM4 17.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM16 17.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM10 6.5v3.5M10 10l-5 3.6M10 10l5 3.6",
  send: "M3 10 17 3l-4 14-3.2-5.8zM9.8 11.2 17 3",
  phone: "M6.6 3.5 8.4 7 6.9 8.6a9 9 0 0 0 4.5 4.5l1.6-1.5 3.5 1.8v2.4a1.6 1.6 0 0 1-1.7 1.6A13 13 0 0 1 2.6 5.2 1.6 1.6 0 0 1 4.2 3.5z",
  mic: "M10 12.5a2.8 2.8 0 0 0 2.8-2.8V5.3a2.8 2.8 0 0 0-5.6 0v4.4a2.8 2.8 0 0 0 2.8 2.8zM5 9.6a5 5 0 0 0 10 0M10 14.6V17",
  person: "M10 9.3a3.1 3.1 0 1 0 0-6.2 3.1 3.1 0 0 0 0 6.2zM4 17c0-3.3 2.7-5.6 6-5.6s6 2.3 6 5.6",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 20, stroke = 1.6 }: { name: IconName; size?: number; stroke?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 20 20" className="shrink-0" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  );
}
