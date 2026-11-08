'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { uploadImageFile } from './ImageUpload';

interface ImageItem {
  name: string;
  url: string;
  size: number;
  mtime: number;
}

interface ImagePickerDialogProps {
  open: boolean;
  onClose: () => void;
  /** 图片库目录（如 merchant/goods） */
  folder: string;
  /** 插入选中的图片 */
  onSelect: (urls: string[]) => void;
}

/**
 * 图片库选择弹窗：从已上传图片中多选插入，或直接上传新图片
 */
export function ImagePickerDialog({ open, onClose, folder, onSelect }: ImagePickerDialogProps) {
  const [images, setImages] = useState<ImageItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadImages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/upload/list?folder=${encodeURIComponent(folder)}`);
      const data = await res.json();
      if (data.success && Array.isArray(data.data)) {
        setImages(data.data);
      }
    } catch {
      // 网络异常时保留现有列表
    } finally {
      setLoading(false);
    }
  }, [folder]);

  useEffect(() => {
    if (open) {
      setSelected(new Set());
      loadImages();
    }
  }, [open, loadImages]);

  const toggle = (url: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(url)) {
        next.delete(url);
      } else {
        next.add(url);
      }
      return next;
    });
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploading(true);
    const uploadedUrls: string[] = [];
    try {
      for (const file of files) {
        const url = await uploadImageFile(file, folder);
        uploadedUrls.push(url);
      }
      await loadImages();
      // 上传完成后自动选中新图片，可直接插入
      setSelected((prev) => new Set([...prev, ...uploadedUrls]));
    } catch (error) {
      window.alert(error instanceof Error ? error.message : '上傳失敗，請重試');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleInsert = () => {
    if (selected.size === 0) return;
    onSelect([...selected]);
    setSelected(new Set());
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>選擇圖片</DialogTitle>
          <DialogDescription>從已上傳的圖片中選擇插入，或上傳新圖片（可多選）</DialogDescription>
        </DialogHeader>

        <div className="h-[50vh] overflow-y-auto rounded-md border bg-muted/30 p-3">
          {loading ? (
            <div className="flex h-full items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : images.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground">
              <ImagePlus className="h-8 w-8" />
              <p className="text-sm">還沒有上傳過圖片，點擊下方「上傳新圖片」開始</p>
            </div>
          ) : (
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {images.map((img) => {
                const isSelected = selected.has(img.url);
                return (
                  <button
                    key={img.url}
                    type="button"
                    onClick={() => toggle(img.url)}
                    title={img.name}
                    className={cn(
                      'relative aspect-square overflow-hidden rounded-md border-2 bg-background',
                      isSelected
                        ? 'border-primary'
                        : 'border-transparent hover:border-border'
                    )}
                  >
                    <img
                      src={img.url}
                      alt={img.name}
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                    {isSelected && (
                      <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? (
              <>
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                上傳中...
              </>
            ) : (
              <>
                <ImagePlus className="mr-1 h-4 w-4" />
                上傳新圖片
              </>
            )}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleInsert}
              disabled={selected.size === 0 || uploading}
            >
              插入{selected.size > 0 ? ` (${selected.size})` : ''}
            </Button>
          </div>
        </DialogFooter>

        <input
          type="file"
          ref={fileInputRef}
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleUpload}
        />
      </DialogContent>
    </Dialog>
  );
}
