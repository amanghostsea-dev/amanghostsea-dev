import AdminSidebar from './AdminSidebar';
import { getWebSettings } from '@/app/admin/settings/actions';
import { cookies } from 'next/headers';
import prisma from '@/lib/prisma';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const settings = await getWebSettings();
  const cookieStore = await cookies();
  const userRole = cookieStore.get('auth_token')?.value || '';
  const userName = cookieStore.get('auth_name')?.value || 'User';
  const authUser = cookieStore.get('auth_user')?.value || '';

  let resolvedName = userName;
  let userJabatan: string | null = null;
  let userWaliKelas: string | null = null;

  if (authUser || userName) {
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
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row font-sans text-slate-900 w-full">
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
