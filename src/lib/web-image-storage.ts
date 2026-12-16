import prisma from '@/lib/prisma';

const BASE64_IMAGE_DATA_URL_RE =
  /^data:(image\/(?:png|jpe?g|webp|gif|svg\+xml));base64,([\s\S]+)$/i;

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

/**
 * Memindahkan gambar data-URI base64 berukuran besar ke tabel UploadedFile agar
 * disajikan lewat /api/files/[id] yang ter-cache Vercel CDN (menghemat Fast Origin Transfer).
 */
export async function offloadBase64ImageToFile(
  rawVal: unknown,
  filePrefix: string
): Promise<string | null | undefined> {
  if (rawVal === null || rawVal === undefined) return rawVal as null | undefined;
  if (typeof rawVal !== 'string') return undefined;

  const trimmed = rawVal.trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith('data:') || trimmed.length <= 1024) {
    return trimmed;
  }

  const match = trimmed.match(BASE64_IMAGE_DATA_URL_RE);
  if (!match) return trimmed;

  const mimeType = match[1].toLowerCase();
  const base64Body = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Body, 'base64');
  if (buffer.length === 0) return trimmed;

  const ext = MIME_TO_EXT[mimeType] || 'png';
  const uploaded = await prisma.uploadedFile.create({
    data: {
      fileName: `${filePrefix}-${Date.now()}.${ext}`,
      fileType: mimeType,
      fileSize: buffer.length,
      fileData: base64Body,
    },
    select: { id: true },
  });

  return `/api/files/${uploaded.id}`;
}

/**
 * Mengonversi seluruh field gambar base64 besar di objek webSettings (logo sekolah,
 * kop surat, stempel, tanda tangan, QRIS) ke URL /api/files/[id] yang ringan dan ter-cache.
 */
export async function offloadWebSettingsImages<T extends Record<string, unknown>>(
  settings: T
): Promise<T> {
  if (!settings || typeof settings !== 'object') return settings;

  const next: Record<string, unknown> = { ...settings };

  if (typeof next.logoUrl === 'string') {
    next.logoUrl = await offloadBase64ImageToFile(next.logoUrl, 'school-logo');
  }

  if (next.kopSurat && typeof next.kopSurat === 'object') {
    const kop = { ...(next.kopSurat as Record<string, unknown>) };
    const kopFields = [
      ['logoLeftUrl', 'kop-logo-left'],
      ['logoRightUrl', 'kop-logo-right'],
      ['stampUrl', 'kop-stamp'],
      ['signatureUrl', 'kop-signature'],
    ] as const;
    for (const [field, prefix] of kopFields) {
      if (typeof kop[field] === 'string') {
        kop[field] = await offloadBase64ImageToFile(kop[field], prefix);
      }
    }
    next.kopSurat = kop;
  }

  if (next.ppdbPaymentConfig && typeof next.ppdbPaymentConfig === 'object') {
    const ppdb = { ...(next.ppdbPaymentConfig as Record<string, unknown>) };
    if (typeof ppdb.qrisImageUrl === 'string') {
      ppdb.qrisImageUrl = await offloadBase64ImageToFile(ppdb.qrisImageUrl, 'ppdb-qris');
    }
    next.ppdbPaymentConfig = ppdb;
  }

  return next as T;
}
