'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { QrCode, ShieldCheck, ShieldX, Loader2 } from 'lucide-react';

interface VerifyResult {
  valid: boolean;
  status: string;
  message: string;
  goods_name?: string | null;
  goods_image?: string | null;
  images?: string[];
  video?: string;
  bound_at?: string | null;
}

export default function VerifyCodePage() {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<VerifyResult | null>(null);

  const handleVerify = async () => {
    const trimmed = code.trim();
    if (!trimmed) {
      window.alert('請輸入防偽碼');
      return;
    }
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch(`/api/verify-code?code=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (data.success) {
        setResult(data);
      } else {
        window.alert(data.error || '驗證失敗，請稍後再試');
      }
    } catch (error) {
      console.error('驗證失敗:', error);
      window.alert('驗證失敗，請檢查網絡後重試');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container max-w-2xl mx-auto px-4 py-12">
      <Card>
        <CardHeader className="text-center space-y-2">
          <div className="mx-auto w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
            <QrCode className="w-8 h-8 text-primary" />
          </div>
          <CardTitle className="text-2xl">一物一碼防偽驗證</CardTitle>
          <CardDescription>
            輸入符寶產品上的防偽碼（格式如 FB1-XXXXXXXXXX），驗證真偽與授權信息
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex gap-2">
            <Input
              placeholder="請輸入防偽碼，例如 FB1-ABCD2345EF"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleVerify();
              }}
              className="text-center font-mono text-lg"
            />
            <Button onClick={handleVerify} disabled={loading} className="px-6">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : '驗證'}
            </Button>
          </div>

          {result && (
            <div
              className={`rounded-lg border p-6 text-center space-y-2 ${
                result.valid
                  ? 'border-emerald-500/30 bg-emerald-500/5'
                  : 'border-red-500/30 bg-red-500/5'
              }`}
            >
              <div className="flex justify-center">
                {result.valid ? (
                  <ShieldCheck className="w-12 h-12 text-emerald-600" />
                ) : (
                  <ShieldX className="w-12 h-12 text-red-600" />
                )}
              </div>
              <p className={`text-lg font-bold ${result.valid ? 'text-emerald-700' : 'text-red-700'}`}>
                {result.valid ? '驗證通過 · 正品授權' : '驗證未通過'}
              </p>
              <p className="text-sm text-muted-foreground">{result.message}</p>
              {result.valid && (
                <div className="text-sm pt-2 space-y-1">
                  {result.goods_name && (
                    <p>
                      <span className="text-muted-foreground">產品名稱：</span>
                      <span className="font-medium">{result.goods_name}</span>
                    </p>
                  )}
                  {result.bound_at && (
                    <p>
                      <span className="text-muted-foreground">授權時間：</span>
                      <span className="font-medium">{new Date(result.bound_at).toLocaleString('zh-TW')}</span>
                    </p>
                  )}
                  {/* 開光 / 實拍媒體 */}
                  {((result.images || []).length > 0 || result.video) && (
                    <div className="pt-3 space-y-3">
                      {(result.images || []).length > 0 && (
                        <div className="grid grid-cols-3 gap-2">
                          {result.images!.map((img, idx) => (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={idx}
                              src={img}
                              alt={`開光實拍 ${idx + 1}`}
                              className="w-full aspect-square object-cover rounded-lg border"
                              loading="lazy"
                            />
                          ))}
                        </div>
                      )}
                      {result.video && (
                        <video src={result.video} controls className="w-full rounded-lg border" />
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="text-xs text-muted-foreground text-center leading-relaxed">
            <p>每個防偽碼僅對應一件正品商品，綁定後無法轉移。</p>
            <p>如對驗證結果有疑問，請聯繫客服並提供購買憑證。</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
