import "server-only";
import { prisma } from "../db/prisma";
import type { OrganizationRole } from "../db/generated/client";
import { INVITATION_TTL_HOURS, PASSWORD_RESET_TTL_MINUTES, SESSION_TTL_SECONDS } from "./constants";
import { AuthError } from "./errors";
import { hashPassword, validatePassword, verifyPassword } from "./password";
import { assertCanAssignRole, requireCapabilityForRole } from "./policy";
import { createOpaqueToken, hashOpaqueToken, normalizeEmail } from "./tokens";
import type { AuthContext } from "./session";

export async function createOrganizationInvitation(input: {
  email: unknown;
  role: OrganizationRole;
  context: AuthContext & { activeMembership: NonNullable<AuthContext["activeMembership"]> };
}): Promise<{ token: string; expiresAt: Date }> {
  const email = normalizeEmail(input.email);
  const token = createOpaqueToken();
  const expiresAt = new Date(Date.now() + INVITATION_TTL_HOURS * 60 * 60 * 1000);
  const organizationId = input.context.activeMembership.organizationId;

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE`;
    const actorMembership = await tx.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId: input.context.userId } },
      select: { role: true, status: true },
    });
    if (!actorMembership || actorMembership.status !== "ACTIVE") {
      throw new AuthError("Нет активного доступа к организации", 403, "ORGANIZATION_ACCESS_DENIED");
    }
    requireCapabilityForRole(actorMembership.role, "manage_members");
    assertCanAssignRole(actorMembership.role, input.role);

    const existingUser = await tx.user.findUnique({ where: { email }, select: { id: true } });
    if (existingUser) {
      const existingMembership = await tx.organizationMembership.findUnique({
        where: { organizationId_userId: { organizationId, userId: existingUser.id } },
        select: { status: true },
      });
      if (existingMembership?.status === "ACTIVE") {
        throw new AuthError("Пользователь уже состоит в этой организации", 409, "ALREADY_MEMBER");
      }
    }

    const invitation = await tx.organizationInvitation.create({
      data: {
        organizationId,
        email,
        role: input.role,
        tokenHash: hashOpaqueToken(token),
        expiresAt,
        invitedByUserId: input.context.userId,
      },
      select: { id: true, organizationId: true, role: true },
    });
    await tx.securityAuditEvent.create({
      data: {
        eventType: "ORGANIZATION_INVITATION_CREATED",
        actorUserId: input.context.userId,
        organizationId: invitation.organizationId,
        metadata: { invitationId: invitation.id, role: invitation.role },
      },
    });
  });

  return { token, expiresAt };
}

export async function createPasswordReset(input: {
  userId: string;
  context: AuthContext & { activeMembership: NonNullable<AuthContext["activeMembership"]> };
}): Promise<{ token: string; expiresAt: Date }> {
  const now = new Date();
  const token = createOpaqueToken();
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MINUTES * 60 * 1000);
  const organizationId = input.context.activeMembership.organizationId;

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE`;
    const actorMembership = await tx.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId: input.context.userId } },
      select: { role: true, status: true },
    });
    if (!actorMembership || actorMembership.status !== "ACTIVE") {
      throw new AuthError("Нет активного доступа к организации", 403, "ORGANIZATION_ACCESS_DENIED");
    }
    requireCapabilityForRole(actorMembership.role, "manage_members");

    const membership = await tx.organizationMembership.findFirst({
      where: { userId: input.userId, organizationId, status: "ACTIVE" },
      include: {
        user: { select: { id: true, status: true, _count: { select: { memberships: true } } } },
      },
    });
    if (!membership || membership.user.status !== "ACTIVE") {
      throw new AuthError("Пользователь не найден в активной организации", 404, "USER_NOT_FOUND");
    }
    if (membership.user._count.memberships > 1) {
      throw new AuthError(
        "Для пользователя с доступом к нескольким организациям сброс пароля должен выполняться через подтверждённый пользовательский канал",
        409,
        "MULTI_ORGANIZATION_PASSWORD_RESET_REQUIRES_VERIFICATION",
      );
    }
    if (
      (membership.role === "OWNER" || membership.role === "ADMIN") &&
      actorMembership.role !== "OWNER"
    ) {
      throw new AuthError("Только владелец может инициировать сброс пароля владельца или администратора", 403, "PRIVILEGED_PASSWORD_RESET_RESTRICTED");
    }

    await tx.passwordResetToken.updateMany({
      where: { userId: input.userId, consumedAt: null },
      data: { consumedAt: now },
    });
    await tx.passwordResetToken.create({
      data: {
        userId: input.userId,
        tokenHash: hashOpaqueToken(token),
        expiresAt,
        createdByUserId: input.context.userId,
      },
    });
    await tx.securityAuditEvent.create({
      data: {
        eventType: "PASSWORD_RESET_TOKEN_ISSUED",
        actorUserId: input.context.userId,
        organizationId,
        metadata: { targetUserId: input.userId },
      },
    });
  });

  return { token, expiresAt };
}

