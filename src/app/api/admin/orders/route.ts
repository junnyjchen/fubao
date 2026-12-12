/**
 * @fileoverview 管理后台订单列表API - MySQL 实现
 * @module app/api/admin/orders/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, queryOne, count, insert as dbInsert, update as dbUpdate } from '@/lib/db';
import { hasColumn } from '@/lib/order-fulfillment';
import { awardOrderCommission, settleOrderCommission, cancelOrderCommission } from '@/lib/distribution';

/**
 * 解析收貨地址（兼容 shipping_address / address_snapshot 兩種存儲）
 */
function parseShippingAddress(order: Record<string, unknown>): { name: string; phone: string; text: string } {
  const raw = (order.shipping_address as string) || (order.address_snapshot as string) || '';
  if (raw) {
    try {
      const addr = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const text = [addr.province, addr.city, addr.district, addr.address].filter(Boolean).join('');
      return {
        name: addr.name || '',
        phone: addr.phone || '',
        text,
      };
    } catch {
      return { name: '', phone: '', text: String(raw) };
    }
  }
  return { name: '', phone: '', text: '' };
}

/**
 * GET - 获取订单列表
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '10');
    const status = searchParams.get('status');
    const keyword = searchParams.get('keyword');
    const offset = (page - 1) * limit;

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (status && status !== 'all') {
      conditions.push('o.status = ?');
      params.push(status);
    }

    if (keyword) {
      conditions.push('(o.order_no LIKE ? OR o.note LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const total = await count('orders o', conditions.length > 0 ? conditions.join(' AND ') : '1=1', params);

    const orders = await query(
      `SELECT o.*, u.nickname as user_nickname, u.name as user_name, u.email as user_email
       FROM orders o
       LEFT JOIN users u ON o.user_id = u.id
       ${whereClause}
       ORDER BY o.created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    // 获取订单项
    const orderIds = orders.map((o: Record<string, unknown>) => o.id);
    let orderItems: Record<string, unknown>[] = [];
    if (orderIds.length > 0) {
      orderItems = await query(
        `SELECT * FROM order_items WHERE order_id IN (${orderIds.map(() => '?').join(',')})`,
        orderIds
      );
    }

    // 获取物流信息（每单取最新一条）
    let logisticsMap = new Map<number, { tracking_no: string; company: string }>();
    if (orderIds.length > 0) {
      const logistics = await query(
        `SELECT order_id, tracking_no, company FROM logistics WHERE order_id IN (${orderIds.map(() => '?').join(',')}) ORDER BY id DESC`,
        orderIds
      );
      for (const row of logistics as Array<Record<string, unknown>>) {
        const oid = Number(row.order_id);
        if (!logisticsMap.has(oid)) {
          logisticsMap.set(oid, { tracking_no: String(row.tracking_no || ''), company: String(row.company || '') });
        }
      }
    }

    // 组装数据
    const data = orders.map((order: Record<string, unknown>) => {
      const shipping = parseShippingAddress(order);
      const logistics = logisticsMap.get(Number(order.id));
      return {
        ...order,
        user: {
          id: Number(order.user_id),
          nickname: order.user_nickname || order.user_name || '',
          email: order.user_email || '',
        },
        shipping_name: shipping.name,
        shipping_phone: shipping.phone,
        shipping_address: shipping.text,
        tracking_no: logistics?.tracking_no || null,
        tracking_company: logistics?.company || null,
        remark: order.note || null,
        items: orderItems
          .filter((item: Record<string, unknown>) => item.order_id === order.id)
          .map((item: Record<string, unknown>) => ({
            id: Number(item.id),
            goods_name: item.goods_name,
            quantity: item.quantity,
            price: item.price,
            image: item.goods_image || null,
          })),
      };
    });

    return NextResponse.json({
      success: true,
      orders: data,
      data,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (error) {
    console.error('获取订单列表失败:', error);
    return NextResponse.json({ success: true, orders: [], data: [], total: 0, page: 1, limit: 10, totalPages: 1 });
  }
}

/**
 * PUT - 更新订单
 */
const VALID_ORDER_STATUSES = ['pending', 'paid', 'shipped', 'completed', 'cancelled', 'refunded'];

/** 生成訂單號 */
function generateOrderNo(): string {
  const now = new Date();
  const stamp = now.getFullYear().toString() +
    String(now.getMonth() + 1).padStart(2, '0') +
    String(now.getDate()).padStart(2, '0');
  const rand = Math.floor(Math.random() * 900000 + 100000);
  return `FB${stamp}${rand}`;
}

