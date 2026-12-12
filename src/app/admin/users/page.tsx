/**
 * @fileoverview 用户管理页面
 * @description 后台用户列表、资料查看/编辑、状态管理
 * @module app/admin/users/page
 */

'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ArrowLeft,
  Users,
  Search,
  ChevronLeft,
  ChevronRight,
  Mail,
  Phone,
  Calendar,
  UserX,
  UserCheck,
  Eye,
  Pencil,
  Coins,
} from 'lucide-react';
import { toast } from 'sonner';

interface User {
  id: number;
  email: string;
  phone: string;
  nickname: string;
  role: string;
  points: number;
  status: number | boolean;
  language: string;
  created_at: string;
}

interface UserDetail {
  id: number;
  name: string;
  nickname: string;
  email: string;
  phone: string;
  avatar: string;
  language: string;
  role: string;
  points: number;
  invite_code: string;
  status: number;
  created_at: string;
  updated_at: string;
  stats: {
    orderTotal: number;
    paidTotal: number;
    refundedTotal: number;
    totalSpend: number;
    addressCount: number;
  };
  recentOrders: {
    id: number;
    order_no: string;
    pay_amount: string | number;
    status: string;
    created_at: string;
  }[];
}

export default function UsersManagePage() {
  const [users, setUsers] = useState<User[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const limit = 20;

  // 詳情/編輯彈窗
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({ nickname: '', name: '', phone: '', email: '', points: 0 });

  useEffect(() => {
    loadUsers();
  }, [page, statusFilter]);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
      });

      if (keyword.trim()) {
        params.set('keyword', keyword.trim());
      }
      if (statusFilter !== 'all') {
        params.set('status', statusFilter);
      }

      const res = await fetch(`/api/admin/users?${params}`);
      const data = await res.json();

      setUsers(Array.isArray(data.data) ? data.data : []);
      setTotal(data.total || 0);
    } catch (error) {
      console.error('加载用户失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleStatus = async (id: number, currentStatus: boolean) => {
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: !currentStatus }),
      });

      const data = await res.json();
      if (data.message) {
        setUsers(users.map(u =>
          u.id === id ? { ...u, status: !currentStatus } : u
        ));
        toast.success(currentStatus ? '已禁用該用戶' : '已啟用該用戶');
      }
    } catch (error) {
      console.error('更新状态失败:', error);
      toast.error('更新失敗');
    }
  };

  const openDetail = async (id: number) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetail(null);
    try {
      const res = await fetch(`/api/admin/users/${id}`);
      const data = await res.json();
      if (data.success && data.user) {
        setDetail(data.user);
        setEditForm({
          nickname: data.user.nickname || '',
          name: data.user.name || '',
          phone: data.user.phone || '',
          email: data.user.email || '',
          points: Number(data.user.points || 0),
        });
      } else {
        toast.error(data.error || '獲取用戶資料失敗');
        setDetailOpen(false);
      }
    } catch (error) {
      toast.error('獲取用戶資料失敗');
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSave = async () => {
    if (!detail) return;
    if (!/^$|^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editForm.email.trim())) {
      toast.error('郵箱格式不正確');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/users/${detail.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nickname: editForm.nickname,
          name: editForm.name,
          phone: editForm.phone,
          email: editForm.email,
          points: Number(editForm.points) || 0,
        }),
      });
      const data = await res.json();
      if (data.success) {
        toast.success('用戶資料已更新');
        setDetailOpen(false);
        loadUsers();
      } else {
        toast.error(data.error || '更新失敗');
      }
    } catch (error) {
      toast.error('更新失敗');
    } finally {
      setSaving(false);
    }
  };

  const totalPages = Math.ceil(total / limit);
  const isStatusOn = (u: User) => Boolean(u.status);

  return (
    <div className="min-h-screen bg-muted/20">
      {/* Header */}
      <header className="bg-background border-b sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Button variant="ghost" size="icon" asChild>
                <Link href="/admin">
                  <ArrowLeft className="w-5 h-5" />
                </Link>
              </Button>
              <div>
                <h1 className="text-xl font-bold">用戶管理</h1>
                <p className="text-sm text-muted-foreground">共 {total} 個用戶</p>
              </div>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6">
        <Card>
          <CardHeader className="pb-4">
            <div className="flex flex-col md:flex-row gap-4">
              <div className="flex-1 flex gap-2">
                <Input
                  placeholder="搜索郵箱、暱稱或手機號..."
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadUsers()}
                />
                <Button onClick={loadUsers}>
                  <Search className="w-4 h-4" />
                </Button>
              </div>

              <Select value={statusFilter} onValueChange={v => { setStatusFilter(v); setPage(1); }}>
                <SelectTrigger className="w-[150px]">
                  <SelectValue placeholder="狀態篩選" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">全部狀態</SelectItem>
                  <SelectItem value="active">已啟用</SelectItem>
                  <SelectItem value="inactive">已禁用</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardHeader>

          <CardContent className="p-0">
            {loading ? (
              <div className="text-center py-12 text-muted-foreground">
                載入中...
              </div>
            ) : users.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground">
                <Users className="w-12 h-12 mx-auto mb-4 opacity-50" />
                <p>暫無用戶數據</p>
              </div>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-[60px]">ID</TableHead>
                    <TableHead>用戶信息</TableHead>
                    <TableHead>聯繫方式</TableHead>
                    <TableHead className="w-[100px] text-center">積分</TableHead>
                    <TableHead className="w-[120px]">註冊時間</TableHead>
                    <TableHead className="w-[80px] text-center">狀態</TableHead>
                    <TableHead className="w-[200px]">操作</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.id}>
                      <TableCell className="font-mono text-sm">{user.id}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 bg-muted rounded-full flex items-center justify-center text-muted-foreground">
                            <span className="text-sm font-medium">
                              {(user.nickname || user.email || 'U').charAt(0).toUpperCase()}
                            </span>
                          </div>
                          <div>
                            <p className="font-medium">{user.nickname || user.email?.split('@')[0]}</p>
                            <p className="text-xs text-muted-foreground">
                              {user.role === 'user' ? '普通用戶' : user.role}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm space-y-1">
                          {user.email && (
                            <p className="flex items-center gap-1 text-muted-foreground">
                              <Mail className="w-3 h-3" />
                              {user.email}
                            </p>
                          )}
                          {user.phone && (
                            <p className="flex items-center gap-1 text-muted-foreground">
                              <Phone className="w-3 h-3" />
                              {user.phone}
                            </p>
                          )}
                          {!user.email && !user.phone && (
                            <span className="text-muted-foreground">-</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                          <Coins className="w-3 h-3" />
                          {user.points ?? 0}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-sm text-muted-foreground">
                          <Calendar className="w-3 h-3" />
                          {new Date(user.created_at).toLocaleDateString('zh-TW')}
                        </div>
                      </TableCell>
                      <TableCell className="text-center">
                        <Badge variant={isStatusOn(user) ? 'default' : 'destructive'}>
                          {isStatusOn(user) ? '正常' : '已禁用'}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openDetail(user.id)}
                            className="text-primary"
                          >
                            <Eye className="w-4 h-4 mr-1" />
                            查看
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openDetail(user.id)}
                            className="text-blue-600"
                          >
                            <Pencil className="w-4 h-4 mr-1" />
                            編輯
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleToggleStatus(user.id, isStatusOn(user))}
                            className={isStatusOn(user) ? 'text-destructive' : 'text-green-600'}
                          >
                            {isStatusOn(user) ? (
                              <>
                                <UserX className="w-4 h-4 mr-1" />
                                禁用
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-4 h-4 mr-1" />
                                啟用
                              </>
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}

            {/* 分页 */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-4 border-t">
                <p className="text-sm text-muted-foreground">
                  第 {page} / {totalPages} 頁
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => Math.max(1, p - 1))}
                    disabled={page <= 1}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </main>

      {/* 查看詳情 / 編輯資料彈窗 */}
      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>用戶資料</DialogTitle>
            <DialogDescription>
              查看與編輯用戶基本信息，編輯後點擊「保存」生效。
            </DialogDescription>
          </DialogHeader>

          {detailLoading ? (
            <div className="text-center py-10 text-muted-foreground">載入中...</div>
          ) : detail ? (
            <div className="space-y-5">
              {/* 概覽統計 */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold">{detail.stats.orderTotal}</p>
                  <p className="text-xs text-muted-foreground">訂單總數</p>
                </div>
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold">{detail.stats.paidTotal}</p>
                  <p className="text-xs text-muted-foreground">有效訂單</p>
                </div>
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold">{detail.stats.refundedTotal}</p>
                  <p className="text-xs text-muted-foreground">退款訂單</p>
                </div>
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold">¥{Number(detail.stats.totalSpend).toFixed(2)}</p>
                  <p className="text-xs text-muted-foreground">累計消費</p>
                </div>
                <div className="bg-muted/50 rounded-lg p-3 text-center">
                  <p className="text-lg font-bold">{detail.stats.addressCount}</p>
                  <p className="text-xs text-muted-foreground">收貨地址</p>
                </div>
              </div>

              {/* 只讀信息 */}
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-muted-foreground">用戶 ID</p>
                  <p className="font-mono">#{detail.id}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">邀請碼</p>
                  <p className="font-mono">{detail.invite_code || '-'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">角色</p>
                  <p>{detail.role === 'user' ? '普通用戶' : detail.role}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">註冊時間</p>
                  <p>{new Date(detail.created_at).toLocaleString('zh-TW')}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">語言偏好</p>
                  <p>{detail.language || 'zh-TW'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">狀態</p>
                  <Badge variant={detail.status ? 'default' : 'destructive'}>
                    {detail.status ? '正常' : '已禁用'}
                  </Badge>
                </div>
              </div>

              {/* 可編輯信息 */}
              <div className="border-t pt-4">
                <h4 className="text-sm font-semibold mb-3">編輯資料</h4>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">暱稱</label>
                    <Input
                      value={editForm.nickname}
                      onChange={(e) => setEditForm({ ...editForm, nickname: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">姓名</label>
                    <Input
                      value={editForm.name}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">郵箱</label>
                    <Input
                      type="email"
                      value={editForm.email}
                      onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">手機號</label>
                    <Input
                      value={editForm.phone}
                      onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">積分</label>
                    <Input
                      type="number"
                      min={0}
                      value={editForm.points}
                      onChange={(e) => setEditForm({ ...editForm, points: Number(e.target.value) })}
                    />
                  </div>
                </div>
              </div>

              {/* 最近訂單 */}
              {detail.recentOrders?.length > 0 && (
                <div className="border-t pt-4">
                  <h4 className="text-sm font-semibold mb-3">最近訂單</h4>
                  <div className="space-y-2">
                    {detail.recentOrders.map((o) => (
                      <div key={o.id} className="flex items-center justify-between text-sm bg-muted/40 rounded-lg px-3 py-2">
                        <span className="font-mono">{o.order_no}</span>
                        <span className="text-muted-foreground">¥{Number(o.pay_amount).toFixed(2)}</span>
                        <Badge variant="outline">{o.status}</Badge>
                        <span className="text-xs text-muted-foreground">
                          {new Date(o.created_at).toLocaleDateString('zh-TW')}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={() => setDetailOpen(false)}>取消</Button>
            <Button onClick={handleSave} disabled={saving || !detail}>
              {saving ? '保存中...' : '保存'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
