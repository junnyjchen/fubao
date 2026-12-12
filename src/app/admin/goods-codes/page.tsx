'use client';

import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  QrCode,
  RefreshCw,
  Copy,
  Ban,
  Link2,
  Sparkles,
  ImageIcon,
} from 'lucide-react';
import { AdminLayout } from '@/components/admin/AdminLayout';

interface GoodsCode {
  id: number;
  goods_id: number;
  code: string;
  order_id: number | null;
  order_no: string | null;
  goods_name: string | null;
  status: string;
  images?: string | null;
  video?: string | null;
  bound_at: string | null;
  created_at: string;
}

interface Goods {
  id: number;
  name: string;
}

const statusMap: Record<string, { label: string; color: string }> = {
  unused: { label: '未綁定', color: 'bg-yellow-500' },
  bound: { label: '已綁定', color: 'bg-emerald-500' },
  void: { label: '已作廢', color: 'bg-gray-400' },
};

export default function AdminGoodsCodesPage() {
  // 生成
  const [goodsList, setGoodsList] = useState<Goods[]>([]);
  const [genGoodsId, setGenGoodsId] = useState('');
  const [genCount, setGenCount] = useState('50');
  const [generating, setGenerating] = useState(false);
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([]);

  // 列表
  const [codes, setCodes] = useState<GoodsCode[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterGoodsId, setFilterGoodsId] = useState('all');
  const [filterStatus, setFilterStatus] = useState('all');
  const [searchCode, setSearchCode] = useState('');
  const [stats, setStats] = useState<Record<string, number>>({});

  // 綁定彈窗
  const [bindTarget, setBindTarget] = useState<GoodsCode | null>(null);
  const [bindOrderId, setBindOrderId] = useState('');
  const [processing, setProcessing] = useState(false);

  // 媒體管理彈窗（開光圖片/視頻）
  const [mediaTarget, setMediaTarget] = useState<GoodsCode | null>(null);
  const [mediaImages, setMediaImages] = useState<string[]>([]);
  const [mediaVideo, setMediaVideo] = useState('');
  const [mediaSaving, setMediaSaving] = useState(false);
  const [mediaUploading, setMediaUploading] = useState(false);
  const [mediaVideoInput, setMediaVideoInput] = useState('');

  const parseMediaImages = (raw?: string | null): string[] => {
    if (!raw) return [];
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.filter((u) => typeof u === 'string') : [];
    } catch {
      return [];
    }
  };

  const openMediaDialog = (code: GoodsCode) => {
    setMediaTarget(code);
    setMediaImages(parseMediaImages(code.images));
    setMediaVideo(code.video || '');
    setMediaVideoInput('');
  };

  const handleMediaUpload = async (
    event: React.ChangeEvent<HTMLInputElement>,
    kind: 'image' | 'video'
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setMediaUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('folder', 'goods-codes');
      const res = await fetch('/api/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.url) {
        if (kind === 'image') setMediaImages((prev) => [...prev, data.url]);
        else setMediaVideo(data.url);
      } else {
        window.alert(data.error || '上傳失敗');
      }
    } catch (error) {
      console.error('上傳失敗:', error);
      window.alert('上傳失敗');
    } finally {
      setMediaUploading(false);
      event.target.value = '';
    }
  };

  const handleSaveMedia = async () => {
    if (!mediaTarget) return;
    setMediaSaving(true);
    try {
      const res = await fetch('/api/admin/goods-codes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: mediaTarget.id,
          images: mediaImages,
          video: mediaVideo,
        }),
      });
      const data = await res.json();
      if (data.success) {
        window.alert('媒體已保存');
        setMediaTarget(null);
        loadCodes();
      } else {
        window.alert(data.error || '保存失敗');
      }
    } catch (error) {
      console.error('保存媒體失敗:', error);
      window.alert('保存失敗');
    } finally {
      setMediaSaving(false);
    }
  };

  const loadGoodsList = useCallback(async () => {
    try {
      const res = await fetch('/api/goods?limit=100');
      const data = await res.json();
      setGoodsList(Array.isArray(data.data) ? data.data : []);
    } catch (error) {
      console.error('加載商品失敗:', error);
    }
  }, []);

  const loadCodes = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterGoodsId !== 'all') params.set('goods_id', filterGoodsId);
      if (filterStatus !== 'all') params.set('status', filterStatus);
      if (searchCode.trim()) params.set('code', searchCode.trim());
      params.set('limit', '50');
      const res = await fetch(`/api/admin/goods-codes?${params.toString()}`);
      const data = await res.json();
      setCodes(Array.isArray(data.data) ? data.data : []);
      if (data.stats) setStats(data.stats);
    } catch (error) {
      console.error('加載一物一碼失敗:', error);
    } finally {
      setLoading(false);
    }
  }, [filterGoodsId, filterStatus, searchCode]);

  useEffect(() => {
    loadGoodsList();
  }, [loadGoodsList]);

  useEffect(() => {
    loadCodes();
  }, [loadCodes]);

  const handleGenerate = async () => {
    if (!genGoodsId) {
      window.alert('請選擇商品');
      return;
    }
    setGenerating(true);
    try {
      const res = await fetch('/api/admin/goods-codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goods_id: Number(genGoodsId), count: Number(genCount) || 10 }),
      });
      const data = await res.json();
      if (data.success) {
        setGeneratedCodes(Array.isArray(data.data) ? data.data : []);
        window.alert(data.message || '生成成功');
        loadCodes();
      } else {
        window.alert(data.error || '生成失敗');
      }
    } catch (error) {
      console.error('生成失敗:', error);
      window.alert('生成失敗');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyAll = async () => {
    if (generatedCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(generatedCodes.join('\n'));
      window.alert('已複製到剪貼板');
    } catch {
      window.prompt('請手動複製：', generatedCodes.join('\n'));
    }
  };

  const handleBind = async () => {
    if (!bindTarget || !bindOrderId.trim()) {
      window.alert('請輸入訂單ID');
      return;
    }
    setProcessing(true);
    try {
      const res = await fetch('/api/admin/goods-codes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codes: [bindTarget.code], order_id: Number(bindOrderId) }),
      });
      const data = await res.json();
      if (data.success) {
        window.alert(data.message || '綁定成功');
        setBindTarget(null);
        setBindOrderId('');
        loadCodes();
      } else {
        window.alert(data.error || '綁定失敗');
      }
    } catch (error) {
      console.error('綁定失敗:', error);
      window.alert('綁定失敗');
    } finally {
      setProcessing(false);
    }
  };

  const handleVoid = async (code: GoodsCode) => {
    if (!window.confirm(`確定作廢碼 ${code.code} 嗎？`)) return;
    try {
      const res = await fetch(`/api/admin/goods-codes?id=${code.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.success) {
        window.alert('已作廢');
        loadCodes();
      } else {
        window.alert(data.error || '作廢失敗');
      }
    } catch (error) {
      console.error('作廢失敗:', error);
      window.alert('作廢失敗');
    }
  };

  const formatDate = (s: string | null) => (s ? new Date(s).toLocaleString('zh-TW') : '');

  return (
    <AdminLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">一物一碼管理</h1>
            <p className="text-muted-foreground">
              為商品生成防偽碼，發貨時自動或手動綁定訂單；用戶可前往
              <a href="/verify" target="_blank" className="text-primary underline mx-1">
                /verify
              </a>
              驗證真偽
            </p>
          </div>
          <Button variant="outline" onClick={loadCodes}>
            <RefreshCw className="w-4 h-4 mr-2" />
            刷新
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { key: 'total', label: '總數' },
            { key: 'unused', label: '未綁定' },
            { key: 'bound', label: '已綁定' },
            { key: 'void', label: '已作廢' },
          ].map(({ key, label }) => (
            <Card key={key}>
              <CardContent className="p-4">
                <div className="flex items-center gap-2">
                  <QrCode className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">{label}</span>
                </div>
                <p className="text-2xl font-bold mt-1">{stats[key] || 0}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* 生成區 */}
        <Card>
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Sparkles className="w-5 h-5" />
              批量生成一物一碼
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
              <div className="space-y-2 md:col-span-2">
                <Label>選擇商品</Label>
                <Select value={genGoodsId} onValueChange={setGenGoodsId}>
                  <SelectTrigger>
                    <SelectValue placeholder="請選擇商品" />
                  </SelectTrigger>
                  <SelectContent>
                    {goodsList.map((g) => (
                      <SelectItem key={g.id} value={String(g.id)}>
                        {g.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="gen-count">生成數量（1-1000）</Label>
                <Input
                  id="gen-count"
                  type="number"
                  min={1}
                  max={1000}
                  value={genCount}
                  onChange={(e) => setGenCount(e.target.value)}
                />
              </div>
              <Button onClick={handleGenerate} disabled={generating}>
                {generating ? '生成中...' : '生成'}
              </Button>
            </div>
            {generatedCodes.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-muted-foreground">
                    本次生成 {generatedCodes.length} 個碼：
                  </p>
                  <Button size="sm" variant="outline" onClick={handleCopyAll}>
                    <Copy className="w-4 h-4 mr-1" />
                    複製全部
                  </Button>
                </div>
                <div className="max-h-40 overflow-y-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">
                  {generatedCodes.join('\n')}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* 篩選 */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <Select value={filterGoodsId} onValueChange={setFilterGoodsId}>
            <SelectTrigger>
              <SelectValue placeholder="全部商品" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部商品</SelectItem>
              {goodsList.map((g) => (
                <SelectItem key={g.id} value={String(g.id)}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterStatus} onValueChange={setFilterStatus}>
            <SelectTrigger>
              <SelectValue placeholder="全部狀態" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部狀態</SelectItem>
              <SelectItem value="unused">未綁定</SelectItem>
              <SelectItem value="bound">已綁定</SelectItem>
              <SelectItem value="void">已作廢</SelectItem>
            </SelectContent>
          </Select>
          <Input
            placeholder="搜索防偽碼..."
            value={searchCode}
            onChange={(e) => setSearchCode(e.target.value)}
          />
          <Button variant="outline" onClick={loadCodes}>
            查詢
          </Button>
        </div>

        {/* 列表 */}
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>防偽碼</TableHead>
                <TableHead>商品</TableHead>
                <TableHead>狀態</TableHead>
                <TableHead>綁定訂單</TableHead>
                <TableHead>綁定時間</TableHead>
                <TableHead>創建時間</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8">
                    載入中...
                  </TableCell>
                </TableRow>
              ) : codes.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                    暫無數據，請先生成一物一碼
                  </TableCell>
                </TableRow>
              ) : (
                codes.map((code) => {
                  const st = statusMap[code.status] || { label: code.status, color: 'bg-gray-500' };
                  return (
                    <TableRow key={code.id}>
                      <TableCell className="font-mono text-sm">{code.code}</TableCell>
                      <TableCell className="text-sm">{code.goods_name || `商品${code.goods_id}`}</TableCell>
                      <TableCell>
                        <Badge className={`${st.color} text-white`}>{st.label}</Badge>
                      </TableCell>
                      <TableCell className="text-sm">
                        {code.order_no || (code.order_id ? `#${code.order_id}` : '-')}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{formatDate(code.bound_at) || '-'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{formatDate(code.created_at)}</TableCell>
                      <TableCell className="text-right space-x-2">
                        {code.status !== 'bound' && code.status !== 'void' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setBindTarget(code);
                              setBindOrderId('');
                            }}
                          >
                            <Link2 className="w-4 h-4 mr-1" />
                            綁定訂單
                          </Button>
                        )}
                        <Button size="sm" variant="outline" onClick={() => openMediaDialog(code)}>
                          <ImageIcon className="w-4 h-4 mr-1" />
                          媒體
                        </Button>
                        {code.status !== 'void' && (
                          <Button size="sm" variant="ghost" onClick={() => handleVoid(code)}>
                            <Ban className="w-4 h-4 mr-1" />
                            作廢
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </Card>
      </div>

      {/* 綁定彈窗 */}
      <Dialog open={!!bindTarget} onOpenChange={(o) => !o && setBindTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>綁定一物一碼到訂單</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <p className="text-sm text-muted-foreground">防偽碼</p>
              <p className="font-mono font-medium">{bindTarget?.code}</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="bind-order">訂單 ID（數字）</Label>
              <Input
                id="bind-order"
                type="number"
                placeholder="例如 42"
                value={bindOrderId}
                onChange={(e) => setBindOrderId(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                提示：發貨時在訂單詳情中填入防偽碼可自動綁定，無需手動操作
              </p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBindTarget(null)}>
              取消
            </Button>
            <Button onClick={handleBind} disabled={processing}>
              {processing ? '綁定中...' : '確認綁定'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 媒體管理彈窗：開光圖片 / 科儀視頻 */}
      <Dialog open={!!mediaTarget} onOpenChange={(o) => !o && setMediaTarget(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>一物一碼媒體管理</DialogTitle>
          </DialogHeader>
          <div className="space-y-5">
            <div>
              <p className="text-sm text-muted-foreground">防偽碼</p>
              <p className="font-mono font-medium">{mediaTarget?.code}</p>
            </div>

            {/* 圖片區 */}
            <div className="space-y-2">
              <Label>開光 / 手繪圖片（可多張）</Label>
              <div className="flex items-center gap-2">
                <label className="cursor-pointer">
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleMediaUpload(e, 'image')}
                  />
                  <span className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted">
                    {mediaUploading ? '上傳中...' : '+ 上傳圖片'}
                  </span>
                </label>
                <Input
                  placeholder="或粘貼圖片 URL 後回車"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const v = e.currentTarget.value.trim();
                      if (v) {
                        setMediaImages((prev) => [...prev, v]);
                        e.currentTarget.value = '';
                      }
                    }
                  }}
                />
              </div>
              {mediaImages.length > 0 && (
                <div className="grid grid-cols-4 gap-2">
                  {mediaImages.map((url, idx) => (
                    <div key={`${url}-${idx}`} className="relative group">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={url}
                        alt={`開光圖片 ${idx + 1}`}
                        className="w-full h-20 object-cover rounded-md border"
                      />
                      <button
                        type="button"
                        className="absolute top-1 right-1 rounded-full bg-black/60 text-white w-5 h-5 text-xs opacity-0 group-hover:opacity-100"
                        onClick={() => setMediaImages((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 視頻區 */}
            <div className="space-y-2">
              <Label>科儀開光視頻（MP4 / WebM，≤50MB）</Label>
              <div className="flex items-center gap-2">
                <label className="cursor-pointer">
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/*"
                    className="hidden"
                    onChange={(e) => handleMediaUpload(e, 'video')}
                  />
                  <span className="inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-muted">
                    {mediaUploading ? '上傳中...' : '+ 上傳視頻'}
                  </span>
                </label>
                <Input
                  placeholder="或粘貼視頻 URL 後回車"
                  value={mediaVideoInput}
                  onChange={(e) => setMediaVideoInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && mediaVideoInput.trim()) {
                      setMediaVideo(mediaVideoInput.trim());
                      setMediaVideoInput('');
                    }
                  }}
                />
              </div>
              {mediaVideo && (
                <div className="space-y-2">
                  {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                  <video src={mediaVideo} controls className="w-full rounded-md border" />
                  <Button size="sm" variant="ghost" onClick={() => setMediaVideo('')}>
                    移除視頻
                  </Button>
                </div>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              保存後，買家可在「我的訂單 → 訂單詳情」點開一物一碼查看開光圖片與科儀視頻。
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMediaTarget(null)}>
              取消
            </Button>
            <Button onClick={handleSaveMedia} disabled={mediaSaving}>
              {mediaSaving ? '保存中...' : '保存媒體'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
