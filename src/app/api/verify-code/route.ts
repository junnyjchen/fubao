/**
 * @fileoverview 公開驗證一物一碼 API（無需登錄）
 * @module app/api/verify-code
 */

import { NextRequest, NextResponse } from 'next/server';
import { queryOne } from '@/lib/db';
import { ensureGoodsCodesTable } from '@/lib/order-fulfillment';

/**
 * GET /api/verify-code?code=FB1-XXXXXXXXXX
 * 返回驗證結果（不洩露訂單信息）
 */
export async function GET(request: NextRequest) {
  try {
    await ensureGoodsCodesTable();

    const { searchParams } = new URL(request.url);
    const code = (searchParams.get('code') || '').trim();

    if (!code) {
      return NextResponse.json({ success: false, error: '請輸入防偽碼' }, { status: 400 });
    }

    const record = await queryOne(
      `SELECT gc.code, gc.status, gc.bound_at, g.name as goods_name
       FROM goods_codes gc
       LEFT JOIN goods g ON g.id = gc.goods_id
       WHERE gc.code = ?`,
      [code]
    );

    if (!record) {
      return NextResponse.json({
        success: true,
        valid: false,
        status: 'not_found',
        message: '防偽碼不存在，請謹慎購買',
      });
    }

    const status = String(record.status);
    if (status === 'void') {
      return NextResponse.json({
        success: true,
        valid: false,
        status: 'void',
        message: '該防偽碼已作廢',
      });
    }

    if (status === 'unused') {
      return NextResponse.json({
        success: true,
        valid: false,
        status: 'unused',
        message: '該防偽碼尚未綁定訂單（可能未出貨或非正品）',
      });
    }

    return NextResponse.json({
      success: true,
      valid: true,
      status: 'bound',
      goods_name: record.goods_name ? String(record.goods_name) : null,
      bound_at: record.bound_at ? String(record.bound_at) : null,
      message: '驗證通過：正品授權碼',
    });
  } catch (error) {
    console.error('驗證一物一碼失敗:', error);
    return NextResponse.json({ success: false, error: '驗證失敗，請稍後再試' }, { status: 500 });
  }
}
