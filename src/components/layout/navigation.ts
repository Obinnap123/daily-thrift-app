export type NavigationRole = "SUPER_ADMIN" | "ADMIN" | "AGENT";

export interface AppNavigationItem {
  href: string;
  label: string;
  icon: "home" | "people" | "customer" | "tracking" | "money" | "check" | "report" | "audit" | "settings";
}

export const APP_NAVIGATION: Record<NavigationRole, AppNavigationItem[]> = {
  SUPER_ADMIN: [
    { href: "/super-admin", label: "Overview", icon: "home" },
    { href: "/super-admin/activity", label: "Admin activity", icon: "audit" },
    { href: "/super-admin/loans", label: "Loans", icon: "money" },
    { href: "/super-admin/admin", label: "Admin account", icon: "people" },
  ],
  ADMIN: [
    { href: "/admin", label: "Overview", icon: "home" },
    { href: "/admin/agents", label: "Agents", icon: "people" },
    { href: "/admin/customers", label: "Customers", icon: "customer" },
    { href: "/admin/tracking", label: "Tracking", icon: "tracking" },
    { href: "/admin/payouts", label: "Payouts", icon: "money" },
    { href: "/admin/loans", label: "Loans", icon: "money" },
    { href: "/admin/payment-reports", label: "Payment reports", icon: "report" },
    { href: "/admin/corrections", label: "Payment corrections", icon: "audit" },
    { href: "/admin/reconciliations", label: "Reconciliations", icon: "check" },
    { href: "/admin/reports", label: "Reports", icon: "report" },
    { href: "/admin/audit", label: "Audit log", icon: "audit" },
    { href: "/admin/settings", label: "Settings", icon: "settings" },
  ],
  AGENT: [
    { href: "/agent", label: "Overview", icon: "home" },
    { href: "/agent/tracking", label: "Tracking", icon: "tracking" },
    { href: "/agent/payouts", label: "Payouts", icon: "money" },
    { href: "/agent/loans", label: "Loans", icon: "money" },
    { href: "/agent/collections", label: "Today's collections", icon: "customer" },
    { href: "/agent/corrections", label: "Payment corrections", icon: "audit" },
    { href: "/agent/reconciliation", label: "End-of-day report", icon: "check" },
  ],
};

export function navigationForPath(pathname: string): AppNavigationItem[] {
  if (pathname.startsWith("/super-admin")) return APP_NAVIGATION.SUPER_ADMIN;
  return pathname.startsWith("/admin") ? APP_NAVIGATION.ADMIN : APP_NAVIGATION.AGENT;
}
