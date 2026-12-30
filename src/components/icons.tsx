import type { ReactNode } from "react";

// Icon paths are taken from the /design mock-ups.
const PATHS: Record<string, ReactNode> = {
  today: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  agents: (<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" /><circle cx="17.5" cy="9" r="2.5" /><path d="M17 14.2c2.7.3 4.5 2.3 4.5 5.3" /></>),
  hours: (<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>),
  schedule: (<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4M8 14h3M8 17h6" /></>),
  payroll: (<><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.5" /></>),
  activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  hiring: (<><circle cx="10" cy="8" r="3.5" /><path d="M3 20c0-3.6 3-6 7-6s7 2.4 7 6M19 7v6M16 10h6" /></>),
  clients: <path d="M4 21V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M14 10h5a1 1 0 0 1 1 1v10M2 21h20M8 8h2M8 12h2M8 16h2" />,
  sales: <path d="M3 17l6-6 4 4 8-8M15 7h6v6" />,
  billing: <path d="M7 3h8l4 4v14H7zM14 3v5h5M10 13h6M10 17h6" />,
  reports: (<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>),
  metrics: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  users: (<><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" /></>),
  settings: (<><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>),
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 19 }: { name: string; size?: number }) {
  return (
    <svg
      aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
      className="flex-none"
    >
      {PATHS[name]}
    </svg>
  );
}
