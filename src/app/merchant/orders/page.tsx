'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Truck, XCircle, CheckCircle2, Package } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

interface Order {
  id: number;
  order_no: string;
  user_id: number;
  status: string;
  total_amount: string;
  pay_amount?: string;
  created_at: string;
  goods_names?: string;
  tracking_no?: string;
  tracking_company?: string;
}

const statusMap: Record<string, { label: string; color: string }> = {
  pending: { label: '待付款', color: 'bg-amber-50 text-amber-700 border border-amber-200' },
  paid: { label: '待發貨', color: 'bg-blue-50 text-blue-700 border border-blue-200' },
  shipped: { label: '已發貨', color: 'bg-indigo-50 text-indigo-700 border border-indigo-200' },
  completed: { label: '已完成', color: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  cancelled: { label: '已關閉', color: 'bg-gray-100 text-gray-500 border border-gray-200' },
  refunded: { label: '已退款', color: 'bg-red-50 text-red-700 border border-red-200' },
};

export default function MerchantOrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState('');

  // 發貨彈窗
  const [shipDialogOpen, setShipDialogOpen] = useState(false);
  const [shipTarget, setShipTarget] = useState<Order | null>(null);
  const [trackingNo, setTrackingNo] = useState('');
  const [trackingCompany, setTrackingCompany] = useState('');
  const [shipCodes, setShipCodes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const t = localStorage.getItem('merchant_token');
    if (!t) {
      router.push('/merchant/login');
      return;
    }
    setToken(t);
    loadOrders(t);
  }, [router]);

  const loadOrders = async (t: string) => {
    try {
      const res = await fetch('/api/merchant/orders', {
        headers: { Authorization: `Bearer ${t}` },
      });
      const data = await res.json();
      setOrders(Array.isArray(data.data) ? data.data : []);
    } catch (e) {
      console.error('加载订单失败:', e);
    } finally {
      setLoading(false);
    }
  };

  const openShipDialog = (order: Order) => {
    setShipTarget(order);
    setTrackingNo(order.tracking_no || '');
    setTrackingCompany(order.tracking_company || '');
    setShipCodes('');
    setShipDialogOpen(true);
  };

  const handleShip = async () => {
    if (!shipTarget) return;
    if (!trackingNo.trim()) {
      window.alert('請輸入物流單號');
      return;
    }
    setSubmitting(true);
    try {
      const codes = shipCodes
        .split(/[\n,，;；\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/merchant/orders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          id: shipTarget.id,
          action: 'ship',
          tracking_no: trackingNo.trim(),
          company: trackingCompany.trim(),
          codes,
        }),
      });
      const data = await res.json();
      if (data.success) {
        window.alert(data.message || '發貨成功');
        setShipDialogOpen(false);
        loadOrders(token);
      } else {
        window.alert(data.error || '發貨失敗');
      }
    } catch (e) {
      console.error('發貨失敗:', e);
      window.alert('發貨失敗');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = async (order: Order) => {
    const reason = window.prompt('關閉訂單原因（選填）：', '');
    if (reason === null) return;
    try {
      const res = await fetch('/api/merchant/orders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: order.id, action: 'cancel', reason: reason || '商家關閉' }),
      });
      const data = await res.json();
      if (data.success) {
        window.alert(data.message || '訂單已關閉');
        loadOrders(token);
      } else {
        window.alert(data.error || '操作失敗');
      }
    } catch (e) {
      console.error('關閉訂單失敗:', e);
      window.alert('操作失敗');
    }
  };

  const handleComplete = async (order: Order) => {
    if (!window.confirm('確認此訂單已完成？')) return;
    try {
      const res = await fetch('/api/merchant/orders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: order.id, action: 'complete' }),
      });
      const data = await res.json();
      if (data.success) {
        loadOrders(token);
      } else {
        window.alert(data.error || '操作失敗');
      }
    } catch (e) {
      console.error('操作失敗:', e);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-amber-50 to-orange-50 flex items-center justify-center">
        <div className="text-muted-foreground">加载中...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 to-orange-50">
      <header className="bg-card border-b border-border shadow-sm">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center gap-3">
          <button onClick={() => router.push('/merchant')} className="text-muted-foreground hover:text-foreground">
            ← 返回
          </button>
          <h1 className="font-bold text-foreground text-lg">订单管理</h1>
          <span className="text-xs text-muted-foreground">（發貨 / 關閉 / 一物一碼綁定）</span>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 py-6">
        {orders.length === 0 ? (
          <div className="text-center py-20">
            <div className="flex justify-center mb-4">
              <Package className="w-12 h-12 text-muted-foreground/40" />
            </div>
            <p className="text-muted-foreground">暂无订单（買家下單購買您的商品後會顯示在這裡）</p>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => {
              const st = statusMap[order.status] || { label: order.status, color: 'bg-gray-100 text-gray-500 border border-gray-200' };
              return (
                <div key={order.id} className="bg-card rounded-xl border border-border p-5">
                  <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="text-sm text-muted-foreground">订单号: {order.order_no || order.id}</span>
                      <span className={`px-2 py-0.5 rounded text-xs font-medium ${st.color}`}>{st.label}</span>
                    </div>
                    <span className="text-sm text-muted-foreground">{(order.created_at || '').replace('T', ' ').substring(0, 16)}</span>
                  </div>

                  <div className="mb-3">
                    <p className="text-sm text-foreground/80">{order.goods_names || '—'}</p>
                    {order.tracking_no && (
                      <p className="text-xs text-muted-foreground mt-1">
                        物流：{order.tracking_company ? `${order.tracking_company} ` : ''}{order.tracking_no}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between">
                    <div className="font-bold text-primary text-lg">HK${order.total_amount || order.pay_amount || 0}</div>
                    <div className="flex gap-2">
                      {(order.status === 'paid' || order.status === 'shipped') && (
                        <button
                          onClick={() => openShipDialog(order)}
                          className="inline-flex items-center gap-1 px-4 py-1.5 text-xs bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          {order.status === 'shipped' ? '更新物流' : '发货'}
                        </button>
                      )}
                      {(order.status === 'pending' || order.status === 'paid') && (
                        <button
                          onClick={() => handleClose(order)}
                          className="inline-flex items-center gap-1 px-4 py-1.5 text-xs bg-red-500 text-white rounded-lg hover:bg-red-600 transition"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          關閉訂單
                        </button>
                      )}
                      {order.status === 'shipped' && (
                        <button
                          onClick={() => handleComplete(order)}
                          className="inline-flex items-center gap-1 px-4 py-1.5 text-xs bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 transition"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          確認完成
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 發貨彈窗 */}
      <Dialog open={shipDialogOpen} onOpenChange={setShipDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>訂單發貨 {shipTarget ? `- ${shipTarget.order_no}` : ''}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="ship-company">物流公司</Label>
              <Input
                id="ship-company"
                placeholder="如：順豐速運"
                value={trackingCompany}
                onChange={(e) => setTrackingCompany(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ship-tracking">物流單號 *</Label>
              <Input
                id="ship-tracking"
                placeholder="請輸入物流單號"
                value={trackingNo}
                onChange={(e) => setTrackingNo(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="ship-codes">一物一碼（選填）</Label>
              <Textarea
                id="ship-codes"
                placeholder="每行一個防偽碼，發貨後自動綁定到此訂單，買家可憑碼驗證正品"
                value={shipCodes}
                onChange={(e) => setShipCodes(e.target.value)}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <button
              onClick={() => setShipDialogOpen(false)}
              className="px-4 py-2 text-sm rounded-lg border border-border text-muted-foreground hover:bg-muted transition"
            >
              取消
            </button>
            <button
              onClick={handleShip}
              disabled={submitting}
              className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition disabled:opacity-50"
            >
              {submitting ? '提交中...' : '確認發貨'}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
