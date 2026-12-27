BEGIN;

CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'DISABLED');
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'SUSPENDED');
CREATE TYPE "OrganizationRole" AS ENUM ('OWNER', 'ADMIN', 'PROCUREMENT_MANAGER', 'BUYER', 'VIEWER');

CREATE TABLE "User" (
  "id" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "User_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "User_email_normalized_check" CHECK ("email" = lower(btrim("email"))),
  CONSTRAINT "User_email_length_check" CHECK (char_length("email") BETWEEN 3 AND 320),
  CONSTRAINT "User_name_length_check" CHECK (char_length(btrim("name")) BETWEEN 1 AND 120)
);
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE INDEX "User_status_createdAt_idx" ON "User"("status", "createdAt");

CREATE TABLE "OrganizationMembership" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "role" "OrganizationRole" NOT NULL DEFAULT 'VIEWER',
  "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OrganizationMembership_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrganizationMembership_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OrganizationMembership_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrganizationMembership_organizationId_userId_key"
  ON "OrganizationMembership"("organizationId", "userId");
CREATE INDEX "OrganizationMembership_userId_status_idx"
  ON "OrganizationMembership"("userId", "status");
CREATE INDEX "OrganizationMembership_organizationId_status_role_idx"
  ON "OrganizationMembership"("organizationId", "status", "role");

CREATE TABLE "AuthSession" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "activeOrganizationId" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuthSession_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuthSession_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AuthSession_activeOrganizationId_fkey"
    FOREIGN KEY ("activeOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AuthSession_tokenHash_key" ON "AuthSession"("tokenHash");
CREATE INDEX "AuthSession_userId_revokedAt_expiresAt_idx"
  ON "AuthSession"("userId", "revokedAt", "expiresAt");
CREATE INDEX "AuthSession_activeOrganizationId_expiresAt_idx"
  ON "AuthSession"("activeOrganizationId", "expiresAt");

CREATE TABLE "OrganizationInvitation" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "role" "OrganizationRole" NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "acceptedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "invitedByUserId" TEXT NOT NULL,
  "acceptedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrganizationInvitation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OrganizationInvitation_email_normalized_check" CHECK ("email" = lower(btrim("email"))),
  CONSTRAINT "OrganizationInvitation_email_length_check" CHECK (char_length("email") BETWEEN 3 AND 320),
  CONSTRAINT "OrganizationInvitation_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OrganizationInvitation_invitedByUserId_fkey"
    FOREIGN KEY ("invitedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OrganizationInvitation_acceptedByUserId_fkey"
    FOREIGN KEY ("acceptedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OrganizationInvitation_tokenHash_key" ON "OrganizationInvitation"("tokenHash");
CREATE INDEX "OrganizationInvitation_organizationId_email_expiresAt_idx"
  ON "OrganizationInvitation"("organizationId", "email", "expiresAt");
CREATE INDEX "OrganizationInvitation_organizationId_acceptedAt_revokedAt_idx"
  ON "OrganizationInvitation"("organizationId", "acceptedAt", "revokedAt");

CREATE TABLE "PasswordResetToken" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "consumedAt" TIMESTAMP(3),
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PasswordResetToken_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PasswordResetToken_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");
CREATE INDEX "PasswordResetToken_userId_expiresAt_consumedAt_idx"
  ON "PasswordResetToken"("userId", "expiresAt", "consumedAt");

CREATE TABLE "AuthLoginThrottle" (
  "keyHash" TEXT NOT NULL,
  "failures" INTEGER NOT NULL DEFAULT 0,
  "windowStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "blockedUntil" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AuthLoginThrottle_pkey" PRIMARY KEY ("keyHash"),
  CONSTRAINT "AuthLoginThrottle_failures_check" CHECK ("failures" >= 0)
);
CREATE INDEX "AuthLoginThrottle_updatedAt_idx" ON "AuthLoginThrottle"("updatedAt");

CREATE TABLE "SecurityAuditEvent" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT,
  "actorUserId" TEXT,
  "eventType" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SecurityAuditEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SecurityAuditEvent_eventType_length_check" CHECK (char_length("eventType") BETWEEN 1 AND 80),
  CONSTRAINT "SecurityAuditEvent_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SecurityAuditEvent_actorUserId_fkey"
    FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "SecurityAuditEvent_organizationId_createdAt_idx"
  ON "SecurityAuditEvent"("organizationId", "createdAt");
CREATE INDEX "SecurityAuditEvent_actorUserId_createdAt_idx"
  ON "SecurityAuditEvent"("actorUserId", "createdAt");
CREATE INDEX "SecurityAuditEvent_eventType_createdAt_idx"
  ON "SecurityAuditEvent"("eventType", "createdAt");

CREATE OR REPLACE FUNCTION reject_security_audit_event_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'SecurityAuditEvent records are append-only'
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER "SecurityAuditEvent_immutable"
BEFORE UPDATE OR DELETE ON "SecurityAuditEvent"
FOR EACH ROW EXECUTE FUNCTION reject_security_audit_event_mutation();

-- TRUNCATE bypasses row-level triggers, so protect the table at statement level too.
CREATE TRIGGER "SecurityAuditEvent_no_truncate"
BEFORE TRUNCATE ON "SecurityAuditEvent"
FOR EACH STATEMENT EXECUTE FUNCTION reject_security_audit_event_mutation();

-- A DB-backed, HMAC-keyed limiter is shared by every serverless instance.
CREATE OR REPLACE FUNCTION record_auth_login_failure(
  p_key_hash TEXT,
  p_now TIMESTAMP(3),
  p_window_seconds INTEGER,
  p_max_failures INTEGER,
  p_block_seconds INTEGER
) RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  INSERT INTO "AuthLoginThrottle" (
    "keyHash", "failures", "windowStartedAt", "blockedUntil", "updatedAt"
  ) VALUES (p_key_hash, 1, p_now, NULL, p_now)
  ON CONFLICT ("keyHash") DO UPDATE SET
    "failures" = CASE
      WHEN "AuthLoginThrottle"."blockedUntil" IS NOT NULL
        AND "AuthLoginThrottle"."blockedUntil" <= p_now THEN 1
      WHEN "AuthLoginThrottle"."windowStartedAt" <= p_now - make_interval(secs => p_window_seconds) THEN 1
      ELSE "AuthLoginThrottle"."failures" + 1
    END,
    "windowStartedAt" = CASE
      WHEN ("AuthLoginThrottle"."blockedUntil" IS NOT NULL AND "AuthLoginThrottle"."blockedUntil" <= p_now)
        OR "AuthLoginThrottle"."windowStartedAt" <= p_now - make_interval(secs => p_window_seconds)
        THEN p_now
      ELSE "AuthLoginThrottle"."windowStartedAt"
    END,
    "blockedUntil" = CASE
      WHEN "AuthLoginThrottle"."blockedUntil" > p_now THEN "AuthLoginThrottle"."blockedUntil"
      WHEN ("AuthLoginThrottle"."blockedUntil" IS NOT NULL AND "AuthLoginThrottle"."blockedUntil" <= p_now)
        OR "AuthLoginThrottle"."windowStartedAt" <= p_now - make_interval(secs => p_window_seconds)
        THEN NULL
      WHEN "AuthLoginThrottle"."failures" + 1 >= p_max_failures
        THEN p_now + make_interval(secs => p_block_seconds)
      ELSE NULL
    END,
    "updatedAt" = p_now;
END;
$$;

COMMIT;
