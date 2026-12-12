/**
 * @fileoverview 订单履约共享逻辑：发货 / 关闭订单 / 一物一碼綁定
 * 供管理後臺與商家後臺的訂單操作 API 復用
 */

import { query, queryOne, insert as dbInsert, update as dbUpdate } from '@/lib/db';
import { sendShipmentNotificationEmail } from '@/lib/email/service';

let goodsCodesTableReady = false;
let refundRequestsTableReady = false;

function nowStr(): string {
  return new Date().toISOString().replace('T', ' ').substring(0, 19);
}

function randomCode(len: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < len; i++) {
    s += chars[Math.floor(Math.random() * chars.length)];
  }
  return s;
}

/** 檢測表欄位是否存在（生產庫結構可能與 schema.sql 有差異） */
export async function hasColumn(table: string, column: string): Promise<boolean> {
  try {
    const cols = await query(`SHOW COLUMNS FROM ${table} LIKE '${column}'`);
    return Array.isArray(cols) && cols.length > 0;
  } catch {
    return false;
  }
}

/** 確保一物一碼表存在（首次調用自動建表） */
export async function ensureGoodsCodesTable(): Promise<void> {
  if (goodsCodesTableReady) return;
  await query(`
    CREATE TABLE IF NOT EXISTS goods_codes (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      goods_id INT UNSIGNED NOT NULL,
      code VARCHAR(64) NOT NULL UNIQUE,
      order_id INT UNSIGNED NULL DEFAULT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'unused' COMMENT 'unused/bound/void',
      images TEXT COMMENT '開光/實拍圖片 URL 數組 JSON',
      video VARCHAR(500) NOT NULL DEFAULT '' COMMENT '開光視頻 URL',
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      bound_at DATETIME NULL,
      INDEX idx_goods_id (goods_id),
      INDEX idx_code (code),
      INDEX idx_order_id (order_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  // 歷史表補列（圖片/視頻媒體）
  if (!(await hasColumn('goods_codes', 'images'))) {
    await query("ALTER TABLE goods_codes ADD COLUMN images TEXT COMMENT '開光/實拍圖片 URL 數組 JSON'").catch(() => undefined);
  }
  if (!(await hasColumn('goods_codes', 'video'))) {
    await query("ALTER TABLE goods_codes ADD COLUMN video VARCHAR(500) NOT NULL DEFAULT '' COMMENT '開光視頻 URL'").catch(() => undefined);
  }
  goodsCodesTableReady = true;
}

/** 確保售後申請表存在（首次調用自動建表） */
export async function ensureRefundRequestsTable(): Promise<void> {
  if (refundRequestsTableReady) return;
  await query(`
    CREATE TABLE IF NOT EXISTS refund_requests (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      order_id INT UNSIGNED NOT NULL,
      user_id INT UNSIGNED NOT NULL,
      type VARCHAR(20) NOT NULL DEFAULT 'refund_only' COMMENT 'refund_only/return_refund/exchange',
      reason VARCHAR(200) NOT NULL DEFAULT '',
      description TEXT,
      images TEXT,
      amount DECIMAL(10,2) NOT NULL DEFAULT 0,
      status VARCHAR(20) NOT NULL DEFAULT 'pending' COMMENT 'pending/processing/approved/rejected/completed/cancelled',
      admin_reply TEXT,
      tracking_number VARCHAR(100) NOT NULL DEFAULT '',
      tracking_company VARCHAR(100) NOT NULL DEFAULT '',
      processed_at DATETIME NULL,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_order_id (order_id),
      INDEX idx_user_id (user_id),
      INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  refundRequestsTableReady = true;
}

export interface ShipOptions {
  orderId: number;
  trackingNo?: string;
  company?: string;
  codes?: string[];
}

export interface FulfillmentResult {
  ok: boolean;
  message?: string;
  error?: string;
  status?: number;
}

/** 發貨：更新訂單狀態 + 寫入物流表 + 綁定一物一碼 + 郵件通知 */
export async function shipOrder(opts: ShipOptions): Promise<FulfillmentResult> {
  const order = await queryOne('SELECT * FROM orders WHERE id = ?', [opts.orderId]) as Record<string, unknown> | null;
  if (!order) {
    return { ok: false, error: '訂單不存在', status: 404 };
  }
  if (order.status === 'cancelled' || order.status === 'refunded') {
    return { ok: false, error: '訂單已關閉，無法發貨', status: 400 };
  }

  const updates: Record<string, unknown> = { status: 'shipped' };
  if (await hasColumn('orders', 'shipped_at')) {
    updates.shipped_at = nowStr();
  }
  await dbUpdate('orders', updates, { id: opts.orderId });

  // 物流信息寫入 logistics 表（存在則更新）
  const existingLogistics = await queryOne('SELECT id FROM logistics WHERE order_id = ?', [opts.orderId]);
  if (existingLogistics) {
    await query(
      'UPDATE logistics SET company = ?, tracking_no = ?, status = ?, updated_at = NOW() WHERE order_id = ?',
      [opts.company || '', opts.trackingNo || '', 'shipped', opts.orderId]
    );
  } else {
    await dbInsert('logistics', {
      order_id: opts.orderId,
      company: opts.company || '',
      tracking_no: opts.trackingNo || '',
      status: 'shipped',
    });
  }

  // 綁定一物一碼
  let boundCount = 0;
  let skippedCount = 0;
  if (opts.codes && opts.codes.length > 0) {
    await ensureGoodsCodesTable();
    for (const rawCode of opts.codes) {
      const code = String(rawCode || '').trim();
      if (!code) continue;
      const result = await query(
        'UPDATE goods_codes SET order_id = ?, status = ?, bound_at = NOW() WHERE code = ? AND status = ?',
        [opts.orderId, 'bound', code, 'unused']
      );
      const affected = (result as unknown as { affectedRows?: number })?.affectedRows || 0;
      if (affected > 0) {
        boundCount++;
      } else {
        skippedCount++;
      }
    }
  }

  // 發貨通知郵件（失敗不阻塞）
  try {
    const user = await queryOne('SELECT email FROM users WHERE id = ?', [order.user_id]);
    if (user?.email) {
      await sendShipmentNotificationEmail(String(user.email), {
        orderId: String(order.order_no || ''),
        trackingNumber: opts.trackingNo || undefined,
        shippingCompany: opts.company || undefined,
      });
    }
  } catch (emailError) {
    console.error('[shipOrder] 發貨通知郵件發送失敗:', emailError);
  }

  let message = '發貨成功';
  if (boundCount > 0) {
    message += `，已綁定 ${boundCount} 個一物一碼`;
  }
  if (skippedCount > 0) {
    message += `（${skippedCount} 個碼無效或已被使用，已跳過）`;
  }
  return { ok: true, message };
}

/** 關閉訂單：恢復庫存 + 狀態置為 cancelled */
export async function closeOrder(opts: { orderId: number; reason?: string }): Promise<FulfillmentResult> {
  const order = await queryOne('SELECT * FROM orders WHERE id = ?', [opts.orderId]) as Record<string, unknown> | null;
  if (!order) {
    return { ok: false, error: '訂單不存在', status: 404 };
  }
  if (order.status === 'cancelled') {
    return { ok: true, message: '訂單已是關閉狀態' };
  }

  // 恢復庫存、扣減銷量
  const items = await query('SELECT * FROM order_items WHERE order_id = ?', [opts.orderId]) as Array<Record<string, unknown>>;
  for (const item of items) {
    await query(
      'UPDATE goods SET stock = stock + ?, sales = GREATEST(sales - ?, 0) WHERE id = ?',
      [item.quantity, item.quantity, item.goods_id]
    );
  }

  const updates: Record<string, unknown> = { status: 'cancelled' };
  if (await hasColumn('orders', 'cancel_reason')) {
    updates.cancel_reason = opts.reason || '後台關閉';
  }
  await dbUpdate('orders', updates, { id: opts.orderId });
  // 分銷傭金作廢（若有）
  try {
    const { cancelOrderCommission } = await import('@/lib/distribution');
    await cancelOrderCommission(opts.orderId);
  } catch { /* ignore */ }
  return { ok: true, message: '訂單已關閉' };
}

/** 批量生成一物一碼 */
export async function generateGoodsCodes(goodsId: number, count: number): Promise<string[]> {
  await ensureGoodsCodesTable();
  const goods = await queryOne('SELECT id FROM goods WHERE id = ?', [goodsId]);
  if (!goods) {
    throw new Error('商品不存在');
  }
  const safeCount = Math.max(1, Math.min(Math.floor(count) || 1, 1000));
  const codes: string[] = [];
  for (let i = 0; i < safeCount; i++) {
    codes.push(`FB${goodsId}-${randomCode(10)}`);
  }
  for (const code of codes) {
    await dbInsert('goods_codes', { goods_id: goodsId, code, status: 'unused' });
  }
  return codes;
}
