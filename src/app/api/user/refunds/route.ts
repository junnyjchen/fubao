/**
 * @fileoverview 用戶售後申請 API（列表 / 提交申請）
 * @module app/api/user/refunds
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, insert as dbInsert } from '@/lib/db';
import { getAuthUser } from '@/lib/auth/apiAuth';
import { ensureRefundRequestsTable } from '@/lib/order-fulfillment';

/**
 * GET - 我的售後申請列表
 */
export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return NextResponse.json({ error: '請先登錄' }, { status: 401 });
    }

    await ensureRefundRequestsTable();

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const limit = Math.min(parseInt(searchParams.get('limit') || '50'), 100);

    let sql = `
      SELECT r.*, o.order_no
      FROM refund_requests r
      LEFT JOIN orders o ON o.id = r.order_id
      WHERE r.user_id = ?
    `;
    const params: unknown[] = [authUser.userId];
    if (status) {
      sql += ' AND r.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY r.created_at DESC LIMIT ?';
    params.push(limit);

    const refunds = await query(sql, params);
    // images 為 JSON 數組字符串，序列化為數組返回
    const data = (refunds as Array<Record<string, unknown>>).map((r) => ({
      ...r,
      order: r.order_no ? { order_no: r.order_no } : undefined,
      images: r.images ? safeParseArray(String(r.images)) : null,
    }));

    return NextResponse.json({ success: true, data });
  } catch (error) {
    console.error('獲取售後列表失敗:', error);
    return NextResponse.json({ success: true, data: [] });
  }
}

function safeParseArray(text: string): string[] {
  try {
    const arr = JSON.parse(text);
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

/**
 * POST - 提交售後申請
 * body: { order_id, type: refund_only|return_refund|exchange, reason, description? }
 */
export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return NextResponse.json({ error: '請先登錄' }, { status: 401 });
    }

    await ensureRefundRequestsTable();

    const body = await request.json();
    const orderId = Number(body.order_id);
    const type = ['refund_only', 'return_refund', 'exchange'].includes(body.type) ? body.type : 'refund_only';
    const reason = String(body.reason || '').trim();
    const description = String(body.description || '').trim() || null;

    if (!orderId || !reason) {
      return NextResponse.json({ error: '請填寫完整信息' }, { status: 400 });
    }

    const order = await queryOne(
      'SELECT * FROM orders WHERE id = ? AND user_id = ?',
      [orderId, authUser.userId]
    ) as Record<string, unknown> | null;
    if (!order) {
      return NextResponse.json({ error: '訂單不存在' }, { status: 404 });
    }
    if (!['paid', 'shipped', 'completed'].includes(String(order.status))) {
      return NextResponse.json({ error: '當前訂單狀態不支持售後申請' }, { status: 400 });
    }

    // 同一訂單不允許重複提交處理中的申請
    const existing = await queryOne(
      "SELECT id FROM refund_requests WHERE order_id = ? AND status IN ('pending', 'processing', 'approved') LIMIT 1",
      [orderId]
    );
    if (existing) {
      return NextResponse.json({ error: '該訂單已有處理中的售後申請' }, { status: 400 });
    }

    const id = await dbInsert('refund_requests', {
      order_id: orderId,
      user_id: authUser.userId,
      type,
      reason,
      description,
      amount: order.pay_amount || order.total_amount || 0,
      status: 'pending',
    });

    return NextResponse.json({ success: true, message: '申請成功', data: { id } });
  } catch (error) {
    console.error('提交售後申請失敗:', error);
    return NextResponse.json({ error: '申請失敗' }, { status: 500 });
  }
}
