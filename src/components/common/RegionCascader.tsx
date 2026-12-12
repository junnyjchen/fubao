/**
 * @fileoverview 全球地址級聯選擇器
 * @description 中國大陸（省/市/區）+ 香港/澳門/台灣 + 海外國家/城市
 * 輸出 { province, city, district } 純文本三元組，與 addresses 表列直接兼容。
 * 數據源：china-division（provinces/cities/areas/HK-MO-TW），客戶端動態加載。
 */

'use client';

import { useEffect, useMemo, useState } from 'react';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';

export interface RegionValue {
  province: string;
  city: string;
  district: string;
}

interface RegionCascaderProps {
  value: RegionValue;
  onChange: (v: RegionValue) => void;
}

type Scope = 'mainland' | 'hk' | 'mo' | 'tw' | 'overseas';

const SCOPES: { value: Scope; label: string }[] = [
  { value: 'mainland', label: '中國大陸' },
  { value: 'hk', label: '香港' },
  { value: 'mo', label: '澳門' },
  { value: 'tw', label: '台灣' },
  { value: 'overseas', label: '海外' },
];

/** 常用海外國家/地區（精簡列表 + 其他手動輸入） */
const OVERSEAS_COUNTRIES = [
  '美國', '加拿大', '英國', '法國', '德國', '意大利', '西班牙', '葡萄牙', '荷蘭', '比利時',
  '瑞士', '瑞典', '挪威', '丹麥', '芬蘭', '波蘭', '奧地利', '愛爾蘭', '希臘', '俄羅斯',
  '澳大利亞', '新西蘭', '日本', '韓國', '新加坡', '馬來西亞', '泰國', '越南', '菲律賓',
  '印度尼西亞', '柬埔寨', '緬甸', '老撾', '文萊', '尼泊爾', '印度', '巴基斯坦',
  '斯里蘭卡', '孟加拉國', '阿聯酋', '沙特阿拉伯', '卡塔爾', '科威特', '以色列', '土耳其',
  '埃及', '南非', '肯尼亞', '尼日利亞', '摩洛哥', '巴西', '阿根廷', '墨西哥', '智利',
  '哥倫比亞', '秘魯', '巴拿馬', '古巴', '牙買加', '蒙古國', '哈薩克斯坦', '烏克蘭',
];
const OTHER_COUNTRY = '__other__';

// 數據類型
interface Province { code: string; name: string }
interface City { code: string; name: string; provinceCode: string }
interface Area { code: string; name: string; cityCode: string; provinceCode: string }
type HKMOTW = Record<string, Record<string, string[]>>;

