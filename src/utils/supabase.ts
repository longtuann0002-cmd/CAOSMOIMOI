import { createClient, RealtimeChannel } from '@supabase/supabase-js';
import { mergeContracts, getDeletedContractIds, addDeletedContractIds, isMockContract, pruneContractsDeletedOnCloud, markContractsAsCloudSynced, removeCloudSyncedContractIds } from './contractUtils';
import { RentalContract, Customer, Camera } from '../types';

// Retrieve Supabase environment credentials using safe typing
const metaEnv = (import.meta as any).env || {};
const supabaseUrl = metaEnv.VITE_SUPABASE_URL || '';
const supabaseAnonKey = metaEnv.VITE_SUPABASE_ANON_KEY || '';

// Safely evaluate if Supabase is properly configured in settings
export const isSupabaseConfigured = !!(
  supabaseUrl && 
  supabaseAnonKey && 
  supabaseUrl !== 'YOUR_SUPABASE_URL' &&
  !supabaseUrl.toLowerCase().includes('placeholder') &&
  !supabaseUrl.toLowerCase().includes('your_supabase') &&
  supabaseUrl.startsWith('https://') &&
  supabaseAnonKey.length > 20 &&
  supabaseAnonKey !== 'YOUR_SUPABASE_ANON_KEY_HERE'
);

// Initialize Supabase client
export const supabase = isSupabaseConfigured 
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

const PENDING_SYNC_KEY = 'camlease_pending_supabase_sync';
const DELETED_CAMERAS_KEY = 'camlease_deleted_camera_ids';

export function getDeletedCameraIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_CAMERAS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr.filter((x) => typeof x === 'string'));
    }
  } catch (_) {}
  return new Set();
}

export function addDeletedCameraIds(ids: string[]): void {
  try {
    const set = getDeletedCameraIds();
    for (const id of ids || []) {
      if (id && typeof id === 'string') set.add(id.trim());
    }
    localStorage.setItem(DELETED_CAMERAS_KEY, JSON.stringify(Array.from(set)));
  } catch (_) {}
}

export function mergeCamerasByTimestamp(local: Camera[], cloud: Camera[]): Camera[] {
  const deletedSet = getDeletedCameraIds();
  const map = new Map<string, Camera>();

  for (const c of cloud || []) {
    if (c && c.id && !deletedSet.has(c.id)) {
      map.set(c.id, c);
    }
  }

  for (const c of local || []) {
    if (!c || !c.id || deletedSet.has(c.id)) continue;
    const existing = map.get(c.id);
    if (!existing) {
      map.set(c.id, c);
      continue;
    }
    const localTime = new Date(c.updatedAt || 0).getTime();
    const cloudTime = new Date(existing.updatedAt || 0).getTime();
    // Ưu tiên bản có updatedAt mới hơn; nếu bằng nhau hoặc chưa có updatedAt thì giữ thứ tự/local
    if (localTime >= cloudTime) {
      map.set(c.id, c);
    }
  }

  // Giữ thứ tự từ local trước, sau đó mới đến các máy mới từ cloud
  const ordered: Camera[] = [];
  const seen = new Set<string>();
  for (const c of local || []) {
    if (c && c.id && !deletedSet.has(c.id) && map.has(c.id) && !seen.has(c.id)) {
      ordered.push(map.get(c.id)!);
      seen.add(c.id);
    }
  }
  for (const [id, cam] of map.entries()) {
    if (!seen.has(id)) {
      ordered.push(cam);
      seen.add(id);
    }
  }
  return ordered;
}

// Per-key in-flight mutex to serialize read-modify-write operations on this device
const keyLocks = new Map<string, Promise<any>>();

// Track last seen updated_at & last synced JSON per key to avoid redundant Egress
const lastSeenUpdatedAt = new Map<string, string>();
const lastSyncedSerialized = new Map<string, string>();

function runWithKeyLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = keyLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const tail = next.then(
    () => {
      if (keyLocks.get(key) === tail) keyLocks.delete(key);
    },
    () => {
      if (keyLocks.get(key) === tail) keyLocks.delete(key);
    }
  );
  keyLocks.set(key, tail);
  return next;
}

