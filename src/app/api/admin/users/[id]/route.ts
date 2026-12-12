/**
 * @fileoverview 管理端用戶詳情 API
 * GET    /api/admin/users/[id]  - 查看用戶資料 + 訂單/消費統計
 * PUT    /api/admin/users/[id]  - 編輯用編輯用戶資料（暱稱/姓名/手機/郵箱/積分/狀態）
 * DELETE /api/admin/users/[id] - 刪除用戶（僅無訂單時允許）
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, update, remove, count } from '@/lib/db';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = Number(id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return NextResponse.json({ error: '無效用戶 ID' }, { status: 400 });
    }

    const user = await queryOne(
      'SELECT id, name, nickname, email, phone, avatar, language, role, points, invite_code, status, created_at, updated_at FROM users WHERE id = ?',
      [userId]
    );
    if (!user) {
      return NextResponse.json({ error: '用戶不存在' }, { status: 404 });
    }

    // 訂單統計
    const [orderTotal, paidTotal, refundedTotal] = await Promise.all([
      count('orders', `user_id = ${userId}`),
      count('orders', `user_id = ${userId} AND status IN ('paid','shipped','completed')`),
      count('orders', `user_id = ${userId} AND status = 'refunded'`),
    ]);

    const spendRow = await queryOne(
      `SELECT COALESCE(SUM(pay_amount), 0) AS total_spend FROM orders WHERE user_id = ? AND status IN ('paid','shipped','completed')`,
      [userId]
    );

    // 最近 5 筆訂單
    const recentOrders = await query(
      `SELECT id, order_no, pay_amount, status, created_at FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 5`,
      [userId]
    );

    // 收貨地址數
    const addressCount = await count('addresses', `user_id = ${userId}`).catch(() => 0);

    return NextResponse.json({
      success: true,
      user: {
        ...user,
        stats: {
          orderTotal,
          paidTotal,
          refundedTotal,
          totalSpend: Number((spendRow as any)?.total_spend || 0),
          addressCount,
        },
        recentOrders: recentOrders as any[],
      },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = Number(id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return NextResponse.json({ error: '無效用戶 ID' }, { status: 400 });
    }

    const body = await request.json();
    const updates: Record<string, unknown> = {};

    if (body.nickname !== undefined) {
      if (typeof body.nickname !== 'string' || body.nickname.trim().length > 100) {
        return NextResponse.json({ error: '暱稱不合法（最長 100 字）' }, { status: 400 });
      }
      updates.nickname = body.nickname.trim();
    }
    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || body.name.trim().length > 100) {
        return NextResponse.json({ error: '姓名不合法（最長 100 字）' }, { status: 400 });
      }
      updates.name = body.name.trim();
    }
    if (body.phone !== undefined) {
      if (typeof body.phone !== 'string' || body.phone.length > 30) {
        return NextResponse.json({ error: '手機號不合法' }, { status: 400 });
      }
      updates.phone = body.phone.trim();
    }
    if (body.email !== undefined) {
      if (typeof body.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) {
        return NextResponse.json({ error: '郵箱格式不正確' }, { status: 400 });
      }
      // 郵箱唯一性
      const dup = await queryOne('SELECT id FROM users WHERE email = ? AND id != ?', [body.email.trim(), userId]);
      if (dup) {
        return NextResponse.json({ error: '該郵箱已被其他用戶使用' }, { status: 400 });
      }
      updates.email = body.email.trim();
    }
    if (body.points !== undefined) {
      const p = Number(body.points);
      if (!Number.isInteger(p) || p < 0) {
        return NextResponse.json({ error: '積分必須為非負整數' }, { status: 400 });
      }
      updates.points = p;
    }
    if (body.status !== undefined) {
      const s = Number(body.status);
      if (![0, 1].includes(s)) {
        return NextResponse.json({ error: '狀態值只能是 0（禁用）或 1（啟用）' }, { status: 400 });
      }
      updates.status = s;
    }
    if (body.role !== undefined) {
      if (typeof body.role !== 'string' || !['user', 'merchant', 'admin'].includes(body.role)) {
        return NextResponse.json({ error: '角色不合法' }, { status: 400 });
      }
      updates.role = body.role;
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ error: '沒有可更新的字段' }, { status: 400 });
    }

    await update('users', updates, { id: userId });

    return NextResponse.json({ success: true, message: '用戶資料已更新' });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = Number(id);
    if (!Number.isInteger(userId) || userId <= 0) {
      return NextResponse.json({ error: '無效用戶 ID' }, { status: 400 });
    }

    // 有訂單的用戶不允許物理刪除（保護交易記錄）
    const orderCount = await count('orders', `user_id = ${userId}`);
    if (orderCount > 0) {
      return NextResponse.json(
        { error: `該用戶有 ${orderCount} 筆訂單，不可刪除，請改用「禁用」` },
        { status: 400 }
      );
    }

    const user = await queryOne('SELECT id FROM users WHERE id = ?', [userId]);
    if (!user) {
      return NextResponse.json({ error: '用戶不存在' }, { status: 404 });
    }

    await remove('users', { id: userId });
    return NextResponse.json({ success: true, message: '用戶已刪除' });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
