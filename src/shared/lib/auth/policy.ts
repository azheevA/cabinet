import type { OrganizationRole } from "../db/generated/client";
import { AuthError } from "./errors";

export type Capability =
  | "view_orders"
  | "view_procurement"
  | "create_procurement_requests"
  | "import_source_orders"
  | "manage_members"
  | "manage_organization"
  | "manage_suppliers"
  | "manage_offers"
  | "allocate_procurement"
  | "manage_purchase_orders"
  | "manage_receipts"
  | "view_audit_log";

const allCapabilities: readonly Capability[] = [
  "view_orders",
  "view_procurement",
  "create_procurement_requests",
  "import_source_orders",
  "manage_members",
  "manage_organization",
  "manage_suppliers",
  "manage_offers",
  "allocate_procurement",
  "manage_purchase_orders",
  "manage_receipts",
  "view_audit_log",
];

const roleCapabilities: Record<OrganizationRole, readonly Capability[]> = {
  OWNER: allCapabilities,
  ADMIN: allCapabilities.filter((capability) => capability !== "manage_organization"),
  PROCUREMENT_MANAGER: [
    "view_orders",
    "view_procurement",
    "create_procurement_requests",
    "import_source_orders",
    "manage_suppliers",
    "manage_offers",
    "allocate_procurement",
    "manage_purchase_orders",
    "manage_receipts",
    "view_audit_log",
  ],
  BUYER: ["view_orders", "view_procurement", "create_procurement_requests", "allocate_procurement"],
  VIEWER: ["view_orders", "view_procurement"],
};

export function capabilitiesForRole(role: OrganizationRole): readonly Capability[] {
  return roleCapabilities[role] ?? [];
}

export function hasCapability(role: OrganizationRole, capability: Capability): boolean {
  return capabilitiesForRole(role).includes(capability);
}

export function assertCanAssignRole(
  actorRole: OrganizationRole,
  targetRole: OrganizationRole,
): void {
  if (actorRole === "OWNER") return;
  if (
    actorRole === "ADMIN" &&
    targetRole !== "OWNER" &&
    targetRole !== "ADMIN"
  ) return;
  throw new AuthError("Недостаточно прав для назначения этой роли", 403, "ROLE_ASSIGNMENT_FORBIDDEN");
}

export function requireCapabilityForRole(role: OrganizationRole, capability: Capability): void {
  if (!hasCapability(role, capability)) {
    throw new AuthError("Недостаточно прав для выполнения операции", 403, "FORBIDDEN");
  }
}
