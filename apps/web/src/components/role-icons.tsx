import type { Role } from "@/lib/types";

interface RoleVisual {
  badgeClasses: string;
  hoverBorderClasses: string;
  accentTextClasses: string;
  icon: React.ReactNode;
}

const iconProps = {
  className: "h-5 w-5",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export function MediCoreLogoMark() {
  return (
    <span
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-brand-600 to-teal-600 text-white shadow-sm ring-1 ring-black/5"
      aria-hidden="true"
    >
      <svg
        className="h-5 w-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 5v14" />
        <path d="M5 12h14" />
      </svg>
    </span>
  );
}

export const ROLE_VISUALS: Record<Role, RoleVisual> = {
  patient: {
    badgeClasses: "bg-blue-50 text-blue-600 ring-1 ring-blue-100",
    hoverBorderClasses: "hover:border-blue-300",
    accentTextClasses: "group-hover:text-blue-700",
    icon: (
      <svg {...iconProps}>
        <circle cx="12" cy="8" r="4" />
        <path d="M5 20a7 7 0 0 1 14 0" />
      </svg>
    ),
  },
  receptionist: {
    badgeClasses: "bg-teal-50 text-teal-600 ring-1 ring-teal-100",
    hoverBorderClasses: "hover:border-teal-300",
    accentTextClasses: "group-hover:text-teal-700",
    icon: (
      <svg {...iconProps}>
        <rect x="3" y="4" width="18" height="17" rx="2" />
        <path d="M8 2v4" />
        <path d="M16 2v4" />
        <path d="M3 10h18" />
        <path d="m9 15 2 2 4-4" />
      </svg>
    ),
  },
  doctor: {
    badgeClasses: "bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100",
    hoverBorderClasses: "hover:border-indigo-300",
    accentTextClasses: "group-hover:text-indigo-700",
    icon: (
      <svg {...iconProps}>
        <path d="M4.5 3v5a4.5 4.5 0 0 0 9 0V3" />
        <path d="M3 3h3" />
        <path d="M12 3h3" />
        <path d="M9 12.5V15a5 5 0 0 0 10 0v-2" />
        <circle cx="19" cy="11" r="2" />
      </svg>
    ),
  },
  nurse: {
    badgeClasses: "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100",
    hoverBorderClasses: "hover:border-emerald-300",
    accentTextClasses: "group-hover:text-emerald-700",
    icon: (
      <svg {...iconProps}>
        <path d="M19.5 12.6 12 20l-7.5-7.4a4.9 4.9 0 0 1 6.9-7l.6.6.6-.6a4.9 4.9 0 0 1 6.9 7Z" />
        <path d="M7.5 12H10l1.2-2.2 1.6 4.4L14 12h2.5" />
      </svg>
    ),
  },
  lab_technician: {
    badgeClasses: "bg-violet-50 text-violet-600 ring-1 ring-violet-100",
    hoverBorderClasses: "hover:border-violet-300",
    accentTextClasses: "group-hover:text-violet-700",
    icon: (
      <svg {...iconProps}>
        <path d="M10 2v6.5L5.1 17.8A2 2 0 0 0 6.9 21h10.2a2 2 0 0 0 1.8-3.2L14 8.5V2" />
        <path d="M8.5 2h7" />
        <path d="M7 15h10" />
      </svg>
    ),
  },
  billing_officer: {
    badgeClasses: "bg-amber-50 text-amber-600 ring-1 ring-amber-100",
    hoverBorderClasses: "hover:border-amber-300",
    accentTextClasses: "group-hover:text-amber-700",
    icon: (
      <svg {...iconProps}>
        <path d="M5 3h14a1 1 0 0 1 1 1v17l-3-2-2.5 2-2.5-2-2.5 2L7 19l-3 2V4a1 1 0 0 1 1-1Z" />
        <path d="M9 8h6" />
        <path d="M9 12h6" />
        <path d="M9 16h3" />
      </svg>
    ),
  },
  admin: {
    badgeClasses: "bg-slate-100 text-slate-700 ring-1 ring-slate-200",
    hoverBorderClasses: "hover:border-slate-400",
    accentTextClasses: "group-hover:text-slate-900",
    icon: (
      <svg {...iconProps}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    ),
  },
};