/** 編輯訂單：狀態機 + 收貨地址 + 金額 + 備註 + 物流單號 */
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, status, note, tracking_no, company, shipping_address, pay_amount, total_amount, shipping_fee, discount_amount } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: '缺少訂單ID' }, { status: 400 });
    }

    const order = await queryOne('SELECT * FROM orders WHERE id = ?', [Number(id)]);
    if (!order) {
      return NextResponse.json({ success: false, error: '訂單不存在' }, { status: 404 });
    }

    const updateData: Record<string, unknown> = {};

    if (status !== undefined) {
      if (!VALID_ORDER_STATUSES.includes(String(status))) {
        return NextResponse.json({ success: false, error: '無效的訂單狀態' }, { status: 400 });
      }
      updateData.status = status;
      // 列存在才寫時間欄位（歷史庫可能缺列）
      if (status === 'paid') {
        updateData.payment_status = 'paid';
        if (await hasColumn('orders', 'paid_at')) updateData.paid_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
      }
      if (status === 'shipped' && (await hasColumn('orders', 'shipped_at'))) {
        updateData.shipped_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
      }
      if (status === 'completed' && (await hasColumn('orders', 'completed_at'))) {
        updateData.completed_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
      }
      if (status === 'cancelled' || status === 'refunded') {
        updateData.payment_status = 'refunded';
        if (await hasColumn('orders', 'cancelled_at')) updateData.cancelled_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
      }
    }

    if (note !== undefined) updateData.note = note;
    if (total_amount !== undefined) updateData.total_amount = Number(total_amount) || 0;
    if (shipping_fee !== undefined) updateData.shipping_fee = Number(shipping_fee) || 0;
    if (discount_amount !== undefined) updateData.discount_amount = Number(discount_amount) || 0;
    if (pay_amount !== undefined) updateData.pay_amount = Number(pay_amount) || 0;
    if (shipping_address !== undefined) {
      updateData.shipping_address = typeof shipping_address === 'string' ? shipping_address : JSON.stringify(shipping_address);
    }

    if (Object.keys(updateData).length > 0) {
      await dbUpdate('orders', updateData, { id: Number(id) });
    }

    // 物流單號寫 logistics 表（而非誤寫 payment_no）
    if (tracking_no !== undefined && String(tracking_no || '').trim() !== '') {
      const existing = await queryOne('SELECT id FROM logistics WHERE order_id = ?', [Number(id)]);
      const logisticsData = {
        tracking_no: String(tracking_no).trim(),
        company: company !== undefined ? String(company || '') : String((existing?.company as string) || ''),
        status: 'shipped',
        updated_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
      };
      if (existing) {
        await dbUpdate('logistics', logisticsData, { order_id: Number(id) });
      } else {
        await dbInsert('logistics', { order_id: Number(id), ...logisticsData }).catch(() => undefined);
      }
    }

    // 分銷傭金鉤子：按新舊狀態流轉
    const oldStatus = String(order.status);
    const newStatus = String(updateData.status ?? oldStatus);
    if (newStatus === 'paid' && oldStatus === 'pending') await awardOrderCommission(Number(id));
    if (newStatus === 'completed' && oldStatus !== 'completed') await settleOrderCommission(Number(id));
    if ((newStatus === 'cancelled' || newStatus === 'refunded') && newStatus !== oldStatus) await cancelOrderCommission(Number(id));

    return NextResponse.json({ success: true, message: '訂單更新成功' });
  } catch (error) {
    console.error('更新訂單失敗:', error);
    return NextResponse.json({ success: false, error: '更新訂單失敗' }, { status: 500 });
  }
}

