/**
 * @fileoverview 管理後臺 - 提現管理 API（統一 withdrawal_records 表）
 * @description 與用戶端 /api/distribution withdraw 邏輯對齊：
 *  - 用戶申請提現：available 減少、frozen 增加
 *  - 審核打款（status=1）：frozen 減少、withdrawn 增加
 *  - 拒絕退回（status=2）：frozen 減少、available 退回
 */
import { NextResponse } from 'next/server';
import { query, queryOne, update } from '@/lib/db';
import { ensureDistributionTables } from '@/lib/distribution';

/** 獲取提現列表 */
export async function GET(request: Request) {
  try {
    await ensureDistributionTables();
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const pageSize = parseInt(searchParams.get('pageSize') || '20');
    const status = searchParams.get('status');

    let sql = `SELECT w.*, d.user_id, d.real_name, d.phone, u.email, u.nickname
               FROM withdrawal_records w
               LEFT JOIN user_distribution d ON d.id = w.distributor_id
               LEFT JOIN users u ON u.id = d.user_id`;
    const params: unknown[] = [];
    if (status !== null && status !== '') {
      sql += ' WHERE w.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY w.created_at DESC LIMIT ? OFFSET ?';
    params.push(pageSize, (page - 1) * pageSize);

    const withdrawals = await query(sql, params);

    // 總數
    let countSql = 'SELECT COUNT(*) AS cnt FROM withdrawal_records';
    const countParams: unknown[] = [];
    if (status !== null && status !== '') {
      countSql += ' WHERE status = ?';
      countParams.push(status);
    }
    const totalRow = await queryOne(countSql, countParams);

    return NextResponse.json({
      success: true,
      data: Array.isArray(withdrawals) ? withdrawals : [],
      total: Number((totalRow as Record<string, unknown> | null)?.cnt || 0),
      page,
      pageSize,
    });
  } catch (error) {
    console.error('[Admin Withdrawals] 獲取列表失敗:', error);
    return NextResponse.json({ success: true, data: [], total: 0, page: 1, pageSize: 20 });
  }
}

/** 審核提現（status: 1 已打款 / 2 已拒絕） */
export async function PUT(request: Request) {
  try {
    await ensureDistributionTables();
    const body = await request.json();
    const { id, status, remark } = body;
    if (!id || (status !== 1 && status !== 2)) {
      return NextResponse.json({ success: false, error: '缺少必要欄位' }, { status: 400 });
    }

    const record = await queryOne('SELECT * FROM withdrawal_records WHERE id = ?', [Number(id)]) as Record<string, unknown> | null;
    if (!record) {
      return NextResponse.json({ success: false, error: '提現記錄不存在' }, { status: 404 });
    }
    if (Number(record.status) !== 0) {
      return NextResponse.json({ success: false, error: '該提現已處理' }, { status: 400 });
    }

    const amount = Number(record.amount || 0);
    const distId = Number(record.distributor_id);
    const dist = await queryOne(
      'SELECT * FROM user_distribution WHERE id = ?',
      [distId]
    ) as Record<string, unknown> | null;

    await update('withdrawal_records', {
      status: Number(status),
      remark: remark || '',
      processed_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
    }, { id: Number(id) });

    if (dist) {
      if (Number(status) === 1) {
        // 已打款：凍結轉為已提取
        await update('user_distribution', Number(dist.id), {
          frozen_commission: Math.max(0, Number(dist.frozen_commission || 0) - amount),
          withdrawn_commission: Number(dist.withdrawn_commission || 0) + amount,
        });
      } else {
        // 拒絕：退回可用餘額
        await update('user_distribution', Number(dist.id), {
          frozen_commission: Math.max(0, Number(dist.frozen_commission || 0) - amount),
          available_commission: Number(dist.available_commission || 0) + amount,
        });
      }
    }

    return NextResponse.json({ success: true, message: Number(status) === 1 ? '已確認打款' : '已拒絕並退回餘額' });
  } catch (error) {
    console.error('[Admin Withdrawals] 審核失敗:', error);
    return NextResponse.json({ success: false, error: '審核失敗' }, { status: 500 });
  }
}
