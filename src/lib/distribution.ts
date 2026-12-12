/**
 * @fileoverview 標準二級分銷共享庫
 * 懶建表 + 分銷配置 + 訂單佣金鉤子（生成 / 結算 / 作廢）
 * 供管理後臺、商家後臺、訂單 API 復用
 */

import { query, queryOne, insert as dbInsert, update as dbUpdate } from '@/lib/db';
import { hasColumn } from '@/lib/order-fulfillment';

/** 分銷全局設置鍵（存 distribution_settings KV 表） */
export const DIST_SETTINGS_KEYS = [
  { key: 'enabled', label: '分銷總開關', desc: '關閉後不再產生新佣金' },
  { key: 'self_buy', label: '自購返傭', desc: '分銷員自己下單是否計一級佣金' },
  { key: 'level1_rate', label: '一級佣金比例（%）', desc: '直接邀請人比例' },
  { key: 'level2_rate', label: '二級佣金比例（%）', desc: '間接邀請人比例' },
  { key: 'withdraw_min', label: '最低提現金額（元）', desc: '低於此金額不可提現' },
  { key: 'settle_days', label: '佣金凍結天數', desc: '確認收貨後凍結天數（0 為立即結算）' },
] as const;

export type DistributionSettings = {
  enabled: number;
  self_buy: number;
  level1_rate: number;
  level2_rate: number;
  withdraw_min: number;
  settle_days: number;
};

const DEFAULT_SETTINGS: DistributionSettings = {
  enabled: 1,
  self_buy: 0,
  level1_rate: 10,
  level2_rate: 5,
  withdraw_min: 100,
  settle_days: 7,
};

let distributionTablesReady = false;

/** 確保二級分銷所需表存在（首次調用自動建表/補列） */
export async function ensureDistributionTables(): Promise<void> {
  if (distributionTablesReady) return;

  // 用戶邀請關係列（註冊表本體可能缺失）
  if (!(await hasColumn('users', 'invited_by'))) {
    await query("ALTER TABLE users ADD COLUMN invited_by INT UNSIGNED NULL DEFAULT NULL, ADD INDEX idx_invited_by (invited_by)").catch(() => undefined);
  }

  // 分銷員表
  await query(`
    CREATE TABLE IF NOT EXISTS user_distribution (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL UNIQUE,
      parent_id INT UNSIGNED NULL,
      invite_code VARCHAR(32) NOT NULL DEFAULT '',
      real_name VARCHAR(100) NOT NULL DEFAULT '',
      phone VARCHAR(30) NOT NULL DEFAULT '',
      status TINYINT NOT NULL DEFAULT 0 COMMENT '0待審核 1通過 2拒絕',
      is_team_leader TINYINT NOT NULL DEFAULT 0,
      team_count INT NOT NULL DEFAULT 0,
      direct_count INT NOT NULL DEFAULT 0,
      level_2_count INT NOT NULL DEFAULT 0,
      total_commission DECIMAL(12,2) NOT NULL DEFAULT 0,
      available_commission DECIMAL(12,2) NOT NULL DEFAULT 0,
      frozen_commission DECIMAL(12,2) NOT NULL DEFAULT 0,
      withdrawn_commission DECIMAL(12,2) NOT NULL DEFAULT 0,
      total_team_sales DECIMAL(12,2) NOT NULL DEFAULT 0,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_user_id (user_id),
      INDEX idx_invite_code (invite_code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `).catch(() => undefined);

  // 分銷申請表
  await query(`
    CREATE TABLE IF NOT EXISTS distribution_applications (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      real_name VARCHAR(100) NOT NULL DEFAULT '',
      phone VARCHAR(30) NOT NULL DEFAULT '',
      wechat VARCHAR(100) NOT NULL DEFAULT '',
      reason TEXT,
      social_followers INT NOT NULL DEFAULT 0,
      social_platform VARCHAR(100) NOT NULL DEFAULT '',
      invite_code VARCHAR(32) NOT NULL DEFAULT '',
      status TINYINT NOT NULL DEFAULT 0 COMMENT '0待審核 1通過 2拒絕',
      review_note VARCHAR(255) NOT NULL DEFAULT '',
      reviewed_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_user_id (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `).catch(() => undefined);
  for (const col of ['wechat', 'social_followers', 'social_platform'] as const) {
    if (!(await hasColumn('distribution_applications', col))) {
      const defs: Record<string, string> = {
        wechat: "ADD COLUMN wechat VARCHAR(100) NOT NULL DEFAULT ''",
        social_followers: 'ADD COLUMN social_followers INT NOT NULL DEFAULT 0',
        social_platform: "ADD COLUMN social_platform VARCHAR(100) NOT NULL DEFAULT ''",
      };
      await query(`ALTER TABLE distribution_applications ${defs[col]}`).catch(() => undefined);
    }
  }

  // 佣金記錄表
  await query(`
    CREATE TABLE IF NOT EXISTS commission_records (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      distributor_id INT UNSIGNED NOT NULL COMMENT '佣金歸屬用戶',
      order_id INT UNSIGNED NOT NULL,
      order_no VARCHAR(64) NOT NULL DEFAULT '',
      buyer_id INT UNSIGNED NOT NULL,
      level TINYINT NOT NULL DEFAULT 1 COMMENT '1一級 2二級',
      base_amount DECIMAL(12,2) NOT NULL DEFAULT 0 COMMENT '計傭基數（實付金額）',
      amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      status VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending/settled/cancelled',
      settled_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uk_order_level_user (order_id, level, distributor_id),
      INDEX idx_distributor (distributor_id),
      INDEX idx_order (order_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `).catch(() => undefined);

  // 提現記錄表
  await query(`
    CREATE TABLE IF NOT EXISTS withdrawal_records (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      distributor_id INT UNSIGNED NOT NULL COMMENT '申請用戶',
      amount DECIMAL(12,2) NOT NULL DEFAULT 0,
      bank_name VARCHAR(100) NOT NULL DEFAULT '',
      bank_account VARCHAR(100) NOT NULL DEFAULT '',
      bank_holder VARCHAR(100) NOT NULL DEFAULT '',
      status TINYINT NOT NULL DEFAULT 0 COMMENT '0待審核 1已打款 2已拒絕',
      remark VARCHAR(255) NOT NULL DEFAULT '',
      processed_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_distributor (distributor_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `).catch(() => undefined);

  // 全局設置 KV 表 + 默認值
  await query(`
    CREATE TABLE IF NOT EXISTS distribution_settings (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      \`key\` VARCHAR(100) NOT NULL UNIQUE,
      value TEXT,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `).catch(() => undefined);

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    const exists = await queryOne('SELECT id FROM distribution_settings WHERE `key` = ?', [key]);
    if (!exists) {
      await dbInsert('distribution_settings', { key, value: String(value) }).catch(() => undefined);
    }
  }

  distributionTablesReady = true;
}