/** 創建訂單（標準商城後臺代客下單） */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { user_id, items, shipping_address, shipping_fee, discount_amount, payment_method, note, status } = body;

    if (!user_id) {
      return NextResponse.json({ success: false, error: '缺少用戶ID' }, { status: 400 });
    }
    const user = await queryOne('SELECT id, email, name, nickname FROM users WHERE id = ?', [Number(user_id)]);
    if (!user) {
      return NextResponse.json({ success: false, error: '用戶不存在' }, { status: 400 });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ success: false, error: '訂單商品不能為空' }, { status: 400 });
    }

    // 校驗商品並取實時價格
    const resolvedItems: Array<{ goods_id: number; goods_name: string; goods_image: string; price: number; quantity: number }> = [];
    for (const item of items) {
      const goodsId = Number(item.goods_id || item.id);
      const quantity = Math.max(1, Number(item.quantity || 1));
      if (!goodsId) {
        return NextResponse.json({ success: false, error: '商品ID無效' }, { status: 400 });
      }
      const goods = await queryOne('SELECT * FROM goods WHERE id = ?', [goodsId]);
      if (!goods) {
        return NextResponse.json({ success: false, error: `商品 #${goodsId} 不存在` }, { status: 400 });
      }
      const stock = Number(goods.stock ?? 0);
      if (stock < quantity) {
        return NextResponse.json({ success: false, error: `商品「${goods.name}」庫存不足（剩餘 ${stock}）` }, { status: 400 });
      }
      resolvedItems.push({
        goods_id: goodsId,
        goods_name: String(goods.name || ''),
        goods_image: String((goods.main_image as string) || (goods.image as string) || ''),
        price: Number(goods.price || 0),
        quantity,
      });
    }

    const totalAmount = resolvedItems.reduce((sum, it) => sum + it.price * it.quantity, 0);
    const shippingFee = Number(shipping_fee || 0);
    const discountAmount = Number(discount_amount || 0);
    const payAmount = Math.max(0, totalAmount + shippingFee - discountAmount);

    const initialStatus = status !== undefined && VALID_ORDER_STATUSES.includes(String(status)) ? String(status) : 'pending';
    const addressJson = typeof shipping_address === 'string' ? shipping_address : shipping_address ? JSON.stringify(shipping_address) : null;
    const nowStr = new Date().toISOString().slice(0, 19).replace('T', ' ');

    const orderNo = generateOrderNo();
    const orderId = Number(await dbInsert('orders', {
      order_no: orderNo,
      user_id: Number(user_id),
      merchant_id: 1,
      total_amount: totalAmount,
      shipping_fee: shippingFee,
      discount_amount: discountAmount,
      pay_amount: payAmount,
      payment_method: String(payment_method || ''),
      payment_status: initialStatus === 'paid' || initialStatus === 'shipped' || initialStatus === 'completed' ? 'paid' : 'unpaid',
      shipping_address: addressJson,
      status: initialStatus,
      note: note !== undefined ? String(note || '') : null,
      created_at: nowStr,
    }));

    for (const it of resolvedItems) {
      await dbInsert('order_items', { order_id: orderId, ...it, created_at: nowStr }).catch(() => undefined);
      // 扣減庫存
      await query('UPDATE goods SET stock = GREATEST(0, stock - ?) WHERE id = ?', [it.quantity, it.goods_id]).catch(() => undefined);
    }

    // 已支付狀態直接觸發傭金
    if (['paid', 'shipped', 'completed'].includes(initialStatus)) {
      await awardOrderCommission(orderId);
    }

    return NextResponse.json({ success: true, message: '訂單創建成功', data: { id: orderId, order_no: orderNo, pay_amount: payAmount } });
  } catch (error) {
    console.error('創建訂單失敗:', error);
    return NextResponse.json({ success: false, error: '創建訂單失敗' }, { status: 500 });
  }
}

/** 刪除訂單（僅限未支付/已取消，連同 order_items 與物流） */
export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = Number(searchParams.get('id'));
    if (!id) {
      return NextResponse.json({ success: false, error: '缺少訂單ID' }, { status: 400 });
    }

    const order = await queryOne('SELECT id, status, payment_status FROM orders WHERE id = ?', [id]);
    if (!order) {
      return NextResponse.json({ success: false, error: '訂單不存在' }, { status: 404 });
    }

    // 已支付訂單不允許物理刪除，須走關閉/退款流程
    if (order.payment_status === 'paid' && !['cancelled', 'refunded'].includes(String(order.status))) {
      return NextResponse.json({ success: false, error: '已支付訂單不能刪除，請先關閉訂單或退款' }, { status: 400 });
    }

    // 已產生傭金的記錄作廢
    await cancelOrderCommission(id);

    await query('DELETE FROM order_items WHERE order_id = ?', [id]).catch(() => undefined);
    await query('DELETE FROM logistics WHERE order_id = ?', [id]).catch(() => undefined);
    await query('DELETE FROM refund_requests WHERE order_id = ?', [id]).catch(() => undefined);
    await query('DELETE FROM orders WHERE id = ?', [id]);

    return NextResponse.json({ success: true, message: '訂單已刪除' });
  } catch (error) {
    console.error('刪除訂單失敗:', error);
    return NextResponse.json({ success: false, error: '刪除訂單失敗' }, { status: 500 });
  }
}
