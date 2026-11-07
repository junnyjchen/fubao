import { NextRequest, NextResponse } from 'next/server';
import { getLLMClient, isLLMConfigured } from '@/lib/ai/llm-client';
import { queryOne } from '@/lib/db';

const LOCALE_NAMES: Record<string, string> = {
  'zh-TW': '繁體中文',
  'zh-CN': '简体中文',
  'en': 'English',
  'ja': '日本語',
  'ko': '한국어',
  'vi': 'Tiếng Việt',
  'th': 'ไทย',
  'fr': 'Français',
  'de': 'Deutsch',
  'es': 'Español',
};

// 从 LLM 输出中提取 JSON 对象（兼容 markdown 代码块包裹）
function parseJsonLoose(content: string): Record<string, unknown> | null {
  const text = content
    .trim()
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * AI翻译API
 * POST /api/ai/translate
 *
 * 模式一（单文本）：{ text, targetLocale, sourceLocale?, context? } → { translatedText }
 * 模式二（商品整体）：{ type: 'goods', id, target_locale } → { data: { name, subtitle, description } }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { text, type, id, context } = body;
    const targetLocale: string = body.targetLocale || body.target_locale;
    const sourceLocale: string = body.sourceLocale || body.source_locale || 'zh-TW';

    if (!targetLocale) {
      return NextResponse.json({ error: '缺少必要参数: targetLocale' }, { status: 400 });
    }

    if (!(await isLLMConfigured())) {
      return NextResponse.json({ error: 'AI 服務未配置，請在後台「AI模型配置」中啟用至少一個模型' }, { status: 503 });
    }

    const targetName = LOCALE_NAMES[targetLocale] || targetLocale;
    const sourceName = LOCALE_NAMES[sourceLocale] || sourceLocale;
    const client = getLLMClient();

    // 模式二：商品整体翻译（name/subtitle/description 一次调用完成）
    if (type === 'goods' && id) {
      const goods = await queryOne(
        'SELECT id, name, subtitle, description FROM goods WHERE id = ?',
        [Number(id)]
      );
      if (!goods) {
        return NextResponse.json({ error: '商品不存在' }, { status: 404 });
      }

      const fields: Record<string, string> = {};
      if (goods.name) fields.name = goods.name;
      if (goods.subtitle) fields.subtitle = goods.subtitle;
      if (goods.description) fields.description = goods.description;

      const goodsPrompt = `你是一个专业的玄門文化翻译专家。请将用户提供的 JSON 对象中的文本内容由${sourceName}翻译为${targetName}。
要求：
1. 保持专业术语的准确性（如符咒、法器、风水等玄門术语需准确翻译）
2. 商品名称翻译要简洁有力，副标题简洁，描述翻译要生动吸引人
3. 如果文本中有 HTML 标签，保留标签不变，只翻译标签内的文本
4. 保持 JSON 的键名不变，只翻译键对应的值
5. 只输出翻译后的 JSON 对象，不要输出任何解释或 markdown 代码块标记`;

      const goodsMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
        { role: 'system', content: goodsPrompt },
        { role: 'user', content: JSON.stringify(fields, null, 2) },
      ];

      const goodsResult = await client.invoke(goodsMessages, { temperature: 0.3 });
      const parsed = parseJsonLoose(goodsResult.content || '');

      if (!parsed) {
        return NextResponse.json({ error: 'AI 返回格式解析失敗，請重試' }, { status: 500 });
      }

      return NextResponse.json({
        success: true,
        data: {
          name: typeof parsed.name === 'string' ? parsed.name : '',
          subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : '',
          description: typeof parsed.description === 'string' ? parsed.description : '',
        },
        sourceLocale,
        targetLocale,
      });
    }

    // 模式一：单文本翻译
    if (!text) {
      return NextResponse.json({ error: '缺少必要参数: text' }, { status: 400 });
    }

    // 构建翻译提示词
    const systemPrompt = `你是一个专业的玄門文化翻译专家。请将以下${sourceName}内容翻译为${targetName}。
要求：
1. 保持专业术语的准确性（如符咒、法器、风水等玄門术语需准确翻译）
2. 保持原文的语气和风格
3. 如果是商品名称，翻译要简洁有力；如果是商品描述，翻译要生动吸引人
4. 如果原文中有HTML标签，保留HTML标签不变，只翻译标签内的文本
5. 直接输出翻译结果，不要加任何解释或说明
${context ? `6. 翻译上下文：这是${context}的内容` : ''}`;

    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: text },
    ];

    const result = await client.invoke(messages, {
      temperature: 0.3,
    });

    const translatedText = result.content || '';

    return NextResponse.json({
      success: true,
      translatedText,
      sourceLocale,
      targetLocale,
    });
  } catch (error: unknown) {
    console.error('[AI翻译] 失败:', error);
    const message = error instanceof Error ? error.message : '翻译失败';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
