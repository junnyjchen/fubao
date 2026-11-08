/**
 * @fileoverview 已上传图片列表 API
 * @description 列出指定目录下已上传的图片文件，供富文本编辑器图片库选择
 * @module app/api/upload/list/route
 */

import { NextResponse } from 'next/server';
import { readdir, stat } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';

/** 上传目录 — 与 upload/route.ts 保持一致（standalone 部署通过符号链接访问同一份文件） */
const UPLOAD_DIR = path.join(
  process.env.COZE_WORKSPACE_PATH || process.cwd(),
  'public',
  'uploads'
);

/** 允许列出的图片扩展名 */
const IMAGE_EXTS = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'];

/** 返回数量上限，避免目录过大拖慢响应 */
const MAX_ITEMS = 200;

/** 清洗目录参数：仅允许字母数字/下划线/连字符/斜杠，杜绝路径穿越 */
function sanitizeFolder(folder: string): string {
  return folder
    .replace(/\\/g, '/')
    .split('/')
    .filter((seg) => seg && seg !== '.' && seg !== '..')
    .join('/');
}

interface ImageItem {
  name: string;
  url: string;
  size: number;
  mtime: number;
}

/**
 * 获取目录下已上传的图片列表（按上传时间倒序）
 * @param request - 请求对象，query: folder=子目录（如 merchant/goods）
 * @returns 图片列表
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const folder = sanitizeFolder(searchParams.get('folder') || '');
    const dir = path.join(UPLOAD_DIR, folder);

    if (!existsSync(dir)) {
      return NextResponse.json({ success: true, data: [] });
    }

    const entries = await readdir(dir, { withFileTypes: true });
    const items: ImageItem[] = [];

    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase().slice(1);
      if (!IMAGE_EXTS.includes(ext)) continue;
      const info = await stat(path.join(dir, entry.name));
      items.push({
        name: entry.name,
        url: `/uploads/${folder ? `${folder}/` : ''}${entry.name}`,
        size: info.size,
        mtime: info.mtimeMs,
      });
    }

    // 最新上传的排前面
    items.sort((a, b) => b.mtime - a.mtime);

    return NextResponse.json({ success: true, data: items.slice(0, MAX_ITEMS) });
  } catch (error) {
    console.error('获取图片列表失败:', error);
    return NextResponse.json(
      { success: false, error: '獲取圖片列表失敗，請重試' },
      { status: 500 }
    );
  }
}
