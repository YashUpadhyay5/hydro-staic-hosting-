const MANAGEMENT_ROLES = ["ADMIN", "HR", "MANAGER", "TRACKING_MANAGER", "FIELD_INVOICE_MANAGER"];
const WORKFLOW_ROLES = [...MANAGEMENT_ROLES, "EMPLOYEE"];

export function getAllowedModulesForRole(role) {
  const normalizedRole = String(role || "").trim().toUpperCase();
  if (!normalizedRole) return [];
  if (normalizedRole === "ADMIN" || normalizedRole === "SUPER_ADMIN") {
    return modulesConfig;
  }
  return modulesConfig.filter((mod) =>
    mod.roles.some((allowed) => allowed.toUpperCase() === normalizedRole)
  );
}

export const modulesConfig = [
  {
    id: "core-hrms",
    name: "Core HRMS",
    badge: "WORKFORCE",
    description: "Dashboard, Employees, Attendance, Leaves, Documents & Payroll.",
    faIcon: "fa-users-gear",
    gradient: "#2563EB",
    shadow: "0 2px 8px rgba(37, 99, 235, 0.2)",
    accent: "#2563EB",
    path: "/core-hrms",
    roles: MANAGEMENT_ROLES
  },
  {
    id: "operations",
    name: "Operations",
    badge: "FIELD OPS",
    description: "Live Tracking, Route Replay, Geofence, Site Info & Expenses.",
    faIcon: "fa-location-dot",
    gradient: "#0284C7",
    shadow: "0 2px 8px rgba(2, 132, 199, 0.2)",
    accent: "#0284C7",
    path: "/operations",
    roles: MANAGEMENT_ROLES
  },
  {
    id: "organization",
    name: "Organization",
    badge: "MEDIA & ALERTS",
    description: "Photos & Media, Notification Center, WhatsApp Summary & Settings.",
    faIcon: "fa-building",
    gradient: "#7C3AED",
    shadow: "0 2px 8px rgba(124, 58, 237, 0.2)",
    accent: "#7C3AED",
    path: "/organization",
    roles: MANAGEMENT_ROLES
  },
  {
    id: "invoice",
    name: "Invoice Extractor",
    badge: "AI OCR",
    description: "Automated OCR parsing, validation, archive & analytics.",
    faIcon: "fa-file-invoice-dollar",
    gradient: "#0D9488",
    shadow: "0 2px 8px rgba(13, 148, 136, 0.2)",
    accent: "#0D9488",
    path: "/invoice",
    roles: ["ADMIN", "FINANCE", "FIELD_INVOICE_MANAGER"]
  },
  {
    id: "workflow",
    name: "Workflow",
    badge: "WORKFLOW",
    description: "Tasks, milestones, requirements, document comparison & team chat.",
    faIcon: "fa-diagram-project",
    gradient: "#4F46E5",
    shadow: "0 2px 8px rgba(79, 70, 229, 0.22)",
    accent: "#4F46E5",
    path: "/workflow",
    roles: WORKFLOW_ROLES
  }
];
