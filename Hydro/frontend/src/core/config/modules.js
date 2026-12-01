const HRMS_ROLES = ["ADMIN", "HR", "MANAGER", "EMPLOYEE", "TRACKING_MANAGER", "FIELD_INVOICE_MANAGER"];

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
    roles: HRMS_ROLES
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
    roles: HRMS_ROLES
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
    roles: HRMS_ROLES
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
  }
];
