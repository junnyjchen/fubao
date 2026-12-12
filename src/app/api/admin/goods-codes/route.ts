/**
 * @fileoverview 管理後臺一物一碼 API（生成 / 列表 / 綁定 / 作廢）
 * @module app/api/admin/goods-codes
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, update as dbUpdate } from '@/lib/db';
import { ensureGoodsCodesTable, generateGoodsCodes } from '@/lib/order-fulfillment';

/**
 * GET - 一物一碼列表
 * ?goods_id= &status= &code= &page= &limit=
 */
export async function GET(request: NextRequest) {
  try {
    await ensureGoodsCodesTable();

    const { searchParams } = new URL(request.url);
    const goodsId = searchParams.get('goods_id');
    const status = searchParams.get('status');
    const code = searchParams.get('code');
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (goodsId && goodsId !== 'all') {
      conditions.push('gc.goods_id = ?');
      params.push(goodsId);
    }
    if (status && status !== 'all') {
      conditions.push('gc.status = ?');
      params.push(status);
    }
    if (code) {
      conditions.push('gc.code LIKE ?');
      params.push(`%${code}%`);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const codes = await query(
      `SELECT gc.*, g.name as goods_name, o.order_no
       FROM goods_codes gc
       LEFT JOIN goods g ON g.id = gc.goods_id
       LEFT JOIN orders o ON o.id = gc.order_id
       ${whereClause}
       ORDER BY gc.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const countRow = await queryOne(
      `SELECT COUNT(*) as cnt FROM goods_codes gc ${whereClause}`,
      params
    );
    const total = Number(countRow?.cnt || 0);

    const statsRows = await query('SELECT status, COUNT(*) as cnt FROM goods_codes GROUP BY status');
    const stats: Record<string, number> = { total: 0, unused: 0, bound: 0, void: 0 };
    for (const row of statsRows as Array<Record<string, unknown>>) {
      const s = String(row.status);
      if (stats[s] !== undefined) {
        stats[s] = Number(row.cnt);
      }
      stats.total += Number(row.cnt);
    }

    return NextResponse.json({ success: true, data: codes, total, page, limit, stats });
  } catch (error) {
    console.error('獲取一物一碼列表失敗:', error);
    return NextResponse.json({ success: true, data: [], total: 0, stats: {} });
  }
}

/**
 * POST - 批量生成一物一碼
 * body: { goods_id, count }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const goodsId = Number(body.goods_id);
    const count = Number(body.count) || 10;

    if (!goodsId) {
      return NextResponse.json({ error: '請選擇商品' }, { status: 400 });
    }
    if (count < 1 || count > 1000) {
      return NextResponse.json({ error: '單次生成數量需在 1-1000 之間' }, { status: 400 });
    }

    const codes = await generateGoodsCodes(goodsId, count);
    return NextResponse.json({ success: true, message: `成功生成 ${codes.length} 個一物一碼`, data: codes });
  } catch (error) {
    console.error('生成一物一碼失敗:', error);
    const message = error instanceof Error ? error.message : '生成失敗';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/**
 * PUT - 手動綁定一物一碼到訂單
 * body: { codes: string[], order_id }
 */
export async function PUT(request: NextRequest) {
  try {
    await ensureGoodsCodesTable();

    const body = await request.json();
    const codes: string[] = Array.isArray(body.codes) ? body.codes.map((c: unknown) => String(c || '').trim()).filter(Boolean) : [];
    const orderId = Number(body.order_id);

    if (codes.length === 0 || !orderId) {
      return NextResponse.json({ error: '請提供碼與訂單號' }, { status: 400 });
    }

    const order = await queryOne('SELECT id FROM orders WHERE id = ?', [orderId]);
    if (!order) {
      return NextResponse.json({ error: '訂單不存在' }, { status: 404 });
    }

    let boundCount = 0;
    let skipped = 0;
    for (const code of codes) {
      const result = await query(
        'UPDATE goods_codes SET order_id = ?, status = ?, bound_at = NOW() WHERE code = ? AND status = ?',
        [orderId, 'bound', code, 'unused']
      );
      const affected = (result as unknown as { affectedRows?: number })?.affectedRows || 0;
      if (affected > 0) {
        boundCount++;
      } else {
        skipped++;
      }
    }

    let message = `成功綁定 ${boundCount} 個碼`;
    if (skipped > 0) {
      message += `，${skipped} 個碼無效或已被使用`;
    }
    return NextResponse.json({ success: true, message });
  } catch (error) {
    console.error('綁定一物一碼失敗:', error);
    return NextResponse.json({ error: '綁定失敗' }, { status: 500 });
  }
}

/**
 * PATCH - 編輯一物一碼媒體（開光圖片 / 視頻）
 * body: { id, images?: string[], video?: string }
 */
export async function PATCH(request: NextRequest) {
  try {
    await ensureGoodsCodesTable();

    const body = await request.json();
    const id = Number(body.id);
    if (!id) {
      return NextResponse.json({ error: '參數錯誤' }, { status: 400 });
    }

    const record = await queryOne('SELECT id FROM goods_codes WHERE id = ?', [id]);
    if (!record) {
      return NextResponse.json({ error: '一物一碼不存在' }, { status: 404 });
    }

    const updateData: Record<string, unknown> = {};
    if (Array.isArray(body.images)) {
      const images = (body.images as unknown[]).map((u) => String(u || '').trim()).filter(Boolean);
      updateData.images = JSON.stringify(images);
    }
    if (body.video !== undefined) {
      updateData.video = String(body.video || '').trim();
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: '沒有可更新的內容' }, { status: 400 });
    }

    await dbUpdate('goods_codes', updateData, { id });
    return NextResponse.json({ success: true, message: '媒體已更新' });
  } catch (error) {
    console.error('更新一物一碼媒體失敗:', error);
    return NextResponse.json({ error: '更新失敗' }, { status: 500 });
  }
}

/**
 * DELETE - 作廢一物一碼
 * ?id=
 */
export async function DELETE(request: NextRequest) {
  try {
    await ensureGoodsCodesTable();

    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get('id'));
    if (!id) {
      return NextResponse.json({ error: '參數錯誤' }, { status: 400 });
    }

    await dbUpdate('goods_codes', { status: 'void' }, { id });
    return NextResponse.json({ success: true, message: '已作廢' });
  } catch (error) {
    console.error('作廢一物一碼失敗:', error);
    return NextResponse.json({ error: '作廢失敗' }, { status: 500 });
  }
}
