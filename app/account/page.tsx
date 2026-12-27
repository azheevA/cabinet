import { redirect } from "next/navigation";
import { AccountPanel } from "@/features/auth/ui/account-panel";
import { getCurrentAuthContext, roleCapabilities } from "@/shared/lib/auth/session";

export const metadata = {
  title: "Учётная запись",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const context = await getCurrentAuthContext();
  if (!context) redirect("/login");

  return (
    <AccountPanel
      initial={{
        user: { id: context.userId, email: context.email, name: context.name },
        memberships: context.memberships,
        activeOrganizationId: context.activeOrganizationId,
        activeRole: context.activeMembership?.role ?? null,
        capabilities: context.activeMembership ? [...roleCapabilities(context.activeMembership.role)] : [],
      }}
    />
  );
}
