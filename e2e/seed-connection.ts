// Run only via tsx (see platforms.spec.ts). Inserts a synced Instagram
// connection with a ready-made snapshot. The token columns hold placeholders:
// nothing in these tests opens them, and they are not real secrets.
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

async function main() {
  const url = (process.env.DATABASE_URL ?? "").replace(/^file:/, "");
  const prisma = new PrismaClient({ adapter: new PrismaBetterSqlite3({ url }) });
  const profile = await prisma.profile.findUniqueOrThrow({ where: { username: "e2e-tester" } });
  const showPublic = process.argv[2] !== "hidden";
  const snapshot = {
    provider: "instagram",
    capturedAt: "2026-12-20T00:00:00.000Z",
    stats: [
      { key: "followers", label: "Followers", value: 4321, kind: "count", window: null },
      { key: "reach", label: "Accounts reached", value: 98000, kind: "count", window: "Last 30 days" },
    ],
    demographics: {
      window: "Last 30 days",
      malePct: 25,
      femalePct: 75,
      ageBands: [{ label: "18-24", pct: 55 }],
      countries: [{ name: "Australia", pct: 90 }],
      cities: [{ name: "Sydney", pct: 40 }],
    },
    notes: [],
  };
  await prisma.platformConnection.create({
    data: {
      profileId: profile.id, provider: "instagram", externalId: "1", handle: "e2e_ig",
      accessTokenEnc: "v1.placeholder", status: "active", showPublic,
      lastSyncAt: new Date(), snapshot: JSON.stringify(snapshot), snapshotAt: new Date(),
    },
  });
  await prisma.$disconnect();
}
main();
