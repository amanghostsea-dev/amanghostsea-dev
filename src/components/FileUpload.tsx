'use client';

import React, { useState, useRef } from 'react';
import {
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Image as ImageIcon,
  Camera,
  X,
  Loader2,
  ExternalLink,
  Plus,
} from 'lucide-react';
import { compressImageToUploadFile } from '@/lib/client-image-compressor';

interface UploadErrorNotice {
  kind: 'pdf' | 'generic';
  fileName?: string;
  message: string;
}

interface UploadedFileItem {
  url: string;
  fileName: string;
  fileSize: string;
}

interface FileUploadProps {
  name: string;
  label: string;
  required?: boolean;
  accept?: string;
  value?: string;
  onChange?: (urlOrUrls: string) => void;
  colorTheme?: 'blue' | 'green' | 'purple';
  helperText?: string;
  multiple?: boolean;
  maxFiles?: number;
}

export default function FileUpload({
  name,
  label,
  required = false,
  accept = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
  value,
  onChange,
  colorTheme = 'blue',
  helperText = 'Khusus Foto/Gambar (JPG, PNG, WEBP) • Otomatis Terkompres',
  multiple = false,
  maxFiles = 10,
}: FileUploadProps) {
  // Single mode state
  const [fileUrl, setFileUrl] = useState<string>(!multiple ? (value || '') : '');
  const [fileName, setFileName] = useState<string>('');
  const [fileSize, setFileSize] = useState<string>('');

  // Multiple mode state
  const [fileList, setFileList] = useState<UploadedFileItem[]>(() => {
    if (multiple && value) {
      try {
        if (value.trim().startsWith('[') && value.trim().endsWith(']')) {
          const parsed = JSON.parse(value);
          if (Array.isArray(parsed)) {
            return parsed.map((u: string, idx: number) => ({
              url: u,
              fileName: `Berkas Prestasi ${idx + 1}`,
              fileSize: ''
            }));
          }
        }
      } catch {}
    }
    return [];
  });

  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadProgressText, setUploadProgressText] = useState<string>('');
  const [errorNotice, setErrorNotice] = useState<UploadErrorNotice | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const themeColors = {
    blue: {
      borderHover: 'hover:border-blue-500',
      borderActive: 'border-blue-500 bg-blue-50/50 dark:bg-blue-900/20',
      icon: 'text-blue-600 dark:text-blue-400',
      badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800',
      button: 'text-blue-600 hover:text-blue-700 dark:text-blue-400',
      addBtn: 'border-blue-300 text-blue-700 hover:bg-blue-50 hover:border-blue-400',
    },
    green: {
      borderHover: 'hover:border-green-500',
      borderActive: 'border-green-500 bg-green-50/50 dark:bg-green-900/20',
      icon: 'text-green-600 dark:text-green-400',
      badge: 'bg-green-50 text-green-700 border-green-200 dark:bg-green-900/30 dark:text-green-300 dark:border-green-800',
      button: 'text-green-600 hover:text-green-700 dark:text-green-400',
      addBtn: 'border-green-300 text-green-700 hover:bg-green-50 hover:border-green-400',
    },
    purple: {
      borderHover: 'hover:border-purple-500',
      borderActive: 'border-purple-500 bg-purple-50/50 dark:bg-purple-900/20',
      icon: 'text-purple-600 dark:text-purple-400',
      badge: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800',
      button: 'text-purple-600 hover:text-purple-700 dark:text-purple-400',
      addBtn: 'border-purple-300 text-purple-700 hover:bg-purple-50 hover:border-purple-400',
    },
  }[colorTheme];

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const MAX_FILE_SIZE = 4.5 * 1024 * 1024;
  const MAX_PRE_COMPRESS_IMAGE_SIZE = 20 * 1024 * 1024;
  const RASTER_MIME_RE = /^image\/(jpeg|jpg|png|webp)$/i;
  const RASTER_EXT_RE = /\.(jpe?g|png|webp)$/i;

  const isPdfFile = (file: File) =>
    file.type.toLowerCase() === 'application/pdf' || /\.pdf$/i.test(file.name);

  const isAllowedImageFile = (file: File) => {
    const mime = (file.type || '').toLowerCase();
    if (RASTER_MIME_RE.test(mime)) return true;
    return !mime && RASTER_EXT_RE.test(file.name);
  };

  const toUploadErrorNotice = (err: unknown, fallback: string): UploadErrorNotice => {
    const message = err instanceof Error ? err.message : fallback;
    if (message.startsWith('__PDF__:')) {
      return { kind: 'pdf', fileName: message.slice('__PDF__:'.length), message };
    }
    return { kind: 'generic', message };
  };

  const uploadProcessedFile = async (
    rawFile: File
  ): Promise<{ url: string; fileName: string; sizeLabel: string }> => {
    if (isPdfFile(rawFile)) {
      throw new Error(`__PDF__:${rawFile.name}`);
    }

    if (!isAllowedImageFile(rawFile)) {
      throw new Error(
        `Format berkas "${rawFile.name}" belum didukung. Harap unggah khusus Foto / Gambar berformat JPG, PNG, atau WEBP.`
      );
    }

    if (rawFile.size > MAX_PRE_COMPRESS_IMAGE_SIZE) {
      throw new Error(
        `Ukuran foto "${rawFile.name}" (${formatFileSize(rawFile.size)}) terlalu besar (maks 20MB).`
      );
    }

    const fileToSend = await compressImageToUploadFile(rawFile, {
      maxWidth: 1400,
      maxHeight: 1400,
      quality: 0.78,
    });

    if (fileToSend.size > MAX_FILE_SIZE) {
      throw new Error(
        `Ukuran foto "${rawFile.name}" (${formatFileSize(fileToSend.size)}) masih melebihi batas 4.5MB setelah kompresi.`
      );
    }

    const formData = new FormData();
    formData.append('file', fileToSend);
    formData.append('imageOnly', '1');

    const res = await fetch('/api/upload', {
      method: 'POST',
      body: formData,
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || `Gagal mengunggah ${rawFile.name}.`);
    }

    const finalSize = data.size || fileToSend.size;
    const sizeLabel =
      rawFile.size > finalSize + 1024
        ? `${formatFileSize(rawFile.size)} → ${formatFileSize(finalSize)} (Terkompres)`
        : formatFileSize(finalSize);

    return {
      url: data.url,
      fileName: data.fileName || fileToSend.name,
      sizeLabel,
    };
  };

  const handleUploadSingle = async (file: File) => {
    setErrorNotice(null);
    setIsUploading(true);

    try {
      const uploaded = await uploadProcessedFile(file);
      setFileUrl(uploaded.url);
      setFileName(uploaded.fileName);
      setFileSize(uploaded.sizeLabel);
      if (onChange) onChange(uploaded.url);
    } catch (err: unknown) {
      setErrorNotice(toUploadErrorNotice(err, 'Terjadi kesalahan saat mengunggah.'));
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUploadMultiple = async (files: File[]) => {
    if (fileList.length + files.length > maxFiles) {
      setErrorNotice({
        kind: 'generic',
        message: `Maksimal hanya dapat mengunggah ${maxFiles} berkas foto.`,
      });
      return;
    }

    setErrorNotice(null);
    setIsUploading(true);
    const newItems: UploadedFileItem[] = [];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadProgressText(`Mengompres & mengunggah foto ${i + 1} dari ${files.length}...`);
        const uploaded = await uploadProcessedFile(file);
        newItems.push({
          url: uploaded.url,
          fileName: uploaded.fileName,
          fileSize: uploaded.sizeLabel,
        });
      }

      const updatedList = [...fileList, ...newItems];
      setFileList(updatedList);
      if (onChange) onChange(JSON.stringify(updatedList.map(f => f.url)));
    } catch (err: unknown) {
      setErrorNotice(toUploadErrorNotice(err, 'Terjadi kesalahan saat mengunggah sebagian foto.'));
    } finally {
      setIsUploading(false);
      setUploadProgressText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length === 0) return;
    if (multiple) {
      handleUploadMultiple(files);
    } else {
      handleUploadSingle(files[0]);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
    if (files.length === 0) return;
    if (multiple) {
      handleUploadMultiple(files);
    } else {
      handleUploadSingle(files[0]);
    }
  };

  const handleRemoveSingle = (e: React.MouseEvent) => {
    e.stopPropagation();
    setFileUrl('');
    setFileName('');
    setFileSize('');
    setErrorNotice(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (onChange) onChange('');
  };

  const handleRemoveItem = (index: number) => {
    const updated = fileList.filter((_, idx) => idx !== index);
    setFileList(updated);
    if (onChange) onChange(updated.length > 0 ? JSON.stringify(updated.map(f => f.url)) : '');
  };

  const hiddenInputValue = multiple
    ? (fileList.length > 0 ? JSON.stringify(fileList.map(f => f.url)) : '')
    : fileUrl;

  return (
    <div className="w-full">
      <div className="flex flex-col gap-0.5 mb-2">
        <label className="block text-sm font-semibold text-slate-700 leading-snug">
          {label} {required && <span className="text-red-500">*</span>}
        </label>
        <span className="text-[11px] text-slate-500 font-medium leading-snug">{helperText}</span>
      </div>

      {/* Hidden inputs */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        accept={accept}
        multiple={multiple}
        className="hidden"
      />
      <input type="hidden" name={name} value={hiddenInputValue} />

      {/* MULTIPLE FILES MODE */}
      {multiple ? (
        <div className="space-y-3">
          {/* Uploaded File List */}
          {fileList.length > 0 && (
            <div className="space-y-2">
              {fileList.map((file, idx) => (
                <div
                  key={file.url + idx}
                  className="w-full p-3 border border-purple-200/90 rounded-2xl bg-gradient-to-r from-purple-50/70 via-white to-purple-50/30 shadow-sm flex items-center justify-between gap-3 transition-all hover:border-purple-300"
                >
                  <div className="flex items-center gap-3 overflow-hidden">
                    <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0 font-bold text-xs shadow-sm">
                      {idx + 1}
                    </div>
                    <div className="overflow-hidden text-left">
                      <p className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                        {file.fileName || `Berkas Prestasi ${idx + 1}`}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-slate-500">
                        {file.fileSize && <span>{file.fileSize}</span>}
                        <span className="text-emerald-600 font-semibold flex items-center gap-1">
                          <CheckCircle2 size={12} /> Terunggah
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={file.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-lg text-slate-500 hover:text-purple-600 hover:bg-white shadow-sm transition-all"
                      title="Lihat Berkas"
                    >
                      <ExternalLink size={16} />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleRemoveItem(idx)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-white shadow-sm transition-all cursor-pointer"
                      title="Hapus Berkas Ini"
                    >
                      <X size={16} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Uploading State for Multiple */}
          {isUploading && (
            <div className="w-full p-4 border-2 border-dashed border-purple-300 rounded-2xl bg-purple-50/60 flex items-center justify-center gap-3 shadow-inner my-2">
              <Loader2 className="animate-spin text-purple-600" size={22} />
              <div className="text-left">
                <p className="text-sm font-bold text-purple-800">
                  {uploadProgressText || 'Sedang mengunggah berkas...'}
                </p>
                <p className="text-xs text-purple-600">Mohon tunggu sebentar sampai selesai</p>
              </div>
            </div>
          )}

          {/* Add more button or initial Dropzone */}
          {fileList.length === 0 && !isUploading ? (
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click(); }}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`w-full p-4 sm:p-5 border-2 border-dashed rounded-2xl cursor-pointer transition-all duration-150 active:scale-[0.98] select-none flex flex-col items-center justify-center text-center group shadow-[inset_0_2px_4px_rgba(0,0,0,0.02)] hover:shadow-md hover:-translate-y-0.5 ${
                isDragging
                  ? themeColors.borderActive
                  : `border-slate-300/80 bg-slate-50/60 hover:bg-white ${themeColors.borderHover}`
              }`}
            >
              <div className="w-11 h-11 rounded-2xl bg-white shadow-sm border border-slate-200/70 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                <UploadCloud className={`text-slate-400 group-hover:${themeColors.icon}`} size={22} />
              </div>
              <p className="text-sm font-semibold text-slate-700 group-hover:text-purple-600 transition-colors">
                Klik untuk pilih foto / gambar prestasi (bisa pilih beberapa foto)
              </p>
              <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200/80 text-[11px] font-bold text-blue-700">
                <ImageIcon size={12} />
                <span>Khusus Gambar: JPG, PNG, WEBP (Maks {maxFiles} foto • Otomatis Terkompres)</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5 leading-snug">
                Berkas masih PDF? Buka file PDF-nya lalu <strong>Screenshot / Foto</strong> dengan HP sebelum diunggah.
              </p>
            </div>
          ) : fileList.length > 0 && fileList.length < maxFiles && !isUploading ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`w-full py-2.5 px-4 rounded-xl border border-dashed ${themeColors.addBtn} text-xs sm:text-sm font-bold transition-all duration-150 active:scale-[0.98] select-none flex items-center justify-center gap-2 cursor-pointer shadow-sm`}
            >
              <Plus size={16} />
              <span>+ Tambah Berkas / Sertifikat Prestasi Lainnya ({fileList.length}/{maxFiles})</span>
            </button>
          ) : null}
        </div>
      ) : (
        /* SINGLE FILE MODE */
        <>
          {/* File Upload Box */}
          {!fileUrl && !isUploading && (
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click(); }}
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`w-full p-4 sm:p-5 border-2 border-dashed rounded-2xl cursor-pointer transition-all duration-150 active:scale-[0.98] select-none flex flex-col items-center justify-center text-center group shadow-[inset_0_2px_4px_rgba(0,0,0,0.02)] hover:shadow-md hover:-translate-y-0.5 ${
                isDragging
                  ? themeColors.borderActive
                  : `border-slate-300/80 bg-slate-50/60 hover:bg-white ${themeColors.borderHover}`
              }`}
            >
              <div className="w-11 h-11 rounded-2xl bg-white shadow-sm border border-slate-200/70 flex items-center justify-center mb-2 group-hover:scale-110 transition-transform">
                <UploadCloud className={`text-slate-400 group-hover:${themeColors.icon}`} size={22} />
              </div>
              <p className="text-sm font-semibold text-slate-700 group-hover:text-blue-600 transition-colors">
                Klik untuk pilih foto / gambar atau seret ke sini
              </p>
              <div className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200/80 text-[11px] font-bold text-blue-700">
                <ImageIcon size={12} />
                <span>Khusus Foto / Gambar (JPG, PNG, WEBP) • Otomatis Terkompres</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5 leading-snug">
                Berkas masih berupa PDF? Cukup buka lalu <strong>Screenshot / Foto</strong> dengan kamera HP.
              </p>
            </div>
          )}

          {/* Uploading State */}
          {isUploading && (
            <div className="w-full p-5 border-2 border-dashed border-blue-300 rounded-2xl bg-blue-50/50 flex items-center justify-center gap-3 shadow-inner">
              <Loader2 className="animate-spin text-blue-600" size={24} />
              <div className="text-left">
                <p className="text-sm font-bold text-blue-700">Sedang mengunggah berkas...</p>
                <p className="text-xs text-blue-500">Mohon tunggu sebentar</p>
              </div>
            </div>
          )}

          {/* Uploaded Success State */}
          {fileUrl && !isUploading && (
            <div className="w-full p-3.5 border border-emerald-200 rounded-2xl bg-gradient-to-r from-emerald-50/80 to-white shadow-sm flex items-center justify-between gap-3 transition-all">
              <div className="flex items-center gap-3 overflow-hidden">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0 shadow-sm">
                  <CheckCircle2 size={22} />
                </div>
                <div className="overflow-hidden text-left">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {fileName || 'Berkas Terlampir'}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    {fileSize && <span>{fileSize}</span>}
                    <span className="text-emerald-600 font-semibold">• Siap dikirim</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-2 rounded-xl text-slate-500 hover:text-blue-600 hover:bg-white shadow-sm transition-all"
                  title="Lihat Berkas"
                >
                  <ExternalLink size={18} />
                </a>
                <button
                  type="button"
                  onClick={handleRemoveSingle}
                  className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-white shadow-sm transition-all"
                  title="Hapus / Ganti Berkas"
                >
                  <X size={18} />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Smart Error & Guided Notice */}
      {errorNotice && errorNotice.kind === 'pdf' && (
        <div className="mt-2.5 p-3.5 rounded-2xl border border-amber-300 bg-amber-50 text-amber-950 shadow-sm space-y-2">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-200/80 text-amber-800 flex items-center justify-center shrink-0">
              <AlertTriangle size={17} />
            </div>
            <div className="flex-1 min-w-0 text-left">
              <p className="text-xs sm:text-sm font-extrabold text-amber-950">
                File PDF tidak didukung — Gunakan Foto / Gambar (JPG atau PNG)
              </p>
              <p className="text-[11px] text-amber-900 mt-0.5 leading-relaxed">
                File{' '}
                {errorNotice.fileName ? (
                  <strong className="font-mono">{errorNotice.fileName}</strong>
                ) : (
                  'yang dipilih'
                )}{' '}
                berformat <strong>PDF</strong>. Agar pendaftaran cepat diproses, sistem PPDB hanya menerima{' '}
                <strong>Foto / Gambar</strong>:
              </p>
              <ol className="mt-1.5 list-decimal pl-4 text-[11px] text-amber-900 space-y-0.5 leading-snug">
                <li>Buka file PDF tersebut di HP/laptop Anda.</li>
                <li>Ambil <strong>Screenshot</strong> layar atau <strong>foto langsung berkas aslinya</strong> dengan kamera yang jelas terbaca.</li>
                <li>Klik tombol di bawah untuk mengunggah gambar hasil screenshot/foto tersebut.</li>
              </ol>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setErrorNotice(null)}
              className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition cursor-pointer"
            >
              <Camera size={13} />
              <span>Pilih Foto / Gambar</span>
            </button>
          </div>
        </div>
      )}

      {errorNotice && errorNotice.kind === 'generic' && (
        <div className="mt-2 p-2.5 rounded-xl border border-red-200 bg-red-50 flex items-center gap-2 text-xs text-red-700">
          <AlertCircle size={15} className="shrink-0" />
          <span>{errorNotice.message}</span>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="ml-auto shrink-0 underline font-bold hover:text-red-900 cursor-pointer"
          >
            Pilih Gambar
          </button>
        </div>
      )}
    </div>
  );
}
