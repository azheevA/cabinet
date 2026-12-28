import "server-only";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import type { Prisma } from "../db/generated/client";
import type { AuthContext } from "../auth/session";
import { requireCapability } from "../auth/session";
import { requireCapabilityForRole, type Capability } from "../auth/policy";
import { AuthError, toAuthErrorResponse } from "../auth/errors";
import { readJsonObject } from "../auth/csrf";

export type ProcurementActor = AuthContext & {
  activeMembership: NonNullable<AuthContext["activeMembership"]>;
};

export async function requireProcurementActor(
  request: Request,
  capability: Capability,
): Promise<ProcurementActor> {
  return requireCapability(capability, request);
}

/**
 * Serializes tenant mutations against membership suspension/role changes.
 * Membership management takes the same Organization row lock before updating a
 * membership, so authorization cannot become stale between the check and write.
 */
export async function lockProcurementActor(
  tx: Prisma.TransactionClient,
  actor: ProcurementActor,
  capability: Capability,
  options: { write?: boolean } = {},
): Promise<void> {
  const organizationId = actor.activeMembership.organizationId;

  if (actor.activeOrganizationId !== organizationId) {
    throw new AuthError(
      "Активная организация сессии не совпадает с членством",
      401,
      "SESSION_ORGANIZATION_MISMATCH",
    );
  }

  const organizationRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR SHARE
  `;
  if (organizationRows.length !== 1) {
    throw new AuthError(
      "Организация не найдена",
      404,
      "ORGANIZATION_NOT_FOUND",
    );
  }

  // Revalidate and lock the exact server-side session as well as the tenant.
  // This makes concurrent logout/password-change/session revocation serialize
  // with the mutation instead of relying only on the request-start snapshot.
  const activeSessionRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT auth_session."id"
      FROM "AuthSession" AS auth_session
      JOIN "User" AS account_user ON account_user."id" = auth_session."userId"
     WHERE auth_session."id" = ${actor.sessionId}
       AND auth_session."userId" = ${actor.userId}
       AND auth_session."activeOrganizationId" = ${actor.activeOrganizationId}
       AND auth_session."revokedAt" IS NULL
       AND auth_session."expiresAt" > CURRENT_TIMESTAMP
       AND account_user."status" = 'ACTIVE'
     FOR SHARE OF auth_session, account_user
  `;
  if (activeSessionRows.length !== 1) {
    throw new AuthError(
      "Сессия недействительна. Войдите повторно.",
      401,
      "SESSION_INVALID",
    );
  }

  const membership = await tx.organizationMembership.findUnique({
    where: {
      organizationId_userId: {
        organizationId,
        userId: actor.userId,
      },
    },
    select: { role: true, status: true },
  });
  if (!membership || membership.status !== "ACTIVE") {
    throw new AuthError(
      "Нет активного доступа к организации",
      403,
      "ORGANIZATION_ACCESS_DENIED",
    );
  }
  requireCapabilityForRole(membership.role, capability);

  if (options.write) {
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { isDemo: true },
    });
    if (!organization) {
      throw new AuthError(
        "Организация не найдена",
        404,
        "ORGANIZATION_NOT_FOUND",
      );
    }
    if (organization.isDemo) {
      throw new AuthError(
        "В демонстрационной организации коммерческие изменения запрещены",
        409,
        "DEMO_ORGANIZATION_READ_ONLY",
      );
    }
  }
}

export async function writeProcurementAudit(
  tx: Prisma.TransactionClient,
  actor: ProcurementActor,
  eventType: string,
  metadata: Prisma.InputJsonObject = {},
): Promise<void> {
  await tx.securityAuditEvent.create({
    data: {
      eventType,
      actorUserId: actor.userId,
      organizationId: actor.activeMembership.organizationId,
      metadata,
    },
  });
}

export async function readProcurementBody(
  request: Request,
  allowedKeys: readonly string[],
  maxBytes = 16_384,
): Promise<Record<string, unknown>> {
  const body = await readJsonObject(request, maxBytes);
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) {
      const tenantField = [
        "organizationId",
        "organizationID",
        "orgId",
        "tenantId",
        "userId",
        "actorUserId",
        "actorReference",
        "membershipId",
      ].includes(key);
      throw new AuthError(
        tenantField
          ? "Контекст организации и пользователя определяется сервером"
          : `Неизвестное поле: ${key}`,
        400,
        tenantField ? "TENANT_CONTEXT_FORBIDDEN" : "UNKNOWN_FIELD",
      );
    }
  }
  return body;
}

export function requiredText(
  value: unknown,
  field: string,
  maxLength = 200,
): string {
  if (typeof value !== "string") {
    throw new AuthError(`Поле ${field} обязательно`, 400, "INVALID_INPUT");
  }
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new AuthError(
      `Поле ${field} заполнено неверно`,
      400,
      "INVALID_INPUT",
    );
  }
  return normalized;
}

