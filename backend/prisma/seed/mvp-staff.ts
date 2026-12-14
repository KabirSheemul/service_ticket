import bcrypt from "bcryptjs";
import type { Prisma, PrismaClient } from "@prisma/client";

type DbClient = PrismaClient | Prisma.TransactionClient;

const MVP_STAFF: {
  username: string;
  fullName: string;
  role: "MANAGER" | "FRONT_DESK" | "TECHNICIAN";
}[] = [
  { username: "mvp-mgr", fullName: "MVP Manager", role: "MANAGER" },
  { username: "mvp-desk", fullName: "MVP Desk", role: "FRONT_DESK" },
  { username: "mvp-tech", fullName: "MVP Tech", role: "TECHNICIAN" },
];

export async function seedMvpStaff(db: DbClient, shopId: string): Promise<void> {
  const password = process.env.SEED_STAFF_PASSWORD ?? process.env.SEED_OWNER_PASSWORD;
  if (!password) {
    return;
  }
  const passwordHash = await bcrypt.hash(password, 10);
  for (const member of MVP_STAFF) {
    await db.user.upsert({
      where: { shopId_username: { shopId, username: member.username } },
      update: {
        fullName: member.fullName,
        role: member.role,
        passwordHash,
        isActive: true,
      },
      create: {
        shopId,
        username: member.username,
        fullName: member.fullName,
        role: member.role,
        passwordHash,
      },
    });
  }
}