function getPendingSyncSet(): Set<string> {
  try {
    const raw = localStorage.getItem(PENDING_SYNC_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr.filter((x) => typeof x === 'string'));
    }
  } catch (_) {}
  return new Set();
}

function markPendingSync(key: string): void {
  try {
    const set = getPendingSyncSet();
    set.add(key);
    localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(Array.from(set)));
  } catch (_) {}
}

function clearPendingSync(key: string): void {
  try {
    const set = getPendingSyncSet();
    if (set.delete(key)) {
      localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(Array.from(set)));
    }
  } catch (_) {}
}

export function hasPendingSupabaseSync(key?: string): boolean {
  const set = getPendingSyncSet();
  return key ? set.has(key) : set.size > 0;
}

/**
 * Synchronize data state to Supabase cloud database
 * @param key LocalStorage matched key
 * @param data Array or Object data block to serialize
 * @returns Success status indicator
 */
export async function syncToSupabase(key: string, data: any): Promise<boolean> {
  if (!supabase) return false;
  try {
    const serialized = JSON.stringify(data);
    if (lastSyncedSerialized.get(key) === serialized) {
      return true;
    }

    const updatedAt = new Date().toISOString();
    const { error } = await supabase
      .from('camlease_store')
      .upsert(
        { 
          key, 
          value: serialized, 
          updated_at: updatedAt 
        }, 
        { onConflict: 'key' }
      );
    
    if (error) {
      console.warn(`[Supabase] Sync failed for "${key}":`, error.message);
      return false;
    }
    lastSyncedSerialized.set(key, serialized);
    lastSeenUpdatedAt.set(key, updatedAt);
    clearPendingSync(key);
    return true;
  } catch (err) {
    console.error(`[Supabase] Exception syncing "${key}":`, err);
    return false;
  }
}

/**
 * Fetch synchronized data state from Supabase cloud database
 * @param key LocalStorage matched key
 * @returns Parsed JSON data or null if empty/unavailable
 */
export async function fetchFromSupabase(key: string): Promise<any | null> {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('camlease_store')
      .select('value, updated_at')
      .eq('key', key)
      .maybeSingle(); // Prevents throwing 406 on no records found
    
    if (error) {
      console.warn(`[Supabase] Fetch failed for "${key}":`, error.message);
      return null;
    }
    
    if (data && data.value) {
      if (data.updated_at) lastSeenUpdatedAt.set(key, data.updated_at);
      lastSyncedSerialized.set(key, data.value);
      return JSON.parse(data.value);
    }
  } catch (err) {
    console.error(`[Supabase] Exception fetching "${key}":`, err);
  }
  return null;
}

/**
 * Chỉ tải `value` khi `updated_at` trên Supabase thực sự mới hơn lần cuối đã đọc.
 * Giúp giảm mạnh Egress khi chuyển tab / mở lại app trên điện thoại.
 */
export async function fetchFromSupabaseIfChanged(
  key: string
): Promise<{ changed: boolean; data: any | null }> {
  if (!supabase) return { changed: false, data: null };
  try {
    const knownUpdatedAt = lastSeenUpdatedAt.get(key);
    const { data: meta, error: metaErr } = await supabase
      .from('camlease_store')
      .select('updated_at')
      .eq('key', key)
      .maybeSingle();

    if (metaErr || !meta) {
      return { changed: false, data: null };
    }

    if (knownUpdatedAt && meta.updated_at === knownUpdatedAt) {
      return { changed: false, data: null };
    }

    const parsed = await fetchFromSupabase(key);
    return { changed: parsed !== null, data: parsed };
  } catch (err) {
    console.warn(`[Supabase] fetchFromSupabaseIfChanged failed for "${key}":`, err);
    return { changed: false, data: null };
  }
}

export async function deleteKeyFromSupabase(key: string): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { error } = await supabase.from('camlease_store').delete().eq('key', key);
    if (error) return false;
    lastSeenUpdatedAt.delete(key);
    lastSyncedSerialized.delete(key);
    return true;
  } catch (_) {
    return false;
  }
}

