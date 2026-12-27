import "dotenv/config";
import { createInterface } from "node:readline";
import { PrismaClient } from "../src/shared/lib/db/generated/client";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword, validatePassword } from "../src/shared/lib/auth/password";
import { normalizeEmail } from "../src/shared/lib/auth/tokens";

function ask(question: string): Promise<string> {
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => readline.question(question, (answer) => {
    readline.close();
    resolve(answer.trim());
  }));
}

function askSecret(question: string): Promise<string> {
  if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
    throw new Error("Для безопасного ввода пароля запустите bootstrap из интерактивного терминала.");
  }
  return new Promise((resolve, reject) => {
    const bytes: number[] = [];
    let inputTooLong = false;
    const onData = (chunk: Buffer) => {
      for (const byte of chunk) {
        if (byte === 3 || byte === 4) {
          cleanup();
          reject(new Error("Bootstrap отменён"));
          return;
        }
        if (byte === 13 || byte === 10) {
          cleanup();
          process.stdout.write("\n");
          if (inputTooLong) {
            reject(new Error("Пароль превышает максимально допустимую длину"));
          } else {
            resolve(Buffer.from(bytes).toString("utf8"));
          }
          return;
        }
        if (byte === 8 || byte === 127) {
          if (bytes.length > 0) {
            let removed = bytes.pop();
            while (removed !== undefined && (removed & 0xc0) === 0x80) {
              removed = bytes.pop();
            }
          }
          continue;
        }
        if (byte >= 32) {
          if (bytes.length < 1024) bytes.push(byte);
          else inputTooLong = true;
        }
      }
    };
    const cleanup = () => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
      process.stdin.pause();
    };
    process.stdout.write(question);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on("data", onData);
  });
}
function getConnectionTarget(connectionString: string): { hostname: string; database: string; port: string; identity: string; target: string } {
  const url = new URL(connectionString);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!url.hostname || !database) throw new Error("Connection URL содержит некорректный адрес базы данных");
  const hostname = url.hostname.toLowerCase();
  const port = url.port || "5432";
  // Neon pooled URLs add `-pooler` to the same endpoint hostname.
  const endpoint = hostname.replace(/-pooler(?=\.)/, "");
  const normalizedEndpoint = ["127.0.0.1", "::1", "[::1]"].includes(endpoint) ? "localhost" : endpoint;
  return { hostname, database, port, identity: `${normalizedEndpoint}:${port}/${database}`, target: `${hostname}:${port}/${database}` };
}

async function main() {
  const runtimeUrl = process.env.DATABASE_URL;
  const migrationUrl = process.env.DATABASE_URL_UNPOOLED;
  if (!runtimeUrl || !migrationUrl) {
    throw new Error("Для bootstrap задайте обе переменные DATABASE_URL и DATABASE_URL_UNPOOLED");
  }
  const runtimeTarget = getConnectionTarget(runtimeUrl);
  const migrationTarget = getConnectionTarget(migrationUrl);
  if (runtimeTarget.identity !== migrationTarget.identity) {
    throw new Error(`DATABASE_URL и DATABASE_URL_UNPOOLED указывают на разные БД: ${runtimeTarget.target} vs ${migrationTarget.target}. Bootstrap отменён.`);
  }
  const connectionString = migrationUrl;
  if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.startsWith("replace-with-") || Buffer.byteLength(process.env.AUTH_SECRET, "utf8") < 32) {
    throw new Error("AUTH_SECRET должен содержать не менее 32 байт. Сгенерируйте секрет и добавьте его в локальный .env.");
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("Initial-owner bootstrap запрещён при NODE_ENV=production.");
  }
  const target = getConnectionTarget(connectionString);
  const isLocal = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(target.hostname);
  if (!isLocal && process.env.AUTH_BOOTSTRAP_ALLOW_REMOTE !== "true") {
    throw new Error("Удалённая БД запрещена. Для отдельной проверенной non-production БД требуется AUTH_BOOTSTRAP_ALLOW_REMOTE=true и точное подтверждение цели.");
  }
  if (process.env.AUTH_BOOTSTRAP_CONFIRM_TARGET !== target.target) {
    throw new Error(`Перед запуском установите AUTH_BOOTSTRAP_CONFIRM_TARGET=\"${target.target}\" после проверки адреса БД.`);
  }

  const typedTarget = await ask(`Целевая БД: ${target.target}. Для продолжения введите адрес полностью: `);
  if (typedTarget !== target.target) throw new Error("Подтверждение цели не совпало; bootstrap отменён.");

  const organizationName = (await ask("Название первой организации: ")).trim();
  const email = normalizeEmail(await ask("Email владельца: "));
  const name = (await ask("Имя владельца: ")).trim();
  if (!organizationName || organizationName.length > 160 || !name || name.length > 120) {
    throw new Error("Название организации или имя владельца не прошли проверку.");
  }
  const password = await askSecret("Пароль (ввод скрыт): ");
  const passwordConfirmation = await askSecret("Повторите пароль (ввод скрыт): ");
  if (password !== passwordConfirmation) throw new Error("Пароли не совпадают.");
  validatePassword(password);
  const passwordHash = await hashPassword(password);

  const hostname = target.hostname;
  const adapter = hostname.endsWith(".neon.tech")
    ? new PrismaNeon({ connectionString })
    : new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });
  try {
    const result = await prisma.$transaction(async (tx) => {
      // Serialize concurrent bootstrap attempts so only one first Owner can be created.
      // PostgreSQL advisory lock functions return `void`; keep that value inside a CTE
      // and expose only a Prisma-supported scalar result to the driver adapter.
      await tx.$queryRaw`
        WITH bootstrap_lock AS MATERIALIZED (
          SELECT pg_advisory_xact_lock(
            hashtextextended('buyer_cabinet_initial_owner_bootstrap', 0)
          )
        )
        SELECT 1::integer AS locked FROM bootstrap_lock
      `;
      const existingUsers = await tx.user.count();
      if (existingUsers > 0) {
        throw new Error("В базе уже есть пользователи. Bootstrap разрешён только для пустого User store; используйте приглашение владельца.");
      }
      const organization = await tx.organization.create({
        data: { name: organizationName.trim(), isDemo: false },
        select: { id: true, name: true },
      });
      const user = await tx.user.create({
        data: { email, name: name.trim(), passwordHash },
        select: { id: true, email: true, name: true },
      });
      await tx.organizationMembership.create({
        data: { organizationId: organization.id, userId: user.id, role: "OWNER", status: "ACTIVE" },
      });
      await tx.securityAuditEvent.create({
        data: {
          actorUserId: user.id,
          organizationId: organization.id,
          eventType: "INITIAL_OWNER_BOOTSTRAPPED",
          metadata: { method: "interactive-cli" },
        },
      });
      return { organization, user };
    });

    process.stdout.write(`\nСозданы организация ${result.organization.name} (${result.organization.id}) и первый владелец ${result.user.email}.\n`);
    process.stdout.write("Теперь владелец может войти через /login. Пароль не был выведен или сохранён в лог.\n");
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Неизвестная ошибка";
  process.stderr.write(`Bootstrap остановлен: ${message}\n`);
  process.exitCode = 1;
});
