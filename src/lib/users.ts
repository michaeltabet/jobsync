import "server-only";

import prisma from "@/lib/db";
import {
  CONTACT_ROLES,
  JOB_SOURCES,
  JOB_STAGES,
  JOB_STATUSES,
} from "@/lib/constants";

/**
 * Makes single-user mode's local account with the defaults signup() in
 * actions/auth.actions.ts gives every account, in one transaction, so it is
 * never left without them. A copy of signup()'s steps, kept apart so that
 * upstream file stays unchanged: keep the two in step. Not a server action,
 * so it cannot be called from the browser.
 */
export async function createUserWithDefaults(data: {
  name: string;
  email: string;
  password: string;
}) {
  return prisma.$transaction(
    async (tx) => {
      const newUser = await tx.user.create({ data });

      await tx.jobSource.createMany({
        data: JOB_SOURCES.map((source) => ({
          label: source.label,
          value: source.value,
          createdBy: newUser.id,
        })),
      });

      await tx.contactRole.createMany({
        data: CONTACT_ROLES.map((role) => ({
          label: role.label,
          value: role.value,
          createdBy: newUser.id,
        })),
      });

      for (const status of JOB_STATUSES) {
        await tx.jobStatus.upsert({
          where: { value: status.value },
          update: {},
          create: status,
        });
      }

      // Stage types point at JobStatus, so this must follow the upsert loop.
      const statusRows = await tx.jobStatus.findMany({
        select: { id: true, value: true },
      });
      const statusIdByValue = new Map(statusRows.map((s) => [s.value, s.id]));
      await tx.jobStageType.createMany({
        data: JOB_STAGES.map((stage) => ({
          label: stage.label,
          value: stage.value,
          statusId: statusIdByValue.get(stage.status)!,
          sortOrder: stage.sortOrder,
          createdBy: newUser.id,
        })),
      });

      return newUser;
    },
    { timeout: 15_000 },
  );
}
