/**
 * @fileoverview 管理後臺訂單發貨 API
 * @module app/api/admin/orders/[id]/ship
 */

import { NextRequest, NextResponse } from 'next/server';
import { shipOrder } from '@/lib/order-fulfillment';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const trackingNo = String(body.tracking_no || body.trackingNo || '').trim();
    const company = String(body.company || '').trim();
    const codes: string[] = Array.isArray(body.codes)
      ? body.codes.map((c: unknown) => String(c).trim()).filter(Boolean)
      : [];

    if (!trackingNo) {
      return NextResponse.json({ error: '請輸入物流單號' }, { status: 400 });
    }

    const result = await shipOrder({ orderId: Number(id), trackingNo, company, codes });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status || 400 });
    }
    return NextResponse.json({ success: true, message: result.message });
  } catch (error) {
    console.error('發貨失敗:', error);
    return NextResponse.json({ error: '發貨失敗' }, { status: 500 });
  }
}