async function fetchRowWithVersion(
  key: string
): Promise<{ exists: boolean; value: any | null; updatedAt: string | null; error: boolean }> {
  if (!supabase) return { exists: false, value: null, updatedAt: null, error: true };
  try {
    const { data, error } = await supabase
      .from('camlease_store')
      .select('value, updated_at')
      .eq('key', key)
      .maybeSingle();

    if (error) {
      console.warn(`[Supabase] Versioned fetch failed for "${key}":`, error.message);
      return { exists: false, value: null, updatedAt: null, error: true };
    }

    if (!data) {
      return { exists: false, value: null, updatedAt: null, error: false };
    }

    let parsed = null;
    if (data.value) {
      try {
        parsed = JSON.parse(data.value);
      } catch (_) {
        parsed = null;
      }
    }
    return {
      exists: true,
      value: parsed,
      updatedAt: data.updated_at || null,
      error: false
    };
  } catch (err) {
    console.error(`[Supabase] Exception versioned fetch "${key}":`, err);
    return { exists: false, value: null, updatedAt: null, error: true };
  }
}

/**
 * Đồng bộ danh sách ID đơn đã xóa (Tombstones) lên Supabase để chống khôi phục đơn đã xóa giữa PC và Điện thoại.
 */
export async function syncDeletedIdsToSupabase(deletedIds: string[]): Promise<boolean> {
  if (!supabase) return false;
  return runWithKeyLock('deleted_contracts', async () => {
    try {
      const cleanLocal = (deletedIds || []).filter(
        (id) => typeof id === 'string' && id.trim() && !id.trim().toUpperCase().startsWith('HD-')
      );
      const cloudDeleted = await fetchFromSupabase('deleted_contracts');
      const mergedSet = new Set<string>(cleanLocal);
      if (Array.isArray(cloudDeleted)) {
        for (const id of cloudDeleted) {
          if (typeof id === 'string' && id.trim() && !id.trim().toUpperCase().startsWith('HD-')) {
            mergedSet.add(id.trim());
          }
        }
      }
      const mergedArr = Array.from(mergedSet);
      addDeletedContractIds(mergedArr);

      const { error } = await supabase
        .from('camlease_store')
        .upsert(
          {
            key: 'deleted_contracts',
            value: JSON.stringify(mergedArr),
            updated_at: new Date().toISOString()
          },
          { onConflict: 'key' }
        );

      if (error) {
        console.warn('[Supabase] syncDeletedIds failed:', error.message);
        markPendingSync('deleted_contracts');
        return false;
      }
      clearPendingSync('deleted_contracts');
      return true;
    } catch (err) {
      console.error('[Supabase] Exception in syncDeletedIds:', err);
      markPendingSync('deleted_contracts');
      return false;
    }
  });
}

export async function fetchDeletedIdsFromSupabase(): Promise<string[] | null> {
  const data = await fetchFromSupabase('deleted_contracts');
  if (Array.isArray(data)) {
    return data.filter((id) => typeof id === 'string' && !id.toUpperCase().startsWith('HD-'));
  }
  return null;
}

/**
 * Đồng bộ hợp đồng lên Supabase AN TOÀN TUYỆT ĐỐI (Chống lưu đè & Chống xung đột đa thiết bị):
 * - Khóa tuần tự theo key trên thiết bị hiện tại (tránh 2 request chạy đè nhau).
 * - Đọc phiên bản `updated_at` trên Supabase, gộp thông minh với tombstones, và cập nhật có điều kiện (CAS).
 * - Nếu thiết bị khác vừa ghi trong lúc đang xử lý, tự động đọc lại + gộp lại (tối đa 3 lần).
 * - Nếu rớt mạng, đánh dấu vào hàng đợi pending để tự động đẩy lại khi có mạng.
 */
