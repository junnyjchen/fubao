/**
 * @fileoverview 管理后台订单列表API - MySQL 实现
 * @module app/api/admin/orders/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { query, count, update as dbUpdate } from '@/lib/db';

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
export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, status, tracking_no, remark } = body;

    if (!id) {
      return NextResponse.json({ error: '缺少訂單ID' }, { status: 400 });
    }

    const updateData: Record<string, unknown> = {};
    if (status !== undefined) {
      updateData.status = status;
      if (status === 'shipped') updateData.shipped_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
      if (status === 'delivered') updateData.delivered_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
    }
    if (tracking_no !== undefined) updateData.payment_no = tracking_no;
    if (remark !== undefined) updateData.remark = remark;

    await dbUpdate('orders', updateData, { id });

    return NextResponse.json({ success: true, message: '訂單更新成功' });
  } catch (error) {
    console.error('更新订单失败:', error);
    return NextResponse.json({ error: '更新訂單失敗' }, { status: 500 });
  }
}
