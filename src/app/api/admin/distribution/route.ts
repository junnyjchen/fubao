/**
 * @fileoverview 後臺分銷管理API（標準二級分銷）
 * @description 分銷設置、分銷員審核、團隊長管理、統計
 * @module app/api/admin/distribution/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, insert, update } from '@/lib/db';
import {
  ensureDistributionTables,
  getDistributionSettings,
  saveDistributionSettings,
  generateInviteCode,
} from '@/lib/distribution';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'fubao-jwt-secret-key-2026';

async function verifyAdmin(request: NextRequest): Promise<{ userId: string; role: string } | null> {
  const token = request.cookies.get('auth_token')?.value;
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: string; role: string };
    if (decoded.role !== 'admin') return null;
    return decoded;
  } catch {
    return null;
  }
}

/**
 * GET /api/admin/distribution - 獲取分銷數據
 * ?action=config        - 獲取全局設置（標準二級：enabled/self_buy/level1_rate/level2_rate/withdraw_min/settle_days）
 * ?action=commissions   - 傭金記錄（分頁）
 * ?action=distributors  - 分銷員列表（分頁/篩選）
 * ?action=pending       - 待審核申請
 * ?action=stats         - 統計
 */
export async function GET(request: NextRequest) {
  const admin = await verifyAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: '無權限訪問' }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const action = searchParams.get('action');

  try {
    await ensureDistributionTables();

    if (action === 'config') {
      const settings = await getDistributionSettings();
      return NextResponse.json({ success: true, data: settings });
    }

    if (action === 'distributors') {
      const page = parseInt(searchParams.get('page') || '1');
      const limit = parseInt(searchParams.get('limit') || '20');
      const status = searchParams.get('status');
      const keyword = searchParams.get('keyword') || '';

      let where = '1=1';
      const params: Array<unknown> = [];

      if (status !== null && status !== '') {
        where += ' AND d.status = ?';
        params.push(parseInt(status));
      }
      if (keyword) {
        where += ' AND (d.real_name LIKE ? OR d.phone LIKE ? OR d.invite_code LIKE ? OR u.email LIKE ? OR u.nickname LIKE ?)';
        params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
      }

      const all = await query(
        `SELECT d.*, u.email, u.nickname, u.phone AS user_phone
         FROM user_distribution d
         LEFT JOIN users u ON u.id = d.user_id
         WHERE ${where}
         ORDER BY d.created_at DESC`,
        params
      );
      const total = all.length;
      const list = all.slice((page - 1) * limit, page * limit);

      return NextResponse.json({ success: true, data: { list, total, page, limit } });
    }

    if (action === 'commissions') {
      const page = parseInt(searchParams.get('page') || '1');
      const limit = parseInt(searchParams.get('limit') || '20');
      const records = await query(
        `SELECT c.*, u.email AS distributor_email, u.nickname AS distributor_name
         FROM commission_records c
         LEFT JOIN users u ON u.id = c.distributor_id
         ORDER BY c.created_at DESC`
      );
      const total = records.length;
      const list = records.slice((page - 1) * limit, page * limit);
      return NextResponse.json({ success: true, data: { list, total, page, limit } });
    }

    if (action === 'pending') {
      const pending = await query(
        `SELECT a.*, u.email, u.nickname
         FROM distribution_applications a
         LEFT JOIN users u ON u.id = a.user_id
         WHERE a.status = 0
         ORDER BY a.created_at DESC`
      );
      return NextResponse.json({ success: true, data: pending });
    }

    // 默認返回統計（真實聚合，無假數據）
    const allDist = await query('SELECT * FROM user_distribution');
    const totalDistributors = allDist.length;
    const totalCommission = allDist.reduce(
      (sum: number, d: Record<string, unknown>) => sum + Number(d.total_commission || 0),
      0
    );
    const availableCommission = allDist.reduce(
      (sum: number, d: Record<string, unknown>) => sum + Number(d.available_commission || 0),
      0
    );
    const pendingApps = await query("SELECT * FROM distribution_applications WHERE status = 0");
    const pendingCount = pendingApps.length;

    // 今日 / 本月傭金（真實聚合 commission_records）
    const todayStats = await queryOne(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM commission_records WHERE created_at >= CURDATE()"
    );
    const monthStats = await queryOne(
      "SELECT COALESCE(SUM(amount), 0) AS total FROM commission_records WHERE created_at >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)"
    );

    // 待處理提現
    const pendingWithdrawals = await queryOne(
      'SELECT COUNT(*) AS cnt FROM withdrawal_records WHERE status = 0'
    );

    return NextResponse.json({
      success: true,
      data: {
        total_distributors: totalDistributors,
        total_commission: Number(totalCommission || 0),
        available_commission: Number(availableCommission || 0),
        today_commission: Number((todayStats as Record<string, unknown>)?.total || 0),
        month_commission: Number((monthStats as Record<string, unknown>)?.total || 0),
        pending_applications: pendingCount,
        pending_withdrawals: Number((pendingWithdrawals as Record<string, unknown>)?.cnt || 0),
      },
    });
  } catch (error) {
    console.error('[Admin Distribution] 獲取數據失敗:', error);
    return NextResponse.json({
      success: true,
      data: {
        total_distributors: 0,
        total_commission: 0,
        available_commission: 0,
        today_commission: 0,
        month_commission: 0,
        pending_applications: 0,
        pending_withdrawals: 0,
      },
    });
  }
}

