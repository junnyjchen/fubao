/**
 * @fileoverview 管理後臺售後管理 API（列表 / 處理）
 * @module app/api/admin/refunds
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, update as dbUpdate } from '@/lib/db';
import { ensureRefundRequestsTable } from '@/lib/order-fulfillment';

const VALID_STATUS = ['pending', 'processing', 'approved', 'rejected', 'completed', 'cancelled'];

/**
 * GET - 售後申請列表（含統計）
 */
export async function GET(request: NextRequest) {
  try {
    await ensureRefundRequestsTable();

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (status && status !== 'all' && VALID_STATUS.includes(status)) {
      conditions.push('r.status = ?');
      params.push(status);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const refunds = await query(
      `SELECT r.*, o.order_no, o.total_amount as order_total, o.pay_amount as order_pay,
              u.name as user_name, u.email as user_email
       FROM refund_requests r
       LEFT JOIN orders o ON o.id = r.order_id
       LEFT JOIN users u ON u.id = r.user_id
       ${whereClause}
       ORDER BY FIELD(r.status, 'pending', 'processing', 'approved', 'completed', 'rejected', 'cancelled'), r.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const countRow = await queryOne(
      `SELECT COUNT(*) as cnt FROM refund_requests r ${whereClause}`,
      params
    );
    const total = Number(countRow?.cnt || 0);

    // 統計
    const statsRows = await query('SELECT status, COUNT(*) as cnt FROM refund_requests GROUP BY status');
    const stats: Record<string, number> = { total: 0, pending: 0, processing: 0, approved: 0, rejected: 0, completed: 0, cancelled: 0 };
    for (const row of statsRows as Array<Record<string, unknown>>) {
      const s = String(row.status);
      if (stats[s] !== undefined) {
        stats[s] = Number(row.cnt);
      }
      stats.total += Number(row.cnt);
    }

    const data = (refunds as Array<Record<string, unknown>>).map((r) => ({
      ...r,
      images: r.images ? safeParseArray(String(r.images)) : null,
    }));

    return NextResponse.json({ success: true, data, total, page, limit, stats });
  } catch (error) {
    console.error('獲取售後列表失敗:', error);
    return NextResponse.json({ success: true, data: [], total: 0, stats: {} });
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
 * PUT - 處理售後申請
 * body: { id, status, admin_reply?, tracking_number?, tracking_company? }
 * status = completed 時同步將訂單標記為已退款
 */
export async function PUT(request: NextRequest) {
  try {
    await ensureRefundRequestsTable();

    const body = await request.json();
    const id = Number(body.id);
    const status = String(body.status || '');

    if (!id || !VALID_STATUS.includes(status)) {
      return NextResponse.json({ error: '參數錯誤' }, { status: 400 });
    }

    const refund = await queryOne('SELECT * FROM refund_requests WHERE id = ?', [id]);
    if (!refund) {
      return NextResponse.json({ error: '售後申請不存在' }, { status: 404 });
    }

    const updates: Record<string, unknown> = { status };
    if (body.admin_reply !== undefined && body.admin_reply !== null) {
      updates.admin_reply = String(body.admin_reply);
    }
    if (body.tracking_number !== undefined && body.tracking_number !== null) {
      updates.tracking_number = String(body.tracking_number);
    }
    if (body.tracking_company !== undefined && body.tracking_company !== null) {
      updates.tracking_company = String(body.tracking_company);
    }
    if (refund.status === 'pending' && status !== 'pending') {
      updates.processed_at = new Date().toISOString().replace('T', ' ').substring(0, 19);
    }
    await dbUpdate('refund_requests', updates, { id });

    // 退款完成：訂單標記為已退款
    if (status === 'completed') {
      await query(
        "UPDATE orders SET status = 'refunded', payment_status = 'refunded' WHERE id = ? AND status NOT IN ('refunded')",
        [refund.order_id]
      );
    }

    return NextResponse.json({ success: true, message: '處理成功' });
  } catch (error) {
    console.error('處理售後申請失敗:', error);
    return NextResponse.json({ error: '處理失敗' }, { status: 500 });
  }
}