/** 讀取分銷設置 */
export async function getDistributionSettings(): Promise<DistributionSettings> {
  await ensureDistributionTables();
  const rows = await query('SELECT `key`, value FROM distribution_settings');
  const map: Record<string, string> = {};
  for (const row of rows as Array<Record<string, unknown>>) {
    map[String(row.key)] = String(row.value ?? '');
  }
  return {
    enabled: Number(map.enabled ?? DEFAULT_SETTINGS.enabled),
    self_buy: Number(map.self_buy ?? DEFAULT_SETTINGS.self_buy),
    level1_rate: Number(map.level1_rate ?? DEFAULT_SETTINGS.level1_rate),
    level2_rate: Number(map.level2_rate ?? DEFAULT_SETTINGS.level2_rate),
    withdraw_min: Number(map.withdraw_min ?? DEFAULT_SETTINGS.withdraw_min),
    settle_days: Number(map.settle_days ?? DEFAULT_SETTINGS.settle_days),
  };
}

/** 保存分銷設置（部分更新） */
export async function saveDistributionSettings(patch: Partial<DistributionSettings>): Promise<void> {
  await ensureDistributionTables();
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const exists = await queryOne('SELECT id FROM distribution_settings WHERE `key` = ?', [key]);
    if (exists) {
      await dbUpdate('distribution_settings', { value: String(value) }, { key });
    } else {
      await dbInsert('distribution_settings', { key, value: String(value) }).catch(() => undefined);
    }
  }
}

/** 生成邀請碼 */
export function generateInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'FB';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

/** 確保用戶有 user_distribution 記錄（審核通過後才有 status=1） */
export async function getDistributorByUserId(userId: number): Promise<Record<string, unknown> | null> {
  await ensureDistributionTables();
  return queryOne('SELECT * FROM user_distribution WHERE user_id = ?', [userId]);
}

/**
 * 訂單支付後：按二級關係生成待結算傭金
 * 冪等：同一訂單重複調用不重複生成
 */
