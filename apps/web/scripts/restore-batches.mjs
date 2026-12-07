// Put existing students back in the batch they had before the first ERP sync
// (7 Dec 2026), reading it from the Neon backup branch "backup-7dec".
// Students that are new from the ERP keep their ERP batch.
//
//   BACKUP_DATABASE_URL='<backup-7dec link>' DATABASE_URL='<production link>' \
//     node scripts/restore-batches.mjs            # shows what would change
//   ... node scripts/restore-batches.mjs --apply  # changes it
//
// Only Student.batch is written. Nothing is deleted.
import { PrismaClient } from "@prisma/client";

const apply = process.argv.includes("--apply");
const { BACKUP_DATABASE_URL, DATABASE_URL } = process.env;
if (!BACKUP_DATABASE_URL || !DATABASE_URL) throw new Error("Set BACKUP_DATABASE_URL and DATABASE_URL");
if (BACKUP_DATABASE_URL === DATABASE_URL) throw new Error("The two links are the same");

const backup = new PrismaClient({ datasourceUrl: BACKUP_DATABASE_URL });
const live = new PrismaClient({ datasourceUrl: DATABASE_URL });

const before = new Map((await backup.$queryRaw`SELECT id, batch FROM "Student"`).map(r => [r.id, r.batch]));
const oldBatches = new Set((await backup.$queryRaw`SELECT name, center FROM "Batch"`).map(b => `${b.center}|${b.name}`));
const now = await live.student.findMany({ select: { id: true, name: true, enrollmentNo: true, batch: true } });

const changes = now.filter(s => before.has(s.id) && before.get(s.id) !== s.batch);
console.log(`Students before the sync: ${before.size}. Now: ${now.length} (${now.length - [...now].filter(s => before.has(s.id)).length} new from the ERP, they keep their ERP batch).`);
console.log(`Existing students whose batch changed: ${changes.length}`);
for (const c of changes.slice(0, 15)) console.log(`  ${c.enrollmentNo}  ${c.name}: "${c.batch}" -> "${before.get(c.id)}"`);
if (changes.length > 15) console.log(`  ... and ${changes.length - 15} more`);

if (apply) {
  let n = 0;
  for (const c of changes) {
    await live.student.update({ where: { id: c.id }, data: { batch: before.get(c.id) } });
    n++;
  }
  console.log(`Restored ${n} students.`);
  const batches = await live.batch.findMany({ select: { name: true, center: true } });
  const counts = await live.student.groupBy({ by: ["batch", "center"], _count: true });
  const has = new Set(counts.map(c => `${c.center}|${c.batch}`));
  const emptyNew = batches.filter(b => !oldBatches.has(`${b.center}|${b.name}`) && !has.has(`${b.center}|${b.name}`));
  console.log(`New ERP batches that are now empty (you can delete them on the Batches page): ${emptyNew.length}`);
  for (const b of emptyNew) console.log(`  ${b.center}: ${b.name}`);
} else {
  console.log("Nothing changed. Run again with --apply to restore.");
}
await backup.$disconnect();
await live.$disconnect();
