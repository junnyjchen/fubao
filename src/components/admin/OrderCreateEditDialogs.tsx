'use client';

/**
 * 管理端訂單新建 / 編輯彈窗
 * 對應 /api/admin/orders 的 POST（創建）與 PUT（編輯）
 */

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Plus, Search, Trash2, X, Package } from 'lucide-react';

interface AdminUser {
  id: number;
  name: string;
  nickname: string;
  email: string;
  phone: string;
}

interface GoodsRow {
  id: number;
  name: string;
  price: number;
  image?: string;
  main_image?: string;
  stock?: number;
}

interface OrderItemRow {
  goods_id: number;
  goods_name: string;
  goods_image: string;
  price: number;
  quantity: number;
}

const ORDER_STATUS_OPTIONS = [
  { value: 'pending', label: '待付款' },
  { value: 'paid', label: '已付款' },
  { value: 'shipped', label: '已發貨' },
  { value: 'completed', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
  { value: 'refunded', label: '已退款' },
];

const EMPTY_FORM = {
  name: '',
  phone: '',
  province: '',
  city: '',
  district: '',
  address: '',
};

/* ============ 新建訂單彈窗 ============ */
export function CreateOrderDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const [userKeyword, setUserKeyword] = useState('');
  const [userResults, setUserResults] = useState<AdminUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);

  const [goodsKeyword, setGoodsKeyword] = useState('');
  const [goodsResults, setGoodsResults] = useState<GoodsRow[]>([]);
  const [items, setItems] = useState<OrderItemRow[]>([]);

  const [addr, setAddr] = useState(EMPTY_FORM);
  const [shippingFee, setShippingFee] = useState('0');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [note, setNote] = useState('');
  const [initStatus, setInitStatus] = useState('pending');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setUserKeyword(''); setUserResults([]); setSelectedUser(null);
    setGoodsKeyword(''); setGoodsResults([]); setItems([]);
    setAddr(EMPTY_FORM);
    setShippingFee('0'); setDiscountAmount('0'); setPaymentMethod('');
    setNote(''); setInitStatus('pending'); setError('');
  }, [open]);

  const searchUsers = async () => {
    if (!userKeyword.trim()) return;
    try {
      const res = await fetch(`/api/admin/users?keyword=${encodeURIComponent(userKeyword.trim())}&limit=10`);
      const data = await res.json();
      setUserResults(Array.isArray(data.data) ? data.data : []);
    } catch {
      setUserResults([]);
    }
  };

  const searchGoods = async () => {
    if (!goodsKeyword.trim()) return;
    try {
      const res = await fetch(`/api/goods?keyword=${encodeURIComponent(goodsKeyword.trim())}&limit=10`);
      const data = await res.json();
      const list = Array.isArray(data.data) ? data.data : Array.isArray(data.goods) ? data.goods : [];
      setGoodsResults(list);
    } catch {
      setGoodsResults([]);
    }
  };

  const addGoods = (g: GoodsRow) => {
    const image = String(g.image || g.main_image || '');
    setItems((prev) => {
      const existed = prev.find((it) => it.goods_id === g.id);
      if (existed) {
        return prev.map((it) => it.goods_id === g.id ? { ...it, quantity: it.quantity + 1 } : it);
      }
      return [...prev, { goods_id: g.id, goods_name: g.name, goods_image: image, price: Number(g.price || 0), quantity: 1 }];
    });
  };

  const totalAmount = items.reduce((sum, it) => sum + it.price * it.quantity, 0);
  const payAmount = Math.max(0, totalAmount + Number(shippingFee || 0) - Number(discountAmount || 0));

  const handleSubmit = async () => {
    setError('');
    if (!selectedUser) { setError('請先選擇下單用戶'); return; }
    if (items.length === 0) { setError('請至少添加一件商品'); return; }
    if (!addr.name || !addr.address) { setError('請填寫收貨人姓名與詳細地址'); return; }

    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: selectedUser.id,
          items: items.map((it) => ({ goods_id: it.goods_id, quantity: it.quantity })),
          shipping_address: addr,
          shipping_fee: Number(shippingFee || 0),
          discount_amount: Number(discountAmount || 0),
          payment_method: paymentMethod,
          note,
          status: initStatus,
        }),
      });
      const data = await res.json();
      if (data.success) {
        alert(`訂單創建成功：${data.data?.order_no || ''}`);
        onOpenChange(false);
        onCreated();
      } else {
        setError(data.error || '創建失敗');
      }
    } catch {
      setError('創建失敗，請稍後重試');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>新建訂單（代客下單）</DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          {/* 用戶選擇 */}
          <div className="space-y-2">
            <Label>下單用戶 *</Label>
            {selectedUser ? (
              <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
                <div className="text-sm">
                  <span className="font-medium">{selectedUser.nickname || selectedUser.name}</span>
                  <span className="ml-2 text-muted-foreground">{selectedUser.email}</span>
                </div>
                <Button variant="ghost" size="sm" onClick={() => { setSelectedUser(null); setUserResults([]); }}>
                  <X className="w-4 h-4" />
                </Button>
              </div>
            ) : (
              <>
                <div className="flex gap-2">
                  <Input
                    placeholder="搜索用戶郵箱 / 暱稱 / 手機號"
                    value={userKeyword}
                    onChange={(e) => setUserKeyword(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && searchUsers()}
                  />
                  <Button variant="outline" onClick={searchUsers}><Search className="w-4 h-4" /></Button>
                </div>
                {userResults.length > 0 && (
                  <div className="border rounded-lg divide-y max-h-40 overflow-y-auto">
                    {userResults.map((u) => (
                      <button
                        key={u.id}
                        className="w-full flex items-center justify-between p-2 hover:bg-muted/50 text-left text-sm"
                        onClick={() => { setSelectedUser(u); setUserResults([]); }}
                      >
                        <span className="font-medium">{u.nickname || u.name}</span>
                        <span className="text-muted-foreground">{u.email}{u.phone ? ` · ${u.phone}` : ''}</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          {/* 商品選擇 */}
          <div className="space-y-2">
            <Label>訂單商品 *</Label>
            <div className="flex gap-2">
              <Input
                placeholder="搜索商品名稱"
                value={goodsKeyword}
                onChange={(e) => setGoodsKeyword(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && searchGoods()}
              />
              <Button variant="outline" onClick={searchGoods}><Search className="w-4 h-4" /></Button>
            </div>
            {goodsResults.length > 0 && (
              <div className="border rounded-lg divide-y max-h-40 overflow-y-auto">
                {goodsResults.map((g) => (
                  <button
                    key={g.id}
                    className="w-full flex items-center justify-between p-2 hover:bg-muted/50 text-left text-sm"
                    onClick={() => { addGoods(g); setGoodsResults([]); }}
                  >
                    <span className="font-medium truncate">{g.name}</span>
                    <span className="text-muted-foreground shrink-0 ml-2">HK${Number(g.price).toFixed(2)}{g.stock !== undefined ? ` · 庫存${g.stock}` : ''}</span>
                  </button>
                ))}
              </div>
            )}
            {items.length > 0 && (
              <div className="space-y-2">
                {items.map((it, idx) => (
                  <div key={it.goods_id} className="flex items-center gap-3 p-2 bg-muted/50 rounded-lg">
                    <div className="w-10 h-10 bg-muted rounded flex items-center justify-center shrink-0">
                      {it.goods_image ? (
                        <img src={it.goods_image} alt="" className="w-full h-full object-cover rounded" />
                      ) : (
                        <Package className="w-4 h-4 text-muted-foreground" />
                      )}
                    </div>
                    <span className="flex-1 text-sm truncate">{it.goods_name}</span>
                    <Input
                      className="w-16 h-8 text-center"
                      type="number"
                      min={1}
                      value={it.quantity}
                      onChange={(e) => {
                        const q = Math.max(1, Number(e.target.value) || 1);
                        setItems((prev) => prev.map((p, i) => i === idx ? { ...p, quantity: q } : p));
                      }}
                    />
                    <span className="text-sm w-20 text-right">HK${(it.price * it.quantity).toFixed(2)}</span>
                    <Button variant="ghost" size="sm" onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}>
                      <Trash2 className="w-4 h-4 text-red-500" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 收貨地址 */}
          <div className="space-y-3">
            <Label>收貨信息 *</Label>
            <div className="grid grid-cols-2 gap-3">
              <Input placeholder="收貨人姓名 *" value={addr.name} onChange={(e) => setAddr({ ...addr, name: e.target.value })} />
              <Input placeholder="聯繫電話" value={addr.phone} onChange={(e) => setAddr({ ...addr, phone: e.target.value })} />
              <Input placeholder="省 / 州" value={addr.province} onChange={(e) => setAddr({ ...addr, province: e.target.value })} />
              <Input placeholder="市" value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} />
              <Input placeholder="區 / 縣" value={addr.district} onChange={(e) => setAddr({ ...addr, district: e.target.value })} />
              <Input placeholder="詳細地址 *" value={addr.address} onChange={(e) => setAddr({ ...addr, address: e.target.value })} />
            </div>
          </div>

          {/* 金額與狀態 */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">運費</Label>
              <Input type="number" min="0" step="0.01" value={shippingFee} onChange={(e) => setShippingFee(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">優惠金額</Label>
              <Input type="number" min="0" step="0.01" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">支付方式</Label>
              <Input placeholder="如：轉數快 / 支付寶" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">初始狀態</Label>
              <Select value={initStatus} onValueChange={setInitStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ORDER_STATUS_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">訂單備註</Label>
            <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="後臺備註（選填）" />
          </div>

          <div className="flex items-center justify-between border-t pt-4">
            <div className="text-sm text-muted-foreground">
              商品 HK${totalAmount.toFixed(2)} + 運費 - 優惠 = <span className="text-primary font-bold text-base">HK${payAmount.toFixed(2)}</span>
            </div>
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? '創建中...' : <><Plus className="w-4 h-4 mr-1" />創建訂單</>}
            </Button>
          </div>
          {error && <p className="text-sm text-red-500">{error}</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ============ 編輯訂單彈窗 ============ */
export interface EditableOrder {
  id: string;
  order_no: string;
  status: string;
  payment_method: string;
  total_amount: string;
  shipping_fee: string;
  discount_amount: string;
  pay_amount: string;
  remark: string | null;
  tracking_no: string | null;
  shipping_name: string;
  shipping_phone: string;
  shipping_address: string;
}

export function EditOrderDialog({
  open,
  order,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  order: EditableOrder | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const [trackingNo, setTrackingNo] = useState('');
  const [shippingFee, setShippingFee] = useState('0');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [payAmount, setPayAmount] = useState('0');
  const [recvName, setRecvName] = useState('');
  const [recvPhone, setRecvPhone] = useState('');
  const [addrText, setAddrText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open || !order) return;
    setStatus(order.status);
    setNote(order.remark || '');
    setTrackingNo(order.tracking_no || '');
    setShippingFee(String(order.shipping_fee ?? '0'));
    setDiscountAmount(String(order.discount_amount ?? '0'));
    setPayAmount(String(order.pay_amount ?? '0'));
    setRecvName(order.shipping_name || '');
    setRecvPhone(order.shipping_phone || '');
    setAddrText(order.shipping_address || '');
    setError('');
  }, [open, order]);

  const handleSubmit = async () => {
    if (!order) return;
    setError('');
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/orders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: order.id,
          status,
          note,
          shipping_fee: Number(shippingFee || 0),
          discount_amount: Number(discountAmount || 0),
          pay_amount: Number(payAmount || 0),
          ...(trackingNo.trim() ? { tracking_no: trackingNo.trim() } : {}),
          shipping_address: {
            name: recvName,
            phone: recvPhone,
            province: '',
            city: '',
            district: '',
            address: addrText,
          },
        }),
      });
      const data = await res.json();
      if (data.success) {
        alert('訂單已更新');
        onOpenChange(false);
        onSaved();
      } else {
        setError(data.error || '更新失敗');
      }
    } catch {
      setError('更新失敗，請稍後重試');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            編輯訂單
            <Badge variant="outline" className="font-mono">{order?.order_no}</Badge>
          </DialogTitle>
        </DialogHeader>

        {order && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">訂單狀態</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ORDER_STATUS_OPTIONS.map((s) => (
                      <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">物流單號</Label>
                <Input placeholder="物流單號（選填）" value={trackingNo} onChange={(e) => setTrackingNo(e.target.value)} />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">運費</Label>
                <Input type="number" step="0.01" value={shippingFee} onChange={(e) => setShippingFee(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">優惠金額</Label>
                <Input type="number" step="0.01" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">實付金額</Label>
                <Input type="number" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
              </div>
            </div>

            <div className="space-y-3">
              <Label className="text-xs">收貨信息</Label>
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="收貨人姓名" value={recvName} onChange={(e) => setRecvName(e.target.value)} />
                <Input placeholder="聯繫電話" value={recvPhone} onChange={(e) => setRecvPhone(e.target.value)} />
              </div>
              <Textarea rows={2} placeholder="詳細地址" value={addrText} onChange={(e) => setAddrText(e.target.value)} />
            </div>

            <div className="space-y-1">
              <Label className="text-xs">訂單備註</Label>
              <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>

            <div className="flex justify-end gap-2 border-t pt-4">
              <Button variant="outline" onClick={() => onOpenChange(false)}>取消</Button>
              <Button onClick={handleSubmit} disabled={submitting}>
                {submitting ? '保存中...' : '保存修改'}
              </Button>
            </div>
            {error && <p className="text-sm text-red-500">{error}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