export async function awardOrderCommission(orderId: number): Promise<void> {
  try {
    const settings = await getDistributionSettings();
    if (!settings.enabled) return;

    const order = await queryOne('SELECT id, order_no, user_id, pay_amount, status FROM orders WHERE id = ?', [orderId]);
    if (!order) return;
    const buyerId = Number(order.user_id);
    if (!buyerId) return;

    // 訂單須為已支付之後的狀態
    const payableStatuses = ['paid', 'shipped', 'completed'];
    if (!payableStatuses.includes(String(order.status))) return;

    // 防重
    const existed = await queryOne('SELECT id FROM commission_records WHERE order_id = ?', [orderId]);
    if (existed) return;

    const base = Number(order.pay_amount || 0);
    if (base <= 0) return;

    // 查兩級邀請鏈
    const buyer = await queryOne('SELECT id, invited_by FROM users WHERE id = ?', [buyerId]);
    if (!buyer) return;
    let level1UserId = Number(buyer.invited_by || 0) || null;

    // 自購返傭：買家自己是分銷員且開啟自購
    if (!level1UserId && settings.self_buy) {
      const self = await queryOne('SELECT id FROM user_distribution WHERE user_id = ? AND status = 1', [buyerId]);
      if (self) level1UserId = buyerId;
    }
    if (!level1UserId) return;

    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);

    // 一級傭金（僅發給有效的分銷員）
    const l1Distributor = await queryOne('SELECT id, user_id FROM user_distribution WHERE user_id = ? AND status = 1', [level1UserId]);
    if (l1Distributor) {
      const amount = Math.round(base * settings.level1_rate) / 100;
      if (amount > 0) {
        await dbInsert('commission_records', {
          distributor_id: level1UserId,
          order_id: orderId,
          order_no: order.order_no || '',
          buyer_id: buyerId,
          level: 1,
          base_amount: base,
          amount,
          status: 'pending',
          created_at: nowStr,
        }).catch(() => undefined);
        await dbUpdate('user_distribution', l1Distributor.id, {
          total_commission: Number(l1Distributor.total_commission || 0) + amount,
          frozen_commission: Number(l1Distributor.frozen_commission || 0) + amount,
          total_team_sales: Number(l1Distributor.total_team_sales || 0) + base,
        }).catch(() => undefined);
      }
    }

    // 二級傭金
    const l1User = await queryOne('SELECT id, invited_by FROM users WHERE id = ?', [level1UserId]);
    const level2UserId = Number(l1User?.invited_by || 0);
    if (level2UserId && level2UserId !== buyerId) {
      const l2Distributor = await queryOne('SELECT id, user_id FROM user_distribution WHERE user_id = ? AND status = 1', [level2UserId]);
      if (l2Distributor) {
        const amount2 = Math.round(base * settings.level2_rate) / 100;
        if (amount2 > 0) {
          await dbInsert('commission_records', {
            distributor_id: level2UserId,
            order_id: orderId,
            order_no: order.order_no || '',
            buyer_id: buyerId,
            level: 2,
            base_amount: base,
            amount: amount2,
            status: 'pending',
            created_at: nowStr,
          }).catch(() => undefined);
          await dbUpdate('user_distribution', l2Distributor.id, {
            total_commission: Number(l2Distributor.total_commission || 0) + amount2,
            frozen_commission: Number(l2Distributor.frozen_commission || 0) + amount2,
          }).catch(() => undefined);
        }
      }
    }
  } catch (error) {
    // 傭佣鉤子不應中斷訂單主流程
    console.error('[Distribution] 生成傭金失敗:', error);
  }
}

/** 訂單完成後：待結算傭金入賬（可用餘額增加） */
export async function settleOrderCommission(orderId: number): Promise<void> {
  try {
    const records = await query("SELECT * FROM commission_records WHERE order_id = ? AND status = 'pending'", [orderId]);
    const nowStr = new Date().toISOString().replace('T', ' ').substring(0, 19);
    for (const record of records as Array<Record<string, unknown>>) {
      const dist = await queryOne('SELECT id, frozen_commission, available_commission FROM user_distribution WHERE user_id = ?', [Number(record.distributor_id)]);
      await dbUpdate('commission_records', Number(record.id), { status: 'settled', settled_at: nowStr }).catch(() => undefined);
      if (dist) {
        const amount = Number(record.amount || 0);
        await dbUpdate('user_distribution', Number(dist.id), {
          frozen_commission: Math.max(0, Number(dist.frozen_commission || 0) - amount),
          available_commission: Number(dist.available_commission || 0) + amount,
        }).catch(() => undefined);
      }
    }
  } catch (error) {
    console.error('[Distribution] 結算傭金失敗:', error);
  }
}

/** 訂單取消/退款後：待結算傭金作廢 */
export async function cancelOrderCommission(orderId: number): Promise<void> {
  try {
    const records = await query("SELECT * FROM commission_records WHERE order_id = ? AND status != 'cancelled'", [orderId]);
    for (const record of records as Array<Record<string, unknown>>) {
      const amount = Number(record.amount || 0);
      const dist = await queryOne('SELECT id, frozen_commission, total_commission FROM user_distribution WHERE user_id = ?', [Number(record.distributor_id)]);
      await dbUpdate('commission_records', Number(record.id), { status: 'cancelled' }).catch(() => undefined);
      if (dist && record.status === 'pending') {
        await dbUpdate('user_distribution', Number(dist.id), {
          frozen_commission: Math.max(0, Number(dist.frozen_commission || 0) - amount),
          total_commission: Math.max(0, Number(dist.total_commission || 0) - amount),
        }).catch(() => undefined);
      }
    }
  } catch (error) {
    console.error('[Distribution] 作廢傭金失敗:', error);
  }
}