export async function safeSyncContractsToSupabase(
  contracts: RentalContract[]
): Promise<{ success: boolean; mergedContracts: RentalContract[] }> {
  if (!supabase) return { success: false, mergedContracts: contracts };

  return runWithKeyLock('contracts', async () => {
    const MAX_ATTEMPTS = 3;
    let latestMerged = contracts;

    try {
      // Kéo tombstones từ Supabase CHỈ KHI có thay đổi (tiết kiệm Egress)
      const deletedCheck = await fetchFromSupabaseIfChanged('deleted_contracts');
      if (deletedCheck.changed && Array.isArray(deletedCheck.data) && deletedCheck.data.length > 0) {
        addDeletedContractIds(deletedCheck.data);
      }
      const deletedSet = getDeletedContractIds();

      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const row = await fetchRowWithVersion('contracts');
        if (row.error) {
          markPendingSync('contracts');
          return { success: false, mergedContracts: latestMerged };
        }

        let finalContracts = (contracts || []).filter(
          (c) => c && c.id && !deletedSet.has(c.id) && !isMockContract(c)
        );

        if (row.exists && Array.isArray(row.value)) {
          const cleanCloud = row.value.filter(
            (c: any) => c && c.id && !deletedSet.has(c.id) && !isMockContract(c)
          );
          finalContracts = pruneContractsDeletedOnCloud(finalContracts, cleanCloud);
          const { merged } = mergeContracts(finalContracts, cleanCloud);
          finalContracts = merged;
        }

        latestMerged = finalContracts;
        const nextUpdatedAt = new Date().toISOString();
        const serialized = JSON.stringify(finalContracts);

        if (!row.exists || !row.updatedAt) {
          const { error } = await supabase
            .from('camlease_store')
            .upsert(
              {
                key: 'contracts',
                value: serialized,
                updated_at: nextUpdatedAt
              },
              { onConflict: 'key' }
            );

          if (error) {
            console.warn('[Supabase] safeSyncContracts upsert failed:', error.message);
            markPendingSync('contracts');
            return { success: false, mergedContracts: latestMerged };
          }

          lastSeenUpdatedAt.set('contracts', nextUpdatedAt);
          lastSyncedSerialized.set('contracts', serialized);
          markContractsAsCloudSynced(finalContracts);
          clearPendingSync('contracts');
          return { success: true, mergedContracts: finalContracts };
        }

        // Cập nhật có điều kiện theo updated_at để chống ghi đè khi PC & Mobile cùng lên đơn
        const { data: updatedRows, error } = await supabase
          .from('camlease_store')
          .update({
            value: serialized,
            updated_at: nextUpdatedAt
          })
          .eq('key', 'contracts')
          .eq('updated_at', row.updatedAt)
          .select('key');

        if (error) {
          console.warn('[Supabase] safeSyncContracts CAS update failed:', error.message);
          markPendingSync('contracts');
          return { success: false, mergedContracts: latestMerged };
        }

        if (updatedRows && updatedRows.length > 0) {
          lastSeenUpdatedAt.set('contracts', nextUpdatedAt);
          lastSyncedSerialized.set('contracts', serialized);
          markContractsAsCloudSynced(finalContracts);
          clearPendingSync('contracts');
          return { success: true, mergedContracts: finalContracts };
        }

        // Có thiết bị khác vừa cập nhật đúng lúc này -> chờ nhẹ rồi đọc-gộp lại
        await new Promise((r) => setTimeout(r, 80 + Math.floor(Math.random() * 80)));
      }

      // Sau 3 lần xung đột liên tiếp, fallback upsert bản merge mới nhất
      const fallbackRow = await fetchRowWithVersion('contracts');
      let fallbackMerged = latestMerged;
      if (!fallbackRow.error && fallbackRow.exists && Array.isArray(fallbackRow.value)) {
        const cleanCloud = fallbackRow.value.filter(
          (c: any) => c && c.id && !deletedSet.has(c.id) && !isMockContract(c)
        );
        fallbackMerged = mergeContracts(latestMerged, cleanCloud).merged;
      }

      const { error: fallbackErr } = await supabase
        .from('camlease_store')
        .upsert(
          {
            key: 'contracts',
            value: JSON.stringify(fallbackMerged),
            updated_at: new Date().toISOString()
          },
          { onConflict: 'key' }
        );

      if (fallbackErr) {
        markPendingSync('contracts');
        return { success: false, mergedContracts: fallbackMerged };
      }

      clearPendingSync('contracts');
      return { success: true, mergedContracts: fallbackMerged };
    } catch (err) {
      console.error('[Supabase] Exception in safeSyncContracts:', err);
      markPendingSync('contracts');
      return { success: false, mergedContracts: latestMerged };
    }
  });
}

