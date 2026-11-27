const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const users = await prisma.user.findMany({
    where: { role: { in: ['Guru', 'Admin Utama', 'Super Admin'] } },
    select: { id: true, name: true, username: true, role: true }
  });

  const exams = await prisma.exam.findMany({
    select: {
      id: true,
      title: true,
      roomName: true,
      proctorId: true,
      proctorName: true,
      proctor2Id: true,
      proctor2Name: true,
      authorName: true,
      startTime: true,
      endTime: true,
      status: true
    }
  });

  console.log(`Analyzing ${users.length} teachers across ${exams.length} exams:\n`);

  for (const u of users) {
    const asP1 = exams.filter(e => e.proctorId === u.id || (e.proctorName && e.proctorName.toLowerCase().includes(u.name.toLowerCase())));
    const asP2 = exams.filter(e => e.proctor2Id === u.id || (e.proctor2Name && e.proctor2Name.toLowerCase().includes(u.name.toLowerCase())));
    const asAuthor = exams.filter(e => e.authorName && e.authorName.toLowerCase().includes(u.name.toLowerCase()));

    console.log(`Teacher: [${u.role}] "${u.name}" (username: "${u.username}", ID: ${u.id})`);
    console.log(`  - As Proctor 1: ${asP1.length} exams`);
    if (asP1.length > 0) {
      asP1.forEach(e => console.log(`      * ${e.title} [${e.roomName}] (p1Name: "${e.proctorName}", p1Id: ${e.proctorId})`));
    }
    console.log(`  - As Proctor 2: ${asP2.length} exams`);
    console.log(`  - As Author: ${asAuthor.length} exams`);
    console.log('--------------------------------------------------');
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
