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

    // 查碼記查碼記錄（歷史庫商品主圖列可能是 main_image 或 image，容錯兩種列名）
    let record = await queryOne(
      `SELECT gc.code, gc.status, gc.bound_at, gc.images, gc.video, g.name as goods_name, g.main_image as goods_main_image
       FROM goods_codes gc
       LEFT JOIN goods g ON g.id = gc.goods_id
       WHERE gc.code = ?`,
      [code]
    ).catch(() => null);

    if (!record) {
      record = await queryOne(
        `SELECT gc.code, gc.status, gc.bound_at, gc.images, gc.video, g.name as goods_name, g.image as goods_main_image
         FROM goods_codes gc
         LEFT JOIN goods g ON g.id = gc.goods_id
         WHERE gc.code = ?`,
        [code]
      ).catch(() => null);
    }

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

    // 解析開光/實拍媒體
    let images: string[] = [];
    try {
      images = Array.isArray(record.images)
        ? (record.images as unknown[]).map(String)
        : JSON.parse(String(record.images || '[]'));
    } catch {
      images = [];
    }

    return NextResponse.json({
      success: true,
      valid: true,
      status: 'bound',
      goods_name: record.goods_name ? String(record.goods_name) : null,
      goods_image: record.goods_main_image ? String(record.goods_main_image) : null,
      images,
      video: record.video ? String(record.video) : '',
      bound_at: record.bound_at ? String(record.bound_at) : null,
      message: '驗證通過：正品授權碼',
    });
  } catch (error) {
    console.error('驗證一物一碼失敗:', error);
    return NextResponse.json({ success: false, error: '驗證失敗，請稍後再試' }, { status: 500 });
  }
}
