/**
 * 🖼️ CLIENT-SIDE IMAGE COMPRESSOR & OPTIMIZER
 * Mencegah error Next.js Server Action 413 (Payload Too Large) & 
 * "An unexpected response was received from the server" saat upload foto/scan besar.
 *
 * Mengoptimalkan foto resolusi tinggi kamera HP / scanner (1MB - 20MB)
 * menjadi gambar tajam berukuran hemat (~40KB - 150KB) dengan tetap mempertahankan
 * transparansi (PNG) untuk stempel dan tanda tangan resmi.
 */

export interface CompressImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  outputFormat?: 'image/png' | 'image/jpeg' | 'image/webp';
  autoTrimAndCleanBackground?: boolean;
}

export interface CompressedImageResult {
  dataUrl: string;
  originalSize: number;
  compressedSize: number;
  width: number;
  height: number;
  formattedOriginalSize: string;
  formattedCompressedSize: string;
}

export function formatBytes(bytes: number, decimals = 1): string {
  if (bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
}

export async function compressImageFile(
  file: File,
  options: CompressImageOptions = {}
): Promise<CompressedImageResult> {
  const {
    maxWidth = 800,
    maxHeight = 800,
    quality = 0.9,
    outputFormat = 'image/png',
    autoTrimAndCleanBackground = false,
  } = options;

  // Jika SVG, tidak perlu di-resize lewat canvas karena sudah vektor
  if (file.type === 'image/svg+xml') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        resolve({
          dataUrl,
          originalSize: file.size,
          compressedSize: file.size,
          width: maxWidth,
          height: maxHeight,
          formattedOriginalSize: formatBytes(file.size),
          formattedCompressedSize: formatBytes(file.size),
        });
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  return new Promise((resolve, reject) => {
    // Validasi tipe file
    if (!file.type.startsWith('image/')) {
      reject(new Error('File yang dipilih bukan gambar yang valid.'));
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      let targetWidth = img.naturalWidth || img.width;
      let targetHeight = img.naturalHeight || img.height;

      // Hitung skala jika gambar melebihi dimensi maksimum
      if (targetWidth > maxWidth || targetHeight > maxHeight) {
        const widthRatio = maxWidth / targetWidth;
        const heightRatio = maxHeight / targetHeight;
        const ratio = Math.min(widthRatio, heightRatio);

        targetWidth = Math.round(targetWidth * ratio);
        targetHeight = Math.round(targetHeight * ratio);
      }

      // Render ke canvas
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;

      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Gagal menginisialisasi canvas grafis peramban.'));
        return;
      }

      // Bersihkan canvas agar transparan
      ctx.clearRect(0, 0, targetWidth, targetHeight);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';

      // Gambar gambar asli yang sudah di-rescale
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      let outputCanvas = canvas;
      if (autoTrimAndCleanBackground) {
        const trimmed = applyScanCleanupToCanvas(canvas);
        outputCanvas = trimmed.canvas;
        targetWidth = outputCanvas.width;
        targetHeight = outputCanvas.height;
      }

      // Tentukan format output: pertahankan transparansi
      const isJpeg = file.type === 'image/jpeg' || file.type === 'image/jpg';
      const finalFormat =
        autoTrimAndCleanBackground || !(isJpeg && outputFormat === 'image/jpeg')
          ? 'image/png'
          : 'image/jpeg';

      const dataUrl = outputCanvas.toDataURL(finalFormat, quality);

      // Hitung estimasi ukuran dari base64
      const base64Length = dataUrl.length - (dataUrl.indexOf(',') + 1);
      const compressedSize = Math.round((base64Length * 3) / 4);

      resolve({
        dataUrl,
        originalSize: file.size,
        compressedSize,
        width: targetWidth,
        height: targetHeight,
        formattedOriginalSize: formatBytes(file.size),
        formattedCompressedSize: formatBytes(compressedSize),
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gagal membaca data gambar. Pastikan file tidak rusak.'));
    };

    img.src = objectUrl;
  });
}

export interface ScanTrimBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  hasContent: boolean;
}

/**
 * Pure pixel buffer helper: turns neutral white/gray scanned paper background transparent
 * while preserving colored stamps (even faint purple/blue) and dark ink strokes, then computes
 * the tight non-empty bounding box so whitespace margins are cropped out.
 */
export function cleanAndFindTrimBounds(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  padding = 2
): ScanTrimBounds {
  let transparentCount = 0;
  const totalPixels = width * height;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 245) transparentCount++;
  }
  const alreadyHasAlpha = totalPixels > 0 && transparentCount / totalPixels > 0.03;

  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      let a = data[idx + 3];

      if (a > 0) {
        const maxCh = Math.max(r, g, b);
        const minCh = Math.min(r, g, b);
        const chroma = maxCh - minCh;

        if (!alreadyHasAlpha) {
          if ((chroma <= 14 && minCh >= 224) || (chroma <= 18 && minCh >= 245)) {
            a = 0;
            data[idx + 3] = 0;
          } else if (chroma <= 14 && minCh >= 190) {
            const ratio = (224 - minCh) / (224 - 190);
            a = Math.max(0, Math.min(255, Math.round(a * ratio)));
            data[idx + 3] = a;
          }
        } else if (chroma <= 12 && minCh >= 246 && a > 220) {
          // Strip stray pure-white matte border pixels if any
          a = 0;
          data[idx + 3] = 0;
        }
      }

      if (a >= 16) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { x: 0, y: 0, width, height, hasContent: false };
  }

  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropMaxX = Math.min(width - 1, maxX + padding);
  const cropMaxY = Math.min(height - 1, maxY + padding);
  const cropW = cropMaxX - cropX + 1;
  const cropH = cropMaxY - cropY + 1;

  if (cropW < 8 || cropH < 8) {
    return { x: 0, y: 0, width, height, hasContent: false };
  }

  return { x: cropX, y: cropY, width: cropW, height: cropH, hasContent: true };
}

