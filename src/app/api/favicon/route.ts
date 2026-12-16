import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getWebSettings } from '@/lib/settings';
import { getCachedFile, setCachedFile } from '@/lib/file-cache';

export const dynamic = 'force-dynamic';

const FAVICON_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800',
  'CDN-Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
  'Vercel-CDN-Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
  'X-Content-Type-Options': 'nosniff',
};

const FALLBACK_SCHOOL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1e3a8a"/>
      <stop offset="100%" stop-color="#2563eb"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#g)"/>
  <path d="M32 10L52 18V34C52 46 32 54 32 54C32 54 12 46 12 34V18L32 10Z" fill="#ffffff" fill-opacity="0.14" stroke="#fbbf24" stroke-width="2.5"/>
  <text x="32" y="39" text-anchor="middle" fill="#ffffff" font-family="Arial, sans-serif" font-size="18" font-weight="800">GM</text>
</svg>`;

/**
 * Menyajikan favicon tab browser otomatis dari logo sekolah di Pengaturan Web
 * (dengan fallback SVG sekolah bila logo belum diunggah) dan cache CDN agar hemat kuota.
 */
export async function GET() {
  try {
    const settings = await getWebSettings();
    const rawLogo =
      (typeof settings?.logoUrl === 'string' && settings.logoUrl.trim()) ||
      (typeof settings?.kopSurat?.logoLeftUrl === 'string' && settings.kopSurat.logoLeftUrl.trim()) ||
      '';

    const fileMatch = rawLogo.match(/^\/api\/files\/([a-zA-Z0-9_-]+)/);
    if (fileMatch) {
      const fileId = fileMatch[1];
      const cached = getCachedFile(fileId);
      if (cached) {
        return new NextResponse(new Uint8Array(cached.buffer), {
          status: 200,
          headers: {
            'Content-Type': cached.contentType || 'image/png',
            'Content-Length': cached.buffer.length.toString(),
            ...FAVICON_CACHE_HEADERS,
          },
        });
      }

      const file = await prisma.uploadedFile.findUnique({ where: { id: fileId } });
      if (file) {
        const buffer = Buffer.from(file.fileData, 'base64');
        setCachedFile(fileId, buffer, file.fileType || 'image/png', file.fileName);
        return new NextResponse(new Uint8Array(buffer), {
          status: 200,
          headers: {
            'Content-Type': file.fileType || 'image/png',
            'Content-Length': buffer.length.toString(),
            ...FAVICON_CACHE_HEADERS,
          },
        });
      }
    }

    const dataUriMatch = rawLogo.match(/^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i);
    if (dataUriMatch) {
      const mimeType = dataUriMatch[1].toLowerCase();
      const buffer = Buffer.from(dataUriMatch[2].replace(/\s+/g, ''), 'base64');
      if (buffer.length > 0) {
        return new NextResponse(new Uint8Array(buffer), {
          status: 200,
          headers: {
            'Content-Type': mimeType,
            'Content-Length': buffer.length.toString(),
            ...FAVICON_CACHE_HEADERS,
          },
        });
      }
    }
  } catch (err) {
    console.warn('Error serving dynamic school favicon, using fallback:', err);
  }

  return new NextResponse(FALLBACK_SCHOOL_SVG, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      ...FAVICON_CACHE_HEADERS,
    },
  });
}
