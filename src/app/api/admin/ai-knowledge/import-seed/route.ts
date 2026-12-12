/**
 * @fileoverview 符寶網官方知識庫一鍵導入 API
 * POST /api/admin/ai-knowledge/import-seed
 * 將平臺官方知識種子（平臺介紹/購物指南/售後服務/玄門文化/分銷合作）
 * 批量導入 ai_knowledge，按標題去重，重複導入冪等安全。
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, insert } from '@/lib/db';
import { FUBAO_KNOWLEDGE_SEED } from '@/lib/knowledge-seed-data';

export async function POST(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const force = searchParams.get('force') === '1'; // force=1 時重複導入

    // 已導入過的標題集合（去重）
    const existingRows = await query('SELECT title FROM ai_knowledge', []);
    const existingTitles = new Set(
      (existingRows as any[]).map((r) => String(r.title || '').trim())
    );

    let imported = 0;
    let skipped = 0;
    const failed: string[] = [];

    for (const item of FUBAO_KNOWLEDGE_SEED) {
      const title = item.title.trim();
      if (!force && existingTitles.has(title)) {
        skipped++;
        continue;
      }
      try {
        await insert('ai_knowledge', {
          title,
          content: item.content,
          category: item.category,
          tags: JSON.stringify(item.tags || []),
          source_type: 'official_seed',
          file_type: 'txt',
          file_size: item.content.length,
          chunk_count: Math.max(1, Math.ceil(item.content.length / 500)),
          status: 'active',
        });
        imported++;
        existingTitles.add(title);
      } catch (e: any) {
        failed.push(`${title}: ${e?.message || '未知錯誤'}`);
      }
    }

    return NextResponse.json({
      success: true,
      total: FUBAO_KNOWLEDGE_SEED.length,
      imported,
      skipped,
      failed,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  // 預覽種子規模（不寫庫）
  const stats = FUBAO_KNOWLEDGE_SEED.reduce(
    (acc: Record<string, number>, item) => {
      acc[item.category] = (acc[item.category] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );
  return NextResponse.json({
    success: true,
    total: FUBAO_KNOWLEDGE_SEED.length,
    categories: stats,
    titles: FUBAO_KNOWLEDGE_SEED.map((i) => ({ title: i.title, category: i.category })),
  });
}
