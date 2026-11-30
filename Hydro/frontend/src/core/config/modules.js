const HRMS_ROLES = ["ADMIN", "HR", "MANAGER", "EMPLOYEE", "TRACKING_MANAGER", "FIELD_INVOICE_MANAGER"];

export const modulesConfig = [
  {
    id: "core-hrms",
    name: "Core HRMS",
    badge: "WORKFORCE",
    description: "Dashboard, Employees, Attendance, Leaves, Documents & Payroll.",
    faIcon: "fa-users-gear",
    gradient: "linear-gradient(135deg, #2563eb 0%, #4f46e5 100%)",
    shadow: "0 6px 16px rgba(37, 99, 235, 0.24)",
    accent: "linear-gradient(90deg, #2563eb 0%, #4f46e5 100%)",
    path: "/core-hrms",
    roles: HRMS_ROLES
  },
  {
    id: "operations",
    name: "Operations",
    badge: "FIELD OPS",
    description: "Live Tracking, Route Replay, Geofence, Site Info & Expenses.",
    faIcon: "fa-location-dot",
    gradient: "linear-gradient(135deg, #0284c7 0%, #2563eb 100%)",
    shadow: "0 6px 16px rgba(2, 132, 199, 0.24)",
    accent: "linear-gradient(90deg, #0284c7 0%, #2563eb 100%)",
    path: "/operations",
    roles: HRMS_ROLES
  },
  {
    id: "organization",
    name: "Organization",
    badge: "MEDIA & ALERTS",
    description: "Photos & Media, Notification Center, WhatsApp Summary & Settings.",
    faIcon: "fa-building",
    gradient: "linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%)",
    shadow: "0 6px 16px rgba(124, 58, 237, 0.24)",
    accent: "linear-gradient(90deg, #7c3aed 0%, #4f46e5 100%)",
    path: "/organization",
    roles: HRMS_ROLES
  },
  {
    id: "invoice",
    name: "Invoice Extractor",
    badge: "AI OCR",
    description: "Automated OCR parsing, validation, archive & analytics.",
    faIcon: "fa-file-invoice-dollar",
    gradient: "linear-gradient(135deg, #059669 0%, #047857 100%)",
    shadow: "0 6px 16px rgba(5, 150, 105, 0.24)",
    accent: "linear-gradient(90deg, #059669 0%, #047857 100%)",
    path: "/invoice",
    roles: ["ADMIN", "FINANCE", "FIELD_INVOICE_MANAGER"]
  }
];