export default function RegionCascader({ value, onChange }: RegionCascaderProps) {
  const [provinces, setProvinces] = useState<Province[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [areas, setAreas] = useState<Area[]>([]);
  const [hkmo, setHkmo] = useState<HKMOTW>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [p, c, a, h] = await Promise.all([
          import('china-division/dist/provinces.json'),
          import('china-division/dist/cities.json'),
          import('china-division/dist/areas.json'),
          import('china-division/dist/HK-MO-TW.json'),
        ]);
        if (cancelled) return;
        setProvinces((p as any).default as Province[]);
        setCities((c as any).default as City[]);
        setAreas((a as any).default as Area[]);
        setHkmo((h as any).default as HKMOTW);
      } catch (e) {
        console.error('地址數據加載失敗', e);
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // 從 value 推斷當前 scope
  const scope = useMemo<Scope>(() => {
    const p = (value.province || '').trim();
    if (p.includes('香港')) return 'hk';
    if (p.includes('澳門')) return 'mo';
    if (p.includes('台灣') || p.includes('台湾')) return 'tw';
    if (p && loaded && provinces.some(x => x.name === p)) return 'mainland';
    if (p) return 'overseas';
    return 'mainland';
  }, [value.province, provinces, loaded]);

  const setScope = (s: Scope) => {
    if (s === 'hk') onChange({ province: '香港特別行政區', city: '', district: '' });
    else if (s === 'mo') onChange({ province: '澳門特別行政區', city: '', district: '' });
    else if (s === 'tw') onChange({ province: '台灣省', city: '', district: '' });
    else if (s === 'mainland') onChange({ province: '', city: '', district: '' });
    else onChange({ province: '', city: '', district: '' });
  };

  // ============ 大陸：省 → 市 → 區 ============
  const mainlandCities = useMemo(() => {
    if (scope !== 'mainland' || !value.province) return [];
    const prov = provinces.find(p => p.name === value.province);
    if (!prov) return [];
    const all = cities.filter(c => c.provinceCode === prov.code);
    const real = all.filter(c => c.name !== '市辖区' && c.name !== '县');
    if (real.length > 0) return real.map(c => ({ code: c.code, name: c.name }));
    // 直轄市：市級直接用省名，區縣取所有「市轄區」下的 areas
    return [{ code: all[0]?.code || '', name: value.province }];
  }, [scope, value.province, provinces, cities]);

  const mainlandAreas = useMemo(() => {
    if (scope !== 'mainland' || !value.province || !value.city) return [];
    const prov = provinces.find(p => p.name === value.province);
    if (!prov) return [];
    if (mainlandCities.length === 1 && mainlandCities[0].name === value.province) {
      // 直轄市：聚合該省全部 areas
      return areas.filter(a => a.provinceCode === prov.code).map(a => a.name);
    }
    const city = cities.find(c => c.provinceCode === prov.code && c.name === value.city);
    if (!city) return [];
    return areas.filter(a => a.cityCode === city.code).map(a => a.name);
  }, [scope, value.province, value.city, provinces, cities, areas, mainlandCities]);

  // 直筒子市（東莞/中山等）：無區縣時 district 走文本輸入
  const isMainlandDistrictText = scope === 'mainland' && !!value.city && mainlandAreas.length === 0;

  // ============ 港澳台：兩級 ============
  const hkData = hkmo['香港特别行政区'] || {};
  const moData = hkmo['澳门特别行政区'] || {};
  const twData = hkmo['台湾省'] || {};
  const sub1 = scope === 'hk' ? Object.keys(hkData)
    : scope === 'mo' ? Object.keys(moData)
    : scope === 'tw' ? Object.keys(twData)
    : [];
  const sub2List = scope === 'hk' ? (hkData[value.city] || [])
    : scope === 'mo' ? (moData[value.city] || [])
    : scope === 'tw' ? (twData[value.city] || [])
    : [];

  const isOverseasOther = scope === 'overseas' && !OVERSEAS_COUNTRIES.includes(value.province) && !!value.province;

  return (
    <div className="space-y-3">
      {/* 區域範圍 */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="space-y-1.5">
          <Label>地區</Label>
          <Select value={scope} onValueChange={v => setScope(v as Scope)}>
            <SelectTrigger>
              <SelectValue placeholder="選擇地區" />
            </SelectTrigger>
            <SelectContent>
              {SCOPES.map(s => (
                <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {scope === 'mainland' && (
          <div className="space-y-1.5">
            <Label>省份</Label>
            <Select
              value={value.province || undefined}
              onValueChange={v => onChange({ province: v, city: '', district: '' })}
            >
              <SelectTrigger>
                <SelectValue placeholder="選擇省份" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {provinces.map(p => (
                  <SelectItem key={p.code} value={p.name}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {(scope === 'hk' || scope === 'mo' || scope === 'tw') && (
          <div className="space-y-1.5">
            <Label>{scope === 'tw' ? '縣市' : '區域'}</Label>
            <Select
              value={value.city || undefined}
              onValueChange={v => onChange({ ...value, city: v, district: '' })}
            >
              <SelectTrigger>
                <SelectValue placeholder={scope === 'tw' ? '選擇縣市' : '選擇區域'} />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {sub1.map(name => (
                  <SelectItem key={name} value={name}>{name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {scope === 'mainland' && value.province && (
          <div className="space-y-1.5">
            <Label>城市</Label>
            <Select
              value={value.city || undefined}
              onValueChange={v => onChange({ ...value, city: v, district: '' })}
            >
              <SelectTrigger>
                <SelectValue placeholder="選擇城市" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {mainlandCities.map(c => (
                  <SelectItem key={c.code || c.name} value={c.name}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {scope === 'mainland' && value.province && value.city && (
          <div className="space-y-1.5">
            <Label>區縣</Label>
            {isMainlandDistrictText ? (
              <Input
                value={value.district}
                onChange={e => onChange({ ...value, district: e.target.value })}
                placeholder="請輸入區縣"
              />
            ) : (
              <Select
                value={value.district || undefined}
                onValueChange={v => onChange({ ...value, district: v })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="選擇區縣" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  {mainlandAreas.map(name => (
                    <SelectItem key={name} value={name}>{name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        )}

        {(scope === 'hk' || scope === 'mo' || scope === 'tw') && value.city && (
          <div className="space-y-1.5">
            <Label>{scope === 'tw' ? '鄉鎮市區' : '分區'}</Label>
            <Select
              value={value.district || undefined}
              onValueChange={v => onChange({ ...value, district: v })}
            >
              <SelectTrigger>
                <SelectValue placeholder={scope === 'tw' ? '選擇鄉鎮市區' : '選擇分區'} />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {sub2List.map(name => (
                  <SelectItem key={name} value={name}>{name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {/* 海外：國家 + 城市（文本） */}
      {scope === 'overseas' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="space-y-1.5">
            <Label>國家/地區</Label>
            <Select
              value={isOverseasOther ? OTHER_COUNTRY : value.province || undefined}
              onValueChange={v => {
                if (v === OTHER_COUNTRY) onChange({ province: '', city: value.city, district: value.district });
                else onChange({ province: v, city: value.city, district: value.district });
              }}
            >
              <SelectTrigger>
                <SelectValue placeholder="選擇國家" />
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {OVERSEAS_COUNTRIES.map(c => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
                <SelectItem value={OTHER_COUNTRY}>其他（手動輸入）</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {(isOverseasOther || !value.province) && (
            <div className="space-y-1.5">
              <Label>國家名稱</Label>
              <Input
                value={isOverseasOther ? value.province : ''}
                onChange={e => onChange({ province: e.target.value, city: value.city, district: value.district })}
                placeholder="請輸入國家/地區名"
              />
            </div>
          )}
          <div className="space-y-1.5">
            <Label>城市</Label>
            <Input
              value={value.city}
              onChange={e => onChange({ ...value, city: e.target.value })}
              placeholder="請輸入城市"
            />
          </div>
          <div className="space-y-1.5">
            <Label>州/省/區</Label>
            <Input
              value={value.district}
              onChange={e => onChange({ ...value, district: e.target.value })}
              placeholder="請輸入州/省/區（可空）"
            />
          </div>
        </div>
      )}
    </div>
  );
}
