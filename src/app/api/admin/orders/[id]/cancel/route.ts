/**
 * @fileoverview 管理後臺關閉訂單 API（取消訂單並恢復庫存）
 * @module app/api/admin/orders/[id]/cancel
 */

import { NextRequest, NextResponse } from 'next/server';
import { closeOrder } from '@/lib/order-fulfillment';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const reason = String(body.reason || '管理後臺關閉').trim();

    const result = await closeOrder({ orderId: Number(id), reason });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status || 400 });
    }
    return NextResponse.json({ success: true, message: result.message });
  } catch (error) {
    console.error('關閉訂單失敗:', error);
    return NextResponse.json({ error: '關閉訂單失敗' }, { status: 500 });
  }
}
