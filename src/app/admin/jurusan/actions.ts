'use server';

import prisma from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { getManagedClasses, saveManagedClasses, SchoolClassItem } from '@/lib/kelas-service';
import { syncClassWaliToTeachers } from '@/lib/teacher-sync-service';

export async function createJurusan(data: any) {
  try {
    const code = (data.code || '').trim().toUpperCase();
    const newJurusan = await prisma.jurusan.create({
      data: {
        name: data.name.trim(),
        code,
        kuota: parseInt(data.kuota) || 0,
        description: data.description || '',
      },
    });

    let currentClasses = await getManagedClasses();
    // Otomatis buatkan rombel kelas sesuai konfigurasi admin untuk jurusan baru ini
    if (data.autoCreateClasses !== false) {
      try {
        const levels: ('X' | 'XI' | 'XII')[] = (Array.isArray(data.selectedLevels) && data.selectedLevels.length > 0)
          ? data.selectedLevels
          : ['X', 'XI', 'XII'];
        const rombelCount = Math.max(1, Math.min(5, Number(data.rombelCount) || 1));
        const capacity = Number(data.classCapacity) || 36;
        const room = (data.classRoom && data.classRoom.trim()) ? data.classRoom.trim() : `Ruang ${code}`;
        const updatedClasses = [...currentClasses];

        for (const lvl of levels) {
          for (let r = 1; r <= rombelCount; r++) {
            const classId = `cls-${lvl.toLowerCase()}-${code.toLowerCase()}-${r}`;
            const className = `${lvl} ${code} ${r}`;
            if (!updatedClasses.some(c => c.id === classId || c.name === className)) {
              updatedClasses.push({
                id: classId,
                name: className,
                level: lvl,
                jurusanCode: code,
                rombel: r,
                waliKelas: 'Guru Pengampu',
                room: `${room} ${lvl}-${r}`,
                capacity: capacity,
              });
            }
          }
        }
        await saveManagedClasses(updatedClasses);
        currentClasses = updatedClasses;
      } catch (e) {
        console.error('Error auto-creating classes for new jurusan:', e);
      }
    }

    revalidatePath('/admin/jurusan');
    revalidatePath('/admin/mapel');
    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');
    revalidatePath('/admin/tugas');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/ppdb');
    revalidatePath('/');
    return { success: true, data: newJurusan, classes: currentClasses };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function updateJurusan(id: string, data: any) {
  try {
    const updated = await prisma.jurusan.update({
      where: { id },
      data: {
        name: data.name,
        code: (data.code || '').trim().toUpperCase(),
        kuota: parseInt(data.kuota) || 0,
        description: data.description || '',
      },
    });
    revalidatePath('/admin/jurusan');
    revalidatePath('/admin/mapel');
    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');
    revalidatePath('/admin/tugas');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/ppdb');
    revalidatePath('/');
    return { success: true, data: updated };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function deleteJurusan(id: string) {
  try {
    const j = await prisma.jurusan.findUnique({ where: { id } });
    await prisma.jurusan.delete({
      where: { id },
    });

    // Bersihkan rombel kelas jurusan yang dihapus & sinkronkan ke profil Wali Kelas
    if (j?.code) {
      try {
        const currentClasses = await getManagedClasses();
        const removed = currentClasses.filter(c => c.jurusanCode.toUpperCase() === j.code.toUpperCase());
        const filtered = currentClasses.filter(c => c.jurusanCode.toUpperCase() !== j.code.toUpperCase());
        await saveManagedClasses(filtered);
        for (const rm of removed) {
          await syncClassWaliToTeachers({ className: rm.name, isDelete: true });
        }
      } catch (err) {
        console.error('Error cleaning up classes on jurusan delete:', err);
      }
    }

    revalidatePath('/admin/jurusan');
    revalidatePath('/admin/mapel');
    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');
    revalidatePath('/admin/tugas');
    revalidatePath('/portal/guru');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');
    revalidatePath('/ppdb');
    revalidatePath('/');
    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function saveClassAction(data: {
  id?: string;
  level: 'X' | 'XI' | 'XII';
  jurusanCode: string;
  rombel: number;
  waliKelas?: string | null;
  waliKelasId?: string | null;
  room?: string | null;
  capacity?: number;
}) {
  try {
    const currentClasses = await getManagedClasses();
    const prevClass = data.id ? currentClasses.find(c => c.id === data.id) : undefined;
    const jurusanCode = data.jurusanCode.trim().toUpperCase();
    const rombel = Number(data.rombel) || 1;
    const name = `${data.level} ${jurusanCode} ${rombel}`;
    const capacity = Number(data.capacity) || 36;
    const id = data.id || `cls-${data.level.toLowerCase()}-${jurusanCode.toLowerCase()}-${rombel}-${Date.now().toString().slice(-4)}`;

    const classItem: SchoolClassItem = {
      id,
      name,
      level: data.level,
      jurusanCode,
      rombel,
      waliKelas: data.waliKelas?.trim() || 'Belum Ditentukan',
      waliKelasId: data.waliKelasId || null,
      room: data.room?.trim() || `Ruang ${jurusanCode}`,
      capacity,
    };

    let updatedList: SchoolClassItem[] = [];
    if (data.id) {
      updatedList = currentClasses.map(c => c.id === data.id ? classItem : c);
    } else {
      // Periksa apakah nama kelas sudah ada
      if (currentClasses.some(c => c.name.toUpperCase() === name.toUpperCase())) {
        return { error: `Kelas "${name}" sudah terdaftar di sistem.` };
      }
      updatedList = [...currentClasses, classItem];
    }

    // Urutkan kelas berdasarkan Jenjang X -> XI -> XII dan Kode Jurusan
    const levelOrder: Record<string, number> = { 'X': 1, 'XI': 2, 'XII': 3 };
    updatedList.sort((a, b) => {
      const lA = levelOrder[a.level] || 9;
      const lB = levelOrder[b.level] || 9;
      if (lA !== lB) return lA - lB;
      if (a.jurusanCode !== b.jurusanCode) return a.jurusanCode.localeCompare(b.jurusanCode);
      return a.rombel - b.rombel;
    });

    await saveManagedClasses(updatedList);

    // Sinkronkan jabatan Wali Kelas pada tabel User agar sinkron 2 arah
    await syncClassWaliToTeachers({
      className: name,
      previousClassName: prevClass?.name || null,
      waliKelasId: classItem.waliKelasId,
      waliKelasName: classItem.waliKelas,
      isDelete: false,
    });

    revalidatePath('/admin/jurusan');
    revalidatePath('/admin/mapel');
    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');
    revalidatePath('/admin/tugas');
    revalidatePath('/portal/guru');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');

    return { success: true, data: classItem };
  } catch (error: any) {
    return { error: error.message };
  }
}

export async function deleteClassAction(classId: string) {
  try {
    const currentClasses = await getManagedClasses();
    const deletedClass = currentClasses.find(c => c.id === classId);
    const filtered = currentClasses.filter(c => c.id !== classId);
    await saveManagedClasses(filtered);

    if (deletedClass) {
      await syncClassWaliToTeachers({
        className: deletedClass.name,
        isDelete: true,
      });
    }

    revalidatePath('/admin/jurusan');
    revalidatePath('/admin/mapel');
    revalidatePath('/admin/users');
    revalidatePath('/admin/cbt');
    revalidatePath('/admin/tugas');
    revalidatePath('/portal/guru');
    revalidatePath('/portal/guru/kelas');
    revalidatePath('/portal/guru/eraport');
    revalidatePath('/portal/siswa');

    return { success: true };
  } catch (error: any) {
    return { error: error.message };
  }
}