export function optionalText(
  value: unknown,
  field: string,
  maxLength = 500,
): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new AuthError(
      `Поле ${field} заполнено неверно`,
      400,
      "INVALID_INPUT",
    );
  }
  const normalized = value.trim();
  if (normalized.length > maxLength) {
    throw new AuthError(`Поле ${field} слишком длинное`, 400, "INVALID_INPUT");
  }
  return normalized || null;
}

export function positiveInteger(value: unknown, field: string): number {
  if (
    !Number.isSafeInteger(value) ||
    (value as number) <= 0 ||
    (value as number) > 2_147_483_647
  ) {
    throw new AuthError(
      `Поле ${field} должно быть положительным целым числом`,
      400,
      "INVALID_INPUT",
    );
  }
  return value as number;
}

export function nonNegativeInteger(value: unknown, field: string): number {
  if (
    !Number.isSafeInteger(value) ||
    (value as number) < 0 ||
    (value as number) > 2_147_483_647
  ) {
    throw new AuthError(
      `Поле ${field} должно быть целым неотрицательным числом`,
      400,
      "INVALID_INPUT",
    );
  }
  return value as number;
}

export function optionalPositiveInteger(
  value: unknown,
  field: string,
): number | null | undefined {
  if (value === undefined || value === null) return value;
  return positiveInteger(value, field);
}

export function optionalNonNegativeInteger(
  value: unknown,
  field: string,
): number | null | undefined {
  if (value === undefined || value === null) return value;
  return nonNegativeInteger(value, field);
}

export function oneOf<const T extends readonly string[]>(
  value: unknown,
  allowed: T,
  field: string,
): T[number] {
  if (typeof value !== "string" || !allowed.includes(value)) {
    throw new AuthError(
      `Недопустимое значение поля ${field}`,
      400,
      "INVALID_INPUT",
    );
  }
  return value as T[number];
}

export function optionalDate(value: unknown, field: string): Date | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length > 64) {
    throw new AuthError(
      `Поле ${field} должно содержать дату`,
      400,
      "INVALID_INPUT",
    );
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new AuthError(
      `Поле ${field} содержит некорректную дату`,
      400,
      "INVALID_INPUT",
    );
  }
  return date;
}

export function requiredId(value: unknown, field: string): string {
  const id = requiredText(value, field, 64);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      id,
    )
  ) {
    throw new AuthError(
      `Поле ${field} содержит некорректный идентификатор`,
      400,
      "INVALID_INPUT",
    );
  }
  return id;
}

export function boundedLimit(
  value: string | null,
  fallback = 50,
  maximum = 100,
): number {
  if (value === null) return fallback;
  if (!/^[1-9]\d{0,2}$/.test(value)) {
    throw new AuthError("Некорректный параметр limit", 400, "INVALID_QUERY");
  }
  const limit = Number(value);
  if (limit > maximum) {
    throw new AuthError(
      `Параметр limit не может превышать ${maximum}`,
      400,
      "INVALID_QUERY",
    );
  }
  return limit;
}

export function newCorrelationId(): string {
  return randomUUID();
}

export function procurementErrorResponse(
  error: unknown,
  operation: string,
): NextResponse {
  const result = toAuthErrorResponse(error);
  const record =
    error && typeof error === "object"
      ? (error as { code?: unknown; meta?: unknown })
      : null;
  const prismaCode = typeof record?.code === "string" ? record.code : null;
  const meta =
    record?.meta && typeof record.meta === "object"
      ? (record.meta as { code?: unknown })
      : null;
  const sqlState = typeof meta?.code === "string" ? meta.code : null;

  // Surface expected concurrency/constraint failures as conflicts without
  // leaking driver messages, SQL text, table names, or constraint details.
  const isDatabaseConflict =
    prismaCode === "P2002" ||
    prismaCode === "P2003" ||
    prismaCode === "P2034" ||
    (prismaCode === "P2010" &&
      ["23502", "23503", "23505", "23514", "P0001"].includes(sqlState ?? ""));
  const mapped = isDatabaseConflict
    ? {
        status: 409,
        body: {
          message:
            "Операция конфликтует с текущим состоянием закупочных данных",
          code: "PROCUREMENT_CONFLICT",
        },
      }
    : prismaCode === "P2025"
      ? {
          status: 404,
          body: { message: "Запрошенная запись не найдена", code: "NOT_FOUND" },
        }
      : result;

  if (mapped.status >= 500) console.error(`${operation} failed`, error);
  return NextResponse.json(mapped.body, {
    status: mapped.status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function procurementJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}