/**
 * Xóa hợp đồng an toàn trên Supabase:
 * Lưu tombstones trước, sau đó đọc-lọc-gộp để không làm mất đơn mới của thiết bị khác vừa tạo.
 */
export async function safeDeleteContractsOnSupabase(
  remainingLocalContracts: RentalContract[],
  deletedIds: string[]
): Promise<{ success: boolean; mergedContracts: RentalContract[] }> {
  if (!supabase) return { success: false, mergedContracts: remainingLocalContracts };

  removeCloudSyncedContractIds(deletedIds);
  await syncDeletedIdsToSupabase(deletedIds);

  return runWithKeyLock('contracts', async () => {
    try {
      const deletedSet = getDeletedContractIds();
      const row = await fetchRowWithVersion('contracts');
      let finalContracts = (remainingLocalContracts || []).filter(
        (c) => c && c.id && !deletedSet.has(c.id) && !isMockContract(c)
      );

      if (!row.error && row.exists && Array.isArray(row.value)) {
        const cleanCloud = row.value.filter(
          (c: any) => c && c.id && !deletedSet.has(c.id) && !isMockContract(c)
        );
        finalContracts = mergeContracts(finalContracts, cleanCloud).merged;
      }

      const nextUpdatedAt = new Date().toISOString();
      const serialized = JSON.stringify(finalContracts);
      const { error } = await supabase
        .from('camlease_store')
        .upsert(
          {
            key: 'contracts',
            value: serialized,
            updated_at: nextUpdatedAt
          },
          { onConflict: 'key' }
        );

      if (error) {
        console.warn('[Supabase Delete Sync] Error:', error.message);
        markPendingSync('contracts');
        return { success: false, mergedContracts: remainingLocalContracts };
      }

      lastSeenUpdatedAt.set('contracts', nextUpdatedAt);
      lastSyncedSerialized.set('contracts', serialized);
      markContractsAsCloudSynced(finalContracts);
      clearPendingSync('contracts');
      return { success: true, mergedContracts: finalContracts };
    } catch (err) {
      console.error('[Supabase Delete Sync] Exception:', err);
      markPendingSync('contracts');
      return { success: false, mergedContracts: remainingLocalContracts };
    }
  });
}

/**
 * Đồng bộ khách hàng an toàn (Merge theo ID, chống ghi đè giữa các thiết bị).
 */
export async function safeSyncCustomersToSupabase(customers: Customer[]): Promise<boolean> {
  if (!supabase) return false;
  return runWithKeyLock('customers', async () => {
    try {
      const cloudCustomers = await fetchFromSupabase('customers');
      const map = new Map<string, Customer>();
      if (Array.isArray(cloudCustomers)) {
        for (const c of cloudCustomers) {
          if (c && c.id && !['cust-1', 'cust-2', 'cust-3', 'cust-4'].includes(c.id)) {
            map.set(c.id, c);
          }
        }
      }
      for (const c of customers || []) {
        if (c && c.id && !['cust-1', 'cust-2', 'cust-3', 'cust-4'].includes(c.id)) {
          const prev = map.get(c.id);
          if (!prev) {
            map.set(c.id, c);
          } else {
            map.set(c.id, {
              ...prev,
              ...c,
              rentalCount: Math.max(prev.rentalCount || 0, c.rentalCount || 0),
              totalSpent: Math.max(prev.totalSpent || 0, c.totalSpent || 0)
            });
          }
        }
      }

      const merged = Array.from(map.values());
      const ok = await syncToSupabase('customers', merged);
      if (!ok) markPendingSync('customers');
      return ok;
    } catch (err) {
      console.warn('[Supabase] safeSyncCustomers failed:', err);
      markPendingSync('customers');
      return false;
    }
  });
}

/**
 * Đồng bộ thiết bị an toàn (Merge theo ID & updatedAt, chống ghi đè thiết bị mới từ máy khác).
 */
