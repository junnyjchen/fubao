import { redirect } from 'next/navigation';

/**
 * @fileoverview 免費領取頁（舊入口）
 * @description 舊的 /free 頁面調用的 /api/free-goods 接口不存在（活動數據實際在 /api/free-gifts），
 *              已併入免費送活動頁，此路由重定向，避免直達/收藏舊連結看到空白頁。
 */
export default function FreePage() {
  redirect('/free-gifts');
}
