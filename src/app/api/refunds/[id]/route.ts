/**
 * @fileoverview 用戶售後申請詳情 / 取消 API
 * @module app/api/refunds/[id]
 */

import { NextRequest, NextResponse } from 'next/server';
import { queryOne, update as dbUpdate } from '@/lib/db';
import { getAuthUser } from '@/lib/auth/apiAuth';
import { ensureRefundRequestsTable } from '@/lib/order-fulfillment';

/**
 * GET - 售後申請詳情（僅限本人）
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return NextResponse.json({ error: '請先登錄' }, { status: 401 });
    }

    await ensureRefundRequestsTable();
    const { id } = await params;

    const refund = await queryOne(
      `SELECT r.*, o.order_no, o.pay_amount, o.total_amount
       FROM refund_requests r
       LEFT JOIN orders o ON o.id = r.order_id
       WHERE r.id = ? AND r.user_id = ?`,
      [Number(id), authUser.userId]
    );

    if (!refund) {
      return NextResponse.json({ error: '申請不存在' }, { status: 404 });
    }

    let images: string[] | null = null;
    if (refund.images) {
      try {
        const arr = JSON.parse(String(refund.images));
        images = Array.isArray(arr) ? arr : null;
      } catch {
        images = null;
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        ...refund,
        images,
        order: refund.order_no ? { order_no: refund.order_no } : undefined,
      },
    });
  } catch (error) {
    console.error('獲取售後詳情失敗:', error);
    return NextResponse.json({ error: '獲取失敗' }, { status: 500 });
  }
}

/**
 * PUT - 取消售後申請（僅限本人且狀態為待處理）
 */
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authUser = await getAuthUser(request);
    if (!authUser?.userId) {
      return NextResponse.json({ error: '請先登錄' }, { status: 401 });
    }

    await ensureRefundRequestsTable();
    const { id } = await params;
    const body = await request.json().catch(() => ({}));

    const refund = await queryOne(
      'SELECT * FROM refund_requests WHERE id = ? AND user_id = ?',
      [Number(id), authUser.userId]
    );
    if (!refund) {
      return NextResponse.json({ error: '申請不存在' }, { status: 404 });
    }

    if (body.status === 'cancelled') {
      if (refund.status !== 'pending') {
        return NextResponse.json({ error: '當前狀態無法取消' }, { status: 400 });
      }
      await dbUpdate('refund_requests', { status: 'cancelled' }, { id: Number(id) });
      return NextResponse.json({ success: true, message: '已取消' });
    }

    return NextResponse.json({ error: '不支持的操作' }, { status: 400 });
  } catch (error) {
    console.error('更新售後申請失敗:', error);
    return NextResponse.json({ error: '操作失敗' }, { status: 500 });
  }
}
