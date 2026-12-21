import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function GET() {
  const databaseConfigured = Boolean(process.env.DATABASE_URL);
  const demoMode = process.env.USE_DEMO_DATA === "true";

  if (!databaseConfigured || demoMode) {
    return NextResponse.json(
      {
        status: "ok",
        mode: "demo",
        databaseConfigured,
        databaseConnected: null,
      },
      { headers },
    );
  }

  try {
    const { prisma } = await import("@/shared/lib/db/prisma");
    await prisma.$queryRaw`SELECT 1`;

    return NextResponse.json(
      {
        status: "ok",
        mode: "database",
        databaseConfigured: true,
        databaseConnected: true,
      },
      { headers },
    );
  } catch (error) {
    const errorName = error instanceof Error ? error.name : "UnknownError";
    console.error("Database readiness check failed", errorName);

    return NextResponse.json(
      {
        status: "error",
        mode: "database",
        databaseConfigured: true,
        databaseConnected: false,
      },
      { status: 503, headers },
    );
  }
}