/**
 * POST /api/admin/distribution - 操作
 * action=update_config      - 保存全局設置（data: DistributionSettings）
 * action=approve_distributor- 審核分銷員 (data: {id, approve, reason?})
 * action=toggle_distributor - 啟用/停用分銷員 (data: {id, enabled})
 * action=approve_team_leader- 團隊長審批 (data: {user_id, approve})
 */
export async function POST(request: NextRequest) {
  const admin = await verifyAdmin(request);
  if (!admin) {
    return NextResponse.json({ error: '無權限訪問' }, { status: 403 });
  }

  try {
    await ensureDistributionTables();
    const body = await request.json();
    const { action, data } = body;

    if (action === 'update_config') {
      const numericKeys = ['enabled', 'self_buy', 'level1_rate', 'level2_rate', 'withdraw_min', 'settle_days'];
      const patch: Record<string, number> = {};
      for (const key of numericKeys) {
        if (data?.[key] !== undefined && data?.[key] !== null && data?.[key] !== '') {
          const num = Number(data[key]);
          if (Number.isFinite(num)) patch[key] = num;
        }
      }
      if (Object.keys(patch).length === 0) {
        return NextResponse.json({ error: '無有效配置項' }, { status: 400 });
      }
      // 佣金比例上限校驗（二級合計不超 50%）
      if (
        patch.level1_rate !== undefined && Number(patch.level1_rate) > 50 ||
        patch.level2_rate !== undefined && Number(patch.level2_rate) > 50
      ) {
        return NextResponse.json({ error: '單級佣金比例不能超過 50%' }, { status: 400 });
      }
      await saveDistributionSettings(patch);
      const settings = await getDistributionSettings();
      return NextResponse.json({ success: true, message: '配置已保存', data: settings });
    }

    if (action === 'approve_distributor') {
      const { id, approve, reason } = data || {};
      const app = await queryOne('SELECT * FROM distribution_applications WHERE id = ?', [id]);
      if (!app) {
        return NextResponse.json({ error: '申請不存在' }, { status: 404 });
      }

      await update('distribution_applications', Number(id), {
        status: approve ? 1 : 2,
        review_note: reason || (approve ? '審核通過' : '審核未通過'),
        reviewed_at: new Date().toISOString().replace('T', ' ').substring(0, 19),
      });

      if (approve) {
        const userId = Number(app.user_id);
        const existing = await queryOne('SELECT * FROM user_distribution WHERE user_id = ?', [userId]);
        const inviteCode =
          (app.invite_code && String(app.invite_code).trim()) || generateInviteCode();

        // 關聯上級：註冊時的邀請人若是分銷員，則 parent_id 指向其分銷記錄
        let parentId: number | null = null;
        const user = await queryOne('SELECT invited_by FROM users WHERE id = ?', [userId]);
        const inviterId = Number((user as Record<string, unknown> | null)?.invited_by || 0);
        if (inviterId) {
          const inviterDist = await queryOne(
            'SELECT id FROM user_distribution WHERE user_id = ? AND status = 1',
            [inviterId]
          );
          if (inviterDist) parentId = Number((inviterDist as Record<string, unknown>).id);
        }

        if (existing) {
          await update('user_distribution', Number((existing as Record<string, unknown>).id), {
            status: 1,
            invite_code: (existing as Record<string, unknown>).invite_code || inviteCode,
            parent_id: (existing as Record<string, unknown>).parent_id || parentId,
          });
        } else {
          await insert('user_distribution', {
            user_id: userId,
            parent_id: parentId,
            invite_code: inviteCode,
            real_name: app.real_name || '',
            phone: app.phone || '',
            status: 1,
            is_team_leader: 0,
            total_commission: 0,
            available_commission: 0,
            frozen_commission: 0,
            withdrawn_commission: 0,
            total_team_sales: 0,
            created_at: new Date().toISOString().replace('T', ' ').substring(0, 19),
          });
        }
      }

      return NextResponse.json({
        success: true,
        message: approve ? '已通過分銷員申請' : '已拒絕分銷員申請',
      });
    }

    if (action === 'toggle_distributor') {
      const { id, enabled } = data || {};
      await update('user_distribution', Number(id), { status: enabled ? 1 : 0 });
      return NextResponse.json({
        success: true,
        message: enabled ? '已啟用分銷員' : '已停用分銷員',
      });
    }

    if (action === 'approve_team_leader') {
      const { user_id, approve } = data || {};
      const dist = await queryOne('SELECT * FROM user_distribution WHERE user_id = ?', [user_id]);
      if (dist) {
        await update('user_distribution', Number((dist as Record<string, unknown>).id), {
          is_team_leader: approve ? 1 : 0,
        });
      }
      return NextResponse.json({
        success: true,
        message: approve ? '已批准團隊長資格' : '已撤銷團隊長資格',
      });
    }

    return NextResponse.json({ error: '未知操作' }, { status: 400 });
  } catch (error) {
    console.error('[Admin Distribution] 操作失敗:', error);
    return NextResponse.json({ error: '操作失敗' }, { status: 500 });
  }
}
