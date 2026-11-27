const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function testAdminCbtQuery(user) {
  const isSuperAdmin = ['Super Admin', 'Admin Utama', 'ADMIN', 'Admin'].includes(user.role);
  const cleanUserName = user.name.trim();

  const examWhereClause = isSuperAdmin
    ? undefined
    : {
        OR: [
          { authorName: { equals: cleanUserName, mode: 'insensitive' } },
          { authorName: { contains: cleanUserName, mode: 'insensitive' } },
          { proctorName: { equals: cleanUserName, mode: 'insensitive' } },
          { proctorName: { contains: cleanUserName, mode: 'insensitive' } },
          { proctor2Name: { equals: cleanUserName, mode: 'insensitive' } },
          { proctor2Name: { contains: cleanUserName, mode: 'insensitive' } },
        ],
      };

  const exams = await prisma.exam.findMany({
    where: examWhereClause,
    select: { id: true, title: true, proctorName: true, authorName: true }
  });

  console.log(`[AdminCbtPage] User "${user.name}" (${user.role}) -> ${exams.length} exams.`);

  // Now test what happens in CbtProctorPlottingView:
  const u = user.name.toLowerCase().trim();
  const visibleProctorExams = isSuperAdmin
    ? exams
    : exams.filter(e => {
        const a = e.authorName?.toLowerCase().trim() || '';
        const p1 = e.proctorName?.toLowerCase().trim() || '';
        const p2 = e.proctor2Name?.toLowerCase().trim() || '';
        return (p1 && (p1 === u || p1.includes(u) || u.includes(p1))) ||
               (p2 && (p2 === u || p2.includes(u) || u.includes(p2))) ||
               (a && (a === u || a.includes(u) || u.includes(a)));
      });

  console.log(`  -> visibleProctorExams in CbtProctorPlottingView: ${visibleProctorExams.length}`);
}

async function main() {
  const users = await prisma.user.findMany({
    where: { role: { in: ['Guru', 'Admin Utama', 'Super Admin'] } }
  });

  for (const u of users) {
    await testAdminCbtQuery(u);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
