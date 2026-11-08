'use client';

import { useState, useEffect, useCallback } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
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
  RotateCcw,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  Package,
} from 'lucide-react';
import { AdminLayout } from '@/components/admin/AdminLayout';

interface Refund {
  id: number;
  order_id: number;
  order_no: string | null;
  user_id: number;
  user_name: string | null;
  user_email: string | null;
  type: string;
  reason: string;
  description: string | null;
  amount: string;
  status: string;
  admin_reply: string | null;
  tracking_number: string | null;
  tracking_company: string | null;
  created_at: string;
  processed_at: string | null;
}

const statusMap: Record<string, { label: string; color: string }> = {
  pending: { label: '待處理', color: 'bg-yellow-500' },
  processing: { label: '處理中', color: 'bg-blue-500' },
  approved: { label: '已同意', color: 'bg-emerald-500' },
  rejected: { label: '已拒絕', color: 'bg-red-500' },
  completed: { label: '已完成', color: 'bg-gray-500' },
  cancelled: { label: '已取消', color: 'bg-gray-400' },
};

const typeMap: Record<string, string> = {
  refund_only: '僅退款',
  return_refund: '退貨退款',
  exchange: '換貨',
};

const tabs = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待處理' },
  { key: 'processing', label: '處理中' },
  { key: 'approved', label: '已同意' },
  { key: 'completed', label: '已完成' },
  { key: 'rejected', label: '已拒絕' },
];

