const LOCAL_DATABASE_HOSTS = new Set([
  "localhost",
  "127.0.0.1",
  "[::1]",
  "db",
]);

export interface SeedEnvironment {
  SEED_ALLOW_REMOTE?: string;
  SEED_CONFIRM_TARGET?: string;
  VERCEL?: string;
  VERCEL_ENV?: string;
  NODE_ENV?: string;
}

export interface SeedDatabaseTarget {
  hostname: string;
  database: string;
  label: string;
}

export function assertSafeSeedTarget(
  databaseUrl: string | undefined,
  environment: SeedEnvironment = process.env,
): SeedDatabaseTarget {
  if (!databaseUrl?.trim()) {
    throw new Error("DATABASE_URL is required to run the demo seed.");
  }

  let url: URL;

  try {
    url = new URL(databaseUrl);
  } catch {
    throw new Error("DATABASE_URL must be a valid PostgreSQL connection URL.");
  }

  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use the postgres or postgresql protocol.");
  }

  const hostname = url.hostname.toLowerCase();
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));

  if (!hostname || !database) {
    throw new Error("DATABASE_URL must include a database hostname and database name.");
  }

  const label = `${hostname}/${database}`;
  const isProductionEnvironment =
    environment.NODE_ENV === "production" ||
    environment.VERCEL === "1" ||
    environment.VERCEL_ENV === "production";

  if (isProductionEnvironment) {
    throw new Error("Refusing to run the demo seed in a production or Vercel environment.");
  }

  if (LOCAL_DATABASE_HOSTS.has(hostname)) {
    return { hostname, database, label };
  }

  const remoteSeedIsExplicitlyConfirmed =
    environment.SEED_ALLOW_REMOTE === "true" &&
    environment.SEED_CONFIRM_TARGET === label;

  if (!remoteSeedIsExplicitlyConfirmed) {
    throw new Error(
      `Refusing to seed remote database "${label}". Remote seeding is disabled by default. ` +
        `For an intentional non-production seed, set SEED_ALLOW_REMOTE=true and ` +
        `SEED_CONFIRM_TARGET="${label}" in the current shell.`,
    );
  }

  return { hostname, database, label };
}
