import { NextRequest, NextResponse } from 'next/server';
import { query, update } from '@/lib/db';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, direction } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: '缺少ID' }, { status: 400 });
    }

    const banners = await query(
      'SELECT id, sort_order FROM banners ORDER BY sort_order ASC, id DESC'
    ) as { id: number; sort_order: number }[];

    const currentIndex = banners.findIndex((b) => b.id === Number(id));

    if (currentIndex === -1) {
      return NextResponse.json({ success: false, error: '未找到' }, { status: 404 });
    }

    const swap = async (a: { id: number; sort_order: number }, b: { id: number; sort_order: number }) => {
      await update('banners', { sort_order: b.sort_order || 0 }, { id: a.id });
      await update('banners', { sort_order: a.sort_order || 0 }, { id: b.id });
    };

    if (direction === 'up' && currentIndex > 0) {
      await swap(banners[currentIndex], banners[currentIndex - 1]);
    } else if (direction === 'down' && currentIndex < banners.length - 1) {
      await swap(banners[currentIndex], banners[currentIndex + 1]);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[banners/sort] 失败:', error);
    return NextResponse.json({ success: false, error: '排序失败' }, { status: 500 });
  }
}
