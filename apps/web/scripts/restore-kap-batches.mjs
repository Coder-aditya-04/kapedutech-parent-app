// Puts back the KAP Connect batch of every existing student that the first
// ERP sync moved to an ERP batch name, using the Neon backup branch taken
// before that sync (backup-7dec). Then removes batches the sync created that
// are now empty. New students the sync added keep their ERP batch.
//
// Dry run (changes nothing, prints what it would do):
//   BACKUP_DATABASE_URL='<backup-7dec link>' DATABASE_URL='<production link>' \
//     node scripts/restore-kap-batches.mjs
// Then the same command with --apply at the end to make the changes.
//
// Run it only after the sync fix (keep KAP Connect batches) is live, or the
// next sync would move the students again.

import { PrismaClient } from "@prisma/client";

const apply = process.argv.includes("--apply");
const backupUrl = process.env.BACKUP_DATABASE_URL;
const liveUrl = process.env.DATABASE_URL;
if (!backupUrl || !liveUrl) {
  console.error("Set both BACKUP_DATABASE_URL (backup-7dec) and DATABASE_URL (production).");
  process.exit(1);
}
const host = u => new URL(u).hostname.split(".")[0];
if (host(backupUrl) === host(liveUrl)) {
  console.error("BACKUP_DATABASE_URL and DATABASE_URL point at the same database. Use the backup-7dec link for the backup.");
  process.exit(1);
}
console.log(`Backup:     ${host(backupUrl)}`);
console.log(`Production: ${host(liveUrl)}`);
console.log(apply ? "Mode: APPLY (writing changes)\n" : "Mode: dry run (nothing is changed)\n");

const backup = new PrismaClient({ datasourceUrl: backupUrl });
const live = new PrismaClient({ datasourceUrl: liveUrl });

try {
  const before = new Map(
    (await backup.student.findMany({ select: { id: true, batch: true } })).map(s => [s.id, s.batch])
  );
  const students = await live.student.findMany({
    select: { id: true, name: true, enrollmentNo: true, batch: true, center: true, erpSyncedAt: true },
  });

  // Only students the ERP sync touched, whose batch differs from the backup.
  const moved = students.filter(
    s => s.erpSyncedAt && before.has(s.id) && before.get(s.id) !== s.batch
  );
  console.log(`Students in production: ${students.length}, in backup: ${before.size}`);
  console.log(`Students to put back in their KAP Connect batch: ${moved.length}`);
  for (const s of moved.slice(0, 15)) {
    console.log(`  ${s.enrollmentNo}  ${s.name}:  "${s.batch}"  ->  "${before.get(s.id)}"`);
  }
  if (moved.length > 15) console.log(`  … and ${moved.length - 15} more`);

  if (apply) {
    for (const s of moved) {
      await live.student.update({ where: { id: s.id }, data: { batch: before.get(s.id) } });
    }
    console.log(`Done: ${moved.length} students moved back.`);
  }

  // Batches that exist now but not in the backup, and have no students left.
  const oldBatches = new Set(
    (await backup.batch.findMany({ select: { name: true, center: true } })).map(b => `${b.center}|${b.name}`)
  );
  const nowStudents = apply
    ? await live.student.findMany({ select: { id: true, batch: true, center: true } })
    : students.map(s => ({ ...s, batch: moved.some(m => m.id === s.id) ? before.get(s.id) : s.batch }));
  const used = new Set(nowStudents.map(s => `${s.center}|${s.batch}`));
  const empty = (await live.batch.findMany()).filter(
    b => !oldBatches.has(`${b.center}|${b.name}`) && !used.has(`${b.center}|${b.name}`)
  );
  console.log(`\nNew ERP batches left empty, to remove: ${empty.length}`);
  for (const b of empty) console.log(`  ${b.center}: ${b.name}`);
  if (apply && empty.length) {
    await live.batch.deleteMany({ where: { id: { in: empty.map(b => b.id) } } });
    console.log(`Done: ${empty.length} empty batches removed.`);
  }
  if (!apply) console.log("\nNothing was changed. Run again with --apply to make these changes.");
} finally {
  await backup.$disconnect();
  await live.$disconnect();
}
