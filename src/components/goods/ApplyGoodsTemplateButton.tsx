'use client';

import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { GOODS_DESCRIPTION_TEMPLATE, GOODS_TEMPLATE_APPLY_HINT } from '@/lib/goods-template';

interface ApplyGoodsTemplateButtonProps {
  /** 当前描述内容（用于判断是否需要覆盖确认） */
  currentValue?: string;
  /** 应用模板（写入描述字段） */
  onApply: (html: string) => void;
}

/** 判断富文本是否已有实质内容（去掉标签后仍有文字） */
function hasRealContent(html?: string): boolean {
  return (
    (html || '')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim().length > 10
  );
}

/**
 * 「套用符寶網官方模板」按鈕
 * 一鍵將官方商品描述模板填入富文本編輯器，
 * 商家再替換 {{ }} 佔位內容為貴宮觀／道長真實信息。
 */
export function ApplyGoodsTemplateButton({ currentValue, onApply }: ApplyGoodsTemplateButtonProps) {
  const handleClick = () => {
    if (hasRealContent(currentValue)) {
      if (!window.confirm('當前描述內容將被官方模板替換，確定繼續？')) return;
    }
    onApply(GOODS_DESCRIPTION_TEMPLATE);
    window.alert(GOODS_TEMPLATE_APPLY_HINT);
  };

  return (
    <Button type="button" variant="outline" size="sm" className="gap-2" onClick={handleClick}>
      <Sparkles className="h-4 w-4" />
      套用符寶網官方模板
    </Button>
  );
}
