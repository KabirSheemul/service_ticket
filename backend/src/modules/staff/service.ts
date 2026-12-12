import type { Prisma, User } from "@prisma/client";

import { writeAudit } from "../../lib/audit.js";
import type { SessionPayload } from "../../lib/auth.js";
import { hashPassword } from "../../lib/auth.js";
import { db } from "../../lib/db.js";
import { fail } from "../../lib/errors.js";
import { can, type Role } from "../../lib/rbac.js";
import type { CreateStaffBody, ListStaffQuery, UpdateStaffBody } from "./schemas.js";

export type StaffDto = {
  id: string;
  fullName: string;
  username: string;
  role: Role;
  isActive: boolean;
};

function toDto(user: User): StaffDto {
  return {
    id: user.id,
    fullName: user.fullName,
    username: user.username,
    role: user.role as Role,
    isActive: user.isActive,
  };
}

function auditSnapshot(user: User): Prisma.InputJsonObject {
  return {
    fullName: user.fullName,
    username: user.username,
    role: user.role,
    isActive: user.isActive,
  };
}

function assertGrantOwner(actor: SessionPayload): void {
  if (!can(actor.user.role as Role, "staff.grant_owner")) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }
}

function assertCanTouchUser(actor: SessionPayload, target: User): void {
  if (target.role === "OWNER") {
    assertGrantOwner(actor);
  }
}

async function findStaffUser(shopId: string, id: string): Promise<User> {
  const user = await db.user.findFirst({
    where: { id, shopId, deletedAt: null },
  });
  if (!user) {
    fail("NOT_FOUND", "Staff member not found", 404);
  }
  return user;
}

async function assertUsernameAvailable(
  shopId: string,
  username: string,
  excludeId?: string,
): Promise<void> {
  const existing = await db.user.findFirst({
    where: {
      shopId,
      username,
      deletedAt: null,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
  if (existing) {
    fail("CONFLICT", "Username is already in use", 409);
  }
}

function isPrismaUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code: string }).code === "P2002"
  );
}

export async function listStaff(
  shopId: string,
  filter?: ListStaffQuery,
): Promise<{ staff: StaffDto[] }> {
  const where: Prisma.UserWhereInput = {
    shopId,
    deletedAt: null,
  };
  if (filter?.role !== undefined) {
    where.role = filter.role;
  }
  if (filter?.active !== undefined) {
    where.isActive = filter.active;
  }

  const rows = await db.user.findMany({
    where,
    orderBy: [{ role: "asc" }, { fullName: "asc" }],
  });

  return { staff: rows.map((row) => toDto(row)) };
}

export async function getStaff(shopId: string, id: string): Promise<StaffDto> {
  const user = await findStaffUser(shopId, id);
  return toDto(user);
}

export async function createStaff(
  actor: SessionPayload,
  input: CreateStaffBody,
): Promise<StaffDto> {
  const shopId = actor.shop.id;
  const username = input.username.trim();
  const fullName = input.fullName.trim();

  if (input.role === "OWNER") {
    assertGrantOwner(actor);
  }

  await assertUsernameAvailable(shopId, username);
  const passwordHash = await hashPassword(input.temporaryPassword);

  try {
    const user = await db.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          shopId,
          username,
          fullName,
          role: input.role,
          passwordHash,
          createdById: actor.user.id,
        },
      });
      await writeAudit(tx, {
        shopId,
        actorUserId: actor.user.id,
        action: "USER_CREATED",
        entityType: "user",
        entityId: created.id,
        after: auditSnapshot(created),
      });
      return created;
    });
    return toDto(user);
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      fail("CONFLICT", "Username is already in use", 409);
    }
    throw error;
  }
}

export async function updateStaff(
  actor: SessionPayload,
  id: string,
  input: UpdateStaffBody,
): Promise<StaffDto> {
  const shopId = actor.shop.id;
  const existing = await findStaffUser(shopId, id);

  assertCanTouchUser(actor, existing);

  if (input.role === "OWNER") {
    assertGrantOwner(actor);
  }

  if (input.isActive === false && id === actor.user.id) {
    fail("FORBIDDEN", "You do not have permission", 403);
  }

  const username =
    input.username !== undefined ? input.username.trim() : existing.username;
  const fullName =
    input.fullName !== undefined ? input.fullName.trim() : existing.fullName;
  const role = input.role ?? existing.role;
  const isActive = input.isActive ?? existing.isActive;

  if (username !== existing.username) {
    await assertUsernameAvailable(shopId, username, id);
  }

  const passwordHash =
    input.temporaryPassword !== undefined
      ? await hashPassword(input.temporaryPassword)
      : undefined;

  const profileChanged =
    fullName !== existing.fullName ||
    username !== existing.username ||
    role !== existing.role;
  const deactivated = existing.isActive && isActive === false;
  const reactivated = !existing.isActive && isActive === true;
  const passwordReset = passwordHash !== undefined;

  try {
    const user = await db.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id },
        data: {
          fullName,
          username,
          role,
          isActive,
          ...(passwordHash !== undefined ? { passwordHash } : {}),
        },
      });

      if (deactivated) {
        await tx.session.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAudit(tx, {
          shopId,
          actorUserId: actor.user.id,
          action: "USER_DEACTIVATED",
          entityType: "user",
          entityId: id,
          before: auditSnapshot(existing),
          after: auditSnapshot(updated),
        });
      }

      if (reactivated) {
        await writeAudit(tx, {
          shopId,
          actorUserId: actor.user.id,
          action: "USER_ACTIVATED",
          entityType: "user",
          entityId: id,
          before: auditSnapshot(existing),
          after: auditSnapshot(updated),
        });
      }

      if (passwordReset) {
        await writeAudit(tx, {
          shopId,
          actorUserId: actor.user.id,
          action: "USER_PASSWORD_RESET",
          entityType: "user",
          entityId: id,
        });
      }

      if (
        profileChanged &&
        (input.fullName !== undefined ||
          input.username !== undefined ||
          input.role !== undefined)
      ) {
        await writeAudit(tx, {
          shopId,
          actorUserId: actor.user.id,
          action: "USER_UPDATED",
          entityType: "user",
          entityId: id,
          before: auditSnapshot(existing),
          after: auditSnapshot(updated),
        });
      }

      return updated;
    });
    return toDto(user);
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      fail("CONFLICT", "Username is already in use", 409);
    }
    throw error;
  }
}