import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    databaseConfigured: Boolean(process.env.DATABASE_URL)
  });
}