export async function safeSyncCamerasToSupabase(cameras: Camera[]): Promise<boolean> {
  if (!supabase) return false;
  return runWithKeyLock('cameras', async () => {
    try {
      const deletedCheck = await fetchFromSupabaseIfChanged('deleted_cameras');
      if (deletedCheck.changed && Array.isArray(deletedCheck.data) && deletedCheck.data.length > 0) {
        addDeletedCameraIds(deletedCheck.data);
      }

      const cloudCameras = await fetchFromSupabase('cameras');
      const merged = Array.isArray(cloudCameras)
        ? mergeCamerasByTimestamp(cameras || [], cloudCameras)
        : (cameras || []).filter((c) => c && c.id && !getDeletedCameraIds().has(c.id));

      const ok = await syncToSupabase('cameras', merged);
      if (!ok) markPendingSync('cameras');
      return ok;
    } catch (err) {
      console.warn('[Supabase] safeSyncCameras failed:', err);
      markPendingSync('cameras');
      return false;
    }
  });
}

export async function safeDeleteCameraOnSupabase(
  remainingCameras: Camera[],
  deletedCameraId: string
): Promise<boolean> {
  if (!supabase) return false;
  addDeletedCameraIds([deletedCameraId]);
  return runWithKeyLock('cameras', async () => {
    try {
      const cloudDeleted = await fetchFromSupabase('deleted_cameras');
      if (Array.isArray(cloudDeleted)) {
        addDeletedCameraIds(cloudDeleted);
      }
      await syncToSupabase('deleted_cameras', Array.from(getDeletedCameraIds()));

      const cloudCameras = await fetchFromSupabase('cameras');
      const merged = Array.isArray(cloudCameras)
        ? mergeCamerasByTimestamp(remainingCameras || [], cloudCameras)
        : (remainingCameras || []).filter((c) => c && c.id && !getDeletedCameraIds().has(c.id));

      const ok = await syncToSupabase('cameras', merged);
      if (!ok) markPendingSync('cameras');
      return ok;
    } catch (err) {
      console.warn('[Supabase] safeDeleteCamera failed:', err);
      markPendingSync('cameras');
      return false;
    }
  });
}

/**
 * Đẩy lại các thay đổi đang chờ (khi thiết bị vừa có mạng trở lại).
 */
export async function flushPendingSupabaseSyncs(state: {
  contracts: RentalContract[];
  customers: Customer[];
  cameras: Camera[];
}): Promise<{ flushedContracts: boolean; mergedContracts?: RentalContract[] }> {
  if (!supabase || !hasPendingSupabaseSync()) {
    return { flushedContracts: false };
  }

  const pending = getPendingSyncSet();
  let flushedContracts = false;
  let mergedContracts: RentalContract[] | undefined;

  if (pending.has('deleted_contracts')) {
    await syncDeletedIdsToSupabase(Array.from(getDeletedContractIds()));
  }

  if (pending.has('contracts')) {
    const res = await safeSyncContractsToSupabase(state.contracts);
    if (res.success) {
      flushedContracts = true;
      mergedContracts = res.mergedContracts;
    }
  }

  if (pending.has('customers')) {
    await safeSyncCustomersToSupabase(state.customers);
  }

  if (pending.has('cameras')) {
    await safeSyncCamerasToSupabase(state.cameras);
  }

  return { flushedContracts, mergedContracts };
}

/**
 * Lắng nghe thay đổi thời gian thực từ Supabase Realtime
 * Giúp mọi thiết bị (máy tính, điện thoại) tự động nhận đơn mới ngay lập tức
 */
export function subscribeToSupabaseChanges(
  onUpdate: (key: string, data: any) => void
): () => void {
  if (!supabase) return () => {};

  let channel: RealtimeChannel | null = null;
  try {
    channel = supabase
      .channel('camlease_store_realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'camlease_store'
        },
        (payload: any) => {
          const newRow = payload?.new;
          if (newRow && newRow.key && newRow.value) {
            if (newRow.updated_at) lastSeenUpdatedAt.set(newRow.key, newRow.updated_at);
            lastSyncedSerialized.set(newRow.key, newRow.value);
            try {
              const parsed = JSON.parse(newRow.value);
              onUpdate(newRow.key, parsed);
            } catch (e) {
              console.warn('[Supabase Realtime] Parse error:', e);
            }
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          console.log('[Supabase Realtime] Connected successfully');
        }
      });
  } catch (err) {
    console.warn('[Supabase Realtime] Subscribe failed:', err);
  }

  return () => {
    if (channel && supabase) {
      supabase.removeChannel(channel);
    }
  };
}
