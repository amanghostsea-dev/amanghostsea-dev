const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const exams = await prisma.exam.findMany({
    select: {
      id: true,
      title: true,
      subject: true,
      classTarget: true,
      proctorId: true,
      proctorName: true,
      proctor2Id: true,
      proctor2Name: true,
      authorName: true,
      roomName: true,
      status: true,
      startTime: true,
      endTime: true
    }
  });

  console.log('Total exams:', exams.length);
  const plotted = exams.filter(e => e.proctorName || e.proctorId || e.proctor2Name || e.proctor2Id);
  console.log('Plotted exams count:', plotted.length);
  plotted.forEach(e => {
    console.log({
      id: e.id,
      title: e.title,
      room: e.roomName,
      p1: e.proctorName,
      p1Id: e.proctorId,
      p2: e.proctor2Name,
      author: e.authorName,
      status: e.status
    });
  });

  const users = await prisma.user.findMany({
    where: { role: { in: ['Guru', 'Admin Utama', 'Super Admin'] } },
    select: { id: true, name: true, username: true, role: true }
  });
  console.log('\nAll Guru/Admin users (' + users.length + '):');
  users.forEach(u => console.log(`- [${u.role}] ID: ${u.id} | Name: "${u.name}" | Username: "${u.username}"`));
}

main().catch(console.error).finally(() => prisma.$disconnect());
