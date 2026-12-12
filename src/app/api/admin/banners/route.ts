import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, insert, update, remove } from '@/lib/db';

// 懒建列：舊庫 banners 表可能缺少 start_date/end_date，首次訪問時補齊
async function ensureBannerDateColumns(): Promise<void> {
  try {
    const startCols = await query("SHOW COLUMNS FROM banners LIKE 'start_date'");
    if (!Array.isArray(startCols) || startCols.length === 0) {
      await query('ALTER TABLE banners ADD COLUMN start_date DATETIME DEFAULT NULL');
    }
    const endCols = await query("SHOW COLUMNS FROM banners LIKE 'end_date'");
    if (!Array.isArray(endCols) || endCols.length === 0) {
      await query('ALTER TABLE banners ADD COLUMN end_date DATETIME DEFAULT NULL');
    }
  } catch (error) {
    console.error('[banners] 懶建列失敗:', error);
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (id) {
      const banner = await queryOne('SELECT * FROM banners WHERE id = ?', [id]);
      return NextResponse.json({ success: true, banner });
    }

    const banners = await query(
      'SELECT * FROM banners ORDER BY sort_order ASC, id DESC'
    );
    return NextResponse.json({ success: true, banners: Array.isArray(banners) ? banners : [] });
  } catch (error) {
    console.error('[banners] GET 失敗:', error);
    return NextResponse.json({ success: true, banners: [] });
  }
}

export async function POST(request: NextRequest) {
  try {
    await ensureBannerDateColumns();

    const body = await request.json();
    const { title, image, link, position, sort_order, status, start_date, end_date } = body;

    if (!image) {
      return NextResponse.json({ success: false, error: '請上傳輪播圖片' }, { status: 400 });
    }

    const id = await insert('banners', {
      title: title || '',
      image,
      link: link || '',
      position: position || 'home',
      sort_order: sort_order || 0,
      status: status ? 1 : 0,
      start_date: start_date || null,
      end_date: end_date || null,
    });

    return NextResponse.json({ success: true, id });
  } catch (error) {
    console.error('[banners] POST 失敗:', error);
    return NextResponse.json({ success: false, error: '創建失敗' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, ...data } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: '缺少ID' }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (data.title !== undefined) updateData.title = data.title;
    if (data.image !== undefined) updateData.image = data.image;
    if (data.link !== undefined) updateData.link = data.link;
    if (data.position !== undefined) updateData.position = data.position;
    if (data.sort_order !== undefined) updateData.sort_order = data.sort_order;
    if (data.status !== undefined) updateData.status = data.status ? 1 : 0;
    if (data.start_date !== undefined || data.end_date !== undefined) {
      await ensureBannerDateColumns();
      if (data.start_date !== undefined) updateData.start_date = data.start_date || null;
      if (data.end_date !== undefined) updateData.end_date = data.end_date || null;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ success: false, error: '沒有可更新的字段' }, { status: 400 });
    }

    await update('banners', updateData, { id });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[banners] PUT 失敗:', error);
    return NextResponse.json({ success: false, error: '更新失敗' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ success: false, error: '缺少ID' }, { status: 400 });
    }

    await remove('banners', { id: Number(id) });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('[banners] DELETE 失敗:', error);
    return NextResponse.json({ success: false, error: '刪除失敗' }, { status: 500 });
  }
}