export async function changeOwnPassword(input: {
  context: AuthContext;
  currentPassword: unknown;
  newPassword: unknown;
}): Promise<{ rawToken: string; expiresAt: Date }> {
  if (typeof input.currentPassword !== "string") {
    throw new AuthError("Текущий пароль указан неверно", 400, "INVALID_CURRENT_PASSWORD");
  }
  validatePassword(input.newPassword);

  const user = await prisma.user.findUnique({
    where: { id: input.context.userId },
    select: { passwordHash: true },
  });
  if (!user || !(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw new AuthError("Текущий пароль указан неверно", 400, "INVALID_CURRENT_PASSWORD");
  }

  const passwordHash = await hashPassword(input.newPassword);
  const rawToken = createOpaqueToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await prisma.$transaction(async (tx) => {
    const currentSession = await tx.authSession.findFirst({
      where: {
        id: input.context.sessionId,
        userId: input.context.userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (!currentSession) throw new AuthError("Сессия истекла. Войдите повторно.", 401, "SESSION_EXPIRED");

    const updatedUser = await tx.user.updateMany({
      where: { id: input.context.userId, passwordHash: user.passwordHash, status: "ACTIVE" },
      data: { passwordHash },
    });
    if (updatedUser.count !== 1) {
      throw new AuthError("Пароль уже изменён в другой сессии. Войдите повторно.", 409, "PASSWORD_CHANGED_CONCURRENTLY");
    }

    if (input.context.activeOrganizationId) {
      const membership = await tx.organizationMembership.findUnique({
        where: {
          organizationId_userId: {
            organizationId: input.context.activeOrganizationId,
            userId: input.context.userId,
          },
        },
        select: { status: true },
      });
      if (membership?.status !== "ACTIVE") {
        throw new AuthError("Нет активного доступа к выбранной организации", 403, "ORGANIZATION_ACCESS_DENIED");
      }
    }

    await tx.authSession.updateMany({
      where: { userId: input.context.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await tx.authSession.create({
      data: {
        tokenHash: hashOpaqueToken(rawToken),
        userId: input.context.userId,
        activeOrganizationId: input.context.activeOrganizationId,
        expiresAt,
      },
    });
    await tx.securityAuditEvent.create({
      data: {
        eventType: "PASSWORD_CHANGED",
        actorUserId: input.context.userId,
        organizationId: input.context.activeOrganizationId,
      },
    });
  });

  return { rawToken, expiresAt };
}

export async function confirmPasswordReset(input: {
  token: unknown;
  newPassword: unknown;
}): Promise<void> {
  if (typeof input.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input.token)) {
    throw new AuthError("Ссылка для сброса пароля недействительна или устарела", 400, "INVALID_RESET_TOKEN");
  }
  validatePassword(input.newPassword);

  const now = new Date();
  const tokenHash = hashOpaqueToken(input.token);
  const reset = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, consumedAt: true, createdByUserId: true },
  });
  if (!reset || reset.consumedAt || reset.expiresAt <= now) {
    throw new AuthError("Ссылка для сброса пароля недействительна или устарела", 400, "INVALID_RESET_TOKEN");
  }

  const passwordHash = await hashPassword(input.newPassword);
  await prisma.$transaction(async (tx) => {
    const consumed = await tx.passwordResetToken.updateMany({
      where: { id: reset.id, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (consumed.count !== 1) {
      throw new AuthError("Ссылка для сброса пароля недействительна или уже использована", 400, "INVALID_RESET_TOKEN");
    }
    const updatedUser = await tx.user.updateMany({
      where: { id: reset.userId, status: "ACTIVE" },
      data: { passwordHash },
    });
    if (updatedUser.count !== 1) {
      throw new AuthError("Учётная запись отключена или недоступна", 403, "USER_DISABLED");
    }
    await tx.authSession.updateMany({
      where: { userId: reset.userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.securityAuditEvent.create({
      data: {
        eventType: "PASSWORD_RESET_COMPLETED",
        actorUserId: reset.userId,
        metadata: {
          targetUserId: reset.userId,
          resetIssuedByUserId: reset.createdByUserId,
        },
      },
    });
  });
}

export async function updateMembership(input: {
  membershipId: string;
  role?: OrganizationRole;
  status?: "ACTIVE" | "SUSPENDED";
  context: AuthContext & { activeMembership: NonNullable<AuthContext["activeMembership"]> };
}): Promise<void> {
  if (!input.role && !input.status) {
    throw new AuthError("Не указаны изменения", 400, "EMPTY_MEMBERSHIP_UPDATE");
  }

  await prisma.$transaction(async (tx) => {
    const organizationId = input.context.activeMembership.organizationId;
    await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR UPDATE`;
    const actorMembership = await tx.organizationMembership.findUnique({
      where: { organizationId_userId: { organizationId, userId: input.context.userId } },
      select: { role: true, status: true },
    });
    if (!actorMembership || actorMembership.status !== "ACTIVE") {
      throw new AuthError("Нет активного доступа к организации", 403, "ORGANIZATION_ACCESS_DENIED");
    }
    requireCapabilityForRole(actorMembership.role, "manage_members");

    const target = await tx.organizationMembership.findFirst({
      where: {
        id: input.membershipId,
        organizationId,
      },
      select: { id: true, userId: true, role: true, status: true },
    });
    if (!target) throw new AuthError("Участник не найден", 404, "MEMBERSHIP_NOT_FOUND");

    if (target.role === "OWNER" || target.role === "ADMIN") {
      if (actorMembership.role !== "OWNER") {
        throw new AuthError("Только владелец может управлять учётной записью администратора или владельца", 403, "PRIVILEGED_MEMBER_RESTRICTED");
      }
    }
    if (input.role) assertCanAssignRole(actorMembership.role, input.role);
    if (target.role === "OWNER" || input.role === "OWNER") {
      if (actorMembership.role !== "OWNER") {
        throw new AuthError("Только владелец может управлять ролью владельца", 403, "OWNER_ROLE_RESTRICTED");
      }
    }

    const willStopBeingActiveOwner = target.role === "OWNER" &&
      target.status === "ACTIVE" &&
      (input.status === "SUSPENDED" || (input.role !== undefined && input.role !== "OWNER"));
    if (willStopBeingActiveOwner) {
      const activeOwners = await tx.organizationMembership.count({
        where: {
          organizationId,
          role: "OWNER",
          status: "ACTIVE",
        },
      });
      if (activeOwners <= 1) {
        throw new AuthError("В организации должен остаться хотя бы один активный владелец", 409, "LAST_OWNER_REQUIRED");
      }
    }

    await tx.organizationMembership.update({
      where: { id: target.id },
      data: {
        ...(input.role ? { role: input.role } : {}),
        ...(input.status ? { status: input.status } : {}),
      },
    });

    if (input.status === "SUSPENDED") {
      await tx.authSession.updateMany({
        where: {
          userId: target.userId,
          activeOrganizationId: organizationId,
          revokedAt: null,
        },
        data: { revokedAt: new Date() },
      });
    }

    await tx.securityAuditEvent.create({
      data: {
        eventType: "ORGANIZATION_MEMBERSHIP_UPDATED",
        actorUserId: input.context.userId,
        organizationId,
        metadata: {
          membershipId: target.id,
          targetUserId: target.userId,
          previousRole: target.role,
          role: input.role ?? target.role,
          previousStatus: target.status,
          status: input.status ?? target.status,
        },
      },
    });
  });
}

export async function issueInvitationSession(input: {
  token: string;
  name: unknown;
  password: unknown;
  existingContext: AuthContext | null;
}): Promise<{ rawToken?: string; expiresAt?: Date; organizationId: string }> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(input.token)) {
    throw new AuthError("Приглашение недействительно или устарело", 400, "INVALID_INVITATION");
  }

  const now = new Date();
  const tokenHash = hashOpaqueToken(input.token);
  const invitation = await prisma.organizationInvitation.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      email: true,
      role: true,
      organizationId: true,
      expiresAt: true,
      acceptedAt: true,
      revokedAt: true,
    },
  });
  if (!invitation || invitation.acceptedAt || invitation.revokedAt || invitation.expiresAt <= now) {
    throw new AuthError("Приглашение недействительно или устарело", 400, "INVALID_INVITATION");
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: invitation.email },
    select: { id: true, status: true },
  });
  let userId: string;
  let rawToken: string | undefined;
  let sessionExpiresAt: Date | undefined;

  if (existingUser) {
    if (
      !input.existingContext ||
      input.existingContext.userId !== existingUser.id ||
      input.existingContext.email !== invitation.email
    ) {
      throw new AuthError("Войдите под адресом, на который отправлено приглашение", 409, "LOGIN_REQUIRED_FOR_EXISTING_USER");
    }
    if (existingUser.status !== "ACTIVE") {
      throw new AuthError("Учётная запись заблокирована", 403, "USER_DISABLED");
    }
    userId = existingUser.id;
  } else {
    if (input.existingContext) {
      throw new AuthError("Войдите в правильную учётную запись", 403, "INVITATION_ACCOUNT_MISMATCH");
    }
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (name.length < 1 || name.length > 120) {
      throw new AuthError("Укажите имя длиной от 1 до 120 символов");
    }
    validatePassword(input.password);
    const passwordHash = await hashPassword(input.password);
    userId = "";
    rawToken = createOpaqueToken();
    sessionExpiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);

    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${invitation.organizationId} FOR UPDATE`;
      const claimed = await tx.organizationInvitation.updateMany({
        where: { id: invitation.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now },
      });
      if (claimed.count !== 1) {
        throw new AuthError("Приглашение уже использовано или отозвано", 409, "INVITATION_ALREADY_USED");
      }
      const user = await tx.user.create({
        data: { email: invitation.email, name, passwordHash },
        select: { id: true },
      });
      userId = user.id;
      await tx.organizationMembership.create({
        data: { organizationId: invitation.organizationId, userId, role: invitation.role },
      });
      await tx.authSession.create({
        data: {
          tokenHash: hashOpaqueToken(rawToken!),
          userId,
          activeOrganizationId: invitation.organizationId,
          expiresAt: sessionExpiresAt!,
        },
      });
      await tx.organizationInvitation.update({
        where: { id: invitation.id },
        data: { acceptedByUserId: userId },
      });
      await tx.securityAuditEvent.create({
        data: {
          eventType: "ORGANIZATION_INVITATION_ACCEPTED",
          actorUserId: userId,
          organizationId: invitation.organizationId,
          metadata: { invitationId: invitation.id },
        },
      });
    });

    return { rawToken, expiresAt: sessionExpiresAt, organizationId: invitation.organizationId };
  }

  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${invitation.organizationId} FOR UPDATE`;
    const currentUser = await tx.user.findUnique({
      where: { id: userId },
      select: { email: true, status: true },
    });
    if (!currentUser || currentUser.status !== "ACTIVE" || currentUser.email !== invitation.email) {
      throw new AuthError("Учётная запись не подходит для этого приглашения", 403, "INVITATION_ACCOUNT_MISMATCH");
    }
    const claimed = await tx.organizationInvitation.updateMany({
      where: { id: invitation.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      data: { acceptedAt: now, acceptedByUserId: userId },
    });
    if (claimed.count !== 1) {
      throw new AuthError("Приглашение уже использовано или отозвано", 409, "INVITATION_ALREADY_USED");
    }
    const previousMembership = await tx.organizationMembership.findUnique({
      where: {
        organizationId_userId: {
          organizationId: invitation.organizationId,
          userId,
        },
      },
      select: { id: true, status: true },
    });
    if (previousMembership?.status === "ACTIVE") {
      throw new AuthError("Пользователь уже состоит в этой организации", 409, "ALREADY_MEMBER");
    }
    if (previousMembership) {
      await tx.organizationMembership.update({
        where: { id: previousMembership.id },
        data: { role: invitation.role, status: "ACTIVE" },
      });
    } else {
      await tx.organizationMembership.create({
        data: { organizationId: invitation.organizationId, userId, role: invitation.role, status: "ACTIVE" },
      });
    }
    const selectedSession = await tx.authSession.updateMany({
      where: {
        id: input.existingContext!.sessionId,
        userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { activeOrganizationId: invitation.organizationId },
    });
    if (selectedSession.count !== 1) {
      throw new AuthError("Сессия истекла. Войдите повторно и примите приглашение ещё раз.", 401, "SESSION_EXPIRED");
    }
    await tx.securityAuditEvent.create({
      data: {
        eventType: "ORGANIZATION_INVITATION_ACCEPTED",
        actorUserId: userId,
        organizationId: invitation.organizationId,
        metadata: { invitationId: invitation.id },
      },
    });
  });

  return { organizationId: invitation.organizationId };
}

export function ensureRole(value: unknown): OrganizationRole {
  if (
    value === "OWNER" ||
    value === "ADMIN" ||
    value === "PROCUREMENT_MANAGER" ||
    value === "BUYER" ||
    value === "VIEWER"
  ) return value;
  throw new AuthError("Указана неизвестная роль");
}

export function ensureMembershipStatus(value: unknown): "ACTIVE" | "SUSPENDED" {
  if (value === "ACTIVE" || value === "SUSPENDED") return value;
  throw new AuthError("Указан неизвестный статус участника");
}

export function ensureUserId(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/i.test(value)) {
    throw new AuthError("Некорректный идентификатор пользователя");
  }
  return value;
}
