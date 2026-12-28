import { redirect } from "next/navigation";
import { PersistentProcurementWorkspace } from "@/features/persistent-procurement/ui/persistent-procurement-workspace";
import { hasCapability } from "@/shared/lib/auth/policy";
import { getCurrentAuthContext, roleCapabilities } from "@/shared/lib/auth/session";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Рабочее пространство закупок",
  robots: { index: false, follow: false },
};

export default async function ProcurementPage() {
  const context = await getCurrentAuthContext();
  if (!context) redirect("/login");
  if (!context.activeMembership) redirect("/account");
  if (!hasCapability(context.activeMembership.role, "view_procurement")) redirect("/account");

  return (
    <PersistentProcurementWorkspace
      key={context.activeMembership.organizationId}
      organizationId={context.activeMembership.organizationId}
      organizationName={context.activeMembership.organizationName}
      role={context.activeMembership.role}
      capabilities={roleCapabilities(context.activeMembership.role)}
    />
  );
}