function applyScanCleanupToCanvas(sourceCanvas: HTMLCanvasElement): {
  canvas: HTMLCanvasElement;
  changed: boolean;
} {
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { canvas: sourceCanvas, changed: false };

  const { width, height } = sourceCanvas;
  if (width === 0 || height === 0) return { canvas: sourceCanvas, changed: false };

  const imgData = ctx.getImageData(0, 0, width, height);
  const bounds = cleanAndFindTrimBounds(imgData.data, width, height, 2);
  ctx.putImageData(imgData, 0, 0);

  if (!bounds.hasContent) {
    return { canvas: sourceCanvas, changed: false };
  }

  const needsCrop =
    bounds.x > 0 ||
    bounds.y > 0 ||
    bounds.width < width ||
    bounds.height < height;

  if (!needsCrop) {
    return { canvas: sourceCanvas, changed: true };
  }

  const cropped = document.createElement('canvas');
  cropped.width = bounds.width;
  cropped.height = bounds.height;
  const cCtx = cropped.getContext('2d');
  if (!cCtx) return { canvas: sourceCanvas, changed: true };

  cCtx.clearRect(0, 0, bounds.width, bounds.height);
  cCtx.drawImage(
    sourceCanvas,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
    0,
    0,
    bounds.width,
    bounds.height
  );

  return { canvas: cropped, changed: true };
}

const processedScanCache = new Map<string, string>();
const inFlightScanCache = new Map<string, Promise<string>>();

export function getCachedCleanedScanUrl(srcUrl?: string | null): string | null {
  if (!srcUrl) return null;
  return processedScanCache.get(srcUrl) || null;
}

/**
 * Runtime cleaner & auto-trimmer for already-uploaded signature/stamp images:
 * removes white paper rectangle and tightly crops whitespace borders so scans
 * render large and crisp without manual re-editing.
 */
export async function processScanImageDataUrl(srcUrl: string): Promise<string> {
  if (!srcUrl || typeof window === 'undefined') return srcUrl;
  const trimmedUrl = srcUrl.trim();
  if (!trimmedUrl) return srcUrl;
  if (trimmedUrl.startsWith('data:image/svg+xml') || trimmedUrl.toLowerCase().endsWith('.svg')) {
    return trimmedUrl;
  }

  const cached = processedScanCache.get(trimmedUrl);
  if (cached) return cached;

  const existingPromise = inFlightScanCache.get(trimmedUrl);
  if (existingPromise) return existingPromise;

  const task = new Promise<string>((resolve) => {
    const img = new Image();
    if (!trimmedUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(trimmedUrl);
          return;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(trimmedUrl);
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const result = applyScanCleanupToCanvas(canvas);
        const outUrl = result.canvas.toDataURL('image/png');
        processedScanCache.set(trimmedUrl, outUrl);
        resolve(outUrl);
      } catch {
        resolve(trimmedUrl);
      } finally {
        inFlightScanCache.delete(trimmedUrl);
      }
    };
    img.onerror = () => {
      inFlightScanCache.delete(trimmedUrl);
      resolve(trimmedUrl);
    };
    img.src = trimmedUrl;
  });

  inFlightScanCache.set(trimmedUrl, task);
  return task;
}

const RASTER_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

/**
 * Mengompresi foto dokumen (KK, KIP, Ijazah, Bukti Bayar, Sertifikat) di browser menjadi
 * JPEG yang tajam namun hemat (~100-250 KB) sebelum dikirim ke /api/upload.
 * File non-gambar (PDF) atau gambar kecil <= 150 KB dibiarkan apa adanya.
 */
export async function compressImageToUploadFile(
  file: File,
  options: { maxWidth?: number; maxHeight?: number; quality?: number } = {}
): Promise<File> {
  if (typeof window === 'undefined') return file;
  const mime = (file.type || '').toLowerCase();
  if (!RASTER_IMAGE_TYPES.has(mime)) return file;
  if (file.size <= 150 * 1024) return file;

  const { maxWidth = 1400, maxHeight = 1400, quality = 0.78 } = options;

  try {
    const objectUrl = URL.createObjectURL(file);
    const compressedBlob = await new Promise<Blob | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        if (w > maxWidth || h > maxHeight) {
          const ratio = Math.min(maxWidth / w, maxHeight / h);
          w = Math.round(w * ratio);
          h = Math.round(h * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(null);
      };
      img.src = objectUrl;
    });

    if (!compressedBlob || compressedBlob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'dokumen';
    return new File([compressedBlob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
  } catch {
    return file;
  }
}