export default function AdminRefundsPage() {
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all');
  const [stats, setStats] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<Refund | null>(null);
  const [reply, setReply] = useState('');
  const [returnTrackingNo, setReturnTrackingNo] = useState('');
  const [returnTrackingCompany, setReturnTrackingCompany] = useState('');
  const [processing, setProcessing] = useState(false);

  const loadRefunds = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/refunds?status=${activeTab}`);
      const data = await res.json();
      setRefunds(Array.isArray(data.data) ? data.data : []);
      if (data.stats) setStats(data.stats);
    } catch (error) {
      console.error('加載售後列表失敗:', error);
    } finally {
      setLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    loadRefunds();
  }, [loadRefunds]);

  const openDetail = (refund: Refund) => {
    setSelected(refund);
    setReply(refund.admin_reply || '');
    setReturnTrackingNo(refund.tracking_number || '');
    setReturnTrackingCompany(refund.tracking_company || '');
  };

  const handleProcess = async (status: string) => {
    if (!selected) return;
    if (status === 'rejected' && !reply.trim()) {
      window.alert('請填寫回覆說明後再拒絕');
      return;
    }
    setProcessing(true);
    try {
      const res = await fetch('/api/admin/refunds', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selected.id,
          status,
          admin_reply: reply,
          tracking_number: returnTrackingNo,
          tracking_company: returnTrackingCompany,
        }),
      });
      const data = await res.json();
      if (data.success) {
        window.alert('處理成功');
        setSelected(null);
        loadRefunds();
      } else {
        window.alert(data.error || '處理失敗');
      }
    } catch (error) {
      console.error('處理失敗:', error);
      window.alert('處理失敗');
    } finally {
      setProcessing(false);
    }
  };

  const formatDate = (s: string) => (s ? new Date(s).toLocaleString('zh-TW') : '');

  return (
    <AdminLayout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">售後管理</h1>
            <p className="text-muted-foreground">處理用戶退款 / 退換貨申請</p>
          </div>
          <Button variant="outline" onClick={loadRefunds}>
            <RefreshCw className="w-4 h-4 mr-2" />
            刷新
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {[
            { key: 'total', label: '全部申請', icon: RotateCcw },
            { key: 'pending', label: '待處理', icon: Clock },
            { key: 'processing', label: '處理中', icon: Loader2 },
            { key: 'approved', label: '已同意', icon: CheckCircle2 },
            { key: 'completed', label: '已完成', icon: Package },
            { key: 'rejected', label: '已拒絕', icon: XCircle },
          ].map(({ key, label, icon: Icon }) => (
            <Card key={key}>
              <CardContent className="p-4">
                <div className="flex items-center gap-2">
                  <Icon className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">{label}</span>
                </div>
                <p className="text-2xl font-bold mt-1">{stats[key] || 0}</p>
              </CardContent>
            </Card>
          ))}
        </div>

        {/* Tabs */}
        <div className="flex gap-2 flex-wrap">
          {tabs.map((t) => (
            <Button
              key={t.key}
              size="sm"
              variant={activeTab === t.key ? 'default' : 'outline'}
              onClick={() => setActiveTab(t.key)}
            >
              {t.label}
            </Button>
          ))}
        </div>

        {/* Table */}
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>訂單編號</TableHead>
                <TableHead>用戶</TableHead>
                <TableHead>類型</TableHead>
                <TableHead>金額</TableHead>
                <TableHead>原因</TableHead>
                <TableHead>狀態</TableHead>
                <TableHead>申請時間</TableHead>
                <TableHead className="text-right">操作</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8">
                    載入中...
                  </TableCell>
                </TableRow>
              ) : refunds.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                    暫無售後申請
                  </TableCell>
                </TableRow>
              ) : (
                refunds.map((refund) => {
                  const st = statusMap[refund.status] || { label: refund.status, color: 'bg-gray-500' };
                  return (
                    <TableRow key={refund.id}>
                      <TableCell className="font-mono text-sm">
                        {refund.order_no || `#${refund.order_id}`}
                      </TableCell>
                      <TableCell>
                        <div>
                          <p className="font-medium">{refund.user_name || `用戶${refund.user_id}`}</p>
                          <p className="text-xs text-muted-foreground">{refund.user_email}</p>
                        </div>
                      </TableCell>
                      <TableCell className="text-sm">{typeMap[refund.type] || refund.type}</TableCell>
                      <TableCell className="font-medium">HK${refund.amount}</TableCell>
                      <TableCell className="max-w-xs">
                        <p className="text-sm truncate">{refund.reason}</p>
                      </TableCell>
                      <TableCell>
                        <Badge className={`${st.color} text-white`}>{st.label}</Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {formatDate(refund.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button size="sm" variant="outline" onClick={() => openDetail(refund)}>
                          詳情 / 處理
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </Card>
      </div>

      {/* 處理彈窗 */}
      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>售後詳情 - {selected?.order_no || `#${selected?.order_id}`}</DialogTitle>
          </DialogHeader>
          {selected && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-muted-foreground">類型</p>
                  <p className="font-medium">{typeMap[selected.type] || selected.type}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">退款金額</p>
                  <p className="font-medium">HK${selected.amount}</p>
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">申請原因</p>
                <p className="text-sm font-medium">{selected.reason}</p>
                {selected.description && (
                  <p className="text-sm text-muted-foreground mt-1">{selected.description}</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="refund-reply">回覆說明（用戶可見）</Label>
                <Textarea
                  id="refund-reply"
                  placeholder="處理說明 / 拒絕原因 / 退款進度等"
                  value={reply}
                  onChange={(e) => setReply(e.target.value)}
                  rows={3}
                />
              </div>
              {selected.type === 'return_refund' && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-2">
                    <Label htmlFor="return-company">退貨物流公司</Label>
                    <Input
                      id="return-company"
                      value={returnTrackingCompany}
                      onChange={(e) => setReturnTrackingCompany(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="return-no">退貨物流單號</Label>
                    <Input
                      id="return-no"
                      value={returnTrackingNo}
                      onChange={(e) => setReturnTrackingNo(e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              variant="destructive"
              size="sm"
              disabled={processing || selected?.status === 'rejected'}
              onClick={() => handleProcess('rejected')}
            >
              拒絕申請
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={processing || selected?.status === 'approved' || selected?.status === 'completed'}
              onClick={() => handleProcess('approved')}
            >
              同意退款
            </Button>
            <Button
              size="sm"
              disabled={processing || selected?.status === 'completed'}
              onClick={() => handleProcess('completed')}
            >
              退款完成（訂單轉已退款）
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AdminLayout>
  );
}
