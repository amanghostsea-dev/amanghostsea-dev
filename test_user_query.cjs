const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function testUser(user) {
  const isSuperAdmin = user.role === 'Super Admin' || user.role === 'Admin Utama';
  let whereCondition;
  if (isSuperAdmin) {
    whereCondition = {};
  } else {
    const proctorConditions = [];
    if (user.id) {
      proctorConditions.push({ proctorId: user.id });
      proctorConditions.push({ proctor2Id: user.id });
    }
    if (user.name && user.name !== 'Guru Pengawas') {
      proctorConditions.push({ proctorName: { equals: user.name, mode: 'insensitive' } });
      proctorConditions.push({ proctorName: { contains: user.name, mode: 'insensitive' } });
      proctorConditions.push({ proctor2Name: { equals: user.name, mode: 'insensitive' } });
      proctorConditions.push({ proctor2Name: { contains: user.name, mode: 'insensitive' } });
      proctorConditions.push({ authorName: { equals: user.name, mode: 'insensitive' } });
      proctorConditions.push({ authorName: { contains: user.name, mode: 'insensitive' } });
    }
    if (user.username && user.username !== 'pengawas') {
      proctorConditions.push({ proctorName: { contains: user.username, mode: 'insensitive' } });
      proctorConditions.push({ authorName: { contains: user.username, mode: 'insensitive' } });
    }

    if (proctorConditions.length > 0) {
      whereCondition = { OR: proctorConditions };
    } else {
      whereCondition = { id: '__UNASSIGNED_NO_EXAMS__' };
    }
  }

  const exams = await prisma.exam.findMany({
    where: whereCondition,
    select: { id: true, title: true, proctorName: true, proctorId: true }
  });

  console.log(`User [${user.role}] "${user.name}" (${user.username}) -> Found ${exams.length} exams.`);
}

async function main() {
  const users = await prisma.user.findMany({
    where: { role: { in: ['Guru', 'Admin Utama', 'Super Admin'] } }
  });

  for (const u of users) {
    await testUser(u);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
