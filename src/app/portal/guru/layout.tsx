import AdminSidebar from '@/app/admin/AdminSidebar';
import { getWebSettings } from '@/app/admin/settings/actions';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import prisma from '@/lib/prisma';

export default async function GuruPortalLayout({ children }: { children: React.ReactNode }) {
  const cookieStore = await cookies();
  const userRole = cookieStore.get('auth_token')?.value;
  const userName = cookieStore.get('auth_name')?.value || 'Guru';
  const authUser = cookieStore.get('auth_user')?.value || '';

  const allowedRoles = new Set(['Guru', 'Super Admin', 'Admin Utama', 'ADMIN', 'Admin']);
  if (!userRole || !allowedRoles.has(userRole)) {
    redirect('/login');
  }

  let resolvedName = userName;
  let userJabatan: string | null = null;
  let userWaliKelas: string | null = null;

  try {
    const dbUser = await prisma.user.findFirst({
      where: {
        OR: [
          ...(authUser ? [{ username: authUser }] : []),
          ...(userName ? [{ name: userName }] : []),
        ],
      },
      select: { name: true, jabatan: true, waliKelasTarget: true },
    });
    if (dbUser) {
      resolvedName = dbUser.name || resolvedName;
      userJabatan = dbUser.jabatan;
      userWaliKelas = dbUser.waliKelasTarget;
    }
  } catch {}

  const settings = await getWebSettings();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row font-sans text-slate-900">
      <AdminSidebar
        logoUrl={settings?.logoUrl}
        userRole={userRole}
        userName={resolvedName}
        userJabatan={userJabatan}
        userWaliKelas={userWaliKelas}
      />

      {/* Main Content Area */}
      <div className="flex-1 w-full min-w-0">
        {children}
      </div>
    </div>
  );
}

