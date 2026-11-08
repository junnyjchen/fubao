import { NextResponse } from 'next/server';
import { query, queryOne } from '@/lib/db';
import { shipOrder, closeOrder } from '@/lib/order-fulfillment';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'fubao-secret-key-2025';

function verifyMerchant(request: Request) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  try {
    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, JWT_SECRET) as any;
    if (decoded.type !== 'merchant') return null;
    return decoded;
  } catch {
    return null;
  }
}

// GET: 获取商家订单
export async function GET(request: Request) {
  const merchant = verifyMerchant(request);
  if (!merchant) {
    return NextResponse.json({ error: '请先登录商家后台' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');
    const status = searchParams.get('status');
    const offset = (page - 1) * limit;

    // 获取该商家商品的订单
    let whereConditions = ['oi.goods_id IN (SELECT id FROM goods WHERE merchant_id = ?)'];
    let params: any[] = [merchant.merchantId];

    if (status) {
      whereConditions.push('o.status = ?');
      params.push(status);
    }

    const whereClause = whereConditions.join(' AND ');

    const orders = await query(
      `SELECT o.*, GROUP_CONCAT(oi.goods_name) as goods_names FROM orders o 
       JOIN order_items oi ON o.id = oi.order_id 
       WHERE ${whereClause} 
       GROUP BY o.id ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    const countResult = await query(
      `SELECT COUNT(DISTINCT o.id) as total FROM orders o
       JOIN order_items oi ON o.id = oi.order_id
       WHERE ${whereClause}`,
      params
    );
    const total = countResult[0]?.total || 0;

    // 合併物流信息（每單取最新一條）
    if (Array.isArray(orders) && orders.length > 0) {
      const orderIds = orders.map((o: any) => o.id);
      const logisticsRows = await query(
        `SELECT order_id, tracking_no, company FROM logistics WHERE order_id IN (${orderIds.map(() => '?').join(',')}) ORDER BY id DESC`,
        orderIds
      );
      const logisticsMap = new Map<number, any>();
      for (const row of logisticsRows as any[]) {
        if (!logisticsMap.has(Number(row.order_id))) {
          logisticsMap.set(Number(row.order_id), row);
        }
      }
      for (const o of orders as any[]) {
        const l = logisticsMap.get(Number(o.id));
        o.tracking_no = l?.tracking_no || '';
        o.tracking_company = l?.company || '';
      }
    }

    return NextResponse.json({ success: true, data: orders, total, page, limit });
  } catch (error: any) {
    console.error('获取商家订单失败:', error);
    return NextResponse.json({ error: '获取订单列表失败' }, { status: 500 });
  }
}

/**
 * PUT - 商家訂單操作：發貨（含一物一碼綁定）/ 關閉訂單 / 確認完成
 * body: { id, action: 'ship' | 'cancel' | 'complete', tracking_no?, company?, codes? }
 */
export async function PUT(request: Request) {
  const merchant = verifyMerchant(request);
  if (!merchant) {
    return NextResponse.json({ error: '请先登录商家后台' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const orderId = Number(body.id);
    if (!orderId) {
      return NextResponse.json({ error: '缺少訂單ID' }, { status: 400 });
    }

    // 校驗訂單包含該商家的商品
    const own = await queryOne(
      `SELECT o.id FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       JOIN goods g ON g.id = oi.goods_id
       WHERE o.id = ? AND g.merchant_id = ? LIMIT 1`,
      [orderId, merchant.merchantId]
    );
    if (!own) {
      return NextResponse.json({ error: '訂單不存在或不屬於您的商品' }, { status: 404 });
    }

    const action = String(body.action || '');

    if (action === 'ship') {
      const trackingNo = String(body.tracking_no || body.trackingNo || '').trim();
      if (!trackingNo) {
        return NextResponse.json({ error: '請輸入物流單號' }, { status: 400 });
      }
      const codes: string[] = Array.isArray(body.codes)
        ? body.codes.map((c: unknown) => String(c).trim()).filter(Boolean)
        : [];
      const result = await shipOrder({
        orderId,
        trackingNo,
        company: String(body.company || '').trim(),
        codes,
      });
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status || 400 });
      }
      return NextResponse.json({ success: true, message: result.message });
    }

    if (action === 'cancel') {
      const result = await closeOrder({ orderId, reason: String(body.reason || '商家關閉') });
      if (!result.ok) {
        return NextResponse.json({ error: result.error }, { status: result.status || 400 });
      }
      return NextResponse.json({ success: true, message: result.message });
    }

    if (action === 'complete') {
      await query('UPDATE orders SET status = ? WHERE id = ?', ['completed', orderId]);
      return NextResponse.json({ success: true, message: '訂單已完成' });
    }

    return NextResponse.json({ error: '不支持的操作' }, { status: 400 });
  } catch (error: any) {
    console.error('商家訂單操作失敗:', error);
    return NextResponse.json({ error: '操作失敗' }, { status: 500 });
  }
}
