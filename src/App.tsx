import React, { Component, useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Camera, RentalContract, Customer, Expense, ContractStatus } from './types';
import {
  loadStoredData,
  saveStoredData,
  cleanSystemNote,
  INITIAL_CAMERAS,
  INITIAL_CUSTOMERS,
  INITIAL_CONTRACTS,
  INITIAL_EXPENSES
} from './utils/mockData';
import {
  isSupabaseConfigured,
  syncToSupabase,
  fetchFromSupabase,
  fetchFromSupabaseIfChanged,
  deleteKeyFromSupabase,
  safeSyncContractsToSupabase,
  safeDeleteContractsOnSupabase,
  syncDeletedIdsToSupabase,
  fetchDeletedIdsFromSupabase,
  safeSyncCustomersToSupabase,
  safeSyncCamerasToSupabase,
  safeDeleteCameraOnSupabase,
  mergeCamerasByTimestamp,
  addDeletedCameraIds,
  getDeletedCameraIds,
  flushPendingSupabaseSyncs,
  hasPendingSupabaseSync,
  subscribeToSupabaseChanges
} from './utils/supabase';
import { formatDMY } from './utils/dateUtils';
import { sendOrderCreatedNotification, checkAndTriggerMorningBriefing, showPushNotification, updateAppBadge, clearAppBadge } from './utils/pushNotification';
import { broadcastToAllDevices, listenToCrossDeviceAlerts, initFirebaseMessaging, syncContractsToCloud, registerDeviceFCMToken, fetchFullContractsFromFirestore, safeSyncContractsToFirestore, forceSyncContractsToFirestore, syncDataToFirestore, fetchDataFromFirestore, subscribeToFirestoreDoc } from './utils/firebasePush';
import { matchContract, matchCamera, matchCustomer } from './utils/searchUtils';
import { compressImageFile } from './utils/imageUtils';
import { deduplicateContracts, generateNextContractCode, mergeContracts, addDeletedContractIds, removeDeletedContractIds, getDeletedContractIds, isMockContract, KNOWN_MOCK_CONTRACT_IDS, pruneContractsDeletedOnCloud, markContractsAsCloudSynced } from './utils/contractUtils';
import { enrichContractConsignmentItems } from './utils/consignmentUtils';
import {
  AppUserProfile,
  loginWithFirebase,
  loginWithGoogleFirebase,
  logoutFirebase,
  subscribeFirebaseAuth,
  changeOwnPasswordFirebase,
  updateOwnProfileInFirestore,
  fetchAllUsersFromFirestore,
  sendPasswordResetForEmail,
  getAdminBootstrapStatus,
  callAdminUsersApi,
  translateFirebaseAuthError
} from './utils/firebaseAuth';

/**
 * Hợp nhất thông minh danh sách cameras theo `updatedAt` (chống thiết bị cũ ghi đè thiết bị vừa sửa).
 */
function mergeCameras(local: Camera[], cloud: Camera[]): Camera[] {
  return mergeCamerasByTimestamp(local, cloud);
}


// Component imports
import BookingCalendar from './components/BookingCalendar';
import ContractManager from './components/ContractManager';
import EquipmentTracker from './components/EquipmentTracker';
import RevenueDashboard from './components/RevenueDashboard';
import CustomerManager from './components/CustomerManager';
import ExpenseTracker from './components/ExpenseTracker';
import NotificationCenter from './components/NotificationCenter';
import { ToastContainer, Toast as ToastType } from './components/ToastNotification';

// Icons
import {
  Calendar,
  FileText,
  Camera as CameraIcon,
  TrendingUp,
  Users,
  DollarSign,
  CameraOff,
  Aperture,
  Film,
  Sparkles,
  Smile,
  Upload,
  Edit3,
  Check,
  X,
  Image as ImageIcon,
  LogOut,
  Lock,
  Key,
  User,
  UserPlus,
  Eye,
  EyeOff,
  UserCheck,
  Settings,
  ShieldCheck,
  UserMinus,
  Pencil,
  ChevronRight,
  Database,
  Download,
  RefreshCw,
  Trash2,
  Save,
  FileDown,
  FileUp,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Bell,
  Palette,
  ChevronDown,
  Plus,
  Cloud
} from 'lucide-react';

const PRESET_AVATARS = [
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=120&h=120&fit=crop&crop=faces',
  'https://images.unsplash.com/photo-1539571696357-5a69c17a67c6?w=120&h=120&fit=crop&crop=faces'
];

interface TabErrorBoundaryProps {
  children: React.ReactNode;
  tabName: string;
}

interface TabErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

// Graceful Error Boundary for Tab Switching
class TabErrorBoundary extends Component<TabErrorBoundaryProps, TabErrorBoundaryState> {
  state: TabErrorBoundaryState = { hasError: false, error: null };
  props: TabErrorBoundaryProps;
  setState!: (state: Partial<TabErrorBoundaryState>) => void;

  constructor(props: TabErrorBoundaryProps) {
    super(props);
    this.props = props;
  }

  static getDerivedStateFromError(error: Error): TabErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Tab render error in', this.props.tabName, error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-white rounded-2xl p-6 sm:p-8 text-center border border-rose-200 shadow-sm space-y-3 my-4">
          <div className="w-12 h-12 bg-rose-50 text-rose-600 rounded-full flex items-center justify-center mx-auto text-xl font-bold">
            ⚠️
          </div>
          <h3 className="text-base sm:text-lg font-black text-gray-900">
            Đã xảy ra lỗi khi hiển thị mục này
          </h3>
          <p className="text-xs sm:text-sm text-gray-500 max-w-md mx-auto">
            {this.state.error?.message || 'Có lỗi kết nối dữ liệu. Vui lòng bấm nút dưới đây để làm mới.'}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, error: null });
              window.location.reload();
            }}
            className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs sm:text-sm rounded-xl transition shadow-xs cursor-pointer"
          >
            Làm mới trang
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  // Authentication & Users State (Powered by Firebase Auth + Firestore)
  const [registeredUsers, setRegisteredUsers] = useState<AppUserProfile[]>([]);
  const [currentUser, setCurrentUser] = useState<AppUserProfile | null>(null);
  const [authInitializing, setAuthInitializing] = useState(true);
  const [authLoading, setAuthLoading] = useState(false);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [failedLoginAttempts, setFailedLoginAttempts] = useState(0);
  const [loginLockedUntil, setLoginLockedUntil] = useState(0);

  // Authentication Input States
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');

  // First-time Admin Bootstrap States (Only active if no admin exists in Firebase)
  const [bootstrapFullName, setBootstrapFullName] = useState('Quản trị viên');
  const [bootstrapUsername, setBootstrapUsername] = useState('admin');
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [bootstrapConfirm, setBootstrapConfirm] = useState('');
  const [bootstrapError, setBootstrapError] = useState('');

  // Dropdown / Modal Controls for Profile & Account Administration
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [sidebarDropdownOpen, setSidebarDropdownOpen] = useState(false);
  const [settingsExpanded, setSettingsExpanded] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [showManageUsersModal, setShowManageUsersModal] = useState(false);
  const [showChangeAvatarModal, setShowChangeAvatarModal] = useState(false);
  const [selectedAvatarUrl, setSelectedAvatarUrl] = useState('');

  // Edit Current User Profile States
  const [showEditProfileModal, setShowEditProfileModal] = useState(false);
  const [editProfileFullName, setEditProfileFullName] = useState('');
  const [editProfileUsername, setEditProfileUsername] = useState('');
  const [editProfileAvatar, setEditProfileAvatar] = useState('');
  const [editProfilePassword, setEditProfilePassword] = useState('');
  const [editProfileError, setEditProfileError] = useState('');

  // Edit Staff in Admin Manage Users Modal
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);

  // Backup & Snapshot States
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [snapshots, setSnapshots] = useState<any[]>(() =>
    loadStoredData('camlease_snapshots', [])
  );
  const [newSnapshotName, setNewSnapshotName] = useState('');
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Forgot Password States
  const [showForgotPasswordModal, setShowForgotPasswordModal] = useState(false);
  const [forgotUsername, setForgotUsername] = useState('');
  const [forgotFullName, setForgotFullName] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState('');
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);
  const [forgotError, setForgotError] = useState('');
  const [forgotSuccess, setForgotSuccess] = useState('');

  // Users Form states
  const [newStaffUser, setNewStaffUser] = useState({ username: '', password: '', fullName: '', role: 'staff' });
  const [staffError, setStaffError] = useState('');
  
  // Change password form states
  const [changePasswordState, setChangePasswordState] = useState({ oldPassword: '', newPassword: '', confirmPassword: '' });
  const [changePasswordError, setChangePasswordError] = useState('');
  const [changePasswordSuccess, setChangePasswordSuccess] = useState('');

  // Load states from localStorage or use rich mock dataset
  const [cameras, setCameras] = useState<Camera[]>(() => {
    const base = loadStoredData('cameras', INITIAL_CAMERAS) as Camera[];
    // Áp dụng patch khôi phục thiết bị một lần (nếu có) — dùng khi cần recovery thủ công
    try {
      const patchRaw = localStorage.getItem('camlease_camera_patch');
      if (patchRaw) {
        const patch = JSON.parse(patchRaw) as { remove?: string[]; add?: Camera[] };
        localStorage.removeItem('camlease_camera_patch'); // Xóa patch sau khi áp dụng
        let result = [...base];
        // Xóa các thiết bị theo id hoặc tên
        if (patch.remove && Array.isArray(patch.remove)) {
          const removeSet = new Set(patch.remove);
          result = result.filter(c => !removeSet.has(c.id) && !removeSet.has(c.name));
        }
        // Thêm thiết bị mới (chỉ nếu chưa có id trùng)
        if (patch.add && Array.isArray(patch.add)) {
          const existingIds = new Set(result.map(c => c.id));
          patch.add.forEach(c => { if (c && c.id && !existingIds.has(c.id)) result.push(c); });
        }
        // Lưu ngay vào localStorage để loadInitialData đọc được đúng dữ liệu
        localStorage.setItem('cameras', JSON.stringify(result));
        console.log(`[Camera Patch] Đã áp dụng: ${result.length} thiết bị sau patch.`);
        return result;
      }
    } catch (e) {
      console.warn('[Camera Patch] Lỗi khi áp dụng patch:', e);
    }
    return base;
  });

  const [contracts, setContracts] = useState<RentalContract[]>(() => {
    const loaded = loadStoredData('contracts', INITIAL_CONTRACTS);
    const deletedSet = getDeletedContractIds();
    const cleanContracts = (loaded || []).filter(c => 
      c && c.id && 
      !deletedSet.has(c.id) && 
      !deletedSet.has((c.contractCode || '').trim().toUpperCase()) &&
      !isMockContract(c)
    );
    const { deduplicated } = deduplicateContracts(cleanContracts);
    return deduplicated;
  });
  const [customers, setCustomers] = useState<Customer[]>(() => {
    const loaded = loadStoredData('customers', INITIAL_CUSTOMERS);
    // Loại bỏ các khách hàng mẫu nếu không có hợp đồng thật
    return (loaded || []).filter(c => c && c.id && !['cust-1', 'cust-2', 'cust-3', 'cust-4'].includes(c.id));
  });
  const [expenses, setExpenses] = useState<Expense[]>(() => {
    const loaded = loadStoredData('expenses', INITIAL_EXPENSES) || [];
    return loaded.filter(e => e && e.id && !e.id.startsWith('mock-exp-') && !/^exp-[1-9]$/.test(e.id));
  });

  // Always-fresh refs so async/batched handlers never read stale or empty arrays
  const contractsRef = useRef<RentalContract[]>(contracts);
  contractsRef.current = contracts;
  const customersRef = useRef<Customer[]>(customers);
  customersRef.current = customers;
  const camerasRef = useRef<Camera[]>(cameras);
  camerasRef.current = cameras;
  const skipNextContractEffectSyncRef = useRef(false);
  const skipNextCameraEffectSyncRef = useRef(false);
  const skipNextCustomerEffectSyncRef = useRef(false);
  const skipNextExpenseEffectSyncRef = useRef(false);

  // Active view tab state (default to 'calendar' as shown in screenshot)
  const [activeTab, setActiveTab] = useState<'calendar' | 'contracts' | 'equipment' | 'revenue' | 'customers' | 'expenses'>('calendar');

  // Modern Sidebar Collapsible State (remembered in localStorage)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    return localStorage.getItem('camlease_sidebar_collapsed') === 'true';
  });

  const toggleSidebar = () => {
    setSidebarCollapsed(prev => {
      const next = !prev;
      localStorage.setItem('camlease_sidebar_collapsed', String(next));
      return next;
    });
  };

  // Modern Spotlight Search State
  const [headerSearchQuery, setHeaderSearchQuery] = useState('');
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [searchFilterTab, setSearchFilterTab] = useState<'all' | 'contracts' | 'equipment' | 'customers'>('all');
  const [contractManagerSearch, setContractManagerSearch] = useState('');
  const [equipmentTrackerSearch, setEquipmentTrackerSearch] = useState('');
  const [customerManagerSearch, setCustomerManagerSearch] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchModalOpen(prev => !prev);
      }
      if (e.key === 'Escape') {
        setIsSearchModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (isSearchModalOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 60);
    }
  }, [isSearchModalOpen]);

  // Toasts state & actions
  const [toasts, setToasts] = useState<ToastType[]>([]);

  const addToast = (title: string, type: 'success' | 'info' | 'warning' | 'error' = 'success', description?: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    setToasts(prev => [...prev, { id, title, type, description }]);
  };

  const removeToast = (id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  };

  // Logo & Branding customization states
  const [logoText, setLogoText] = useState<string>(() =>
    loadStoredData('logoText', 'TIỆM ẢNH NHÀ CAOS')
  );
  const [logoFontSize, setLogoFontSize] = useState<number>(() =>
    loadStoredData('logoFontSize', 15.5)
  );
  const [logoSubtitle, setLogoSubtitle] = useState<string>(() =>
    loadStoredData('logoSubtitle', 'CHO THUÊ MÁY ẢNH GIÁ RẺ')
  );
  const [logoSubtitleCase, setLogoSubtitleCase] = useState<'lowercase' | 'uppercase' | 'normal'>(() =>
    loadStoredData('logoSubtitleCase', 'lowercase')
  );
  const [logoSubtitleFontSize, setLogoSubtitleFontSize] = useState<number>(() =>
    loadStoredData('logoSubtitleFontSize', 9)
  );
  const [logoIconType, setLogoIconType] = useState<'camera' | 'aperture' | 'film' | 'sparkles' | 'smile' | 'image' | 'upload'>(() =>
    loadStoredData('logoIconType', 'upload')
  );
  const [logoIconColor, setLogoIconColor] = useState<string>(() =>
    loadStoredData('logoIconColor', '#ea580c')
  );
  const [logoBase64, setLogoBase64] = useState<string>(() => {
    const stored = loadStoredData('logoBase64', '');
    return stored || '/logocaos.png';
  });
  const [accountSectionTitle, setAccountSectionTitle] = useState<string>(() =>
    loadStoredData('accountSectionTitle', 'Tài khoản')
  );
  const [showLogoModal, setShowLogoModal] = useState<boolean>(false);
  const [loaded, setLoaded] = useState(false);

  // System date always tracks the real-time international calendar
  const [systemDate, setSystemDate] = useState<string>(
    () => new Date().toLocaleDateString('sv') // YYYY-MM-DD real-time today
  );

  // Currently focused date highlights (Default to today's real-time date)
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const loadedContracts = loadStoredData('contracts', INITIAL_CONTRACTS) as RentalContract[];
    const todayStr = new Date().toLocaleDateString('sv'); // real-time YYYY-MM-DD
    if (!loadedContracts || loadedContracts.length === 0) {
      return todayStr;
    }
    const systemTime = new Date(todayStr).getTime();
    let closestDate = todayStr;
    let minDiff = Infinity;

    loadedContracts.forEach((c: RentalContract) => {
      [c.startDate, c.endDate].forEach(dStr => {
        if (!dStr) return;
        const dTime = new Date(dStr).getTime();
        if (isNaN(dTime)) return;
        const diff = Math.abs(dTime - systemTime);
        if (diff < minDiff) {
          minDiff = diff;
          closestDate = dStr;
        }
      });
    });

    return closestDate;
  });

  const morningBriefingCheckedRef = useRef(false);

  // 9:00 AM Daily Morning Operations Briefing Scheduler (Client Local Fallback)
  // Note: Central broadcast to all phones is handled by Vercel Cloud Cron at 9:00 AM.
  // Client only checks locally once upon loading, without blasting all devices.
  useEffect(() => {
    if (!loaded) return;

    if (!morningBriefingCheckedRef.current) {
      morningBriefingCheckedRef.current = true;
      checkAndTriggerMorningBriefing(contracts, systemDate, false);
    }

    const now = new Date();
    const target = new Date();
    target.setHours(9, 0, 0, 0);
    if (now.getTime() >= target.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    const msUntil9AM = target.getTime() - now.getTime();
    const timer = setTimeout(() => {
      checkAndTriggerMorningBriefing(contracts, systemDate, false);
    }, msUntil9AM);

    return () => {
      clearTimeout(timer);
    };
  }, [loaded]);

  // Listen to cross-device notification broadcasts & Real-time Auto-Merge from other devices/staff
  useEffect(() => {
    initFirebaseMessaging();

    // Auto-register device FCM token if permission was already granted
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      registerDeviceFCMToken().catch(() => {});
    }

    const unsubscribeAlerts = listenToCrossDeviceAlerts(async (alert) => {
      // App is OPEN: show in-app toast
      addToast(alert.title, 'info', alert.body);

      // Xử lý sự kiện XÓA HỢP ĐỒNG từ thiết bị khác
      if (alert.data && alert.data.type === 'CONTRACT_DELETED') {
        const delId = alert.data.contractId;
        const delCode = alert.data.contractCode;
        if (delId) {
          isDeletingRef.current = true;
          addDeletedContractIds([delId]);
          setContracts(prev => {
            const next = prev.filter(c => c.id !== delId && (delCode ? c.contractCode !== delCode : true));
            saveStoredData('contracts', next);
            return next;
          });
          setTimeout(() => { isDeletingRef.current = false; }, 1500);
        }
        return;
      }

      // Xử lý sự kiện XÓA HỢP ĐỒNG HÀNG LOẠT từ thiết bị khác
      if (alert.data && alert.data.type === 'CONTRACT_BULK_DELETED') {
        const delIds = alert.data.contractIds || [];
        const delCodes = alert.data.contractCodes || [];
        if (delIds.length > 0) {
          isDeletingRef.current = true;
          addDeletedContractIds(delIds);
          const delSet = new Set(delIds);
          const codeSet = new Set(delCodes.map((s: string) => s.toUpperCase()));
          setContracts(prev => {
            const next = prev.filter(c => !delSet.has(c.id) && !codeSet.has((c.contractCode || '').toUpperCase()));
            saveStoredData('contracts', next);
            return next;
          });
          setTimeout(() => { isDeletingRef.current = false; }, 1500);
        }
        return;
      }

      // TỰ ĐỘNG HỢP NHẤT DỮ LIỆU ĐƠN HÀNG THỜI GIAN THỰC (Chống lưu đè khi nhiều thiết bị dùng chung)
      if (alert.data && (alert.data.type === 'CONTRACT_CREATED' || alert.data.type === 'CONTRACT_UPDATED') && alert.data.contract) {
        const incomingContract = alert.data.contract;
        setContracts(prev => {
          const { merged, hasChanges } = mergeContracts(prev, [incomingContract]);
          if (hasChanges) {
            saveStoredData('contracts', merged);
            return merged;
          }
          return prev;
        });
      } else {
        // Tự động kiểm tra Cloud để lấy danh sách hợp đồng mới nhất
        try {
          const cloudList = isSupabaseConfigured
            ? await fetchFromSupabase('contracts')
            : await fetchFullContractsFromFirestore();

          if (Array.isArray(cloudList) && cloudList.length > 0) {
            setContracts(prev => {
              const { merged, hasChanges } = mergeContracts(prev, cloudList);
              if (hasChanges) {
                saveStoredData('contracts', merged);
                return merged;
              }
              return prev;
            });
          }
        } catch (fetchErr) {
          console.warn('[Cross-Device Sync] Live merge check failed:', fetchErr);
        }
      }
    });

    // Lắng nghe thay đổi thời gian thực từ Supabase Realtime (nếu có cấu hình)
    const unsubscribeSupabase = subscribeToSupabaseChanges((key, data) => {
      if (key === 'deleted_contracts' && Array.isArray(data) && data.length > 0) {
        addDeletedContractIds(data);
        const delSet = new Set(data);
        setContracts(prev => {
          const next = prev.filter(c => !delSet.has(c.id));
          if (next.length !== prev.length) {
            isDeletingRef.current = true;
            skipNextContractEffectSyncRef.current = true;
            saveStoredData('contracts', next);
            setTimeout(() => { isDeletingRef.current = false; }, 1500);
            return next;
          }
          return prev;
        });
      }
      if (key === 'contracts' && Array.isArray(data)) {
        if (isDeletingRef.current) return;
        const deletedSet = getDeletedContractIds();
        const cleanData = data.filter(
          (c: any) => c && c.id && !deletedSet.has(c.id) && !isMockContract(c)
        );
        // Nếu phát hiện có đơn ở máy này không còn trên Supabase contracts, chủ động kiểm tra thêm deleted_contracts để xóa ngay
        const incomingIds = new Set(cleanData.map((c: any) => c.id));
        const hasMissingLocal = contractsRef.current.some(c => c && c.id && !incomingIds.has(c.id));
        if (hasMissingLocal && isSupabaseConfigured) {
          fetchFromSupabaseIfChanged('deleted_contracts')
            .then(res => {
              if (res.changed && Array.isArray(res.data) && res.data.length > 0) {
                addDeletedContractIds(res.data);
                const delSet = getDeletedContractIds();
                setContracts(prev => {
                  const next = prev.filter(c => !delSet.has(c.id));
                  if (next.length !== prev.length) {
                    skipNextContractEffectSyncRef.current = true;
                    saveStoredData('contracts', next);
                    return next;
                  }
                  return prev;
                });
              }
            })
            .catch(() => null);
        }
        setContracts(prev => {
          const prunedPrev = pruneContractsDeletedOnCloud(prev, cleanData);
          if (cleanData.length === 0) {
            const remaining = prunedPrev.filter(c => !deletedSet.has(c.id));
            if (remaining.length !== prev.length) {
              skipNextContractEffectSyncRef.current = true;
              saveStoredData('contracts', remaining);
              return remaining;
            }
            return prev;
          }
          const { merged, hasChanges } = mergeContracts(prunedPrev, cleanData);
          if (prunedPrev.length !== prev.length || hasChanges) {
            skipNextContractEffectSyncRef.current = true;
            saveStoredData('contracts', merged);
            return merged;
          }
          return prev;
        });
      }
      if (key === 'deleted_cameras' && Array.isArray(data) && data.length > 0) {
        addDeletedCameraIds(data);
        const delCamSet = new Set(data);
        setCameras(prev => {
          const next = prev.filter(c => !delCamSet.has(c.id));
          if (next.length !== prev.length) {
            skipNextCameraEffectSyncRef.current = true;
            saveStoredData('cameras', next);
            return next;
          }
          return prev;
        });
      }
      // Đồng bộ cameras từ Supabase Realtime — merge theo updatedAt và không echo-sync ngược lại
      if (key === 'cameras' && Array.isArray(data) && data.length > 0) {
        setCameras(prev => {
          const merged = mergeCameras(prev, data);
          if (JSON.stringify(merged) === JSON.stringify(prev)) return prev;
          skipNextCameraEffectSyncRef.current = true;
          saveStoredData('cameras', merged);
          return merged;
        });
      }
      // Đồng bộ customers thời gian thực đa thiết bị (PC <-> Mobile)
      if (key === 'customers' && Array.isArray(data) && data.length > 0) {
        setCustomers(prev => {
          const map = new Map<string, Customer>();
          (prev || []).forEach(c => { if (c && c.id) map.set(c.id, c); });
          (data || []).forEach(c => { if (c && c.id) map.set(c.id, { ...(map.get(c.id) || {}), ...c }); });
          const merged = Array.from(map.values());
          if (JSON.stringify(merged) === JSON.stringify(prev)) return prev;
          skipNextCustomerEffectSyncRef.current = true;
          saveStoredData('customers', merged);
          return merged;
        });
      }
      // Đồng bộ expenses thời gian thực đa thiết bị (PC <-> Mobile)
      if (key === 'expenses' && Array.isArray(data)) {
        const cleanExpenses = data.filter((e: any) => e && e.id && !e.id.startsWith('mock-exp-') && !/^exp-[1-9]$/.test(e.id));
        setExpenses(prev => {
          if (JSON.stringify(cleanExpenses) === JSON.stringify(prev)) return prev;
          skipNextExpenseEffectSyncRef.current = true;
          saveStoredData('expenses', cleanExpenses);
          return cleanExpenses;
        });
      }
    });


    // Lắng nghe thay đổi thời gian thực từ Firestore Cloud Docs (Đồng bộ đa thiết bị PC <-> Mobile)
    const unsubFirestoreBrand = subscribeToFirestoreDoc('brand_settings_store', (brand) => {
      if (brand) {
        if (brand.logoText !== undefined) setLogoText(brand.logoText);
        if (brand.logoFontSize !== undefined) setLogoFontSize(brand.logoFontSize);
        if (brand.logoSubtitle !== undefined) setLogoSubtitle(brand.logoSubtitle);
        if (brand.logoSubtitleCase !== undefined) setLogoSubtitleCase(brand.logoSubtitleCase);
        if (brand.logoSubtitleFontSize !== undefined) setLogoSubtitleFontSize(brand.logoSubtitleFontSize);
        if (brand.logoIconType !== undefined) setLogoIconType(brand.logoIconType);
        if (brand.logoIconColor !== undefined) setLogoIconColor(brand.logoIconColor);
        if (brand.logoBase64 !== undefined) setLogoBase64(brand.logoBase64);
        if (brand.accountSectionTitle !== undefined) setAccountSectionTitle(brand.accountSectionTitle);
      }
    });

    const unsubFirestoreCameras = subscribeToFirestoreDoc('cameras_store', (cams) => {
      if (Array.isArray(cams) && cams.length > 0) {
        // Dùng merge thay vì ghi đè: local luôn thắng, cloud chỉ bổ sung thiết bị mới
        setCameras(prev => mergeCameras(prev, cams));
      }
    });


    const unsubFirestoreDeleted = subscribeToFirestoreDoc('deleted_contracts_store', (delIds) => {
      if (Array.isArray(delIds) && delIds.length > 0) {
        addDeletedContractIds(delIds);
        const delSet = new Set(delIds);
        setContracts(prev => {
          const next = prev.filter(c => !delSet.has(c.id));
          if (next.length !== prev.length) {
            isDeletingRef.current = true;
            saveStoredData('contracts', next);
            setTimeout(() => { isDeletingRef.current = false; }, 1500);
            return next;
          }
          return prev;
        });
      }
    });

    const unsubFirestoreContracts = subscribeToFirestoreDoc('contracts_store', (remoteList) => {
      // Khi Supabase là nguồn đồng bộ chính, không để Firestore contracts_store gộp ngược đơn cũ đã xóa
      if (isSupabaseConfigured || isDeletingRef.current) return;
      if (Array.isArray(remoteList)) {
        const deletedSet = getDeletedContractIds();
        const cleanRemote = remoteList.filter(c => c && c.id && !deletedSet.has(c.id) && !isMockContract(c));
        setContracts(prev => {
          const { merged, hasChanges } = mergeContracts(prev, cleanRemote);
          if (hasChanges) {
            skipNextContractEffectSyncRef.current = true;
            saveStoredData('contracts', merged);
            return merged;
          }
          return prev;
        });
      }
    });

    return () => {
      unsubscribeAlerts();
      unsubscribeSupabase();
      unsubFirestoreBrand();
      unsubFirestoreCameras();
      unsubFirestoreDeleted();
      unsubFirestoreContracts();
    };
  }, []);

  const searchResults = useMemo(() => {
    const q = headerSearchQuery.trim();
    if (!q) return { contracts: [], cameras: [], customers: [], total: 0 };

    const matchedContracts = (contracts || [])
      .map(c => ({ item: c, ...matchContract(c, q) }))
      .filter(r => r.matched)
      .sort((a, b) => b.score - a.score)
      .map(r => r.item);

    const matchedCameras = (cameras || [])
      .map(c => ({ item: c, ...matchCamera(c, q) }))
      .filter(r => r.matched)
      .sort((a, b) => b.score - a.score)
      .map(r => r.item);

    const matchedCustomers = (customers || [])
      .map(c => ({ item: c, ...matchCustomer(c, q) }))
      .filter(r => r.matched)
      .sort((a, b) => b.score - a.score)
      .map(r => r.item);

    return {
      contracts: matchedContracts,
      cameras: matchedCameras,
      customers: matchedCustomers,
      total: matchedContracts.length + matchedCameras.length + matchedCustomers.length
    };
  }, [headerSearchQuery, contracts, cameras, customers]);

  const pendingOrOverdueContractsCount = useMemo(() => {
    return contracts.filter(c => c.status === 'Pending' || c.status === 'Overdue').length;
  }, [contracts]);

  // Sync app icon badge on mobile/desktop home screen with pending/overdue contracts count
  useEffect(() => {
    if (!loaded) return;
    if (pendingOrOverdueContractsCount > 0) {
      updateAppBadge(pendingOrOverdueContractsCount);
    } else {
      clearAppBadge();
    }
  }, [loaded, pendingOrOverdueContractsCount]);

  const isInitialLoadRef = useRef(true);
  const isInitialCamerasLoadRef = useRef(true);
  const isInitialCustomersLoadRef = useRef(true);
  const isInitialExpensesLoadRef = useRef(true);
  const isDeletingRef = useRef(false);

  // Sync data states to local storage and Supabase/Firestore safely (Merge-before-write)
  useEffect(() => {
    if (!loaded) return;
    if (isInitialCamerasLoadRef.current) {
      isInitialCamerasLoadRef.current = false;
      return;
    }
    saveStoredData('cameras', cameras);
    if (skipNextCameraEffectSyncRef.current) {
      skipNextCameraEffectSyncRef.current = false;
      return;
    }
    syncDataToFirestore('cameras_store', cameras);
    if (isSupabaseConfigured) {
      safeSyncCamerasToSupabase(cameras).catch(err => {
        console.warn('[Supabase Cameras Sync] Error:', err);
      });
    }
  }, [loaded, cameras]);

  useEffect(() => {
    if (!loaded) return;

    // Bỏ qua lần render đầu tiên ngay sau khi loaded = true để ngăn chặn việc ghi đè Cloud khi vừa mở app
    if (isInitialLoadRef.current) {
      isInitialLoadRef.current = false;
      return;
    }

    saveStoredData('contracts', contracts);

    // Bỏ qua nếu thay đổi đến từ remote merge hoặc từ handler đã gọi sync trực tiếp
    if (skipNextContractEffectSyncRef.current) {
      skipNextContractEffectSyncRef.current = false;
      return;
    }

    // Nếu đang trong quá trình xóa đơn, TUYỆT ĐỐI KHÔNG chạy safeSync vì safeSync sẽ gộp lại đơn vừa xóa
    if (isDeletingRef.current) {
      return;
    }

    if (isSupabaseConfigured) {
      safeSyncContractsToSupabase(contracts).catch(err => {
        console.warn('[Supabase Sync Guard] Error:', err);
      });
    }

    safeSyncContractsToFirestore(contracts).catch(err => {
      console.warn('[Firestore Sync Guard] Error:', err);
    });
  }, [loaded, contracts]);

  useEffect(() => {
    if (!loaded) return;
    if (isInitialCustomersLoadRef.current) {
      isInitialCustomersLoadRef.current = false;
      return;
    }
    saveStoredData('customers', customers);
    if (skipNextCustomerEffectSyncRef.current) {
      skipNextCustomerEffectSyncRef.current = false;
      return;
    }
    syncDataToFirestore('customers_store', customers);
    if (isSupabaseConfigured) {
      safeSyncCustomersToSupabase(customers).catch(err => {
        console.warn('[Supabase Customers Sync] Error:', err);
      });
    }
  }, [loaded, customers]);

  // Subscribe to Firebase Authentication session & clean legacy plaintext auth cache
  useEffect(() => {
    try {
      localStorage.removeItem('registeredUsers');
      localStorage.removeItem('currentUser');
    } catch (_) {}

    let isMounted = true;
    const unsubscribe = subscribeFirebaseAuth((profile, _fbUser, authErr) => {
      if (!isMounted) return;
      setCurrentUser(profile);
      setAuthInitializing(false);
      if (authErr) {
        setLoginError(authErr);
      }
      if (!profile) {
        getAdminBootstrapStatus()
          .then((res) => {
            if (isMounted) setNeedsAdminSetup(!res.hasAdmin);
          })
          .catch(() => {});
      } else {
        setNeedsAdminSetup(false);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  // Load user list from Firestore whenever Admin opens Manage Users modal
  useEffect(() => {
    if (showManageUsersModal && currentUser?.role === 'admin') {
      fetchAllUsersFromFirestore()
        .then(setRegisteredUsers)
        .catch((err) => console.warn('Could not load users:', err));
    }
  }, [showManageUsersModal, currentUser?.role]);

  // Auto-sync: Ensure every existing contract's customer is present in Customer Management
  // Also removes auto-created customers whose phone/id no longer appears in any contract
  useEffect(() => {
    setCustomers(prevCusts => {
      // Build set of all phones currently in contracts
      const contractPhones = new Set<string>();
      const contractCustomerIds = new Set<string>();
      contracts.forEach(contract => {
        const phone = contract.customerPhone?.trim();
        if (phone) contractPhones.add(phone);
        if (contract.customerId) contractCustomerIds.add(contract.customerId);
      });

      // Step 1: Remove orphaned customers (phone no longer in any contract)
      const afterRemove = prevCusts.filter(cust => {
        const phone = cust.phone?.trim();
        if (phone && !contractPhones.has(phone)) return false;
        if (!phone && !contractCustomerIds.has(cust.id)) return false;
        return true;
      });

      // Rebuild phone map from remaining customers
      const remainingPhoneMap = new Map<string, Customer>();
      afterRemove.forEach(c => {
        if (c.phone) remainingPhoneMap.set(c.phone.trim(), c);
      });

      // Step 2: Add customers for contracts that don't have a matching customer yet
      const newCustomersToAdd: Customer[] = [];
      contracts.forEach(contract => {
        const phone = contract.customerPhone?.trim();
        if (!phone) return;
        if (remainingPhoneMap.has(phone)) return;

        const customerContracts = contracts.filter(c => c.customerPhone?.trim() === phone);
        const totalSpent = customerContracts.reduce((sum, c) => sum + (c.paidAmount || 0), 0);
        const newCust: Customer = {
          id: contract.customerId && !contract.customerId.startsWith('cust-') 
            ? contract.customerId 
            : `cust-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          name: contract.customerName?.trim() || 'Khách thuê',
          phone: phone,
          idNumber: (contract.customerDocType === 'CCCD' || contract.customerDocType === 'CCCD_And_1M') ? contract.customerDocNote?.match(/\d{9,12}/)?.[0] || '' : '',
          email: '',
          address: '',
          trustLevel: 'High',
          rentalCount: customerContracts.length || 1,
          totalSpent: totalSpent,
          notes: contract.customerDocNote 
            ? `Hồ sơ tự động tạo từ đơn thuê ${contract.contractCode}. Cọc/Giấy tờ: ${contract.customerDocNote}`
            : `Hồ sơ tự động tạo từ đơn thuê ${contract.contractCode}.`,
          createdAt: contract.createdAt || new Date().toISOString()
        };
        remainingPhoneMap.set(phone, newCust);
        newCustomersToAdd.push(newCust);
      });

      const finalList = [...afterRemove, ...newCustomersToAdd];
      // Only trigger re-render if something actually changed
      if (finalList.length !== prevCusts.length) return finalList;
      return prevCusts;
    });
  }, [contracts]);

  useEffect(() => {
    if (!loaded) return;
    if (isInitialExpensesLoadRef.current) {
      isInitialExpensesLoadRef.current = false;
      return;
    }
    saveStoredData('expenses', expenses);
    if (skipNextExpenseEffectSyncRef.current) {
      skipNextExpenseEffectSyncRef.current = false;
      return;
    }
    syncDataToFirestore('expenses_store', expenses);
    if (isSupabaseConfigured) {
      syncToSupabase('expenses', expenses);
    }
  }, [loaded, expenses]);

  useEffect(() => {
    if (!loaded) return;
    saveStoredData('systemDate', systemDate);
  }, [loaded, systemDate]);

  // Auto-sync systemDate to real-time international clock
  // Updates immediately on mount and then precisely at each midnight rollover
  useEffect(() => {
    const getRealToday = () => new Date().toLocaleDateString('sv'); // YYYY-MM-DD

    // Always sync to today on mount
    setSystemDate(getRealToday());

    // Schedule next tick precisely at midnight
    const scheduleNextMidnight = () => {
      const now = new Date();
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
      const msUntilMidnight = tomorrow.getTime() - now.getTime();

      return setTimeout(() => {
        setSystemDate(getRealToday());
        // After first midnight, re-schedule daily
        const dailyInterval = setInterval(() => {
          setSystemDate(getRealToday());
        }, 24 * 60 * 60 * 1000);
        return () => clearInterval(dailyInterval);
      }, msUntilMidnight);
    };

    const timeoutId = scheduleNextMidnight();
    return () => clearTimeout(timeoutId);
  }, []); // Run once on mount

  // Synchronize brand settings to localStorage, Supabase and BroadcastChannel
  useEffect(() => {
    if (!loaded) return;
    saveStoredData('logoText', logoText);
    saveStoredData('logoFontSize', logoFontSize);
    saveStoredData('logoSubtitle', logoSubtitle);
    saveStoredData('logoSubtitleCase', logoSubtitleCase);
    saveStoredData('logoSubtitleFontSize', logoSubtitleFontSize);
    saveStoredData('logoIconType', logoIconType);
    saveStoredData('logoIconColor', logoIconColor);
    saveStoredData('logoBase64', logoBase64);
    saveStoredData('accountSectionTitle', accountSectionTitle);

    const brandData = {
      logoText,
      logoFontSize,
      logoSubtitle,
      logoSubtitleCase,
      logoSubtitleFontSize,
      logoIconType,
      logoIconColor,
      logoBase64,
      accountSectionTitle
    };
    saveStoredData('brand_settings', brandData);
    syncDataToFirestore('brand_settings_store', brandData);

    if (isSupabaseConfigured) {
      syncToSupabase('brand_settings', brandData);
    }

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel('caos_brand_sync');
        ch.postMessage({ type: 'BRAND_UPDATE', data: brandData });
        ch.close();
      } catch (e) {
        console.warn('Brand BroadcastChannel error:', e);
      }
    }
  }, [
    loaded,
    logoText,
    logoFontSize,
    logoSubtitle,
    logoSubtitleCase,
    logoSubtitleFontSize,
    logoIconType,
    logoIconColor,
    logoBase64,
    accountSectionTitle
  ]);

  // Sync document title dynamically with brand settings
  useEffect(() => {
    if (logoText) {
      document.title = `${logoText} - ${logoSubtitle || 'Cho Thuê Máy Ảnh'}`;
    }
  }, [logoText, logoSubtitle]);

  useEffect(() => {
    if (!loaded) return;
    saveStoredData('camlease_snapshots', snapshots);
  }, [loaded, snapshots]);

  // 🛡️ TỰ ĐỘNG SAO LƯU HÀNG NGÀY (DAILY AUTO-SNAPSHOT - CHỈ LƯU LOCAL ĐỂ TIẾT KIỆM DUNG LƯỢNG SUPABASE):
  // Mỗi ngày khi mở app, tự động chụp 1 bản lưu trữ cục bộ (giữ 3 ngày gần nhất, không kèm ảnh Base64 nặng)
  useEffect(() => {
    if (!loaded) return;
    // Chỉ kích hoạt khi đã nạp dữ liệu xong và có dữ liệu hợp đồng hoặc thiết bị
    if ((contracts || []).length === 0 && (cameras || []).length === 0) return;

    // Trì hoãn 2.5s sau khi mở app để đảm bảo các tiến trình nạp ban đầu hoàn tất mượt mà
    const timer = setTimeout(() => {
      const todayStr = systemDate || new Date().toISOString().split('T')[0];
      const lastAutoBackupDate = localStorage.getItem('camlease_last_auto_backup_date');

      if (lastAutoBackupDate !== todayStr) {
        // Kiểm tra xem trong snapshots hiện tại đã có bản tự động của ngày hôm nay chưa
        const hasTodayBackup = snapshots.some(
          s => s && s.isAuto && (s.systemDate === todayStr || (s.date && s.date.startsWith(todayStr)))
        );

        if (!hasTodayBackup) {
          const autoSnap = {
            id: `snap-auto-${todayStr}-${Date.now()}`,
            name: `[Tự động] Ngày ${formatDMY(todayStr)}`,
            date: new Date().toISOString(),
            systemDate: todayStr,
            isAuto: true,
            data: {
              cameras,
              contracts,
              customers,
              expenses,
              registeredUsers,
              logoText,
              logoFontSize,
              logoSubtitle,
              logoSubtitleCase,
              logoSubtitleFontSize,
              logoIconType,
              logoIconColor,
              accountSectionTitle
            }
          };

          setSnapshots(prev => {
            // Giữ tối đa 3 bản tự động gần nhất (xoay vòng) + giữ tất cả các bản thủ công
            const manualSnaps = prev.filter(s => !s.isAuto);
            const autoSnaps = [autoSnap, ...prev.filter(s => s.isAuto)].slice(0, 3);
            const updated = [...autoSnaps, ...manualSnaps].sort(
              (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
            );
            saveStoredData('camlease_snapshots', updated);
            return updated;
          });

          localStorage.setItem('camlease_last_auto_backup_date', todayStr);
          console.log(`[Auto-Backup] ✅ Đã tự động tạo điểm khôi phục cục bộ ngày ${todayStr}`);
        }
      }
    }, 2500);

    return () => clearTimeout(timer);
  }, [loaded, systemDate, cameras, contracts, customers, expenses, registeredUsers]);


  // Load initial data block asynchronously from Supabase & Firestore on mount with Smart Merging
  useEffect(() => {
    const loadInitialData = async () => {
      const localContracts = loadStoredData('contracts', INITIAL_CONTRACTS);
      const localCameras = loadStoredData('cameras', INITIAL_CAMERAS);
      const localCustomers = loadStoredData('customers', INITIAL_CUSTOMERS);
      const localExpenses = loadStoredData('expenses', INITIAL_EXPENSES);

      try {
        let cloudContracts: RentalContract[] | null = null;
        let cloudCameras: Camera[] | null = null;
        let cloudCustomers: Customer[] | null = null;
        let cloudExpenses: Expense[] | null = null;

        // 1. Thử tải từ Supabase nếu có cấu hình
        if (isSupabaseConfigured) {
          const [cCam, cCon, cCust, cExp] = await Promise.all([
            fetchFromSupabase('cameras').catch(() => null),
            fetchFromSupabase('contracts').catch(() => null),
            fetchFromSupabase('customers').catch(() => null),
            fetchFromSupabase('expenses').catch(() => null)
          ]);
          cloudCameras = cCam;
          cloudContracts = cCon;
          cloudCustomers = cCust;
          cloudExpenses = cExp;
        }

        // Lấy danh sách hợp đồng & thiết bị đã xóa từ Cloud (Supabase + Firestore) để không bao giờ khôi phục mục đã bị xóa
        const [cloudDeletedFs, cloudDeletedSb, cloudDeletedCamSb] = await Promise.all([
          fetchDataFromFirestore('deleted_contracts_store').catch(() => null),
          isSupabaseConfigured ? fetchDeletedIdsFromSupabase().catch(() => null) : Promise.resolve(null),
          isSupabaseConfigured ? fetchFromSupabase('deleted_cameras').catch(() => null) : Promise.resolve(null)
        ]);
        if (cloudDeletedFs && Array.isArray(cloudDeletedFs) && cloudDeletedFs.length > 0) {
          addDeletedContractIds(cloudDeletedFs);
        }
        if (cloudDeletedSb && Array.isArray(cloudDeletedSb) && cloudDeletedSb.length > 0) {
          addDeletedContractIds(cloudDeletedSb);
        }
        if (cloudDeletedCamSb && Array.isArray(cloudDeletedCamSb) && cloudDeletedCamSb.length > 0) {
          addDeletedCameraIds(cloudDeletedCamSb);
        }

        // 2. Fallback / Redundant sync: Thử lấy contracts từ Firestore Cloud Doc
        if (!cloudContracts || !Array.isArray(cloudContracts) || cloudContracts.length === 0) {
          const firestoreContracts = await fetchFullContractsFromFirestore().catch(() => null);
          if (firestoreContracts && Array.isArray(firestoreContracts) && firestoreContracts.length > 0) {
            cloudContracts = firestoreContracts;
          }
        }

        // 3. Fallback lấy cameras, customers, expenses từ Firestore nếu Supabase không có
        if (!cloudCameras) {
          const fsCams = await fetchDataFromFirestore('cameras_store').catch(() => null);
          if (fsCams && Array.isArray(fsCams) && fsCams.length > 0) {
            cloudCameras = fsCams;
          }
        }

        if (!cloudCustomers) {
          const fsCusts = await fetchDataFromFirestore('customers_store').catch(() => null);
          if (fsCusts && Array.isArray(fsCusts) && fsCusts.length > 0) {
            cloudCustomers = fsCusts;
          }
        }

        if (!cloudExpenses) {
          const fsExps = await fetchDataFromFirestore('expenses_store').catch(() => null);
          if (fsExps && Array.isArray(fsExps) && fsExps.length > 0) {
            cloudExpenses = fsExps;
          }
        }

        // 4. HỢP NHẤT THÔNG MINH (Smart Merge) - Tự động thanh lọc triệt để mọi đơn ảo / mock data
        let hasMockContractsInCloud = false;
        if (cloudContracts && Array.isArray(cloudContracts)) {
          hasMockContractsInCloud = cloudContracts.some(c => isMockContract(c));
        }

        if (cloudContracts && Array.isArray(cloudContracts)) {
          const rawContracts = (cloudContracts as RentalContract[])
            .map(c => ({ ...c, note: cleanSystemNote(c.note) }))
            .filter(c => !isMockContract(c));
          const prunedLocal = pruneContractsDeletedOnCloud(localContracts, rawContracts);
          const { merged, addedCount } = mergeContracts(prunedLocal, rawContracts);
          setContracts(merged);
          saveStoredData('contracts', merged);

          // Nếu có đơn tạo lúc offline ở local chưa có trên Supabase (hoặc đang pending), đẩy lên ngay
          if (isSupabaseConfigured && (hasPendingSupabaseSync('contracts') || merged.length > rawContracts.length)) {
            safeSyncContractsToSupabase(merged).catch(() => null);
          }

          // Nếu Cloud Firestore chứa đơn ảo cũ, lập tức ghi đè dọn sạch Firestore vĩnh viễn!
          if (hasMockContractsInCloud) {
            console.warn('[Auto-Purge] Phát hiện và loại bỏ triệt để các đơn ảo trên Cloud Firestore!');
            forceSyncContractsToFirestore(merged).catch(() => null);
            addDeletedContractIds(Array.from(KNOWN_MOCK_CONTRACT_IDS));
            syncDataToFirestore('deleted_contracts_store', Array.from(getDeletedContractIds()));
          }
          if (addedCount > 0) {
            console.log(`[Cloud-Init] Đã hợp nhất an toàn ${addedCount} đơn hàng mới từ Cloud.`);
          }
        } else {
          const { deduplicated } = deduplicateContracts(localContracts.filter(c => !isMockContract(c)));
          setContracts(deduplicated);
          saveStoredData('contracts', deduplicated);
          if (isSupabaseConfigured && deduplicated.length > 0) {
            safeSyncContractsToSupabase(deduplicated).catch(() => null);
          }
        }

        // Merge thông minh: local luôn thắng, cloud chỉ bổ sung thiết bị chưa có ở local
        if (cloudCameras !== null) {
          const mergedCameras = mergeCameras(localCameras, cloudCameras);
          setCameras(mergedCameras);
          saveStoredData('cameras', mergedCameras);
        } else {
          setCameras(localCameras);
        }

        // Lọc sạch khách hàng mẫu
        let cleanCustomers = cloudCustomers !== null ? cloudCustomers : localCustomers;
        if (Array.isArray(cleanCustomers)) {
          cleanCustomers = cleanCustomers.filter(c => c && c.id && !['cust-1', 'cust-2', 'cust-3', 'cust-4'].includes(c.id));
        }
        setCustomers(cleanCustomers);
        saveStoredData('customers', cleanCustomers);
        if (cloudCustomers && Array.isArray(cloudCustomers) && cloudCustomers.some((c: any) => ['cust-1', 'cust-2', 'cust-3', 'cust-4'].includes(c.id))) {
          syncDataToFirestore('customers_store', cleanCustomers);
        }

        // Lọc sạch chi phí mẫu
        let cleanExpenses = cloudExpenses !== null ? cloudExpenses : localExpenses;
        if (Array.isArray(cleanExpenses)) {
          cleanExpenses = cleanExpenses.filter(e => e && e.id && !e.id.startsWith('mock-exp-') && !/^exp-[1-9]$/.test(e.id));
        }
        setExpenses(cleanExpenses);
        saveStoredData('expenses', cleanExpenses);
        if (cloudExpenses && Array.isArray(cloudExpenses) && cloudExpenses.some((e: any) => e.id && (e.id.startsWith('mock-exp-') || /^exp-[1-9]$/.test(e.id)))) {
          syncDataToFirestore('expenses_store', cleanExpenses);
        }

        // Fetch bank config and custom payment QR from Cloud (bỏ camlease_snapshots để tránh tốn Egress)
        let cloudBankConfig: any = null;
        let cloudCustomQr: any = null;
        let cloudBrand: any = null;
        let cloudUsers: any = null;

        if (isSupabaseConfigured) {
          [cloudBankConfig, cloudCustomQr, cloudBrand, cloudUsers] = await Promise.all([
            fetchFromSupabase('rental_bank_config').catch(() => null),
            fetchFromSupabase('custom_payment_qr_image').catch(() => null),
            fetchFromSupabase('brand_settings').catch(() => null),
            fetchFromSupabase('registeredUsers').catch(() => null)
          ]);

          // Dọn sạch bản snapshot cũ nặng dung lượng trên Supabase (chỉ chạy 1 lần)
          try {
            if (!localStorage.getItem('camlease_snapshots_sb_purged_v1')) {
              await deleteKeyFromSupabase('camlease_snapshots');
              localStorage.setItem('camlease_snapshots_sb_purged_v1', '1');
            }
          } catch (_) {}
        }

        if (!cloudBankConfig) {
          cloudBankConfig = await fetchDataFromFirestore('rental_bank_config').catch(() => null);
        }
        if (cloudBankConfig) {
          saveStoredData('rental_bank_config', cloudBankConfig);
        }

        if (!cloudCustomQr) {
          cloudCustomQr = await fetchDataFromFirestore('custom_payment_qr_image').catch(() => null);
        }
        if (cloudCustomQr) {
          saveStoredData('custom_payment_qr_image', cloudCustomQr);
        }

        // Fetch Brand & Store Identity settings from Cloud
        if (!cloudBrand) {
          cloudBrand = await fetchDataFromFirestore('brand_settings_store').catch(() => null);
        }
        if (cloudBrand) {
          if (cloudBrand.logoText !== undefined) { setLogoText(cloudBrand.logoText); saveStoredData('logoText', cloudBrand.logoText); }
          if (cloudBrand.logoFontSize !== undefined) { setLogoFontSize(cloudBrand.logoFontSize); saveStoredData('logoFontSize', cloudBrand.logoFontSize); }
          if (cloudBrand.logoSubtitle !== undefined) { setLogoSubtitle(cloudBrand.logoSubtitle); saveStoredData('logoSubtitle', cloudBrand.logoSubtitle); }
          if (cloudBrand.logoSubtitleCase !== undefined) { setLogoSubtitleCase(cloudBrand.logoSubtitleCase); saveStoredData('logoSubtitleCase', cloudBrand.logoSubtitleCase); }
          if (cloudBrand.logoSubtitleFontSize !== undefined) { setLogoSubtitleFontSize(cloudBrand.logoSubtitleFontSize); saveStoredData('logoSubtitleFontSize', cloudBrand.logoSubtitleFontSize); }
          if (cloudBrand.logoIconType !== undefined) { setLogoIconType(cloudBrand.logoIconType); saveStoredData('logoIconType', cloudBrand.logoIconType); }
          if (cloudBrand.logoIconColor !== undefined) { setLogoIconColor(cloudBrand.logoIconColor); saveStoredData('logoIconColor', cloudBrand.logoIconColor); }
          if (cloudBrand.logoBase64 !== undefined) { setLogoBase64(cloudBrand.logoBase64); saveStoredData('logoBase64', cloudBrand.logoBase64); }
          if (cloudBrand.accountSectionTitle !== undefined) { setAccountSectionTitle(cloudBrand.accountSectionTitle); saveStoredData('accountSectionTitle', cloudBrand.accountSectionTitle); }
        }

        // User accounts are now managed exclusively via Firebase Auth & caos_users Firestore collection
      } catch (err) {
        console.error('[Cloud Init] Error during initial data load, keeping safe local:', err);
        setCameras(localCameras);
        setContracts(localContracts);
        setCustomers(localCustomers);
        setExpenses(localExpenses);
      } finally {
        setLoaded(true);
      }
    };

    loadInitialData();
  }, []);

  // Multi-tab and background sync listener
  useEffect(() => {
    let brandChannel: BroadcastChannel | null = null;
    let profileChannel: BroadcastChannel | null = null;

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        brandChannel = new BroadcastChannel('caos_brand_sync');
        brandChannel.onmessage = (e) => {
          if (e.data && e.data.type === 'BRAND_UPDATE' && e.data.data) {
            const d = e.data.data;
            if (d.logoText !== undefined) setLogoText(d.logoText);
            if (d.logoFontSize !== undefined) setLogoFontSize(d.logoFontSize);
            if (d.logoSubtitle !== undefined) setLogoSubtitle(d.logoSubtitle);
            if (d.logoSubtitleCase !== undefined) setLogoSubtitleCase(d.logoSubtitleCase);
            if (d.logoSubtitleFontSize !== undefined) setLogoSubtitleFontSize(d.logoSubtitleFontSize);
            if (d.logoIconType !== undefined) setLogoIconType(d.logoIconType);
            if (d.logoIconColor !== undefined) setLogoIconColor(d.logoIconColor);
            if (d.logoBase64 !== undefined) setLogoBase64(d.logoBase64);
            if (d.accountSectionTitle !== undefined) setAccountSectionTitle(d.accountSectionTitle);
          }
        };

        profileChannel = new BroadcastChannel('caos_profile_sync');
        profileChannel.onmessage = (e) => {
          if (e.data && e.data.type === 'USERS_UPDATED' && Array.isArray(e.data.users)) {
            setRegisteredUsers(e.data.users);
            setCurrentUser(prev => {
              if (!prev) return null;
              const matched = e.data.users.find((u: any) => u.id === prev.id);
              return matched || prev;
            });
          }
        };
      } catch (err) {
        console.warn('BroadcastChannel error:', err);
      }
    }

    // Refresh & Auto-merge from Cloud when switching back to tab (có cooldown 8s & chỉ tải khi updated_at đổi)
    let lastVisibilitySyncAt = 0;
    const handleVisibilityOrFocus = async () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        if (now - lastVisibilitySyncAt < 8000) return;
        lastVisibilitySyncAt = now;

        try {
          // 0. Kiểm tra tombstones trên Supabase CHỈ KHI có thay đổi
          const [cloudDeletedFs, sbDeletedCheck, sbDeletedCamCheck] = await Promise.all([
            fetchDataFromFirestore('deleted_contracts_store').catch(() => null),
            isSupabaseConfigured ? fetchFromSupabaseIfChanged('deleted_contracts').catch(() => ({ changed: false, data: null })) : Promise.resolve({ changed: false, data: null }),
            isSupabaseConfigured ? fetchFromSupabaseIfChanged('deleted_cameras').catch(() => ({ changed: false, data: null })) : Promise.resolve({ changed: false, data: null })
          ]);
          const combinedDeleted = [
            ...(Array.isArray(cloudDeletedFs) ? cloudDeletedFs : []),
            ...(sbDeletedCheck.changed && Array.isArray(sbDeletedCheck.data) ? sbDeletedCheck.data : [])
          ];
          let currentDeletedSet = getDeletedContractIds();
          if (combinedDeleted.length > 0) {
            addDeletedContractIds(combinedDeleted);
            currentDeletedSet = getDeletedContractIds();
            setContracts(prev => {
              const cleaned = prev.filter(c => !currentDeletedSet.has(c.id));
              if (cleaned.length !== prev.length) {
                skipNextContractEffectSyncRef.current = true;
                saveStoredData('contracts', cleaned);
                return cleaned;
              }
              return prev;
            });
          }

          if (sbDeletedCamCheck.changed && Array.isArray(sbDeletedCamCheck.data) && sbDeletedCamCheck.data.length > 0) {
            addDeletedCameraIds(sbDeletedCamCheck.data);
            const delCamSet = getDeletedCameraIds();
            setCameras(prev => {
              const cleaned = prev.filter(c => !delCamSet.has(c.id));
              if (cleaned.length !== prev.length) {
                skipNextCameraEffectSyncRef.current = true;
                saveStoredData('cameras', cleaned);
                return cleaned;
              }
              return prev;
            });
          }

          // Nếu có dữ liệu tạo lúc offline đang chờ đẩy lên Supabase, đẩy ngay khi quay lại app
          if (isSupabaseConfigured && hasPendingSupabaseSync()) {
            const flushed = await flushPendingSupabaseSyncs({
              contracts: contractsRef.current,
              customers: customersRef.current,
              cameras: camerasRef.current
            });
            if (flushed.flushedContracts && flushed.mergedContracts) {
              skipNextContractEffectSyncRef.current = true;
              setContracts(flushed.mergedContracts);
              saveStoredData('contracts', flushed.mergedContracts);
            }
          }

          // 1. Tự động kéo contracts, cameras, customers, expenses mới nhất CHỈ KHI updated_at trên Supabase thay đổi
          let cloudContracts: RentalContract[] | null = null;
          if (isSupabaseConfigured) {
            const [sbContractsCheck, sbCamerasCheck, sbCustomersCheck, sbExpensesCheck] = await Promise.all([
              fetchFromSupabaseIfChanged('contracts').catch(() => ({ changed: false, data: null })),
              fetchFromSupabaseIfChanged('cameras').catch(() => ({ changed: false, data: null })),
              fetchFromSupabaseIfChanged('customers').catch(() => ({ changed: false, data: null })),
              fetchFromSupabaseIfChanged('expenses').catch(() => ({ changed: false, data: null }))
            ]);

            if (sbContractsCheck.changed && Array.isArray(sbContractsCheck.data)) {
              cloudContracts = sbContractsCheck.data;
            }

            if (sbCamerasCheck.changed && Array.isArray(sbCamerasCheck.data)) {
              setCameras(prev => {
                const merged = mergeCameras(prev, sbCamerasCheck.data);
                if (JSON.stringify(merged) === JSON.stringify(prev)) return prev;
                skipNextCameraEffectSyncRef.current = true;
                saveStoredData('cameras', merged);
                return merged;
              });
            }

            if (sbCustomersCheck.changed && Array.isArray(sbCustomersCheck.data)) {
              const cleanCusts = sbCustomersCheck.data.filter(
                (c: any) => c && c.id && !['cust-1', 'cust-2', 'cust-3', 'cust-4'].includes(c.id)
              );
              setCustomers(prev => {
                const map = new Map<string, Customer>();
                (prev || []).forEach(c => { if (c && c.id) map.set(c.id, c); });
                cleanCusts.forEach((c: Customer) => { if (c && c.id) map.set(c.id, { ...(map.get(c.id) || {}), ...c }); });
                const merged = Array.from(map.values());
                if (JSON.stringify(merged) === JSON.stringify(prev)) return prev;
                skipNextCustomerEffectSyncRef.current = true;
                saveStoredData('customers', merged);
                return merged;
              });
            }

            if (sbExpensesCheck.changed && Array.isArray(sbExpensesCheck.data)) {
              const cleanExps = sbExpensesCheck.data.filter(
                (e: any) => e && e.id && !e.id.startsWith('mock-exp-') && !/^exp-[1-9]$/.test(e.id)
              );
              setExpenses(prev => {
                if (JSON.stringify(cleanExps) === JSON.stringify(prev)) return prev;
                skipNextExpenseEffectSyncRef.current = true;
                saveStoredData('expenses', cleanExps);
                return cleanExps;
              });
            }
          } else {
            cloudContracts = await fetchFullContractsFromFirestore().catch(() => null);
          }

          if (cloudContracts && Array.isArray(cloudContracts)) {
            const rawContracts = (cloudContracts as RentalContract[])
              .map(c => ({ ...c, note: cleanSystemNote(c.note) }))
              .filter(c => !isMockContract(c) && !currentDeletedSet.has(c.id));
            setContracts(prev => {
              const prunedPrev = pruneContractsDeletedOnCloud(prev, rawContracts);
              const { merged, hasChanges } = mergeContracts(prunedPrev, rawContracts);
              if (prunedPrev.length !== prev.length || hasChanges) {
                skipNextContractEffectSyncRef.current = true;
                saveStoredData('contracts', merged);
                return merged;
              }
              return prev;
            });
          }
        } catch (err) {
          console.warn('Visibility live sync error:', err);
        }
      }
    };

    const handleOnline = async () => {
      if (!isSupabaseConfigured || !hasPendingSupabaseSync()) return;
      try {
        const flushed = await flushPendingSupabaseSyncs({
          contracts: contractsRef.current,
          customers: customersRef.current,
          cameras: camerasRef.current
        });
        if (flushed.flushedContracts && flushed.mergedContracts) {
          skipNextContractEffectSyncRef.current = true;
          setContracts(flushed.mergedContracts);
          saveStoredData('contracts', flushed.mergedContracts);
          addToast('Đã đồng bộ đơn hàng lên Supabase', 'success', 'Các đơn tạo lúc mất mạng đã được đồng bộ tự động.');
        }
      } catch (_) {}
    };

    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleOnline);

    // Kiểm tra nhẹ metadata updated_at mỗi 15 giây khi tab đang mở (hỗ trợ trường hợp PC & Mobile mở song song)
    const livePollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        handleVisibilityOrFocus();
      }
    }, 15000);

    return () => {
      if (brandChannel) brandChannel.close();
      if (profileChannel) profileChannel.close();
      window.clearInterval(livePollInterval);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  // Operations: BACKUP & RESTORE
  const handleExportBackup = () => {
    try {
      const backupData = {
        version: "1.0",
        backupDate: new Date().toISOString(),
        systemDate,
        cameras,
        contracts,
        customers,
        expenses,
        registeredUsers,
        logoText,
        logoFontSize,
        logoSubtitle,
        logoSubtitleCase,
        logoSubtitleFontSize,
        logoIconType,
        logoIconColor,
        logoBase64,
        accountSectionTitle,
        bankConfig: loadStoredData('rental_bank_config', null),
        customQrImage: loadStoredData('custom_payment_qr_image', '')
      };
      const jsonString = JSON.stringify(backupData, null, 2);
      const blob = new Blob([jsonString], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `camlease_backup_${systemDate || new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      addToast('Xuất tệp sao lưu thành công!', 'success', 'Tệp sao lưu .json đã được tạo và tải xuống thiết bị.');
    } catch (err: any) {
      addToast('Lỗi xuất tệp sao lưu', 'error', err?.message || 'Có lỗi xảy ra khi tạo tệp sao lưu.');
    }
  };

  const handleImportBackup = (jsonData: string) => {
    try {
      const parsed = JSON.parse(jsonData);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Dữ liệu không đúng định dạng JSON.');
      }
      if (!Array.isArray(parsed.cameras) && !Array.isArray(parsed.contracts)) {
        throw new Error('Định dạng tệp sao lưu không hợp lệ. Thiếu cấu trúc danh mục thiết bị hoặc hợp đồng.');
      }

      // Restore states safely
      if (Array.isArray(parsed.cameras)) setCameras(parsed.cameras);
      if (Array.isArray(parsed.contracts)) setContracts(parsed.contracts);
      if (Array.isArray(parsed.customers)) setCustomers(parsed.customers);
      if (Array.isArray(parsed.expenses)) setExpenses(parsed.expenses);
      if (Array.isArray(parsed.registeredUsers)) setRegisteredUsers(parsed.registeredUsers);
      if (parsed.systemDate) setSystemDate(parsed.systemDate);
      if (parsed.logoText !== undefined) setLogoText(parsed.logoText);
      if (parsed.logoFontSize !== undefined) setLogoFontSize(parsed.logoFontSize);
      if (parsed.logoSubtitle !== undefined) setLogoSubtitle(parsed.logoSubtitle);
      if (parsed.logoSubtitleCase !== undefined) setLogoSubtitleCase(parsed.logoSubtitleCase);
      if (parsed.logoSubtitleFontSize !== undefined) setLogoSubtitleFontSize(parsed.logoSubtitleFontSize);
      if (parsed.logoIconType !== undefined) setLogoIconType(parsed.logoIconType);
      if (parsed.logoIconColor !== undefined) setLogoIconColor(parsed.logoIconColor);
      if (parsed.logoBase64 !== undefined) setLogoBase64(parsed.logoBase64);
      if (parsed.accountSectionTitle !== undefined) setAccountSectionTitle(parsed.accountSectionTitle);
      if (parsed.bankConfig) {
        saveStoredData('rental_bank_config', parsed.bankConfig);
        if (isSupabaseConfigured) syncToSupabase('rental_bank_config', parsed.bankConfig);
      }
      if (parsed.customQrImage) {
        saveStoredData('custom_payment_qr_image', parsed.customQrImage);
        if (isSupabaseConfigured) syncToSupabase('custom_payment_qr_image', parsed.customQrImage);
      }

      setImportError('');
      addToast('Nhập dữ liệu thành công!', 'success', 'Toàn bộ dữ liệu hệ thống đã được phục hồi từ tệp tin.');
      return true;
    } catch (err: any) {
      const errMsg = err?.message || 'Không thể đọc tệp tin. Vui lòng kiểm tra lại định dạng.';
      setImportError(errMsg);
      addToast('Khôi phục thất bại', 'error', errMsg);
      return false;
    }
  };

  const handleCreateLocalSnapshot = (name: string) => {
    const trimmedName = name.trim();
    const finalName = trimmedName || `Bản sao lưu nhanh #${snapshots.length + 1} (${new Date().toLocaleTimeString('vi-VN')} ${new Date().toLocaleDateString('vi-VN')})`;
    
    const newSnapshot = {
      id: `snap-${Date.now()}`,
      name: finalName,
      date: new Date().toISOString(),
      systemDate,
      data: {
        cameras,
        contracts,
        customers,
        expenses,
        registeredUsers,
        logoText,
        logoFontSize,
        logoSubtitle,
        logoSubtitleCase,
        logoSubtitleFontSize,
        logoIconType,
        logoIconColor,
        logoBase64,
        accountSectionTitle
      }
    };

    setSnapshots(prev => [newSnapshot, ...prev]);
    setNewSnapshotName('');
    addToast('Tạo điểm khôi phục nhanh thành công!', 'success', `Điểm "${finalName}" đã được lưu trữ vào bộ nhớ trình duyệt.`);
  };

  const handleRestoreSnapshot = (snap: any) => {
    try {
      if (!snap || !snap.data) {
        throw new Error('Dữ liệu điểm khôi phục bị hỏng.');
      }
      const data = snap.data;
      if (Array.isArray(data.cameras)) setCameras(data.cameras);
      if (Array.isArray(data.contracts)) setContracts(data.contracts);
      if (Array.isArray(data.customers)) setCustomers(data.customers);
      if (Array.isArray(data.expenses)) setExpenses(data.expenses);
      if (Array.isArray(data.registeredUsers)) setRegisteredUsers(data.registeredUsers);
      if (snap.systemDate) setSystemDate(snap.systemDate);
      if (data.logoText !== undefined) setLogoText(data.logoText);
      if (data.logoFontSize !== undefined) setLogoFontSize(data.logoFontSize);
      if (data.logoSubtitle !== undefined) setLogoSubtitle(data.logoSubtitle);
      if (data.logoSubtitleCase !== undefined) setLogoSubtitleCase(data.logoSubtitleCase);
      if (data.logoSubtitleFontSize !== undefined) setLogoSubtitleFontSize(data.logoSubtitleFontSize);
      if (data.logoIconType !== undefined) setLogoIconType(data.logoIconType);
      if (data.logoIconColor !== undefined) setLogoIconColor(data.logoIconColor);
      if (data.logoBase64 !== undefined) setLogoBase64(data.logoBase64);
      if (data.accountSectionTitle !== undefined) setAccountSectionTitle(data.accountSectionTitle);

      addToast('Khôi phục thành công!', 'success', `Hệ thống đã phục hồi về trạng thái của điểm: "${snap.name}".`);
    } catch (err: any) {
      addToast('Lỗi khôi phục dữ liệu', 'error', err?.message || 'Không thể phục hồi điểm này.');
    }
  };

  const handleDeleteSnapshot = (id: string, name: string) => {
    setSnapshots(prev => prev.filter(s => s.id !== id));
    addToast('Đã xóa bản ghi sao lưu', 'info', `Yêu cầu gỡ bỏ "${name}" đã được thực hiện.`);
  };

  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  const handleManualCloudSync = async () => {
    if (isSyncingCloud) return;
    setIsSyncingCloud(true);
    addToast('Đang đồng bộ Cloud...', 'info', 'Đang kết nối và kéo dữ liệu mới nhất từ máy chủ.');

    try {
      // 1. Tải danh sách đơn đã xóa (Tombstones từ cả Firestore & Supabase)
      const [cloudDeletedFs, cloudDeletedSb] = await Promise.all([
        fetchDataFromFirestore('deleted_contracts_store').catch(() => null),
        isSupabaseConfigured ? fetchDeletedIdsFromSupabase().catch(() => null) : Promise.resolve(null)
      ]);
      if (cloudDeletedFs && Array.isArray(cloudDeletedFs) && cloudDeletedFs.length > 0) {
        addDeletedContractIds(cloudDeletedFs);
      }
      if (cloudDeletedSb && Array.isArray(cloudDeletedSb) && cloudDeletedSb.length > 0) {
        addDeletedContractIds(cloudDeletedSb);
      }

      // 2. Kéo contracts
      const cloudContracts = isSupabaseConfigured
        ? await fetchFromSupabase('contracts').catch(() => null)
        : await fetchFullContractsFromFirestore().catch(() => null);

      let mergedCount = contractsRef.current.length;
      let activeContracts = contractsRef.current.filter(c => !isMockContract(c));
      if (cloudContracts && Array.isArray(cloudContracts) && cloudContracts.length > 0) {
        const rawContracts = (cloudContracts as RentalContract[])
          .map(c => ({ ...c, note: cleanSystemNote(c.note) }))
          .filter(c => !isMockContract(c));
        const { merged } = mergeContracts(contractsRef.current, rawContracts);
        skipNextContractEffectSyncRef.current = true;
        setContracts(merged);
        contractsRef.current = merged;
        saveStoredData('contracts', merged);
        mergedCount = merged.length;
        activeContracts = merged;
      }

      // 3. Kéo cameras & deleted_cameras
      if (isSupabaseConfigured) {
        const cloudDeletedCams = await fetchFromSupabase('deleted_cameras').catch(() => null);
        if (Array.isArray(cloudDeletedCams) && cloudDeletedCams.length > 0) {
          addDeletedCameraIds(cloudDeletedCams);
        }
      }
      const cloudCameras = isSupabaseConfigured
        ? await fetchFromSupabase('cameras').catch(() => null)
        : await fetchDataFromFirestore('cameras_store').catch(() => null);
      if (cloudCameras && Array.isArray(cloudCameras) && cloudCameras.length > 0) {
        // Merge để không mất thiết bị mới chưa kịp sync cloud khi đăng nhập lại
        setCameras(prev => {
          const merged = mergeCameras(prev, cloudCameras);
          skipNextCameraEffectSyncRef.current = true;
          saveStoredData('cameras', merged);
          return merged;
        });
      }

      // 4. Kéo customers
      const cloudCustomers = isSupabaseConfigured
        ? await fetchFromSupabase('customers').catch(() => null)
        : await fetchDataFromFirestore('customers_store').catch(() => null);
      if (cloudCustomers && Array.isArray(cloudCustomers) && cloudCustomers.length > 0) {
        const cleanCusts = cloudCustomers.filter((c: any) => c && c.id && !['cust-1', 'cust-2', 'cust-3', 'cust-4'].includes(c.id));
        skipNextCustomerEffectSyncRef.current = true;
        setCustomers(cleanCusts);
        saveStoredData('customers', cleanCusts);
      }

      // 4b. Kéo expenses
      const cloudExpenses = isSupabaseConfigured
        ? await fetchFromSupabase('expenses').catch(() => null)
        : await fetchDataFromFirestore('expenses_store').catch(() => null);
      if (cloudExpenses && Array.isArray(cloudExpenses)) {
        const cleanExps = cloudExpenses.filter((e: any) => e && e.id && !e.id.startsWith('mock-exp-') && !/^exp-[1-9]$/.test(e.id));
        skipNextExpenseEffectSyncRef.current = true;
        setExpenses(cleanExps);
        saveStoredData('expenses', cleanExps);
      }

      // 5. Kéo brand settings
      const cloudBrand = isSupabaseConfigured
        ? await fetchFromSupabase('brand_settings').catch(() => null)
        : await fetchDataFromFirestore('brand_settings_store').catch(() => null);
      if (cloudBrand) {
        if (cloudBrand.logoText !== undefined) setLogoText(cloudBrand.logoText);
        if (cloudBrand.logoFontSize !== undefined) setLogoFontSize(cloudBrand.logoFontSize);
        if (cloudBrand.logoSubtitle !== undefined) setLogoSubtitle(cloudBrand.logoSubtitle);
        if (cloudBrand.logoSubtitleCase !== undefined) setLogoSubtitleCase(cloudBrand.logoSubtitleCase);
        if (cloudBrand.logoSubtitleFontSize !== undefined) setLogoSubtitleFontSize(cloudBrand.logoSubtitleFontSize);
        if (cloudBrand.logoIconType !== undefined) setLogoIconType(cloudBrand.logoIconType);
        if (cloudBrand.logoIconColor !== undefined) setLogoIconColor(cloudBrand.logoIconColor);
        if (cloudBrand.logoBase64 !== undefined) setLogoBase64(cloudBrand.logoBase64);
        if (cloudBrand.accountSectionTitle !== undefined) setAccountSectionTitle(cloudBrand.accountSectionTitle);
      }

      // 6. Gửi bản mới nhất đã lọc sạch lên Cloud (Supabase + Firestore) để bảo đảm 2 chiều
      if (isSupabaseConfigured) {
        const sbRes = await safeSyncContractsToSupabase(activeContracts);
        if (sbRes.success && sbRes.mergedContracts) {
          skipNextContractEffectSyncRef.current = true;
          setContracts(sbRes.mergedContracts);
          contractsRef.current = sbRes.mergedContracts;
          saveStoredData('contracts', sbRes.mergedContracts);
          mergedCount = sbRes.mergedContracts.length;
          activeContracts = sbRes.mergedContracts;
        }
        await syncDeletedIdsToSupabase(Array.from(getDeletedContractIds())).catch(() => null);
      }
      await forceSyncContractsToFirestore(activeContracts);
      if (cameras.length > 0) await syncDataToFirestore('cameras_store', cameras);

      addToast(
        'Đồng bộ hoàn tất!',
        'success',
        `Đã kết nối thành công với Cloud. Hiện có ${mergedCount} hợp đồng trong hệ thống.`
      );
    } catch (err: any) {
      console.error('[Manual Sync Error]:', err);
      addToast('Lỗi đồng bộ Cloud', 'error', err?.message || 'Không thể kết nối đến máy chủ.');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  // Tải 100% dữ liệu chuẩn từ Cloud về thiết bị hiện tại (xóa cache cũ trên máy này, KHÔNG đẩy ngược lên Cloud)
  const handleForcePullFromCloud = async () => {
    if (isSyncingCloud) return;
    if (!window.confirm('Thao tác này sẽ XÓA bộ nhớ đệm cũ trên thiết bị hiện tại và tải lại 100% dữ liệu chuẩn đang lưu trên Cloud về máy này (không làm thay đổi dữ liệu trên Cloud). Tiếp tục?')) {
      return;
    }

    setIsSyncingCloud(true);
    addToast('Đang tải chuẩn từ Cloud...', 'info', 'Đang xóa cache cũ trên máy này và tải lại dữ liệu mới nhất.');

    try {
      const [
        cloudDeletedSb,
        cloudDeletedFs,
        cloudDeletedCamSb,
        cloudContracts,
        cloudCameras,
        cloudCustomers,
        cloudExpenses,
        cloudBrand
      ] = await Promise.all([
        isSupabaseConfigured ? fetchDeletedIdsFromSupabase().catch(() => null) : Promise.resolve(null),
        fetchDataFromFirestore('deleted_contracts_store').catch(() => null),
        isSupabaseConfigured ? fetchFromSupabase('deleted_cameras').catch(() => null) : Promise.resolve(null),
        isSupabaseConfigured ? fetchFromSupabase('contracts').catch(() => null) : fetchFullContractsFromFirestore().catch(() => null),
        isSupabaseConfigured ? fetchFromSupabase('cameras').catch(() => null) : fetchDataFromFirestore('cameras_store').catch(() => null),
        isSupabaseConfigured ? fetchFromSupabase('customers').catch(() => null) : fetchDataFromFirestore('customers_store').catch(() => null),
        isSupabaseConfigured ? fetchFromSupabase('expenses').catch(() => null) : fetchDataFromFirestore('expenses_store').catch(() => null),
        isSupabaseConfigured ? fetchFromSupabase('brand_settings').catch(() => null) : fetchDataFromFirestore('brand_settings_store').catch(() => null)
      ]);

      // Reset tombstones & cloud-synced IDs local rồi nạp lại từ Cloud
      try {
        localStorage.removeItem('camlease_deleted_contracts');
        localStorage.removeItem('camlease_deleted_cameras');
        localStorage.removeItem('camlease_cloud_synced_contract_ids');
      } catch (_) {}
      if (Array.isArray(cloudDeletedSb) && cloudDeletedSb.length > 0) addDeletedContractIds(cloudDeletedSb);
      if (Array.isArray(cloudDeletedFs) && cloudDeletedFs.length > 0) addDeletedContractIds(cloudDeletedFs);
      if (Array.isArray(cloudDeletedCamSb) && cloudDeletedCamSb.length > 0) addDeletedCameraIds(cloudDeletedCamSb);

      const deletedContractSet = getDeletedContractIds();
      const deletedCamSet = getDeletedCameraIds();

      let nextContractsCount = contractsRef.current.length;
      if (Array.isArray(cloudContracts)) {
        const cleanContracts = (cloudContracts as RentalContract[])
          .map(c => ({ ...c, note: cleanSystemNote(c.note) }))
          .filter(c => c && c.id && !deletedContractSet.has(c.id) && !isMockContract(c));
        skipNextContractEffectSyncRef.current = true;
        contractsRef.current = cleanContracts;
        setContracts(cleanContracts);
        saveStoredData('contracts', cleanContracts);
        markContractsAsCloudSynced(cleanContracts);
        nextContractsCount = cleanContracts.length;
      }

      if (Array.isArray(cloudCameras)) {
        const cleanCameras = (cloudCameras as Camera[]).filter(c => c && c.id && !deletedCamSet.has(c.id));
        skipNextCameraEffectSyncRef.current = true;
        camerasRef.current = cleanCameras;
        setCameras(cleanCameras);
        saveStoredData('cameras', cleanCameras);
      }

      if (Array.isArray(cloudCustomers)) {
        const cleanCusts = (cloudCustomers as Customer[]).filter(
          c => c && c.id && !['cust-1', 'cust-2', 'cust-3', 'cust-4'].includes(c.id)
        );
        skipNextCustomerEffectSyncRef.current = true;
        customersRef.current = cleanCusts;
        setCustomers(cleanCusts);
        saveStoredData('customers', cleanCusts);
      }

      if (Array.isArray(cloudExpenses)) {
        const cleanExps = (cloudExpenses as Expense[]).filter(
          e => e && e.id && !e.id.startsWith('mock-exp-') && !/^exp-[1-9]$/.test(e.id)
        );
        skipNextExpenseEffectSyncRef.current = true;
        setExpenses(cleanExps);
        saveStoredData('expenses', cleanExps);
      }

      if (cloudBrand) {
        if (cloudBrand.logoText !== undefined) setLogoText(cloudBrand.logoText);
        if (cloudBrand.logoFontSize !== undefined) setLogoFontSize(cloudBrand.logoFontSize);
        if (cloudBrand.logoSubtitle !== undefined) setLogoSubtitle(cloudBrand.logoSubtitle);
        if (cloudBrand.logoSubtitleCase !== undefined) setLogoSubtitleCase(cloudBrand.logoSubtitleCase);
        if (cloudBrand.logoSubtitleFontSize !== undefined) setLogoSubtitleFontSize(cloudBrand.logoSubtitleFontSize);
        if (cloudBrand.logoIconType !== undefined) setLogoIconType(cloudBrand.logoIconType);
        if (cloudBrand.logoIconColor !== undefined) setLogoIconColor(cloudBrand.logoIconColor);
        if (cloudBrand.logoBase64 !== undefined) setLogoBase64(cloudBrand.logoBase64);
        if (cloudBrand.accountSectionTitle !== undefined) setAccountSectionTitle(cloudBrand.accountSectionTitle);
      }

      addToast(
        'Đã tải chuẩn từ Cloud!',
        'success',
        `Đã làm mới dữ liệu máy này theo Cloud (${nextContractsCount} hợp đồng).`
      );
    } catch (err: any) {
      console.error('[Force Pull Cloud Error]:', err);
      addToast('Lỗi tải dữ liệu Cloud', 'error', err?.message || 'Không thể kết nối đến máy chủ.');
    } finally {
      setIsSyncingCloud(false);
    }
  };

  // Operations: CONTRACTS
  const handleAddContract = (newContract: RentalContract) => {
    const nowIso = new Date().toISOString();
    let contractToAdd: RentalContract = enrichContractConsignmentItems({
      ...newContract,
      createdAt: newContract.createdAt || nowIso,
      updatedAt: nowIso
    }, camerasRef.current);

    // 0. Gỡ bỏ ID và mã khỏi tombstone (phòng trường hợp mã này từng bị đánh dấu xóa trước đó)
    removeDeletedContractIds([contractToAdd.id, contractToAdd.contractCode]);

    const currentContracts = contractsRef.current;
    if (currentContracts.some(c => c.contractCode === newContract.contractCode)) {
      const safeCode = generateNextContractCode(currentContracts, newContract.startDate);
      console.warn(`[Conflict-Guard] Mã ${newContract.contractCode} đã tồn tại! Tự động cấp mã mới: ${safeCode}`);
      contractToAdd = { ...contractToAdd, contractCode: safeCode };
      removeDeletedContractIds([safeCode]);
    }

    // 1. Tính toán đồng bộ danh sách tiếp theo trước khi setContracts (tránh React batching làm rỗng nextContracts)
    const withoutSameId = currentContracts.filter(c => c.id !== contractToAdd.id);
    const combined = [contractToAdd, ...withoutSameId];
    const { deduplicated: nextContracts } = deduplicateContracts(combined);

    contractsRef.current = nextContracts;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', nextContracts);
    setContracts(nextContracts);

    // 2. Đồng bộ AN TOÀN TUYỆT ĐỐI lên Cloud Store (Merge-before-write + CAS, chống ghi đè)
    if (isSupabaseConfigured) {
      safeSyncContractsToSupabase(nextContracts)
        .then(res => {
          if (!res.success) {
            addToast(
              'Chưa đồng bộ được lên Supabase',
              'warning',
              'Đơn đã lưu trên máy này và sẽ tự động đồng bộ lại khi có mạng ổn định.'
            );
          } else if (res.mergedContracts && res.mergedContracts.length !== nextContracts.length) {
            skipNextContractEffectSyncRef.current = true;
            contractsRef.current = res.mergedContracts;
            saveStoredData('contracts', res.mergedContracts);
            setContracts(res.mergedContracts);
          }
        })
        .catch(err => {
          console.warn('[Supabase Sync Error]', err);
        });
    }
    safeSyncContractsToFirestore(nextContracts).catch(err => {
      console.warn('[Firestore Sync Error]', err);
    });

    // Automatically update camera statuses depending on starting date of contract
    // (If contract starts today, mark cameras as Rented, but actually we maintain dynamically inside lists)
    setCameras(prevCams =>
      prevCams.map(cam => {
        const isRented = newContract.items.some(item => item.cameraId === cam.id);
        if (isRented && newContract.status === 'Active') {
          return { ...cam, status: 'Rented' as const };
        }
        return cam;
      })
    );

    // Immediately add new customer to Customer Management or update existing customer's rental count
    setCustomers(prevCusts => {
      const normalizedPhone = newContract.customerPhone?.trim();
      const existingCust = prevCusts.find(
        cust => (normalizedPhone && cust.phone?.trim() === normalizedPhone) || (cust.id === newContract.customerId)
      );

      if (!existingCust) {
        const newCustomer: Customer = {
          id: newContract.customerId && !newContract.customerId.startsWith('cust-') 
            ? newContract.customerId 
            : `cust-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          name: newContract.customerName?.trim() || 'Khách thuê',
          phone: normalizedPhone || '',
          idNumber: (newContract.customerDocType === 'CCCD' || newContract.customerDocType === 'CCCD_And_1M') ? newContract.customerDocNote?.match(/\d{9,12}/)?.[0] || '' : '',
          email: '',
          address: '',
          trustLevel: 'High',
          rentalCount: 1,
          totalSpent: newContract.paidAmount || 0,
          notes: newContract.customerDocNote 
            ? `Hồ sơ tự động tạo từ đơn thuê ${newContract.contractCode}. Cọc/Giấy tờ: ${newContract.customerDocNote}`
            : `Hồ sơ tự động tạo từ đơn thuê ${newContract.contractCode}.`,
          createdAt: newContract.createdAt || nowIso
        };
        return [newCustomer, ...prevCusts];
      }

      // If customer already exists, increment rental count and update info
      return prevCusts.map(cust => {
        if (cust.id === existingCust.id || (normalizedPhone && cust.phone?.trim() === normalizedPhone)) {
          return {
            ...cust,
            name: cust.name || newContract.customerName,
            rentalCount: (cust.rentalCount || 0) + 1,
            totalSpent: (cust.totalSpent || 0) + (newContract.paidAmount || 0),
            idNumber: cust.idNumber || ((newContract.customerDocType === 'CCCD' || newContract.customerDocType === 'CCCD_And_1M') ? newContract.customerDocNote?.match(/\d{9,12}/)?.[0] || '' : ''),
            notes: cust.notes || (newContract.customerDocNote ? `Cọc/Giấy tờ: ${newContract.customerDocNote}` : undefined)
          };
        }
        return cust;
      });
    });

    addToast(
      'Tạo mới hợp đồng thành công!',
      'success',
      `Mã hợp đồng: ${newContract.contractCode} | Khách hàng: ${newContract.customerName} (Đã lưu vào danh sách khách hàng)`
    );

    // Broadcast to ALL devices (including this one) — single source of notification & Real-time Auto-Merge
    const itemsText = (contractToAdd.items || []).map(i => i.cameraName).join(' & ') || 'Thiết bị thuê';
    const timeInfo = contractToAdd.is6Hours
      ? `Gói 6h · ${contractToAdd.startTime || '08:00'}–${contractToAdd.returnTime || '14:00'}`
      : (() => {
          const fmt = (d: string) => { const [y, m, day] = d.split('-'); return `${day}/${m}`; };
          return `${fmt(contractToAdd.startDate)}–${fmt(contractToAdd.endDate)}`;
        })();
    const title = `📋 ${contractToAdd.contractCode} · ${contractToAdd.customerName}`;
    const body = `${itemsText}\n${timeInfo} · ${contractToAdd.totalPrice.toLocaleString('vi-VN')}đ`;
    broadcastToAllDevices(title, body, {
      contractId: contractToAdd.id,
      type: 'CONTRACT_CREATED',
      contract: contractToAdd
    }).catch(err => {
      console.warn('Broadcast to all devices error:', err);
    });
  };

  const handleFixDuplicateContracts = () => {
    const { deduplicated, fixedCount } = deduplicateContracts(contracts);
    if (fixedCount > 0) {
      setContracts(deduplicated);
      saveStoredData('contracts', deduplicated);
      if (isSupabaseConfigured) {
        syncToSupabase('contracts', deduplicated);
      }
      addToast('Đã chuẩn hóa mã hợp đồng', 'success', `Đã tự động sửa lại ${fixedCount} mã hợp đồng bị trùng lặp.`);
    } else {
      addToast('Mã hợp đồng chuẩn xác', 'info', 'Tất cả các mã hợp đồng hiện tại đều là duy nhất!');
    }
  };

  // Cập nhật toàn diện hợp đồng (Sửa lịch, thêm/bớt thiết bị, phụ phí phát sinh)
  const handleUpdateContract = (updatedContract: RentalContract) => {
    // Nếu đơn đã hoàn tất, đảm bảo phụ phí phát sinh được cộng trực tiếp vào đã thu (doanh thu)
    let contractToSave: RentalContract = enrichContractConsignmentItems({
      ...updatedContract,
      updatedAt: new Date().toISOString()
    }, camerasRef.current);
    if (contractToSave.status === 'Completed') {
      const fullTotal = (contractToSave.totalPrice || 0) + (contractToSave.extraFee || 0);
      if ((contractToSave.paidAmount || 0) < fullTotal) {
        contractToSave = {
          ...contractToSave,
          paidAmount: fullTotal
        };
      }
    }

    const nextContracts = contractsRef.current.map(c => c.id === contractToSave.id ? contractToSave : c);
    contractsRef.current = nextContracts;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', nextContracts);
    setContracts(nextContracts);

    // Cập nhật trạng thái máy tương ứng
    setCameras(prevCams =>
      prevCams.map(cam => {
        const isRented = contractToSave.items.some(i => i.cameraId === cam.id);
        if (contractToSave.status === 'Completed' || contractToSave.status === 'Cancelled') {
          // Kiểm tra xem máy này có đang được thuê bởi đơn khác không
          const stillRented = nextContracts.some(
            c => c.id !== contractToSave.id && (c.status === 'Active' || c.status === 'Overdue') && c.items.some(i => i.cameraId === cam.id)
          );
          if (!stillRented && cam.status === 'Rented') {
            return { ...cam, status: 'Available' as const };
          }
        } else if (contractToSave.status === 'Active' && isRented) {
          return { ...cam, status: 'Rented' as const };
        }
        return cam;
      })
    );

    // Đồng bộ an toàn lên Cloud
    if (isSupabaseConfigured) {
      safeSyncContractsToSupabase(nextContracts).catch(err => {
        console.warn('[Supabase Sync Error]', err);
      });
    }
    safeSyncContractsToFirestore(nextContracts).catch(err => {
      console.warn('[Firestore Sync Error]', err);
    });

    // Broadcast tới tất cả thiết bị khác
    broadcastToAllDevices(
      `📋 Cập nhật đơn ${contractToSave.contractCode}`,
      `Đơn ${contractToSave.contractCode} vừa được cập nhật lịch / thiết bị / phụ phí`,
      {
        type: 'CONTRACT_CREATED',
        contract: contractToSave
      }
    ).catch(() => {});

    addToast(
      'Cập nhật đơn hàng thành công!',
      'success',
      `Mã hợp đồng: ${contractToSave.contractCode} | Khách: ${contractToSave.customerName}`
    );
  };

  // Đánh dấu đã thanh toán đối soát cho chủ máy ký gửi
  const handleMarkOwnerSettled = (contractIds: string[], settled: boolean) => {
    if (!contractIds || contractIds.length === 0) return;
    const idSet = new Set(contractIds);
    const nowIso = new Date().toISOString();
    const nextContracts = contractsRef.current.map(c => {
      if (!idSet.has(c.id)) return c;
      return {
        ...c,
        ownerSettled: settled,
        settledAt: settled ? nowIso : undefined,
        updatedAt: nowIso
      };
    });
    contractsRef.current = nextContracts;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', nextContracts);
    setContracts(nextContracts);

    if (isSupabaseConfigured) {
      safeSyncContractsToSupabase(nextContracts).catch(() => {});
    }
    safeSyncContractsToFirestore(nextContracts).catch(() => {});

    addToast(
      settled ? 'Đã chốt thanh toán chủ máy' : 'Đã hoàn tác trạng thái đối soát',
      'success',
      settled
        ? `Đã đánh dấu thanh toán xong ${contractIds.length} đơn ký gửi.`
        : `Đã chuyển ${contractIds.length} đơn về trạng thái chưa thanh toán.`
    );
  };

  // Cập nhật số tiền trả chủ máy / thuê ngoài cho 1 món cụ thể trên đơn hàng
  const handleUpdateConsignmentItemPayout = (contractId: string, cameraId: string, fixedAmount: number) => {
    const cleanAmount = Math.max(0, Math.round(fixedAmount || 0));
    const nowIso = new Date().toISOString();
    const camMap = new Map<string, Camera>();
    camerasRef.current.forEach(c => { if (c && c.id) camMap.set(c.id, c); });

    const nextContracts = contractsRef.current.map(c => {
      if (c.id !== contractId) return c;
      const updatedItems = (c.items || []).map(item => {
        if (item.cameraId !== cameraId) return item;
        const cam = camMap.get(item.cameraId);
        return {
          ...item,
          ownershipType: 'Consigned' as const,
          ownerName: item.ownerName ?? cam?.ownerName ?? 'Chủ máy ký gửi',
          ownerPhone: item.ownerPhone ?? cam?.ownerPhone ?? '',
          ownerShareType: 'Fixed' as const,
          ownerFixedAmount: cleanAmount
        };
      });
      return {
        ...c,
        items: updatedItems,
        updatedAt: nowIso
      };
    });

    contractsRef.current = nextContracts;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', nextContracts);
    setContracts(nextContracts);

    if (isSupabaseConfigured) {
      safeSyncContractsToSupabase(nextContracts).catch(() => {});
    }
    safeSyncContractsToFirestore(nextContracts).catch(() => {});

    addToast(
      'Đã cập nhật tiền trả chủ máy',
      'success',
      `Đã lưu mức ${cleanAmount.toLocaleString('vi-VN')}đ cho đơn hàng.`
    );
  };

  // Đổi tên chủ máy / nhóm đối soát trên các đơn hàng thuộc nhóm
  const handleRenameConsignmentOwner = (contractIds: string[], oldOwnerName: string, newOwnerName: string) => {
    const cleanNew = newOwnerName.trim();
    if (!cleanNew || contractIds.length === 0) return;
    const idSet = new Set(contractIds);
    const oldLower = oldOwnerName.trim().toLowerCase();
    const nowIso = new Date().toISOString();
    const camMap = new Map<string, Camera>();
    camerasRef.current.forEach(c => { if (c && c.id) camMap.set(c.id, c); });

    const nextContracts = contractsRef.current.map(c => {
      if (!idSet.has(c.id)) return c;
      let changed = false;
      const updatedItems = (c.items || []).map(item => {
        const cam = camMap.get(item.cameraId);
        const ownershipType = item.ownershipType ?? cam?.ownershipType ?? 'Owned';
        if (ownershipType !== 'Consigned') return item;
        const currentOwner = (item.ownerName ?? cam?.ownerName ?? 'Chủ máy ký gửi').trim().toLowerCase();
        if (currentOwner !== oldLower) return item;
        changed = true;
        return {
          ...item,
          ownershipType: 'Consigned' as const,
          ownerName: cleanNew
        };
      });
      return changed ? { ...c, items: updatedItems, updatedAt: nowIso } : c;
    });

    contractsRef.current = nextContracts;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', nextContracts);
    setContracts(nextContracts);

    if (isSupabaseConfigured) safeSyncContractsToSupabase(nextContracts).catch(() => {});
    safeSyncContractsToFirestore(nextContracts).catch(() => {});

    addToast('Đã đổi tên nhóm đối soát', 'success', `"${oldOwnerName}" → "${cleanNew}".`);
  };

  // Đổi tên thiết bị / tên đơn trên 1 dòng trong bảng đối soát
  const handleRenameConsignmentItem = (contractId: string, cameraId: string, newCameraName: string) => {
    const cleanName = newCameraName.trim();
    if (!cleanName) return;
    const nowIso = new Date().toISOString();

    const nextContracts = contractsRef.current.map(c => {
      if (c.id !== contractId) return c;
      const updatedItems = (c.items || []).map(item =>
        item.cameraId === cameraId ? { ...item, cameraName: cleanName } : item
      );
      return { ...c, items: updatedItems, updatedAt: nowIso };
    });

    contractsRef.current = nextContracts;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', nextContracts);
    setContracts(nextContracts);

    if (isSupabaseConfigured) safeSyncContractsToSupabase(nextContracts).catch(() => {});
    safeSyncContractsToFirestore(nextContracts).catch(() => {});

    addToast('Đã đổi tên thiết bị trên đơn', 'success', `Đã cập nhật thành "${cleanName}".`);
  };

  // Cập nhật SĐT chủ máy cho nhóm đối soát
  const handleUpdateConsignmentOwnerPhone = (contractIds: string[], ownerKey: string, newPhone: string) => {
    const cleanPhone = newPhone.trim();
    if (contractIds.length === 0) return;
    const idSet = new Set(contractIds);
    const nowIso = new Date().toISOString();
    const camMap = new Map<string, Camera>();
    camerasRef.current.forEach(c => { if (c && c.id) camMap.set(c.id, c); });

    const nextContracts = contractsRef.current.map(c => {
      if (!idSet.has(c.id)) return c;
      let changed = false;
      const updatedItems = (c.items || []).map(item => {
        const cam = camMap.get(item.cameraId);
        const ownershipType = item.ownershipType ?? cam?.ownershipType ?? 'Owned';
        if (ownershipType !== 'Consigned') return item;
        const itemPhoneDigits = (item.ownerPhone ?? cam?.ownerPhone ?? '').replace(/\D/g, '');
        const itemNameLower = (item.ownerName ?? cam?.ownerName ?? 'Chủ máy ký gửi').trim().toLowerCase();
        const itemKey = itemPhoneDigits.length >= 6 ? `phone:${itemPhoneDigits}` : `name:${itemNameLower}`;
        if (itemKey !== ownerKey) return item;
        changed = true;
        return {
          ...item,
          ownershipType: 'Consigned' as const,
          ownerPhone: cleanPhone
        };
      });
      return changed ? { ...c, items: updatedItems, updatedAt: nowIso } : c;
    });

    contractsRef.current = nextContracts;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', nextContracts);
    setContracts(nextContracts);

    if (isSupabaseConfigured) safeSyncContractsToSupabase(nextContracts).catch(() => {});
    safeSyncContractsToFirestore(nextContracts).catch(() => {});

    addToast(
      'Đã cập nhật SĐT chủ máy',
      'success',
      cleanPhone ? `Đã lưu SĐT: ${cleanPhone}` : 'Đã xóa SĐT khỏi nhóm đối soát.'
    );
  };

  const handleUpdateContractStatus = (id: string, status: ContractStatus, note?: string, paidAmount?: number) => {
    const targetContract = contracts.find(c => c.id === id);
    let label: string = status;
    if (targetContract) {
      const statusLabels: Record<ContractStatus, string> = {
        'Pending': 'Chờ duyệt',
        'Active': 'Đang thuê',
        'Completed': 'Hoàn thành',
        'Overdue': 'Quá hạn',
        'Cancelled': 'Đã hủy'
      };
      label = statusLabels[status] || status;
      addToast(
        'Cập nhật trạng thái hợp đồng',
        'info',
        `Hợp đồng ${targetContract.contractCode} đã chuyển sang trạng thái: "${label}"`
      );
    }

    // If the contract is completed, make sure the customer enters the profiles directory
    if (status === 'Completed') {
      const c = contracts.find(item => item.id === id);
      if (c) {
        setCustomers(prevCusts => {
          const exists = prevCusts.some(
            cust => cust.phone === c.customerPhone
          );
          if (!exists) {
            // Count contracts for this customer
            const customerContractsCount = contracts.filter(
              ct => ct.customerPhone === c.customerPhone
            ).length;

            const newCustomer: Customer = {
              id: `cust-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
              name: c.customerName,
              phone: c.customerPhone,
              idNumber: (c.customerDocType === 'CCCD' || c.customerDocType === 'CCCD_And_1M') ? c.customerDocNote?.match(/\d{9,12}/)?.[0] || '' : '',
              email: '',
              address: '',
              trustLevel: 'Medium',
              rentalCount: customerContractsCount || 1,
              notes: c.customerDocNote 
                ? `Hồ sơ tự động tạo từ hợp đồng thuê xong ${c.contractCode}. Giấy tờ: ${c.customerDocNote}`
                : `Hồ sơ tự động tạo từ hợp đồng thuê xong ${c.contractCode}.`
            };
            return [...prevCusts, newCustomer];
          }
          return prevCusts;
        });
      }
    }

    const nowIso = new Date().toISOString();
    let updatedTarget: RentalContract | null = null;
    const prevContracts = contractsRef.current;

    const updatedContractsList = prevContracts.map(c => {
      if (c.id === id) {
        let finalPaidAmount = c.paidAmount;

        if (status === 'Active') {
          finalPaidAmount = c.totalPrice;
        } else if (paidAmount !== undefined) {
          finalPaidAmount = paidAmount;
        } else if (status === 'Completed') {
          finalPaidAmount = (c.totalPrice || 0) + (c.extraFee || 0);
        }

        const updatedContract: RentalContract = {
          ...c,
          status,
          note: note !== undefined ? note : cleanSystemNote(c.note),
          paidAmount: finalPaidAmount,
          updatedAt: nowIso
        };
        updatedTarget = updatedContract;

        // Adjust camera statuses based on contract transition
        if (status === 'Completed' || status === 'Cancelled' || status === 'Pending') {
          setCameras(prevCams =>
            prevCams.map(cam => {
              const wasRented = c.items.some(i => i.cameraId === cam.id);
              if (wasRented) {
                const stillRented = prevContracts.some(
                  ct => ct.id !== c.id && (ct.status === 'Active' || ct.status === 'Overdue') && ct.items.some(i => i.cameraId === cam.id)
                );
                if (!stillRented) {
                  return { ...cam, status: 'Available' as const };
                }
              }
              return cam;
            })
          );
        } else if (status === 'Active') {
          setCameras(prevCams =>
            prevCams.map(cam => {
              const isRented = c.items.some(i => i.cameraId === cam.id);
              if (isRented) {
                return { ...cam, status: 'Rented' as const };
              }
              return cam;
            })
          );
        }

        return updatedContract;
      }
      return c;
    });

    contractsRef.current = updatedContractsList;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', updatedContractsList);
    setContracts(updatedContractsList);

    if (updatedTarget) {
      if (isSupabaseConfigured) {
        safeSyncContractsToSupabase(updatedContractsList).catch(() => {});
      }
      safeSyncContractsToFirestore(updatedContractsList).catch(err => {
        console.warn('[Firestore Status Sync Error]', err);
      });

      broadcastToAllDevices(
        `Đơn ${targetContract?.contractCode || ''} chuyển trạng thái`,
        `Hợp đồng ${targetContract?.contractCode || ''} đã chuyển sang "${label}".`,
        {
          type: 'CONTRACT_UPDATED',
          contract: updatedTarget
        }
      ).catch(() => {});
    }
  };

  const handleUpdateContractNote = (id: string, note: string) => {
    const nowIso = new Date().toISOString();
    const nextList = contractsRef.current.map(c => {
      if (c.id === id) {
        return { ...c, note, updatedAt: nowIso };
      }
      return c;
    });
    contractsRef.current = nextList;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', nextList);
    setContracts(nextList);
    if (nextList.length > 0) {
      safeSyncContractsToFirestore(nextList).catch(() => {});
      if (isSupabaseConfigured) safeSyncContractsToSupabase(nextList).catch(() => {});
    }
  };

  const handleUpdateContractCustomer = (
    id: string,
    customerName: string,
    customerPhone: string,
    customerDocType: RentalContract['customerDocType'],
    customerDocNote: string
  ) => {
    const nowIso = new Date().toISOString();
    const nextList = contractsRef.current.map(c => {
      if (c.id === id) {
        return { ...c, customerName, customerPhone, customerDocType, customerDocNote, updatedAt: nowIso };
      }
      return c;
    });
    contractsRef.current = nextList;
    skipNextContractEffectSyncRef.current = true;
    saveStoredData('contracts', nextList);
    setContracts(nextList);
    if (nextList.length > 0) {
      safeSyncContractsToFirestore(nextList).catch(() => {});
      if (isSupabaseConfigured) safeSyncContractsToSupabase(nextList).catch(() => {});
    }

    // Also sync updated customer info into Customer Management
    setCustomers(prevCusts => {
      const normalizedPhone = customerPhone?.trim();
      const existing = prevCusts.find(c => normalizedPhone && c.phone?.trim() === normalizedPhone);
      if (existing) {
        return prevCusts.map(c => {
          if (c.id === existing.id) {
            return {
              ...c,
              name: customerName || c.name,
              idNumber: c.idNumber || ((customerDocType === 'CCCD' || customerDocType === 'CCCD_And_1M') ? customerDocNote?.match(/\d{9,12}/)?.[0] || '' : ''),
              notes: c.notes || (customerDocNote ? `Cọc/Giấy tờ: ${customerDocNote}` : undefined)
            };
          }
          return c;
        });
      } else if (normalizedPhone) {
        const newCust: Customer = {
          id: `cust-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          name: customerName?.trim() || 'Khách thuê',
          phone: normalizedPhone,
          idNumber: (customerDocType === 'CCCD' || customerDocType === 'CCCD_And_1M') ? customerDocNote?.match(/\d{9,12}/)?.[0] || '' : '',
          email: '',
          address: '',
          trustLevel: 'High',
          rentalCount: 1,
          notes: customerDocNote ? `Cọc/Giấy tờ: ${customerDocNote}` : undefined,
          createdAt: new Date().toISOString()
        };
        return [newCust, ...prevCusts];
      }
      return prevCusts;
    });

    addToast(
      'Cập nhật thông tin khách hàng',
      'info',
      `Thông tin khách hàng của hợp đồng đã được cập nhật thành công (Đã đồng bộ sang mục Khách hàng).`
    );
  };

  const handleDeleteContract = async (id: string) => {
    const contractToDelete = contracts.find(c => c.id === id);
    if (!contractToDelete) return;

    isDeletingRef.current = true;

    try {
      // 1. Ghi nhận ID vào danh sách đã xóa vĩnh viễn (Tombstones theo ID duy nhất)
      addDeletedContractIds([contractToDelete.id]);

      // 2. Xóa khỏi danh sách và lưu vào LocalStorage ngay lập tức
      const updatedContracts = contractsRef.current.filter(c => c.id !== id);
      contractsRef.current = updatedContracts;
      skipNextContractEffectSyncRef.current = true;
      setContracts(updatedContracts);
      saveStoredData('contracts', updatedContracts);

      // 3. Đồng bộ xóa lên Supabase & Firestore SONG SONG (không để Firestore chặn trước Supabase)
      await Promise.allSettled([
        isSupabaseConfigured
          ? safeDeleteContractsOnSupabase(updatedContracts, [contractToDelete.id]).catch(err => {
              console.warn('[Supabase Delete Sync] Error:', err);
            })
          : Promise.resolve(),
        syncDataToFirestore('deleted_contracts_store', Array.from(getDeletedContractIds())).catch(() => null),
        forceSyncContractsToFirestore(updatedContracts).catch(err => {
          console.warn('[Firestore Delete Sync] Error:', err);
        })
      ]);

      // 4. Phát tín hiệu realtime tới mọi thiết bị khác để đồng bộ xóa tức thì
      await broadcastToAllDevices(
        'Hợp đồng đã bị xóa',
        `Hợp đồng ${contractToDelete.contractCode} đã bị xóa khỏi hệ thống.`,
        {
          type: 'CONTRACT_DELETED',
          contractId: contractToDelete.id,
          contractCode: contractToDelete.contractCode
        }
      ).catch(() => null);

    // Adjust camera statuses based on remaining Active and Overdue contracts
    setCameras(prevCams =>
      prevCams.map(cam => {
        const wasRented = contractToDelete.items.some(i => i.cameraId === cam.id);
        if (wasRented) {
          // See if any of the remaining contracts keep this camera rented
          const isStillRented = updatedContracts.some(
            c => (c.status === 'Active' || c.status === 'Overdue') && c.items.some(i => i.cameraId === cam.id)
          );
          if (!isStillRented) {
            return { ...cam, status: 'Available' as const };
          }
        }
        return cam;
      })
    );

    // Update or remove customer from customer list
    const customerPhone = contractToDelete.customerPhone?.trim();
    const customerId = contractToDelete.customerId;
    const remainingContractsForCust = updatedContracts.filter(
      c => (customerPhone && c.customerPhone?.trim() === customerPhone) || (customerId && c.customerId === customerId)
    );

    if (remainingContractsForCust.length === 0) {
      // Customer has no remaining contracts -> Delete from customer list!
      setCustomers(prevCusts =>
        prevCusts.filter(cust => {
          if (customerPhone && cust.phone?.trim() === customerPhone) return false;
          if (customerId && cust.id === customerId) return false;
          return true;
        })
      );
      addToast(
        'Đã xóa hợp đồng và thông tin khách hàng',
        'info',
        `Đã xóa hợp đồng ${contractToDelete.contractCode} và tự động xóa hồ sơ khách hàng "${contractToDelete.customerName}" do không còn đơn thuê nào.`
      );
    } else {
      // Customer still has other contracts -> update their rentalCount and totalSpent
      const newTotalSpent = remainingContractsForCust.reduce((sum, c) => sum + (c.paidAmount || 0), 0);
      setCustomers(prevCusts =>
        prevCusts.map(cust => {
          if ((customerPhone && cust.phone?.trim() === customerPhone) || (customerId && cust.id === customerId)) {
            return {
              ...cust,
              rentalCount: remainingContractsForCust.length,
              totalSpent: newTotalSpent
            };
          }
          return cust;
        })
      );
      addToast(
        'Đã xóa hợp đồng thành công',
        'info',
        `Đã xóa hợp đồng ${contractToDelete.contractCode} và cập nhật lại thông tin khách hàng "${contractToDelete.customerName}".`
      );
    }
  } finally {
    setTimeout(() => {
      isDeletingRef.current = false;
    }, 1500);
  }
};

  const handleDeleteContracts = async (ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const idSet = new Set(ids);
    const contractsToDelete = contracts.filter(c => idSet.has(c.id));
    if (contractsToDelete.length === 0) return;

    isDeletingRef.current = true;

    try {
      // 1. Ghi nhận toàn bộ ID vào danh sách đã xóa vĩnh viễn (Tombstones theo ID)
      const deletedIds = contractsToDelete.map(c => c.id);
      addDeletedContractIds(deletedIds);

      // 2. Xóa khỏi danh sách và lưu vào LocalStorage ngay lập tức
      const updatedContracts = contractsRef.current.filter(c => !idSet.has(c.id));
      contractsRef.current = updatedContracts;
      skipNextContractEffectSyncRef.current = true;
      setContracts(updatedContracts);
      saveStoredData('contracts', updatedContracts);

      // 3. Đồng bộ xóa lên Supabase & Firestore SONG SONG (không để Firestore chặn trước Supabase)
      await Promise.allSettled([
        isSupabaseConfigured
          ? safeDeleteContractsOnSupabase(updatedContracts, deletedIds).catch(err => {
              console.warn('[Supabase Bulk Delete Sync] Error:', err);
            })
          : Promise.resolve(),
        syncDataToFirestore('deleted_contracts_store', Array.from(getDeletedContractIds())).catch(() => null),
        forceSyncContractsToFirestore(updatedContracts).catch(err => {
          console.warn('[Firestore Bulk Delete Sync] Error:', err);
        })
      ]);

      // 4. Phát tín hiệu realtime tới mọi thiết bị khác
      await broadcastToAllDevices(
        'Hợp đồng đã bị xóa hàng loạt',
        `Đã xóa ${contractsToDelete.length} hợp đồng khỏi hệ thống.`,
        {
          type: 'CONTRACT_BULK_DELETED',
          contractIds: ids,
          contractCodes: contractsToDelete.map(c => c.contractCode).filter(Boolean)
        }
      ).catch(() => null);

    // 5. Cập nhật trạng thái máy ảnh tương ứng
    setCameras(prevCams =>
      prevCams.map(cam => {
        const wasRented = contractsToDelete.some(c => c.items.some(i => i.cameraId === cam.id));
        if (wasRented) {
          const isStillRented = updatedContracts.some(
            c => (c.status === 'Active' || c.status === 'Overdue') && c.items.some(i => i.cameraId === cam.id)
          );
          if (!isStillRented) {
            return { ...cam, status: 'Available' as const };
          }
        }
        return cam;
      })
    );

    addToast(
      'Đã xóa hợp đồng hàng loạt',
      'success',
      `Đã xóa vĩnh viễn ${contractsToDelete.length} hợp đồng thành công khỏi hệ thống.`
    );
  } finally {
    setTimeout(() => {
      isDeletingRef.current = false;
    }, 1500);
  }
};

  // Operations: CAMERAS
  const handleAddCamera = (newCam: Camera) => {
    const camWithTs: Camera = { ...newCam, updatedAt: new Date().toISOString() };
    setCameras(prev => [...prev, camWithTs]);
  };

  const handleUpdateCamera = (updatedCam: Camera) => {
    const camWithTs: Camera = { ...updatedCam, updatedAt: new Date().toISOString() };
    setCameras(prev => prev.map(c => (c.id === camWithTs.id ? camWithTs : c)));
  };

  const handleDeleteCamera = (id: string) => {
    const remaining = camerasRef.current.filter(c => c.id !== id);
    camerasRef.current = remaining;
    skipNextCameraEffectSyncRef.current = true;
    saveStoredData('cameras', remaining);
    setCameras(remaining);
    syncDataToFirestore('cameras_store', remaining);
    if (isSupabaseConfigured) {
      safeDeleteCameraOnSupabase(remaining, id).catch(err => {
        console.warn('[Supabase Delete Camera Sync] Error:', err);
      });
    }
  };

  const handleReorderCameras = (newCameras: Camera[]) => {
    const nowIso = new Date().toISOString();
    setCameras(newCameras.map(c => ({ ...c, updatedAt: nowIso })));
  };

  // Operations: CUSTOMERS
  const handleAddCustomer = (newCust: Customer) => {
    setCustomers(prev => [...prev, newCust]);
  };

  const handleUpdateCustomer = (updatedCust: Customer) => {
    setCustomers(prev => prev.map(c => (c.id === updatedCust.id ? updatedCust : c)));
  };

  const handleDeleteCustomer = (id: string) => {
    setCustomers(prev => prev.filter(c => c.id !== id));
  };

  // Operations: EXPENSES
  const handleAddExpense = (newExp: Expense) => {
    setExpenses(prev => [newExp, ...prev]);
  };

  const handleUpdateExpense = (updatedExp: Expense) => {
    setExpenses(prev => prev.map(e => e.id === updatedExp.id ? updatedExp : e));
  };

  const handleDeleteExpense = (id: string) => {
    setExpenses(prev => prev.filter(e => e.id !== id));
  };

  // Operations: AUTHENTICATION (Firebase Auth + Firestore Role-Based Access)
  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBootstrapError('');
    const fullName = bootstrapFullName.trim();
    const username = bootstrapUsername.trim().toLowerCase();
    if (!fullName || !username) {
      setBootstrapError('Vui lòng nhập đầy đủ Họ tên và Tên đăng nhập!');
      return;
    }
    if (bootstrapPassword.length < 6) {
      setBootstrapError('Mật khẩu Quản trị viên phải có ít nhất 6 ký tự!');
      return;
    }
    if (bootstrapPassword !== bootstrapConfirm) {
      setBootstrapError('Xác nhận mật khẩu không trùng khớp!');
      return;
    }

    setAuthLoading(true);
    try {
      await callAdminUsersApi('bootstrap-admin', {
        fullName,
        username,
        password: bootstrapPassword
      });
      const profile = await loginWithFirebase(username, bootstrapPassword);
      setCurrentUser(profile);
      setNeedsAdminSetup(false);
      setBootstrapPassword('');
      setBootstrapConfirm('');
      addToast('Đã thiết lập tài khoản Quản trị viên bảo mật thành công!', 'success');
    } catch (err: any) {
      setBootstrapError(translateFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');

    const now = Date.now();
    if (loginLockedUntil > now) {
      const waitSec = Math.ceil((loginLockedUntil - now) / 1000);
      setLoginError(`Bạn đã nhập sai quá 5 lần. Vui lòng đợi ${waitSec} giây rồi thử lại.`);
      return;
    }

    setAuthLoading(true);
    try {
      const profile = await loginWithFirebase(usernameInput, passwordInput);
      setCurrentUser(profile);
      setLoginError('');
      setUsernameInput('');
      setPasswordInput('');
      setFailedLoginAttempts(0);
      setLoginLockedUntil(0);
    } catch (err: any) {
      const nextAttempts = failedLoginAttempts + 1;
      setFailedLoginAttempts(nextAttempts);
      if (nextAttempts >= 5) {
        setLoginLockedUntil(Date.now() + 60 * 1000);
        setLoginError('Nhập sai 5 lần liên tiếp! Tạm khóa đăng nhập 60 giây để bảo vệ tài khoản.');
      } else {
        setLoginError(translateFirebaseAuthError(err));
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    setLoginError('');
    setAuthLoading(true);
    try {
      const profile = await loginWithGoogleFirebase();
      if (profile) {
        setCurrentUser(profile);
        setFailedLoginAttempts(0);
        setLoginLockedUntil(0);
      }
    } catch (err: any) {
      setLoginError(translateFirebaseAuthError(err));
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await logoutFirebase();
    } catch (err) {
      console.warn('Logout warning:', err);
    }
    setCurrentUser(null);
    setProfileDropdownOpen(false);
  };

  const handleChangeAvatar = async (newAvatarUrl: string) => {
    if (!newAvatarUrl || !currentUser) return;
    try {
      await updateOwnProfileInFirestore(currentUser.id, { avatar: newAvatarUrl });
      const updatedUser = { ...currentUser, avatar: newAvatarUrl };
      setCurrentUser(updatedUser);
      setRegisteredUsers(prev => prev.map(u => (u.id === currentUser.id ? updatedUser : u)));
      addToast('Đã cập nhật ảnh đại diện thành công!', 'success');
      setShowChangeAvatarModal(false);
    } catch (err: any) {
      addToast('Lỗi cập nhật ảnh đại diện', 'error', err?.message);
    }
  };

  const handleOpenEditProfile = () => {
    if (!currentUser) return;
    setEditProfileFullName(currentUser.fullName || '');
    setEditProfileUsername(currentUser.username || '');
    setEditProfileAvatar(currentUser.avatar || '');
    setEditProfilePassword('');
    setEditProfileError('');
    setShowEditProfileModal(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setEditProfileError('');
    const trimmedName = editProfileFullName.trim();

    if (!trimmedName) {
      setEditProfileError('Vui lòng nhập Họ và tên!');
      return;
    }

    try {
      await updateOwnProfileInFirestore(currentUser.id, {
        fullName: trimmedName,
        avatar: editProfileAvatar || currentUser.avatar
      });
      const updatedUser: AppUserProfile = {
        ...currentUser,
        fullName: trimmedName,
        avatar: editProfileAvatar || currentUser.avatar
      };
      setCurrentUser(updatedUser);
      setRegisteredUsers(prev => prev.map(u => (u.id === currentUser.id ? updatedUser : u)));
      addToast('Đã cập nhật thông tin hồ sơ!', 'success');
      setShowEditProfileModal(false);
    } catch (err: any) {
      setEditProfileError(err?.message || 'Không thể lưu hồ sơ!');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePasswordError('');
    setChangePasswordSuccess('');

    if (!changePasswordState.oldPassword) {
      setChangePasswordError('Vui lòng nhập mật khẩu hiện tại!');
      return;
    }
    if (!changePasswordState.newPassword) {
      setChangePasswordError('Mật khẩu mới không được để trống!');
      return;
    }
    if (changePasswordState.newPassword.length < 6) {
      setChangePasswordError('Mật khẩu mới phải có ít nhất 6 ký tự!');
      return;
    }
    if (changePasswordState.newPassword !== changePasswordState.confirmPassword) {
      setChangePasswordError('Xác nhận mật khẩu mới không trùng khớp!');
      return;
    }

    try {
      await changeOwnPasswordFirebase(changePasswordState.oldPassword, changePasswordState.newPassword);
      setChangePasswordSuccess('Chúc mừng! Đã đổi mật khẩu bảo mật thành công!');
      setChangePasswordState({ oldPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err: any) {
      setChangePasswordError(translateFirebaseAuthError(err));
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError('');
    setForgotSuccess('');

    const input = forgotUsername.trim().toLowerCase();
    if (!input) {
      setForgotError('Vui lòng nhập Email hoặc Tên tài khoản!');
      return;
    }

    if (!input.includes('@') || input.endsWith('@caos.local')) {
      setForgotError('Tài khoản nhân viên nội bộ không thể tự đặt lại mật khẩu. Vui lòng liên hệ Quản trị viên (Admin) để được cấp mật khẩu mới.');
      return;
    }

    try {
      await sendPasswordResetForEmail(input);
      setForgotSuccess(`Đã gửi liên kết đặt lại mật khẩu tới email ${input}. Vui lòng kiểm tra hộp thư (kể cả mục Spam).`);
    } catch (err: any) {
      setForgotError(translateFirebaseAuthError(err));
    }
  };

  const handleAddNewStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError('');

    const username = newStaffUser.username.trim().toLowerCase();
    const fullName = newStaffUser.fullName.trim();
    const password = newStaffUser.password;
    const role = newStaffUser.role === 'admin' ? 'admin' : 'staff';

    if (!username || !fullName || (!editingStaffId && !password)) {
      setStaffError('Vui lòng nhập đầy đủ tất cả thông tin!');
      return;
    }

    if (username.length < 3) {
      setStaffError('Tên tài khoản phải dài từ 3 ký tự trở lên!');
      return;
    }

    if (password && password.length < 6) {
      setStaffError('Mật khẩu phải dài từ 6 ký tự trở lên để đảm bảo bảo mật!');
      return;
    }

    try {
      if (editingStaffId) {
        await callAdminUsersApi('update-user', {
          uid: editingStaffId,
          fullName,
          role,
          password: password || undefined
        });
        const refreshed = await fetchAllUsersFromFirestore();
        setRegisteredUsers(refreshed);

        if (editingStaffId === currentUser?.id) {
          const self = refreshed.find(u => u.id === currentUser.id);
          if (self) setCurrentUser(self);
        }

        setEditingStaffId(null);
        setNewStaffUser({ username: '', password: '', fullName: '', role: 'staff' });
        setStaffError('Đã cập nhật tài khoản thành công!');
        addToast('Cập nhật tài khoản thành công!', 'success');
      } else {
        await callAdminUsersApi('create-user', {
          username,
          password,
          fullName,
          role
        });
        const refreshed = await fetchAllUsersFromFirestore();
        setRegisteredUsers(refreshed);
        setNewStaffUser({ username: '', password: '', fullName: '', role: 'staff' });
        setStaffError('Đã tạo tài khoản thành công!');
        addToast('Đã tạo tài khoản nhân viên mới!', 'success');
      }
    } catch (err: any) {
      setStaffError(err?.message || 'Không thể lưu tài khoản!');
    }
  };

  const handleDeleteStaff = async (id: string) => {
    if (id === currentUser?.id) {
      setStaffError('Không thể tự xóa tài khoản đang đăng nhập!');
      return;
    }
    try {
      await callAdminUsersApi('delete-user', { uid: id });
      const refreshed = await fetchAllUsersFromFirestore();
      setRegisteredUsers(refreshed);
      if (editingStaffId === id) {
        setEditingStaffId(null);
        setNewStaffUser({ username: '', password: '', fullName: '', role: 'staff' });
      }
      setStaffError('Đã xóa tài khoản thành công!');
      addToast('Đã xóa tài khoản!', 'info');
    } catch (err: any) {
      setStaffError(err?.message || 'Không thể xóa tài khoản!');
    }
  };

  // While checking Firebase Auth session on initial load
  if (authInitializing) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-200 select-none">
        <div className="w-12 h-12 rounded-2xl bg-orange-600/20 border border-orange-500/30 flex items-center justify-center mb-4 animate-pulse">
          <ShieldCheck className="w-6 h-6 text-orange-400" />
        </div>
        <p className="text-sm font-bold text-white tracking-wide">Đang xác thực phiên đăng nhập...</p>
        <p className="text-xs text-slate-400 mt-1">Kết nối bảo mật Firebase Auth</p>
      </div>
    );
  }

  // If user is not authenticated, render the glorious login experience screen
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col md:flex-row antialiased relative overflow-hidden select-none">
        
        {/* Background glow effects */}
        <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-indigo-500/5 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute bottom-0 left-0 w-[600px] h-[600px] bg-orange-500/5 rounded-full blur-3xl pointer-events-none"></div>
        
        {/* Decorative Grid Overlay */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#0f172a_1px,transparent_1px),linear-gradient(to_bottom,#0f172a_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-30 pointer-events-none"></div>

        {/* Left decoration panel with customizable brand colors and Unsplash setup - Hidden on Mobile */}
        <div className="hidden md:flex md:w-5/12 lg:w-6/12 xl:w-7/12 bg-slate-900 text-white relative flex-col justify-between p-8 lg:p-16 border-r border-slate-800/80">
          <div className="absolute inset-0 opacity-20 pointer-events-none mix-blend-overlay bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-orange-400 via-rose-600 to-indigo-900"></div>
          <div 
            className="absolute inset-0 bg-cover bg-center opacity-30 mix-blend-luminosity pointer-events-none" 
            style={{ backgroundImage: `url('https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=1200&auto=format&fit=crop&q=80')` }}
          ></div>
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/40 to-slate-950/10 opacity-70 pointer-events-none"></div>

          {/* Dynamic Top Brand section */}
          <div className="flex items-center gap-3.5 relative z-10 bg-slate-950/40 backdrop-blur-md p-4 rounded-3xl border border-white/10 w-fit">
            {logoIconType === 'upload' && logoBase64 ? (
              <div className="w-14 h-14 rounded-full overflow-hidden border border-white/20 bg-white/10 flex items-center justify-center shadow-xl">
                <img src={logoBase64} alt="Custom Logo" className="w-full h-full object-cover" />
              </div>
            ) : (
              <span 
                className="w-14 h-14 rounded-full text-white shadow-xl flex items-center justify-center transition scale-100 hover:scale-105 font-bold"
                style={{ backgroundColor: logoIconColor }}
              >
                {logoIconType === 'aperture' && <Aperture className="w-8 h-8" />}
                {logoIconType === 'film' && <Film className="w-8 h-8" />}
                {logoIconType === 'sparkles' && <Sparkles className="w-8 h-8 text-yellow-300" />}
                {logoIconType === 'smile' && <Smile className="w-8 h-8" />}
                {logoIconType === 'image' && <ImageIcon className="w-8 h-8" />}
                {(logoIconType === 'camera' || logoIconType === 'upload') && <CameraIcon className="w-8 h-8" />}
              </span>
            )}
            <div className="leading-tight pr-4">
              <span className="font-sans font-black text-white text-lg tracking-widest block uppercase">
                {logoText || 'TIỆM ẢNH NHÀ CAOS'}
              </span>
              <span className="text-[10px] text-slate-300 font-mono block tracking-widest uppercase mt-0.5">{logoSubtitle || 'CHO THUÊ MÁY ẢNH GIÁ RẺ'}</span>
            </div>
          </div>

          {/* Welcome Message Text Block */}
          <div className="my-6 md:my-0 space-y-4 md:space-y-6 max-w-xl relative z-10 md:mt-auto md:mb-auto pt-4 md:pt-0">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1 text-[10px] font-bold text-orange-400 border border-orange-500/30 rounded-full bg-orange-500/10 uppercase tracking-widest leading-none">
              <ShieldCheck className="w-3.5 h-3.5 mr-0.5 animate-pulse" /> Phiên bản máy chủ đám mây bảo mật
            </span>
            <div className="space-y-3 md:space-y-4">
              <h2 className="text-2xl sm:text-3xl lg:text-5xl font-display font-black text-white tracking-tight leading-none animate-fade-in">
                Quản lý Cho thuê <br className="hidden md:inline" /> 
                <span className="text-transparent bg-clip-text bg-gradient-to-r from-orange-400 via-amber-300 to-yellow-200">Thiết bị Studio</span>
              </h2>
              <p className="hidden sm:block text-slate-300 text-sm leading-relaxed font-normal">
                Hệ sinh thái chuyên nghiệp hỗ trợ vận hành tối ưu khâu đặt máy chụp ảnh, lens, đèn quay chụp, quản toán hợp đồng, thu nợ, báo biểu doanh số thực chuẩn xác nhất.
              </p>
            </div>

            {/* List of elegant key benefits - Hidden on mobile/tablets to keep login quick */}
            <div className="hidden md:block space-y-3.5 pt-4 border-t border-slate-800/50 max-w-lg">
              <div className="flex items-start gap-3">
                <span className="p-1 rounded-lg bg-orange-500/15 border border-orange-500/20 text-orange-400 mt-0.5 shrink-0">
                  <Check className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-bold text-slate-200">Đặt lịch biểu quan hợp nhất (Smart Calendar)</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Xếp lịch camera, lens theo thời gian thực trực quan, hoàn toàn chống trùng lặp lịch thiết bị.</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <span className="p-1 rounded-lg bg-orange-500/15 border border-orange-500/20 text-orange-400 mt-0.5 shrink-0">
                  <Check className="w-3.5 h-3.5" />
                </span>
                <div>
                  <h4 className="text-sm font-bold text-slate-200">Quản trị khách hàng & Tổng hợp doanh thu</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Chụp báo cáo tài chính doanh thu, chi phí phát sinh, công nợ xấu và khấu hao kho thiết bị.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Footer of decorative block */}
          <div className="hidden sm:flex relative z-10 text-[11px] text-slate-500 select-none items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>© 2026 {logoText || 'TIỆM ẢNH NHÀ CAOS'} Enterprise Suite • Kết nối máy chủ an toàn</span>
          </div>
        </div>

        {/* Right authentic login sheet form */}
        <div className="flex-grow bg-slate-950 flex flex-col justify-center p-3.5 xs:p-5 sm:p-12 lg:p-16 relative z-10 min-h-screen">
          
          {/* Ambient Glow behind the card */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-orange-500/10 rounded-full blur-3xl pointer-events-none"></div>

          <div className="max-w-md w-full mx-auto relative z-10">
            
            {/* Mobile-only beautiful branding logotype */}
            <div className="flex md:hidden items-center justify-center gap-2.5 mb-7 select-none animate-fade-in">
              {logoIconType === 'upload' && logoBase64 ? (
                <div className="w-11 h-11 rounded-full overflow-hidden border border-white/20 bg-slate-900 flex items-center justify-center shadow-lg shadow-orange-500/10 shrink-0">
                  <img src={logoBase64} alt="Custom Logo" className="w-full h-full object-cover" />
                </div>
              ) : (
                <span 
                  className="w-11 h-11 rounded-full text-white shadow-lg flex items-center justify-center shadow-orange-500/10 shrink-0 font-bold"
                  style={{ backgroundColor: logoIconColor }}
                >
                  {logoIconType === 'aperture' && <Aperture className="w-6.5 h-6.5" />}
                  {logoIconType === 'film' && <Film className="w-6.5 h-6.5" />}
                  {logoIconType === 'sparkles' && <Sparkles className="w-6.5 h-6.5 text-yellow-300" />}
                  {logoIconType === 'smile' && <Smile className="w-6.5 h-6.5" />}
                  {logoIconType === 'image' && <ImageIcon className="w-6.5 h-6.5" />}
                  {(logoIconType === 'camera' || logoIconType === 'upload') && <CameraIcon className="w-6.5 h-6.5" />}
                </span>
              )}
              <div className="leading-tight text-left">
                <span className="font-sans font-black text-white text-base tracking-widest block uppercase">
                  {logoText || 'TIỆM ẢNH NHÀ CAOS'}
                </span>
                <span className="text-[9px] text-orange-400 font-mono block tracking-widest uppercase font-bold mt-0.5">{logoSubtitle || 'CHO THUÊ MÁY ẢNH GIÁ RẺ'}</span>
              </div>
            </div>
            
            <div className="bg-slate-900/95 backdrop-blur-md border border-slate-800 p-5 xs:p-7 sm:p-9 rounded-2xl shadow-2xl space-y-4 xs:space-y-5 transition duration-300 hover:border-slate-700/60 hover:shadow-[0_0_50px_-12px_rgba(249,115,22,0.15)]">
              
              {needsAdminSetup ? (
                // FIRST-TIME ADMIN BOOTSTRAP (Only shown once when zero admins exist in Firebase)
                <>
                  <div className="space-y-2 select-none">
                    <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest bg-emerald-500/10 px-3 py-1 rounded-lg border border-emerald-500/25 inline-block leading-none">
                      Thiết lập bảo mật lần đầu
                    </span>
                    <h3 className="text-2xl font-black text-white tracking-tight">Tạo Quản trị viên gốc</h3>
                    <p className="text-slate-400 text-xs">Hệ thống chưa có tài khoản Quản trị trên Firebase Auth. Hãy đặt mật khẩu mạnh để khóa quyền quản trị.</p>
                  </div>

                  {bootstrapError && (
                    <div className="bg-rose-500/10 border border-rose-500/30 p-3.5 rounded-xl text-xs text-rose-450 font-medium flex items-center gap-2.5">
                      <span className="p-1 bg-rose-500/20 text-rose-400 rounded-lg shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                      </span>
                      <span>{bootstrapError}</span>
                    </div>
                  )}

                  <form onSubmit={handleBootstrapAdmin} className="space-y-3.5">
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Họ và tên</label>
                      <input
                        type="text"
                        required
                        value={bootstrapFullName}
                        onChange={(e) => setBootstrapFullName(e.target.value)}
                        placeholder="Chủ tiệm / Quản trị viên"
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white focus:outline-hidden focus:border-orange-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Tên đăng nhập (hoặc Gmail)</label>
                      <input
                        type="text"
                        required
                        value={bootstrapUsername}
                        onChange={(e) => setBootstrapUsername(e.target.value)}
                        placeholder="ví dụ: admin hoặc email@gmail.com"
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm font-bold text-white font-mono lowercase focus:outline-hidden focus:border-orange-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Mật khẩu mới (tối thiểu 6 ký tự)</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={bootstrapPassword}
                        onChange={(e) => setBootstrapPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm font-bold text-white font-mono focus:outline-hidden focus:border-orange-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Xác nhận mật khẩu</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={bootstrapConfirm}
                        onChange={(e) => setBootstrapConfirm(e.target.value)}
                        placeholder="Nhập lại mật khẩu"
                        className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm font-bold text-white font-mono focus:outline-hidden focus:border-orange-500"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full py-3 px-4 rounded-xl text-xs font-bold text-white shadow-lg hover:brightness-110 active:scale-[0.98] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      style={{ backgroundColor: logoIconColor }}
                    >
                      <ShieldCheck className="w-4 h-4" />
                      {authLoading ? 'Đang khởi tạo...' : 'Hoàn tất thiết lập Quản trị viên'}
                    </button>
                  </form>
                </>
              ) : (
                // SECURE FIREBASE LOGIN
                <>
                  <div className="space-y-2 select-none">
                    <span className="text-[10px] font-bold text-orange-400 uppercase tracking-widest bg-orange-500/10 px-3 py-1 rounded-lg border border-orange-500/25 inline-block leading-none">
                      Hệ thống vận hành bảo mật
                    </span>
                    <h3 className="text-2xl font-black text-white tracking-tight">Đăng nhập cổng kết nối</h3>
                    <p className="text-slate-400 text-xs">Vui lòng nhập tài khoản và mật khẩu được Quản trị viên cấp.</p>
                  </div>

                  {/* ERROR FLASH */}
                  {loginError && (
                    <div className="bg-rose-500/10 border border-rose-500/30 p-3.5 rounded-xl text-xs text-rose-450 font-medium flex items-center gap-2.5">
                      <span className="p-1 bg-rose-500/20 text-rose-400 rounded-lg shrink-0">
                        <Lock className="w-3.5 h-3.5" />
                      </span>
                      <span>{loginError}</span>
                    </div>
                  )}

                  {/* FORM COMPONENT */}
                  <form onSubmit={handleLogin} className="space-y-4">
                    
                    {/* Username field */}
                    <div className="space-y-1.5">
                      <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Tên tài khoản hoặc Email</label>
                      <div className="relative group">
                        <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-500 transition-colors group-focus-within:text-orange-400">
                          <User className="w-4 h-4" />
                        </span>
                        <input
                          type="text"
                          required
                          autoComplete="username"
                          value={usernameInput}
                          onChange={(e) => setUsernameInput(e.target.value)}
                          placeholder="ví dụ: admin hoặc email@gmail.com"
                          className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white placeholder-slate-600 focus:outline-hidden focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-all font-mono"
                        />
                      </div>
                    </div>

                    {/* Password field */}
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center text-[10px]">
                        <label className="font-bold text-slate-400 uppercase tracking-wider">Mật khẩu (Password)</label>
                        <button
                          type="button"
                          onClick={() => {
                            setForgotUsername('');
                            setForgotFullName('');
                            setForgotNewPassword('');
                            setForgotConfirmPassword('');
                            setForgotStep(1);
                            setForgotError('');
                            setForgotSuccess('');
                            setShowForgotPasswordModal(true);
                          }}
                          className="font-bold text-orange-400 hover:text-orange-300 hover:underline transition-colors cursor-pointer"
                        >
                          Quên mật khẩu?
                        </button>
                      </div>
                      <div className="relative group">
                        <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-slate-500 transition-colors group-focus-within:text-orange-400">
                          <Lock className="w-4 h-4" />
                        </span>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={passwordInput}
                          onChange={(e) => setPasswordInput(e.target.value)}
                          placeholder="••••••••"
                          className="w-full pl-10 pr-10 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white placeholder-slate-600 focus:outline-hidden focus:border-orange-500 focus:ring-1 focus:ring-orange-500/30 transition-all font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-500 hover:text-slate-300 transition-colors cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={authLoading}
                      className="w-full py-3 px-4 rounded-xl text-xs font-bold text-white shadow-lg shadow-orange-950/10 hover:brightness-110 active:scale-[0.98] transition-all text-center flex items-center justify-center gap-2 cursor-pointer mt-2 disabled:opacity-60"
                      style={{ backgroundColor: logoIconColor }}
                    >
                      <UserCheck className="w-4 h-4" />
                      {authLoading ? 'Đang xác thực...' : 'Truy cập hệ thống'}
                    </button>

                  </form>

                  {/* GOOGLE SIGN-IN FOR AUTHORIZED ACCOUNTS */}
                  <div className="relative flex py-1 items-center">
                    <div className="flex-grow border-t border-slate-800"></div>
                    <span className="flex-shrink mx-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">hoặc</span>
                    <div className="flex-grow border-t border-slate-800"></div>
                  </div>

                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={handleGoogleLogin}
                    className="w-full py-2.5 px-4 rounded-xl text-xs font-bold text-slate-200 bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 transition-all flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.4 1 3.5 3.6 1.6 7.4l3.7 2.8C6.2 7.2 8.9 5 12 5z"/>
                      <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6l3.7 2.9c2.2-2 3.7-5 3.7-8.7z"/>
                      <path fill="#FBBC05" d="M5.3 14.8c-.2-.8-.4-1.6-.4-2.8s.2-2 .4-2.8L1.6 6.4C.6 8.4 0 10.6 0 12.8s.6 4.4 1.6 6.4l3.7-2.4z"/>
                      <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3.1 0-5.8-2.1-6.7-5l-3.7 2.8C3.5 21.4 7.4 24 12 24z"/>
                    </svg>
                    <span>Đăng nhập bằng Google (Tài khoản đã cấp quyền)</span>
                  </button>

                  <div className="pt-2 border-t border-slate-800/60 text-center">
                    <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Tài khoản nội bộ do Quản trị viên cấp. Không hỗ trợ tự đăng ký.</span>
                    </p>
                  </div>
                </>
              )}

            </div>
          </div>
        </div>

        {/* Forgot Password Modal */}
        {showForgotPasswordModal && (
          <div className="fixed inset-0 bg-black/85 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fade-in text-left">
            <div className="bg-slate-900 rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-800 flex flex-col text-slate-100">
              
              {/* Header */}
              <div className="px-6 py-4.5 border-b border-slate-800 flex justify-between items-center bg-slate-950/40 select-none">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 bg-orange-500/10 text-orange-400 rounded-lg border border-orange-500/20">
                    <Key className="w-4.5 h-4.5" />
                  </span>
                  <div>
                    <h3 className="font-bold text-white text-base">Khôi phục mật khẩu</h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Gửi liên kết đặt lại qua Email hoặc liên hệ Quản trị viên
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setShowForgotPasswordModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              {/* Content */}
              <div className="p-6 space-y-4">
                {forgotError && (
                  <div className="bg-rose-500/10 border border-rose-500/30 p-3 rounded-xl text-xs text-rose-450 font-medium flex items-center gap-2.5">
                    <span className="shrink-0 p-1 bg-rose-500/20 text-rose-400 rounded-md">
                      <Lock className="w-3.5 h-3.5" />
                    </span>
                    <span>{forgotError}</span>
                  </div>
                )}

                {forgotSuccess && (
                  <div className="bg-emerald-500/10 border border-emerald-500/30 p-3 rounded-xl text-xs text-emerald-400 font-semibold flex items-center gap-2.5">
                    <span className="shrink-0 p-1 bg-emerald-500/20 text-emerald-400 rounded-md">
                      <ShieldCheck className="w-3.5 h-3.5" />
                    </span>
                    <span>{forgotSuccess}</span>
                  </div>
                )}

                <form onSubmit={handleForgotPasswordSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                      Email tài khoản (Gmail)
                    </label>
                    <input
                      type="text"
                      required
                      value={forgotUsername}
                      onChange={(e) => setForgotUsername(e.target.value)}
                      placeholder="Nhập email đã đăng ký (vd: ten@gmail.com)"
                      className="w-full px-3.5 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-sm font-semibold text-white placeholder-slate-600 focus:outline-hidden focus:border-orange-500 transition-all font-mono"
                    />
                    <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
                      * Nếu bạn dùng tài khoản nhân viên nội bộ (không gắn Gmail), vui lòng nhờ <strong className="text-orange-400">Quản trị viên (Admin)</strong> cấp lại mật khẩu mới trong mục Quản lý tài khoản.
                    </p>
                  </div>

                  <div className="pt-2 flex items-center justify-end gap-3 select-none">
                    <button
                      type="button"
                      onClick={() => setShowForgotPasswordModal(false)}
                      className="px-4 py-2 border border-slate-800 hover:bg-slate-800 rounded-xl text-xs font-bold text-slate-400 hover:text-white transition cursor-pointer"
                    >
                      Đóng
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-xl transition shadow-xs cursor-pointer flex items-center gap-1.5"
                    >
                      <span>Gửi link đặt lại</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </form>
              </div>

            </div>
          </div>
        )}
      </div>
    );
  }

  const renderNavItem = (
    tabId: 'calendar' | 'contracts' | 'equipment' | 'customers' | 'revenue' | 'expenses',
    label: string,
    description: string,
    IconComponent: React.ComponentType<{ className?: string }>,
    badgeCount?: number
  ) => {
    const isActive = activeTab === tabId;
    return (
      <button
        key={tabId}
        type="button"
        onClick={() => setActiveTab(tabId)}
        className={`w-full group/nav relative rounded-2xl transition-all duration-200 flex items-center cursor-pointer ${
          sidebarCollapsed ? 'justify-center p-2.5' : 'justify-between px-3 py-2.5'
        } ${
          isActive
            ? 'bg-white text-slate-900 shadow-[0_4px_20px_rgba(0,0,0,0.06),0_1px_3px_rgba(0,0,0,0.04)] ring-1 ring-slate-900/5'
            : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
        }`}
        title={sidebarCollapsed ? label : undefined}
      >
        <div className={`flex items-center gap-3 min-w-0 ${sidebarCollapsed ? 'justify-center' : ''}`}>
          {/* Modern Minimal Icon Pill */}
          <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition-all duration-200 ${
            isActive 
              ? 'bg-orange-500 text-white shadow-sm shadow-orange-500/30' 
              : 'text-slate-500 group-hover/nav:text-slate-800 group-hover/nav:bg-white/80'
          }`}>
            <IconComponent className={`w-[19px] h-[19px] ${isActive ? 'stroke-[2.2]' : 'stroke-[1.8] group-hover/nav:stroke-[2]'}`} />
          </div>

          {!sidebarCollapsed && (
            <div className="leading-tight text-left min-w-0">
              <span className={`block text-[13.5px] tracking-tight transition-colors ${isActive ? 'font-black text-slate-900' : 'font-semibold text-slate-700 group-hover/nav:text-slate-900'}`}>
                {label}
              </span>
              <span className={`text-[11px] block truncate transition-colors ${isActive ? 'text-slate-500 font-medium' : 'text-slate-400 font-normal group-hover/nav:text-slate-500'}`}>
                {description}
              </span>
            </div>
          )}
        </div>

        {/* Badge count */}
        {!sidebarCollapsed && badgeCount !== undefined && badgeCount > 0 && (
          <span className="bg-rose-500 text-white text-[10px] font-black px-1.5 py-0.5 rounded-full shadow-xs shrink-0">
            {badgeCount}
          </span>
        )}

        {/* Floating Tooltip in collapsed mode */}
        {sidebarCollapsed && (
          <div className="absolute left-full ml-3 px-3 py-1.5 bg-slate-900 text-white text-xs font-bold rounded-xl shadow-2xl whitespace-nowrap opacity-0 pointer-events-none group-hover/nav:opacity-100 transition-opacity z-50 flex items-center gap-1.5">
            <span>{label}</span>
            {badgeCount !== undefined && badgeCount > 0 && (
              <span className="bg-rose-500 text-white text-[9px] px-1.5 py-0.2 rounded-full">
                {badgeCount}
              </span>
            )}
          </div>
        )}
      </button>
    );
  };

  return (
    <div className="h-[100dvh] bg-white md:bg-[#f4f5f8] flex font-sans antialiased w-full max-w-full overflow-hidden p-0 md:p-3 md:gap-3">
      
      {/* MODERN FLOATING RAIL / EXPANDABLE SIDEBAR - Matching Reference Design */}
      <aside 
        className={`hidden md:flex flex-col shrink-0 h-full py-2 select-none z-30 transition-all duration-300 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[245px] lg:w-[255px]'
        }`}
      >
        {/* Brand Logo & Toggle Header */}
        <div className={`p-2 flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between'} mb-3 relative`}>
          <div 
            onClick={() => setShowLogoModal(true)}
            className={`flex items-center gap-2.5 cursor-pointer group/logo transition-all ${sidebarCollapsed ? 'justify-center' : 'min-w-0'}`}
            title="Thay đổi Logo & Thương hiệu"
          >
            {logoIconType === 'upload' && logoBase64 ? (
              <div className="w-11 h-11 rounded-full overflow-hidden border border-slate-200/80 flex items-center justify-center bg-white shrink-0 shadow-xs group-hover/logo:scale-105 group-hover/logo:shadow-md transition-all">
                <img src={logoBase64} alt="Logo" className="w-full h-full object-cover" />
              </div>
            ) : (
              <div 
                className="w-11 h-11 rounded-full text-white shrink-0 shadow-xs flex items-center justify-center font-bold group-hover/logo:scale-105 transition-transform"
                style={{ backgroundColor: logoIconColor }}
              >
                {logoIconType === 'aperture' && <Aperture className="w-5.5 h-5.5" />}
                {logoIconType === 'film' && <Film className="w-5.5 h-5.5" />}
                {logoIconType === 'sparkles' && <Sparkles className="w-5.5 h-5.5 text-yellow-300" />}
                {logoIconType === 'smile' && <Smile className="w-5.5 h-5.5" />}
                {logoIconType === 'image' && <ImageIcon className="w-5.5 h-5.5" />}
                {(logoIconType === 'camera' || logoIconType === 'upload') && <CameraIcon className="w-5.5 h-5.5" />}
              </div>
            )}
          </div>

          {/* Toggle Sidebar Button */}
          {!sidebarCollapsed ? (
            <button
              type="button"
              onClick={toggleSidebar}
              className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-white/80 transition cursor-pointer shrink-0"
              title="Thu nhỏ thanh điều hướng"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleSidebar}
              className="absolute -right-3 top-5 w-6 h-6 bg-white border border-slate-200 rounded-full shadow-md flex items-center justify-center text-slate-500 hover:text-orange-600 hover:scale-110 transition cursor-pointer z-50"
              title="Mở rộng thanh điều hướng"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Sidebar Nav Items */}
        <nav className="flex-1 px-1 py-1 space-y-4 overflow-y-auto scrollbar-none">
          {/* Section 1: MENU */}
          <div>
            {!sidebarCollapsed ? (
              <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Menu
              </div>
            ) : (
              <div className="w-5 h-px bg-slate-200 mx-auto my-1.5" />
            )}
            <div className="space-y-1">
              {renderNavItem('calendar', 'Lịch máy', 'Xếp lịch máy & lens', Calendar)}
              {renderNavItem('contracts', 'Đơn thuê', 'Hợp đồng & trạng thái', FileText, pendingOrOverdueContractsCount)}
              {renderNavItem('equipment', 'Kho thiết bị', 'Kho máy, lens & đèn', CameraIcon)}
              {renderNavItem('customers', 'Khách hàng', 'Hồ sơ khách thuê', Users)}
              {renderNavItem('revenue', 'Doanh thu', 'Báo cáo & lợi nhuận', TrendingUp)}
              {renderNavItem('expenses', 'Khoản chi', 'Chi phí vận hành', DollarSign)}
            </div>
          </div>

          {/* Section 2: CÀI ĐẶT & HỆ THỐNG - Ẩn đi, bấm chọn mới hiện ra */}
          <div>
            {!sidebarCollapsed ? (
              <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Cài đặt
              </div>
            ) : (
              <div className="w-5 h-px bg-slate-200 mx-auto my-1.5" />
            )}

            <button
              type="button"
              onClick={() => setShowLogoModal(true)}
              className={`w-full group/nav relative rounded-2xl transition-all duration-200 flex items-center ${
                sidebarCollapsed ? 'justify-center p-2' : 'justify-between px-3 py-2.5'
              } cursor-pointer text-slate-600 hover:text-slate-900 hover:bg-white/80 active:scale-98`}
              title="Cài đặt hệ thống (Thương hiệu & Sao lưu)"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-slate-100/90 text-slate-600 group-hover/nav:bg-orange-50 group-hover/nav:text-orange-600 transition-all duration-200">
                  <Settings className="w-[19px] h-[19px] stroke-[1.8] group-hover/nav:stroke-[2.2]" />
                </div>
                {!sidebarCollapsed && (
                  <div className="leading-tight text-left min-w-0">
                    <span className="block text-[13.5px] font-semibold text-slate-700 group-hover/nav:text-slate-900 tracking-tight">
                      Cài đặt
                    </span>
                    <span className="text-[11px] block truncate text-slate-400 font-normal">
                      Thương hiệu & Sao lưu
                    </span>
                  </div>
                )}
              </div>
            </button>
          </div>
        </nav>

        {/* Section 3: TÀI KHOẢN (Bottom Profile Card) */}
        <div className="pt-2 relative">
          {!sidebarCollapsed && (
            <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {accountSectionTitle || 'Tài khoản'}
            </div>
          )}
          <div 
            onClick={() => setSidebarDropdownOpen(!sidebarDropdownOpen)}
            className={`flex items-center ${sidebarCollapsed ? 'justify-center' : 'justify-between'} p-2 rounded-2xl hover:bg-white/80 transition-all cursor-pointer group/prof`}
            title="Nhấp để tùy chọn hồ sơ & tài khoản"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative shrink-0">
                <div className="w-9 h-9 rounded-xl overflow-hidden border border-slate-200 bg-white shadow-2xs">
                  <img 
                    src={currentUser?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=faces'} 
                    alt="Avatar" 
                    className="w-full h-full object-cover" 
                  />
                </div>
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
              </div>

              {!sidebarCollapsed && (
                <div className="min-w-0 text-left leading-tight">
                  <span className="font-extrabold text-xs text-slate-900 block truncate group-hover/prof:text-orange-600 transition-colors">
                    {currentUser?.fullName || 'Quản trị viên'}
                  </span>
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-[10px] text-slate-400 font-mono block truncate">
                      @{currentUser?.username || 'admin'}
                    </span>
                    <span className={`text-[8.5px] font-extrabold uppercase px-1 py-0.2 rounded ${
                      currentUser?.role === 'admin' 
                        ? 'bg-orange-100 text-orange-700' 
                        : 'bg-emerald-100 text-emerald-700'
                    }`}>
                      {currentUser?.role === 'admin' ? 'Admin' : 'Staff'}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {!sidebarCollapsed && (
              <ChevronDown className={`w-4 h-4 text-slate-400 group-hover/prof:text-slate-700 transition-transform ${sidebarDropdownOpen ? 'rotate-180' : ''}`} />
            )}
          </div>

          {/* User Profile Popup Menu in Sidebar */}
          {sidebarDropdownOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setSidebarDropdownOpen(false)} />
              <div className={`absolute ${sidebarCollapsed ? 'left-full ml-2 bottom-2' : 'left-1 right-1 bottom-full mb-2'} bg-white rounded-2xl shadow-xl border border-slate-200/90 py-1.5 z-50 text-left text-xs text-slate-800 animate-fade-in divide-y divide-slate-100 w-56`}>
                <div className="px-3.5 py-2 bg-gradient-to-br from-slate-50 to-orange-50/30">
                  <p className="font-black text-slate-900 text-xs truncate">{currentUser?.fullName}</p>
                  <p className="text-[10.5px] text-slate-400 font-mono truncate">@{currentUser?.username} • {currentUser?.role === 'admin' ? 'Quản trị viên' : 'Nhân viên'}</p>
                </div>
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => { setSidebarDropdownOpen(false); handleOpenEditProfile(); }}
                    className="w-full px-3.5 py-2 hover:bg-orange-50 text-left font-bold text-slate-800 hover:text-orange-600 transition flex items-center gap-2 cursor-pointer"
                  >
                    <UserCheck className="w-3.5 h-3.5 text-orange-500" />
                    <span>Chỉnh sửa hồ sơ cá nhân</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setSidebarDropdownOpen(false); setShowChangePasswordModal(true); }}
                    className="w-full px-3.5 py-2 hover:bg-orange-50 text-left font-bold text-slate-700 hover:text-orange-600 transition flex items-center gap-2"
                  >
                    <Key className="w-3.5 h-3.5 text-slate-400" />
                    <span>Đổi mật khẩu</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { 
                      setSidebarDropdownOpen(false); 
                      setSelectedAvatarUrl(currentUser?.avatar || '');
                      setShowChangeAvatarModal(true); 
                    }}
                    className="w-full px-3.5 py-2 hover:bg-orange-50 text-left font-bold text-slate-700 hover:text-orange-600 transition flex items-center gap-2"
                  >
                    <Smile className="w-3.5 h-3.5 text-slate-400" />
                    <span>Đổi ảnh đại diện</span>
                  </button>
                  {currentUser?.role === 'admin' && (
                    <button
                      type="button"
                      onClick={() => { setSidebarDropdownOpen(false); setShowManageUsersModal(true); }}
                      className="w-full px-3.5 py-2 hover:bg-orange-50 text-left font-bold text-slate-700 hover:text-orange-600 transition flex items-center gap-2"
                    >
                      <Users className="w-3.5 h-3.5 text-slate-400" />
                      <span>Quản lý tài khoản</span>
                    </button>
                  )}
                </div>
                <div className="py-1">
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full px-3.5 py-2 hover:bg-rose-50 text-rose-600 font-bold text-left transition flex items-center gap-2"
                  >
                    <LogOut className="w-3.5 h-3.5 text-rose-500" />
                    <span>Đăng xuất</span>
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* RIGHT MAIN WORKSPACE CANVAS - Grand Floating Sheet Matching Reference Image */}
      <div className="flex-grow flex flex-col min-w-0 w-full max-w-full h-full bg-white rounded-none md:rounded-[28px] border-0 md:border md:border-slate-200/70 md:shadow-[0_4px_30px_rgba(0,0,0,0.03)] overflow-hidden relative">
        
        {/* SLEEK MODERN HEADER BAR */}
        <header className="px-3.5 sm:px-6 pt-[max(6px,calc(env(safe-area-inset-top,0px)+2px))] pb-2 sm:py-3.5 flex items-center justify-between border-b border-slate-100/90 select-none shrink-0 bg-white backdrop-blur-md sticky top-0 z-30">
          
          {/* Left: Mobile User Profile / Desktop Breadcrumb */}
          <div className="flex items-center gap-3 min-w-0 relative">
            {/* Mobile: Modern User Avatar & Identity Chip */}
            <div className="md:hidden flex items-center min-w-0">
              <button
                type="button"
                onClick={() => setProfileDropdownOpen(!profileDropdownOpen)}
                className="flex items-center gap-2.5 p-1 pr-2 rounded-2xl hover:bg-slate-50 active:scale-98 transition-all cursor-pointer group text-left min-w-0 border border-transparent hover:border-slate-200/60"
                title="Quản lý tài khoản & Cài đặt"
              >
                {/* Avatar with Status Ring */}
                <div className="relative shrink-0">
                  <div className="w-10 h-10 rounded-full overflow-hidden border-2 border-orange-500/25 bg-white shadow-3xs group-hover:scale-105 transition-transform ring-2 ring-orange-100/80">
                    <img 
                      src={currentUser?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=faces'} 
                      alt="Avatar" 
                      className="w-full h-full object-cover" 
                    />
                  </div>
                  <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                </div>

                {/* Identity Info */}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-black text-gray-900 leading-tight truncate">
                      {currentUser?.fullName || 'Quản trị viên'}
                    </span>
                    <span className="text-[8px] font-black uppercase px-1.5 py-0.2 rounded bg-orange-100 text-orange-700 tracking-wide shrink-0">
                      {currentUser?.role === 'admin' ? 'Admin' : 'Staff'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-[10px] font-bold text-gray-400 truncate leading-tight">
                      {logoText || 'TIỆM ẢNH NHÀ CAOS'}
                    </span>
                    <ChevronDown className={`w-3 h-3 text-gray-400 group-hover:text-gray-700 transition-transform ${profileDropdownOpen ? 'rotate-180' : ''}`} />
                  </div>
                </div>
              </button>

              {/* Mobile Profile & System Dropdown */}
              {profileDropdownOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setProfileDropdownOpen(false)} />
                  <div className="absolute left-0 top-full mt-2 bg-white rounded-2xl shadow-2xl border border-slate-200/90 py-1.5 z-50 text-left text-xs text-slate-800 animate-fade-in divide-y divide-slate-100 w-64 max-w-[calc(100vw-32px)]">
                    <div className="px-4 py-3 bg-gradient-to-br from-slate-50 to-orange-50/40">
                      <div className="flex items-center gap-2.5">
                        <div className="w-10 h-10 rounded-full overflow-hidden border border-orange-200 shrink-0">
                          <img 
                            src={currentUser?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=faces'} 
                            alt="Avatar" 
                            className="w-full h-full object-cover" 
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="font-black text-slate-900 text-xs truncate">{currentUser?.fullName || 'Quản trị viên'}</p>
                          <p className="text-[10px] text-slate-500 font-mono truncate mt-0.5">
                            @{currentUser?.username || 'admin'} • {currentUser?.role === 'admin' ? 'Quản trị viên' : 'Nhân viên'}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => { setProfileDropdownOpen(false); handleOpenEditProfile(); }}
                        className="w-full px-3.5 py-2.5 hover:bg-orange-50 text-left font-bold text-slate-800 hover:text-orange-600 transition flex items-center gap-2.5 cursor-pointer"
                      >
                        <UserCheck className="w-4 h-4 text-orange-500" />
                        <span>Chỉnh sửa hồ sơ cá nhân</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { setProfileDropdownOpen(false); setShowChangePasswordModal(true); }}
                        className="w-full px-3.5 py-2.5 hover:bg-orange-50 text-left font-bold text-slate-700 hover:text-orange-600 transition flex items-center gap-2.5 cursor-pointer"
                      >
                        <Key className="w-4 h-4 text-slate-400" />
                        <span>Đổi mật khẩu</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => { 
                          setProfileDropdownOpen(false); 
                          setSelectedAvatarUrl(currentUser?.avatar || '');
                          setShowChangeAvatarModal(true); 
                        }}
                        className="w-full px-3.5 py-2.5 hover:bg-orange-50 text-left font-bold text-slate-700 hover:text-orange-600 transition flex items-center gap-2.5 cursor-pointer"
                      >
                        <Smile className="w-4 h-4 text-slate-400" />
                        <span>Đổi ảnh đại diện</span>
                      </button>
                      {currentUser?.role === 'admin' && (
                        <>
                          <button
                            type="button"
                            onClick={() => { setProfileDropdownOpen(false); setShowManageUsersModal(true); }}
                            className="w-full px-3.5 py-2.5 hover:bg-orange-50 text-left font-bold text-slate-700 hover:text-orange-600 transition flex items-center gap-2.5 cursor-pointer"
                          >
                            <Users className="w-4 h-4 text-slate-400" />
                            <span>Quản lý tài khoản</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => { setProfileDropdownOpen(false); setShowLogoModal(true); }}
                            className="w-full px-3.5 py-2.5 hover:bg-orange-50 text-left font-bold text-slate-700 hover:text-orange-600 transition flex items-center gap-2.5 cursor-pointer"
                          >
                            <Palette className="w-4 h-4 text-slate-400" />
                            <span>Thương hiệu & Logo</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => { setProfileDropdownOpen(false); setShowBackupModal(true); }}
                            className="w-full px-3.5 py-2.5 hover:bg-orange-50 text-left font-bold text-slate-700 hover:text-orange-600 transition flex items-center gap-2.5 cursor-pointer"
                          >
                            <Database className="w-4 h-4 text-slate-400" />
                            <span>Sao lưu dữ liệu</span>
                          </button>
                        </>
                      )}
                    </div>

                    <div className="py-1">
                      <button
                        type="button"
                        onClick={() => { setProfileDropdownOpen(false); handleLogout(); }}
                        className="w-full px-3.5 py-2.5 hover:bg-rose-50 text-rose-600 font-bold text-left transition flex items-center gap-2.5 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4 text-rose-500" />
                        <span>Đăng xuất</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Desktop Clean Breadcrumb (As seen in Reference: Maham > Overview) */}
            <div className="hidden md:flex items-center gap-2 text-xs">
              <span className="text-slate-400 font-medium">{logoText || 'Tiệm ảnh Nhà Caos'}</span>
              <ChevronRight className="w-3.5 h-3.5 text-slate-300 stroke-[2.5]" />
              <div className="flex items-center gap-1.5 text-slate-800 font-extrabold bg-slate-100/70 px-2.5 py-1 rounded-xl border border-slate-200/50">
                {activeTab === 'calendar' && <Calendar className="w-3.5 h-3.5 text-orange-600" />}
                {activeTab === 'contracts' && <FileText className="w-3.5 h-3.5 text-orange-600" />}
                {activeTab === 'equipment' && <CameraIcon className="w-3.5 h-3.5 text-orange-600" />}
                {activeTab === 'customers' && <Users className="w-3.5 h-3.5 text-orange-600" />}
                {activeTab === 'revenue' && <TrendingUp className="w-3.5 h-3.5 text-orange-600" />}
                {activeTab === 'expenses' && <DollarSign className="w-3.5 h-3.5 text-orange-600" />}
                <span>
                  {activeTab === 'calendar' && 'Lịch máy'}
                  {activeTab === 'contracts' && 'Đơn thuê'}
                  {activeTab === 'equipment' && 'Kho thiết bị'}
                  {activeTab === 'customers' && 'Khách hàng'}
                  {activeTab === 'revenue' && 'Doanh thu'}
                  {activeTab === 'expenses' && 'Khoản chi'}
                </span>
              </div>
            </div>
          </div>

          {/* Right: Clean Minimal Actions (Search, Date, Notification) */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {/* System Date Badge */}
            <div 
              className="hidden sm:flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 text-slate-700 px-3 py-1.5 rounded-full text-xs font-bold select-none shadow-3xs"
              title="Ngày hoạt động của hệ thống"
            >
              <Calendar className="w-3.5 h-3.5 text-orange-600 shrink-0" />
              <span className="text-slate-400 font-medium">Hôm nay:</span>
              <span className="font-mono font-black text-slate-800">{formatDMY(systemDate)}</span>
            </div>

            {/* Clean Minimal Search Button (Spotlight Trigger) */}
            <button
              type="button"
              onClick={() => setIsSearchModalOpen(true)}
              className="w-10 h-10 sm:w-9 sm:h-9 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-slate-100 text-slate-500 hover:text-slate-900 flex items-center justify-center transition cursor-pointer shadow-3xs group active:scale-95"
              title="Tìm kiếm nhanh (Ctrl + K)"
            >
              <Search className="w-4 h-4 group-hover:scale-110 transition-transform" />
            </button>

            {/* Notification Center */}
            <NotificationCenter
              contracts={contracts}
              cameras={cameras}
              onUpdateContractStatus={handleUpdateContractStatus}
              systemDate={systemDate}
              setSystemDate={setSystemDate}
            />
          </div>
        </header>

        {/* MOBILE NAVIGATION BAR */}
        <div className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-2xl border-t border-gray-200/80 shadow-[0_-8px_30px_rgba(0,0,0,0.06)] pb-[max(8px,env(safe-area-inset-bottom,4px))] pt-2 px-2 flex justify-between items-center select-none">
          {[
            { id: 'calendar', label: 'Lịch máy', icon: Calendar },
            { 
              id: 'contracts', 
              label: 'Đơn thuê', 
              icon: FileText, 
              badge: contracts.filter(c => c.status === 'Pending' || c.status === 'Overdue').length 
            },
            { id: 'equipment', label: 'Thiết bị', icon: CameraIcon },
            { id: 'customers', label: 'Khách', icon: Users },
            { id: 'revenue', label: 'Doanh thu', icon: TrendingUp },
            { id: 'expenses', label: 'Khoản chi', icon: DollarSign },
          ].map(tab => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id as any)}
                className={`relative flex flex-col items-center justify-center flex-1 py-0.5 px-0.5 transition-all duration-150 cursor-pointer active:scale-92 ${
                  isActive ? 'text-orange-600' : 'text-gray-400 active:text-gray-700'
                }`}
              >
                <div className="relative flex items-center justify-center">
                  <div className={`p-1.5 rounded-xl transition-all duration-200 ${
                    isActive 
                      ? 'bg-orange-500 text-white shadow-md shadow-orange-500/25 scale-105' 
                      : 'text-gray-400 hover:text-gray-600'
                  }`}>
                    <tab.icon className="w-5 h-5 stroke-[2.2]" />
                  </div>

                  {tab.badge && tab.badge > 0 ? (
                    <span className="absolute -top-1 -right-1.5 bg-rose-600 text-white text-[8.5px] font-black min-w-4 h-4 px-1 rounded-full flex items-center justify-center shadow-xs border-2 border-white animate-pulse">
                      {tab.badge > 9 ? '9+' : tab.badge}
                    </span>
                  ) : null}
                </div>

                <span className={`text-[10px] tracking-tight mt-1 transition-all leading-none ${
                  isActive ? 'font-black text-orange-600' : 'font-semibold text-gray-500'
                }`}>
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* MAIN BODY AREA */}
        <main 
          className="flex-grow w-full max-w-full px-2 sm:px-6 md:px-8 py-2.5 sm:py-6 pb-24 md:pb-6 overflow-y-auto overflow-x-hidden touch-pan-y" 
          style={{ 
            WebkitOverflowScrolling: 'touch', 
            overscrollBehaviorY: 'contain',
            paddingBottom: 'max(96px, calc(env(safe-area-inset-bottom, 0px) + 76px))' 
          }}
        >

          <div className="w-full max-w-full overflow-hidden">
            {activeTab === 'calendar' && (
              <TabErrorBoundary tabName="Lịch Đặt Máy">
                <BookingCalendar
                  cameras={cameras}
                  contracts={contracts}
                  customers={customers}
                  onAddContract={handleAddContract}
                  onUpdateContract={handleUpdateContract}
                  onUpdateContractStatus={handleUpdateContractStatus}
                  onDeleteContract={currentUser?.role === 'admin' ? handleDeleteContract : undefined}
                  selectedDate={selectedDate}
                  setSelectedDate={setSelectedDate}
                  systemDate={systemDate}
                  shopName={logoText}
                />
              </TabErrorBoundary>
            )}

            {activeTab === 'contracts' && (
              <TabErrorBoundary tabName="Đơn Thuê">
                <ContractManager
                  contracts={contracts}
                  cameras={cameras}
                  customers={customers}
                  onAddContract={handleAddContract}
                  onUpdateContract={handleUpdateContract}
                  onUpdateContractStatus={handleUpdateContractStatus}
                  onDeleteContract={currentUser?.role === 'admin' ? handleDeleteContract : undefined}
                  onDeleteContracts={currentUser?.role === 'admin' ? handleDeleteContracts : undefined}
                  onUpdateContractNote={handleUpdateContractNote}
                  onUpdateContractCustomer={handleUpdateContractCustomer}
                  initialSearchQuery={contractManagerSearch}
                  systemDate={systemDate}
                  isAdmin={currentUser?.role === 'admin'}
                  onFixDuplicateContracts={currentUser?.role === 'admin' ? handleFixDuplicateContracts : undefined}
                  shopName={logoText}
                />
              </TabErrorBoundary>
            )}

            {activeTab === 'equipment' && (
              <TabErrorBoundary tabName="Kho Thiết Bị">
                <EquipmentTracker
                  cameras={cameras}
                  onAddCamera={handleAddCamera}
                  onUpdateCamera={handleUpdateCamera}
                  onDeleteCamera={handleDeleteCamera}
                  onReorderCameras={handleReorderCameras}
                  currentUserRole={currentUser?.role}
                  contracts={contracts}
                  initialSearchQuery={equipmentTrackerSearch}
                  systemDate={systemDate}
                />
              </TabErrorBoundary>
            )}

            {activeTab === 'revenue' && (
              <TabErrorBoundary tabName="Doanh Thu">
                {currentUser?.role === 'admin' ? (
                  <RevenueDashboard
                    contracts={contracts}
                    expenses={expenses}
                    cameras={cameras}
                    onMarkOwnerSettled={handleMarkOwnerSettled}
                    onUpdateConsignmentItemPayout={handleUpdateConsignmentItemPayout}
                    onRenameConsignmentOwner={handleRenameConsignmentOwner}
                    onRenameConsignmentItem={handleRenameConsignmentItem}
                    onUpdateConsignmentOwnerPhone={handleUpdateConsignmentOwnerPhone}
                  />
                ) : (
                  <div className="bg-white rounded-2xl p-8 text-center border border-gray-150 shadow-xs">
                    <ShieldCheck className="w-12 h-12 text-rose-500 mx-auto mb-3" />
                    <h3 className="text-lg font-bold text-gray-900">Không có quyền truy cập</h3>
                    <p className="text-sm text-gray-500 mt-1">Vui lòng đăng nhập tài khoản Quản trị viên (Admin) để xem báo cáo tài chính.</p>
                  </div>
                )}
              </TabErrorBoundary>
            )}

            {activeTab === 'customers' && (
              <TabErrorBoundary tabName="Khách Hàng">
                <CustomerManager
                  customers={customers}
                  contracts={contracts}
                  onAddCustomer={handleAddCustomer}
                  onUpdateCustomer={handleUpdateCustomer}
                  onDeleteCustomer={currentUser?.role === 'admin' ? handleDeleteCustomer : undefined}
                  initialSearchQuery={customerManagerSearch}
                />
              </TabErrorBoundary>
            )}

            {activeTab === 'expenses' && (
              <TabErrorBoundary tabName="Khoản Chi">
                {currentUser?.role === 'admin' ? (
                  <ExpenseTracker
                    expenses={expenses}
                    onAddExpense={handleAddExpense}
                    onUpdateExpense={handleUpdateExpense}
                    onDeleteExpense={handleDeleteExpense}
                  />
                ) : (
                  <div className="bg-white rounded-2xl p-8 text-center border border-gray-150 shadow-xs">
                    <ShieldCheck className="w-12 h-12 text-rose-500 mx-auto mb-3" />
                    <h3 className="text-lg font-bold text-gray-900">Không có quyền truy cập</h3>
                    <p className="text-sm text-gray-500 mt-1">Vui lòng đăng nhập tài khoản Quản trị viên (Admin) để quản lý ngân sách khoản chi.</p>
                  </div>
                )}
              </TabErrorBoundary>
            )}
          </div>
        </main>

      </div>

      {/* SPOTLIGHT QUICK SEARCH MODAL */}
      {isSearchModalOpen && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-start justify-center pt-16 sm:pt-24 px-4 animate-fade-in">
          <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity" onClick={() => setIsSearchModalOpen(false)} />
          <div className="relative w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-slate-200/90 overflow-hidden z-50 animate-fade-in divide-y divide-slate-100">
            <div className="p-4 flex items-center gap-3">
              <Search className="w-5 h-5 text-slate-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={headerSearchQuery}
                onChange={e => setHeaderSearchQuery(e.target.value)}
                placeholder="Tìm kiếm hợp đồng, khách hàng, số điện thoại, thiết bị..."
                className="w-full bg-transparent text-sm font-semibold text-slate-900 placeholder-slate-400 focus:outline-hidden"
              />
              {headerSearchQuery && (
                <button
                  type="button"
                  onClick={() => setHeaderSearchQuery('')}
                  className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <span className="text-[10px] font-bold text-slate-400 border border-slate-200 px-1.5 py-0.5 rounded-md">
                ESC
              </span>
            </div>

            {/* Search Filter Category Tabs (Visible when typing) */}
            {headerSearchQuery.trim() && (
              <div className="px-4 py-2 bg-slate-50 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setSearchFilterTab('all')}
                  className={`px-3 py-1 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
                    searchFilterTab === 'all'
                      ? 'bg-orange-600 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Tất cả ({searchResults.total})
                </button>
                <button
                  type="button"
                  onClick={() => setSearchFilterTab('contracts')}
                  className={`px-3 py-1 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
                    searchFilterTab === 'contracts'
                      ? 'bg-orange-600 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Đơn thuê ({searchResults.contracts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSearchFilterTab('equipment')}
                  className={`px-3 py-1 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
                    searchFilterTab === 'equipment'
                      ? 'bg-orange-600 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Thiết bị ({searchResults.cameras.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSearchFilterTab('customers')}
                  className={`px-3 py-1 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
                    searchFilterTab === 'customers'
                      ? 'bg-orange-600 text-white shadow-xs'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Khách hàng ({searchResults.customers.length})
                </button>
              </div>
            )}

            {/* Results Area */}
            <div className="max-h-[60vh] overflow-y-auto p-3">
              {!headerSearchQuery.trim() ? (
                <div className="py-10 text-center space-y-2">
                  <div className="w-10 h-10 rounded-2xl bg-orange-50 text-orange-600 mx-auto flex items-center justify-center font-bold">
                    <Search className="w-5 h-5" />
                  </div>
                  <div className="text-xs font-bold text-slate-700">Tìm kiếm thông minh toàn hệ thống</div>
                  <p className="text-[11px] text-slate-400 max-w-sm mx-auto leading-relaxed">
                    Hỗ trợ gõ tiếng Việt <b>có dấu hoặc không dấu</b>, tìm theo mã hợp đồng, tên khách, số điện thoại, CCCD hoặc tên thiết bị thuê.
                  </p>
                </div>
              ) : searchResults.total === 0 ? (
                <div className="py-10 text-center space-y-1.5">
                  <div className="text-xs font-bold text-slate-700">Không tìm thấy kết quả phù hợp</div>
                  <p className="text-[11px] text-slate-400">
                    Không có đơn thuê, thiết bị hay khách hàng nào khớp với "<span className="font-bold text-slate-600">{headerSearchQuery}</span>"
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Contracts */}
                  {(searchFilterTab === 'all' || searchFilterTab === 'contracts') && searchResults.contracts.length > 0 && (
                    <div>
                      <div className="px-2 pb-1.5 text-[10.5px] font-black uppercase tracking-wider text-slate-400 flex items-center justify-between">
                        <span>📋 Đơn thuê ({searchResults.contracts.length})</span>
                        <span className="text-[9.5px] font-normal lowercase text-slate-400">Bấm để mở đơn</span>
                      </div>
                      <div className="space-y-1.5">
                        {searchResults.contracts.map(c => {
                          const itemsText = (c.items || []).map(i => i.cameraName).join(', ') || 'Chưa chọn thiết bị';
                          const statusColor = 
                            c.status === 'Active' ? 'bg-emerald-100 text-emerald-800 border-emerald-200' :
                            c.status === 'Pending' ? 'bg-amber-100 text-amber-800 border-amber-200' :
                            c.status === 'Overdue' ? 'bg-rose-100 text-rose-800 border-rose-200' :
                            'bg-slate-100 text-slate-700 border-slate-200';

                          return (
                            <div
                              key={c.id}
                              onClick={() => {
                                setContractManagerSearch(c.contractCode);
                                setActiveTab('contracts');
                                setIsSearchModalOpen(false);
                              }}
                              className="p-3 rounded-2xl border border-slate-150/80 bg-white hover:bg-orange-50/60 hover:border-orange-250 cursor-pointer transition group shadow-3xs"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="font-black text-slate-900 text-xs sm:text-sm group-hover:text-orange-600 transition-colors truncate">
                                      {c.customerName}
                                    </span>
                                    <span className="font-mono text-[11px] font-bold text-orange-600 bg-orange-50 px-1.5 py-0.2 rounded border border-orange-200/60 shrink-0">
                                      {c.contractCode}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-600 font-medium mt-1 truncate">
                                    📷 <span className="text-slate-800 font-semibold">{itemsText}</span>
                                  </div>
                                  <div className="flex items-center gap-3 text-[10.5px] text-slate-400 mt-1 font-mono">
                                    <span>📞 {c.customerPhone}</span>
                                    <span>📅 {formatDMY(c.startDate)} ➔ {formatDMY(c.endDate)}</span>
                                  </div>
                                </div>
                                <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border shrink-0 uppercase tracking-wide ${statusColor}`}>
                                  {c.status}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Cameras */}
                  {(searchFilterTab === 'all' || searchFilterTab === 'equipment') && searchResults.cameras.length > 0 && (
                    <div>
                      <div className="px-2 pb-1.5 text-[10.5px] font-black uppercase tracking-wider text-slate-400 flex items-center justify-between">
                        <span>📷 Thiết bị ({searchResults.cameras.length})</span>
                        <span className="text-[9.5px] font-normal lowercase text-slate-400">Bấm để xem kho</span>
                      </div>
                      <div className="space-y-1.5">
                        {searchResults.cameras.map(cam => (
                          <div
                            key={cam.id}
                            onClick={() => {
                              setEquipmentTrackerSearch(cam.name);
                              setActiveTab('equipment');
                              setIsSearchModalOpen(false);
                            }}
                            className="p-3 rounded-2xl border border-slate-150/80 bg-white hover:bg-orange-50/60 hover:border-orange-250 cursor-pointer flex items-center justify-between transition group shadow-3xs"
                          >
                            <div className="min-w-0">
                              <span className="font-black text-slate-900 text-xs sm:text-sm block truncate group-hover:text-orange-600 transition-colors">
                                {cam.name}
                              </span>
                              <div className="flex items-center gap-2 text-[10.5px] text-slate-500 font-mono mt-0.5">
                                <span className="bg-slate-100 px-1.5 py-0.2 rounded font-semibold text-slate-600">{cam.category || 'Thiết bị'}</span>
                                {cam.serialNumber && <span>SN: {cam.serialNumber}</span>}
                              </div>
                            </div>
                            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border shrink-0 ${
                              cam.status === 'Available'
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                                : 'bg-blue-100 text-blue-800 border-blue-200'
                            }`}>
                              {cam.status === 'Available' ? 'Sẵn sàng' : 'Đang thuê'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Customers */}
                  {(searchFilterTab === 'all' || searchFilterTab === 'customers') && searchResults.customers.length > 0 && (
                    <div>
                      <div className="px-2 pb-1.5 text-[10.5px] font-black uppercase tracking-wider text-slate-400 flex items-center justify-between">
                        <span>👤 Khách hàng ({searchResults.customers.length})</span>
                        <span className="text-[9.5px] font-normal lowercase text-slate-400">Bấm để xem hồ sơ</span>
                      </div>
                      <div className="space-y-1.5">
                        {searchResults.customers.map(cust => (
                          <div
                            key={cust.id}
                            onClick={() => {
                              setCustomerManagerSearch(cust.phone || cust.name);
                              setActiveTab('customers');
                              setIsSearchModalOpen(false);
                            }}
                            className="p-3 rounded-2xl border border-slate-150/80 bg-white hover:bg-orange-50/60 hover:border-orange-250 cursor-pointer flex items-center justify-between transition group shadow-3xs"
                          >
                            <div className="min-w-0">
                              <span className="font-black text-slate-900 text-xs sm:text-sm block truncate group-hover:text-orange-600 transition-colors">
                                {cust.name}
                              </span>
                              <div className="flex items-center gap-3 text-[10.5px] text-slate-500 font-mono mt-0.5">
                                <span>📞 {cust.phone}</span>
                                {(cust.idCard || cust.idNumber) && <span>CCCD: {cust.idCard || cust.idNumber}</span>}
                              </div>
                            </div>
                            <span className="text-xs font-bold text-orange-600 group-hover:translate-x-0.5 transition-transform">
                              Xem hồ sơ ➔
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer tips */}
            <div className="px-4 py-2 bg-slate-50 border-t border-slate-150/70 text-[10.5px] text-slate-400 flex items-center justify-between">
              <span>💡 Gõ tiếng Việt có dấu hoặc không dấu</span>
              <span>Bấm <kbd className="font-mono bg-white border border-slate-200 px-1 rounded text-[9.5px]">ESC</kbd> để đóng</span>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modern Logo Customization Modal */}
      {showLogoModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-[9999] animate-fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-gray-100 flex flex-col max-h-[90vh]">
            
            {/* Modal Header with Tabs */}
            <div className="px-6 py-4.5 border-b border-gray-150 flex justify-between items-center bg-gray-50/70 select-none">
              <div>
                <h3 className="font-bold text-gray-900 text-base">Cài đặt hệ thống</h3>
                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-orange-500 text-white shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Palette className="w-3.5 h-3.5" />
                    <span>Thương hiệu & Logo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setShowLogoModal(false); setShowBackupModal(true); }}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5 text-slate-400" />
                    <span>Sao lưu dữ liệu</span>
                  </button>
                </div>
              </div>
              <button
                onClick={() => setShowLogoModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer self-start"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* Modal Content - Scrollable if small screen */}
            <div className="p-6 overflow-y-auto space-y-6">
              
              {/* BRAND LOGO PREVIEW BOX */}
              <div className="bg-gray-50 p-4 rounded-xl border border-gray-200/60 text-center flex flex-col items-center">
                <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mb-2.5">Xem trước biểu tượng Logo</span>
                <div className="bg-white border border-gray-150 p-3 rounded-2xl shadow-xs inline-flex items-center justify-center">
                  {logoIconType === 'upload' && logoBase64 ? (
                    <div className="w-16 h-16 rounded-full overflow-hidden border border-gray-200 flex items-center justify-center bg-white shrink-0 shadow-sm">
                      <img src={logoBase64} alt="Preview" className="w-full h-full object-cover" />
                    </div>
                  ) : (
                    <span 
                      className="w-16 h-16 rounded-full text-white shrink-0 flex items-center justify-center font-bold shadow-sm"
                      style={{ backgroundColor: logoIconColor }}
                    >
                      {logoIconType === 'aperture' && <Aperture className="w-9 h-9" />}
                      {logoIconType === 'film' && <Film className="w-9 h-9" />}
                      {logoIconType === 'sparkles' && <Sparkles className="w-9 h-9 text-yellow-200" />}
                      {logoIconType === 'smile' && <Smile className="w-9 h-9" />}
                      {logoIconType === 'image' && <ImageIcon className="w-9 h-9" />}
                      {(logoIconType === 'camera' || logoIconType === 'upload') && <CameraIcon className="w-9 h-9" />}
                    </span>
                  )}
                </div>
                <span className="text-[10px] text-gray-400 mt-2">Biểu tượng tròn đại diện hiển thị ở đầu thanh điều hướng sidebar</span>
              </div>

              {/* Form entries */}
              <div className="space-y-4">
                
                {/* Brand Name Input */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">Tên thương hiệu quán</label>
                  <input
                    type="text"
                    maxLength={30}
                    value={logoText}
                    onChange={(e) => setLogoText(e.target.value)}
                    placeholder="ví dụ: Tiệm ảnh nhà Caos"
                    className="w-full px-3 py-2 text-sm border border-gray-250 rounded-lg focus:outline-hidden focus:border-orange-500 focus:ring-1 focus:ring-orange-500 font-semibold"
                  />
                  <p className="text-[10.5px] text-gray-400 mt-1">
                    Dùng cho tiêu đề tab trình duyệt, màn hình đăng nhập và thanh chỉ mục.
                  </p>
                </div>

                {/* Account Section Title */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">Nhãn mục "Tài khoản" trên sidebar</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={accountSectionTitle}
                    onChange={(e) => setAccountSectionTitle(e.target.value)}
                    placeholder="ví dụ: Tài khoản"
                    className="w-full px-3 py-2 text-sm border border-gray-250 rounded-lg focus:outline-hidden focus:border-orange-500 focus:ring-1 focus:ring-orange-500 font-medium text-gray-700 text-xs"
                  />
                  <p className="text-[10.5px] text-gray-400 mt-1">Nhãn tiêu đề nhỏ hiển thị phía trên hồ sơ nhân viên trong sidebar.</p>
                </div>

                {/* Icon option selector */}
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">Phương thức &amp; Kiểu biểu tượng (Icon)</label>
                  <div className="grid grid-cols-4 gap-2 mb-3">
                    
                    {/* Camera */}
                    <button
                      type="button"
                      onClick={() => setLogoIconType('camera')}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition ${
                        logoIconType === 'camera'
                          ? 'border-orange-500 bg-orange-50/40 text-orange-600 font-bold'
                          : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
                      }`}
                    >
                      <CameraIcon className="w-5 h-5" />
                      <span className="text-[10px]">Máy ảnh</span>
                    </button>

                    {/* Aperture */}
                    <button
                      type="button"
                      onClick={() => setLogoIconType('aperture')}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition ${
                        logoIconType === 'aperture'
                          ? 'border-orange-500 bg-orange-50/40 text-orange-600 font-bold'
                          : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
                      }`}
                    >
                      <Aperture className="w-5 h-5" />
                      <span className="text-[10px]">Khẩu độ</span>
                    </button>

                    {/* Film */}
                    <button
                      type="button"
                      onClick={() => setLogoIconType('film')}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition ${
                        logoIconType === 'film'
                          ? 'border-orange-500 bg-orange-50/40 text-orange-600 font-bold'
                          : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
                      }`}
                    >
                      <Film className="w-5 h-5" />
                      <span className="text-[10px]">Cuộn phim</span>
                    </button>

                    {/* Sparkles */}
                    <button
                      type="button"
                      onClick={() => setLogoIconType('sparkles')}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition ${
                        logoIconType === 'sparkles'
                          ? 'border-orange-500 bg-orange-50/40 text-orange-600 font-bold'
                          : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
                      }`}
                    >
                      <Sparkles className="w-5 h-5" />
                      <span className="text-[10px]">Lấp lánh</span>
                    </button>

                    {/* Smile */}
                    <button
                      type="button"
                      onClick={() => setLogoIconType('smile')}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition ${
                        logoIconType === 'smile'
                          ? 'border-orange-500 bg-orange-50/40 text-orange-600 font-bold'
                          : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
                      }`}
                    >
                      <Smile className="w-5 h-5" />
                      <span className="text-[10px]">Thân thiện</span>
                    </button>

                    {/* Image */}
                    <button
                      type="button"
                      onClick={() => setLogoIconType('image')}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition ${
                        logoIconType === 'image'
                          ? 'border-orange-500 bg-orange-50/40 text-orange-600 font-bold'
                          : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
                      }`}
                    >
                      <ImageIcon className="w-5 h-5" />
                      <span className="text-[10px]">Hình ảnh</span>
                    </button>

                    {/* Custom upload Trigger */}
                    <button
                      type="button"
                      onClick={() => setLogoIconType('upload')}
                      className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition-all col-span-2 ${
                        logoIconType === 'upload'
                          ? 'border-orange-500 bg-orange-50/40 text-orange-600 font-bold'
                          : 'border-gray-200 bg-white text-gray-500 hover:bg-gray-50'
                      }`}
                    >
                      <div className="flex items-center gap-1">
                        <Upload className="w-4 h-4 shrink-0" />
                        <span className="text-[10px] truncate max-w-[80px]">
                          {logoBase64 ? 'Đã tải ảnh' : 'Tải ảnh lên'}
                        </span>
                      </div>
                      <span className="text-[9px] text-gray-400 font-normal truncate">Logo tự chọn (.png/.jpg)</span>
                    </button>
                    
                  </div>

                  {/* Real upload file block */}
                  <div className="bg-gray-50 p-3 rounded-xl border border-gray-150 flex items-center justify-between gap-4 text-xs">
                    <div className="min-w-0">
                      <span className="block font-semibold text-gray-700">Tải tệp ảnh lên</span>
                      <span className="text-[10px] text-gray-400 block truncate">Khuyên dùng tỷ lệ 1:1, ảnh nhỏ, trong suốt</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="file"
                        accept="image/*"
                        id="logo-upload-input"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            try {
                              const compressed = await compressImageFile(file, 256, 256, 0.85);
                              setLogoBase64(compressed);
                              setLogoIconType('upload');
                            } catch {
                              const reader = new FileReader();
                              reader.onloadend = () => {
                                setLogoBase64(reader.result as string);
                                setLogoIconType('upload');
                              };
                              reader.readAsDataURL(file);
                            }
                          }
                        }}
                        className="hidden"
                      />
                      <label
                        htmlFor="logo-upload-input"
                        className="bg-white hover:bg-gray-100 text-gray-700 border border-gray-250 px-2.5 py-1.5 rounded-lg font-bold text-[11px] cursor-pointer transition shrink-0 inline-block text-center"
                      >
                        Chọn tệp
                      </label>
                      {logoBase64 && (
                        <button
                          type="button"
                          onClick={() => {
                            setLogoBase64('');
                            if (logoIconType === 'upload') {
                              setLogoIconType('camera');
                            }
                          }}
                          className="p-1.5 bg-rose-50 text-rose-600 hover:bg-rose-100 rounded-lg border border-rose-150 transition cursor-pointer"
                          title="Xóa ảnh tự chọn"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Icon Background colors selection - only showing if NOT custom picture */}
                {logoIconType !== 'upload' && (
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">Màu nền biểu tượng</label>
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      {[
                        { color: '#ea580c', name: 'Cam' },
                        { color: '#2563eb', name: 'Xanh dương' },
                        { color: '#dc2626', name: 'Đỏ thẫm' },
                        { color: '#059669', name: 'Xanh lá' },
                        { color: '#4f46e5', name: 'Tím Indigo' },
                        { color: '#d97706', name: 'Vàng hổ phách' },
                        { color: '#1f2937', name: 'Xám đậm' },
                        { color: '#db2777', name: 'Hồng sen' }
                      ].map((item) => (
                        <button
                          key={item.color}
                          type="button"
                          onClick={() => setLogoIconColor(item.color)}
                          className="w-7 h-7 rounded-full flex items-center justify-center transition hover:scale-110 cursor-pointer border border-black/10 relative"
                          style={{ backgroundColor: item.color }}
                          title={item.name}
                        >
                          {logoIconColor === item.color && (
                            <Check className="w-4 h-4 text-white drop-shadow-xs" />
                          )}
                        </button>
                      ))}
                      
                      {/* Custom color picker */}
                      <div className="flex items-center gap-1.5 ml-2 border-l border-gray-200 pl-3">
                        <input
                          type="color"
                          id="logo-color-picker"
                          value={logoIconColor}
                          onChange={(e) => setLogoIconColor(e.target.value)}
                          className="w-6 h-6 p-0 border-0 rounded-md cursor-pointer outline-none shrink-0"
                        />
                        <label htmlFor="logo-color-picker" className="text-[10px] text-gray-500 font-mono font-bold uppercase cursor-pointer">
                          {logoIconColor}
                        </label>
                      </div>
                    </div>
                  </div>
                )}

              </div>
            </div>

            {/* Modal Actions */}
            <div className="px-6 py-4.5 border-t border-gray-150 bg-gray-50/60 flex items-center justify-between gap-3 select-none">
              <button
                type="button"
                onClick={() => {
                  setLogoText('TIỆM ẢNH NHÀ CAOS');
                  setLogoFontSize(15.5);
                  setLogoSubtitle('cho thuê máy ảnh giá rẻ');
                  setLogoSubtitleCase('lowercase');
                  setLogoSubtitleFontSize(9);
                  setLogoIconType('upload');
                  setLogoIconColor('#ea580c');
                  setLogoBase64('/logocaos.png');
                }}
                className="text-xs text-gray-500 hover:text-gray-900 bg-white border border-gray-200 px-3 py-1.5 rounded-lg hover:bg-gray-50 transition cursor-pointer"
              >
                Khôi phục mặc định
              </button>

              <button
                type="button"
                onClick={() => setShowLogoModal(false)}
                className="bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs px-4 py-2 rounded-lg transition shadow-xs cursor-pointer"
              >
                Hoàn tất
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* Edit Profile Modal */}
      {showEditProfileModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in text-left">
          <div className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-gray-100 flex flex-col">
            <div className="px-6 py-4.5 border-b border-gray-150 flex justify-between items-center bg-gray-50/70 select-none">
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-orange-50 text-orange-600 rounded-lg">
                  <UserCheck className="w-4.5 h-4.5" />
                </span>
                <div>
                  <h3 className="font-bold text-gray-900 text-base">Chỉnh sửa hồ sơ cá nhân</h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">Cập nhật tên, tên đăng nhập, mật khẩu và ảnh đại diện</p>
                </div>
              </div>
              <button onClick={() => setShowEditProfileModal(false)} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer">
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="p-6 space-y-4 overflow-y-auto">
              {editProfileError && (
                <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold rounded-xl">{editProfileError}</div>
              )}

              {/* Avatar Preview */}
              <div className="flex items-center gap-4 p-3 bg-slate-50 rounded-xl border border-slate-150">
                <div className="w-14 h-14 rounded-full overflow-hidden border-2 border-orange-200 shrink-0 shadow-sm">
                  <img
                    src={editProfileAvatar || currentUser?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=faces'}
                    alt="Preview"
                    className="w-full h-full object-cover"
                    onError={(e) => { (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=faces'; }}
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <label className="block text-xs font-bold text-gray-700 mb-1">Ảnh đại diện (URL hoặc tải lên)</label>
                  <input
                    type="text"
                    value={editProfileAvatar.startsWith('data:') ? '' : editProfileAvatar}
                    onChange={(e) => setEditProfileAvatar(e.target.value)}
                    placeholder="Dán URL ảnh từ Internet..."
                    className="w-full px-2.5 py-1.5 text-xs border border-gray-250 rounded-lg focus:outline-none focus:border-orange-500 text-gray-700"
                  />
                  <div className="mt-1.5">
                    <label className="text-[10px] text-gray-400 cursor-pointer hover:text-orange-600 font-bold inline-flex items-center gap-1">
                      <Upload className="w-3 h-3" />
                      <span>Tải ảnh từ máy</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            try {
                              const compressed = await compressImageFile(file, 256, 256, 0.85);
                              setEditProfileAvatar(compressed);
                            } catch {
                              const reader = new FileReader();
                              reader.onloadend = () => setEditProfileAvatar(reader.result as string);
                              reader.readAsDataURL(file);
                            }
                          }
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Full Name */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-gray-700">Họ và tên hiển thị</label>
                <input
                  type="text"
                  required
                  value={editProfileFullName}
                  onChange={(e) => setEditProfileFullName(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-250 rounded-xl text-sm font-semibold text-gray-800 focus:outline-none focus:border-orange-500"
                  placeholder="Nhập họ và tên..."
                />
              </div>

              {/* Username */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-gray-700">Tên đăng nhập</label>
                <input
                  type="text"
                  required
                  value={editProfileUsername}
                  onChange={(e) => setEditProfileUsername(e.target.value.toLowerCase())}
                  className="w-full px-3 py-2 border border-gray-250 rounded-xl text-sm font-bold font-mono text-gray-800 focus:outline-none focus:border-orange-500 lowercase"
                  placeholder="Tên đăng nhập..."
                />
              </div>

              {/* New Password (optional) */}
              <div className="space-y-1">
                <label className="block text-xs font-bold text-gray-700">Mật khẩu mới <span className="text-gray-400 font-normal">(để trống = giữ nguyên)</span></label>
                <input
                  type="password"
                  value={editProfilePassword}
                  onChange={(e) => setEditProfilePassword(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-250 rounded-xl text-sm font-mono text-gray-800 focus:outline-none focus:border-orange-500"
                  placeholder="Mật khẩu mới (tùy chọn)..."
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditProfileModal(false)}
                  className="px-4 py-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-xl transition shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Change Password Modal */}
      {showChangePasswordModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in text-left">
          <div className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-gray-100 flex flex-col">
            
            {/* Header */}
            <div className="px-6 py-4.5 border-b border-gray-150 flex justify-between items-center bg-gray-50/70 select-none">
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-orange-50 text-orange-600 rounded-lg">
                  <Key className="w-4.5 h-4.5" />
                </span>
                <div>
                  <h3 className="font-bold text-gray-900 text-base">Đổi mật khẩu</h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">Đặt lại khóa an toàn cho tài khoản cá nhân của bạn</p>
                </div>
              </div>
              <button
                onClick={() => setShowChangePasswordModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* Content Form */}
            <form onSubmit={handleChangePassword}>
              <div className="p-6 space-y-4">
                
                {/* FEEDBACK LABELS */}
                {changePasswordError && (
                  <div className="bg-rose-50 border border-rose-150 p-3 rounded-xl text-xs text-rose-600 font-medium">
                    {changePasswordError}
                  </div>
                )}
                {changePasswordSuccess && (
                  <div className="bg-emerald-50 border border-emerald-150 p-3 rounded-xl text-xs text-emerald-650 font-semibold">
                    {changePasswordSuccess}
                  </div>
                )}

                {/* Old password */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Mật khẩu hiện tại</label>
                  <input
                    type="password"
                    required
                    value={changePasswordState.oldPassword}
                    onChange={(e) => setChangePasswordState(prev => ({ ...prev, oldPassword: e.target.value }))}
                    placeholder="Nhập khóa hiện tại..."
                    className="w-full px-3 py-2 text-sm border border-gray-250 rounded-lg focus:outline-hidden focus:border-orange-500 font-mono text-gray-800"
                  />
                </div>

                {/* New password */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Mật khẩu mới</label>
                  <input
                    type="password"
                    required
                    value={changePasswordState.newPassword}
                    onChange={(e) => setChangePasswordState(prev => ({ ...prev, newPassword: e.target.value }))}
                    placeholder="Mật khẩu mới (tối thiểu 3 ký tự)..."
                    className="w-full px-3 py-2 text-sm border border-gray-250 rounded-lg focus:outline-hidden focus:border-orange-500 font-mono text-gray-800"
                  />
                </div>

                {/* Confirm password */}
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider font-sans">Xác nhận mật khẩu mới</label>
                  <input
                    type="password"
                    required
                    value={changePasswordState.confirmPassword}
                    onChange={(e) => setChangePasswordState(prev => ({ ...prev, confirmPassword: e.target.value }))}
                    placeholder="Xác nhận lại khóa mới..."
                    className="w-full px-3 py-2 text-sm border border-gray-250 rounded-lg focus:outline-hidden focus:border-orange-500 font-mono text-gray-800"
                  />
                </div>

              </div>

              {/* Actions Footer */}
              <div className="px-6 py-4 border-t border-gray-155 bg-gray-50/70 flex items-center justify-end gap-3 select-none">
                <button
                  type="button"
                  onClick={() => setShowChangePasswordModal(false)}
                  className="px-3.5 py-1.5 border border-gray-200 hover:bg-gray-100 rounded-lg text-xs font-bold text-gray-500 hover:text-gray-900 transition cursor-pointer"
                >
                  Đóng lại
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-lg transition shadow-xs cursor-pointer"
                >
                  Cập nhật mật khẩu
                </button>
              </div>
            </form>

          </div>
        </div>,
        document.body
      )}

      {/* Change Avatar Modal */}
      {showChangeAvatarModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in text-left">
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl border border-gray-100 flex flex-col">
            
            {/* Header */}
            <div className="px-6 py-4.5 border-b border-gray-150 flex justify-between items-center bg-gray-50/70 select-none">
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-orange-50 text-orange-600 rounded-lg">
                  <User className="w-4.5 h-4.5" />
                </span>
                <div>
                  <h3 className="font-bold text-gray-900 text-base">Đổi ảnh đại diện</h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">Tải ảnh tùy chọn hoặc chọn ảnh từ bộ sưu tập cao cấp có sẵn</p>
                </div>
              </div>
              <button
                onClick={() => setShowChangeAvatarModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* Custom Content */}
            <div className="p-6 space-y-5 overflow-y-auto max-h-[70vh]">
              
              {/* Central Premium Circle Preview */}
              <div className="text-center space-y-1.5 select-none">
                <div className="w-20 h-20 rounded-full border-4 border-orange-500/20 p-0.5 shadow-md flex items-center justify-center overflow-hidden mx-auto bg-gray-50">
                  <img 
                    src={selectedAvatarUrl || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&h=120&fit=crop&crop=faces'} 
                    alt="Preview avatar" 
                    className="w-full h-full object-cover rounded-full"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=120&h=120&fit=crop&crop=faces';
                    }}
                  />
                </div>
                <span className="inline-block px-2.5 py-0.5 bg-gray-100 border border-gray-200 text-gray-500 text-[10px] font-bold rounded-full uppercase tracking-wider">
                  Xem trước ảnh hiển thị
                </span>
              </div>

              {/* Upload image form */}
              <div className="bg-gray-50/80 border border-gray-150 p-4 rounded-xl space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <span className="block font-bold text-xs text-gray-700 uppercase tracking-wider">Tải ảnh lên từ máy</span>
                    <span className="text-[10px] text-gray-400 block truncate">Hỗ trợ tệp PNG, JPG, JPEG tiện lợi</span>
                  </div>
                  <div className="shrink-0">
                    <input
                      type="file"
                      accept="image/*"
                      id="avatar-file-upload-input"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          try {
                            const compressed = await compressImageFile(file, 256, 256, 0.85);
                            setSelectedAvatarUrl(compressed);
                          } catch {
                            const reader = new FileReader();
                            reader.onloadend = () => {
                              setSelectedAvatarUrl(reader.result as string);
                            };
                            reader.readAsDataURL(file);
                          }
                        }
                      }}
                      className="hidden"
                    />
                    <label
                      htmlFor="avatar-file-upload-input"
                      className="bg-white hover:bg-gray-100 text-gray-700 border border-gray-250 px-3.5 py-2 rounded-lg font-bold text-xs cursor-pointer transition inline-flex items-center gap-1.5 shadow-2xs"
                    >
                      <Upload className="w-3.5 h-3.5 text-gray-500" />
                      <span>Chọn tệp ảnh</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* Presets Gallery Grid */}
              <div className="space-y-2">
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Chọn nhanh từ bộ sưu tập</label>
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2.5">
                  {PRESET_AVATARS.map((presetUrl, idx) => {
                    const isSelected = selectedAvatarUrl === presetUrl;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedAvatarUrl(presetUrl)}
                        className={`relative aspect-square rounded-xl overflow-hidden border-2 transition-all cursor-pointer ${
                          isSelected 
                            ? 'border-orange-500 scale-95 shadow-md ring-2 ring-orange-500/10' 
                            : 'border-transparent hover:border-gray-300 hover:scale-105'
                        }`}
                      >
                        <img src={presetUrl} alt={`Preset ${idx + 1}`} className="w-full h-full object-cover" />
                        {isSelected && (
                          <div className="absolute inset-0 bg-orange-600/10 flex items-center justify-center">
                            <span className="bg-orange-600 text-white rounded-full p-0.5 shadow-sm">
                              <Check className="w-3 h-3" />
                            </span>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Manual URL Input */}
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-gray-500 uppercase tracking-wider">Đường dẫn ảnh tùy ý (URL)</label>
                <input
                  type="text"
                  value={selectedAvatarUrl.startsWith('data:') ? '' : selectedAvatarUrl}
                  onChange={(e) => setSelectedAvatarUrl(e.target.value)}
                  placeholder="Dán liên kết ảnh từ Internet (ví dụ: https://...)"
                  className="w-full px-3 py-2 text-sm border border-gray-250 rounded-lg focus:outline-hidden focus:border-orange-500 text-gray-800"
                />
              </div>

            </div>

            {/* Actions Footer */}
            <div className="px-6 py-4 border-t border-gray-155 bg-gray-50/70 flex items-center justify-end gap-3 select-none">
              <button
                type="button"
                onClick={() => setShowChangeAvatarModal(false)}
                className="px-4 py-2 border border-gray-200 hover:bg-gray-100 rounded-lg text-xs font-bold text-gray-500 hover:text-gray-900 transition cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={() => handleChangeAvatar(selectedAvatarUrl)}
                className="px-5 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-lg transition shadow-xs cursor-pointer"
              >
                Lưu cập nhật
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* Admin User / Account Management Modal */}
      {showManageUsersModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in text-left">
          <div className="bg-white rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl border border-gray-100 flex flex-col max-h-[85vh]">
            
            {/* Header */}
            <div className="px-6 py-4.5 border-b border-gray-150 flex justify-between items-center bg-gray-50/70 select-none">
              <div className="flex items-center gap-2">
                <span className="p-1.5 bg-indigo-50 text-indigo-650 rounded-lg">
                  <UserPlus className="w-4.5 h-4.5" />
                </span>
                <div>
                  <h3 className="font-bold text-gray-900 text-base">Quản lý Tài khoản Hệ thống</h3>
                  <p className="text-[11px] text-gray-400 mt-0.5">Thêm, xóa và giám sát thông tin nội bộ của các kỹ thuật viên vận hành</p>
                </div>
              </div>
              <button
                onClick={() => setShowManageUsersModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* Split Content: Add User and User List */}
            <div className="flex-1 overflow-y-auto p-6 flex flex-col md:flex-row gap-6">
              
              {/* Left Column: Form to register a user */}
              <div className="md:w-5/12 space-y-4">
                <h4 className="text-xs font-black uppercase tracking-wider pb-2 border-b border-gray-100 select-none flex items-center justify-between gap-2">
                  <span className={editingStaffId ? 'text-indigo-600' : 'text-gray-400'}>
                    {editingStaffId ? '✏️ Chỉnh sửa tài khoản' : 'Đăng ký tài khoản mới'}
                  </span>
                  {editingStaffId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStaffId(null);
                        setNewStaffUser({ username: '', password: '', fullName: '', role: 'staff' });
                        setStaffError('');
                      }}
                      className="text-[10px] font-bold text-gray-400 hover:text-rose-600 bg-gray-100 hover:bg-rose-50 px-2 py-0.5 rounded-md border border-gray-200 hover:border-rose-200 transition cursor-pointer"
                    >
                      Hủy chỉnh sửa
                    </button>
                  )}
                </h4>

                {staffError && (
                  <div className={`p-2.5 rounded-lg text-xs font-semibold ${
                    staffError.includes('thành công') 
                      ? 'bg-emerald-50 text-emerald-650 border border-emerald-150' 
                      : 'bg-rose-50 text-rose-650 border border-rose-150'
                  }`}>
                    {staffError}
                  </div>
                )}

                <form onSubmit={handleAddNewStaff} className="space-y-3.5 text-xs font-medium">
                  
                  {/* Full Name */}
                  <div className="space-y-1">
                    <label className="block font-bold text-gray-705">Họ và tên nhân viên</label>
                    <input
                      type="text"
                      required
                      value={newStaffUser.fullName}
                      onChange={(e) => setNewStaffUser(prev => ({ ...prev, fullName: e.target.value }))}
                      placeholder="ví dụ: Nguyễn Văn A"
                      className="w-full px-2.5 py-2 border border-gray-250 rounded-lg text-xs font-semibold text-gray-800"
                    />
                  </div>

                  {/* Username */}
                  <div className="space-y-1">
                    <label className="block font-bold text-gray-705">Tên đăng nhập (hoặc Gmail)</label>
                    <input
                      type="text"
                      required
                      disabled={Boolean(editingStaffId)}
                      value={newStaffUser.username}
                      onChange={(e) => setNewStaffUser(prev => ({ ...prev, username: e.target.value }))}
                      placeholder="ví dụ: nhanvien_a hoặc ten@gmail.com"
                      className="w-full px-2.5 py-2 border border-gray-250 rounded-lg text-xs font-bold text-gray-800 font-mono lowercase disabled:bg-gray-100 disabled:text-gray-500"
                    />
                  </div>

                  {/* Password */}
                  <div className="space-y-1">
                    <label className="block font-bold text-gray-705">
                      Mật khẩu {editingStaffId && <span className="text-gray-400 font-normal">(để trống = giữ nguyên)</span>}
                    </label>
                    <input
                      type="text"
                      required={!editingStaffId}
                      value={newStaffUser.password}
                      onChange={(e) => setNewStaffUser(prev => ({ ...prev, password: e.target.value }))}
                      placeholder={editingStaffId ? 'Để trống để giữ mật khẩu cũ...' : 'Mật khẩu truy cập...'}
                      className="w-full px-2.5 py-2 border border-gray-250 rounded-lg text-xs font-bold text-gray-800 font-mono"
                    />
                  </div>

                  {/* Role selection */}
                  <div className="space-y-1">
                    <label className="block font-bold text-gray-705">Phân cấp vai trò</label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setNewStaffUser(prev => ({ ...prev, role: 'staff' }))}
                        className={`flex-grow py-1.5 rounded-lg border text-[11px] font-bold transition text-center ${
                          newStaffUser.role === 'staff'
                            ? 'border-green-500 bg-green-50/40 text-green-700'
                            : 'border-gray-200 text-gray-500 hover:bg-gray-50 bg-white'
                        }`}
                      >
                        Nhân viên (Staff)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewStaffUser(prev => ({ ...prev, role: 'admin' }))}
                        className={`flex-grow py-1.5 rounded-lg border text-[11px] font-bold transition text-center ${
                          newStaffUser.role === 'admin'
                            ? 'border-indigo-500 bg-indigo-50/40 text-indigo-700'
                            : 'border-gray-200 text-gray-500 hover:bg-gray-50 bg-white'
                        }`}
                      >
                        Quản trị (Admin)
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className={`w-full py-2 text-white font-bold rounded-lg transition flex items-center justify-center gap-1.5 mt-2 cursor-pointer text-xs ${
                      editingStaffId
                        ? 'bg-indigo-600 hover:bg-indigo-700'
                        : 'bg-slate-900 hover:bg-slate-850'
                    }`}
                  >
                    {editingStaffId ? (
                      <><Check className="w-3.5 h-3.5" />Lưu chỉnh sửa</>
                    ) : (
                      <><UserPlus className="w-3.5 h-3.5" />Đăng ký tài khoản</>
                    )}
                  </button>

                </form>

              </div>

              {/* Right Column: User list visualization */}
              <div className="flex-1 space-y-4">
                <h4 className="text-xs font-black text-gray-400 uppercase tracking-wider pb-2 border-b border-gray-100 select-none">
                  Danh sách tài khoản ({registeredUsers.length})
                </h4>

                <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
                  {registeredUsers.map((user: any) => (
                    <div 
                      key={user.id} 
                      className={`p-3 border rounded-xl flex items-center justify-between gap-3 transition-colors ${
                        editingStaffId === user.id
                          ? 'border-indigo-300 bg-indigo-50/20'
                          : user.id === currentUser?.id ? 'border-orange-250 bg-orange-50/15' : 'border-gray-150 bg-white'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {/* Avatar */}
                        <div className="w-9 h-9 rounded-lg overflow-hidden shrink-0 border border-gray-150">
                          <img src={user.avatar} alt="Profile" className="w-full h-full object-cover" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-bold text-gray-950 truncate block">
                              {user.fullName}
                            </span>
                            {user.id === currentUser?.id && (
                              <span className="text-[9px] bg-amber-100 text-amber-800 border border-amber-200/50 px-1 py-0.5 rounded-md font-bold uppercase shrink-0 leading-none">
                                Bạn
                              </span>
                            )}
                          </div>
                          
                          <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-gray-450 mt-0.5">
                            <span className="font-mono text-[10px] text-gray-500">@{user.username}</span>
                            <span>•</span>
                            <span className="font-mono text-[10px] text-emerald-600 font-semibold flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" /> Bảo mật Firebase Auth
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Role & Actions */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className={`text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                          user.role === 'admin' 
                            ? 'bg-indigo-50 text-indigo-650 border border-indigo-150/40' 
                            : 'bg-green-50 text-green-650 border border-green-150/40'
                        }`}>
                          {user.role}
                        </span>
                        
                        {/* Edit button */}
                        <button
                          type="button"
                          onClick={() => {
                            setEditingStaffId(user.id);
                            setNewStaffUser({ username: user.username, password: '', fullName: user.fullName, role: user.role });
                            setStaffError('');
                          }}
                          className={`p-1.5 rounded-lg border transition cursor-pointer ${
                            editingStaffId === user.id
                              ? 'text-indigo-600 bg-indigo-50 border-indigo-200'
                              : 'text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 border-transparent hover:border-indigo-150'
                          }`}
                          title="Chỉnh sửa tài khoản"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>

                        {/* Remove actions - cannot delete yourself */}
                        {user.id !== currentUser?.id ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Bạn có chắc chắn muốn xóa vĩnh viễn tài khoản của [${user.fullName}]?`)) {
                                handleDeleteStaff(user.id);
                              }
                            }}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg border border-transparent hover:border-red-150 transition cursor-pointer"
                            title="Xóa tài khoản này"
                          >
                            <UserMinus className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <div className="w-7 h-7" />
                        )}
                      </div>
                    </div>
                  ))}
                </div>

              </div>

            </div>

            {/* Actions Footer */}
            <div className="px-6 py-4 border-t border-gray-150 bg-gray-50/60 flex items-center justify-end select-none">
              <button
                type="button"
                onClick={() => setShowManageUsersModal(false)}
                className="bg-slate-900 hover:bg-slate-850 text-white font-bold text-xs px-4 py-2 rounded-lg transition"
              >
                Hoàn tất
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* Sao lưu & Khôi phục Dữ liệu Modal */}
      {showBackupModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in text-left">
          <div className="bg-white rounded-2xl max-w-xl w-full overflow-hidden shadow-2xl border border-gray-100 flex flex-col max-h-[90vh]">
            
            {/* Header with Tabs */}
            <div className="px-6 py-4.5 border-b border-gray-150 flex justify-between items-center bg-gray-50/70 select-none">
              <div>
                <h3 className="font-bold text-gray-900 text-base">Cài đặt hệ thống</h3>
                <div className="flex items-center gap-2 mt-2">
                  <button
                    type="button"
                    onClick={() => { setShowBackupModal(false); setShowLogoModal(true); }}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Palette className="w-3.5 h-3.5 text-slate-400" />
                    <span>Thương hiệu & Logo</span>
                  </button>
                  <button
                    type="button"
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-orange-500 text-white shadow-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>Sao lưu & Dữ liệu</span>
                  </button>
                </div>
              </div>
              <button
                onClick={() => setShowBackupModal(false)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer self-start"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* Modal Content - Scrollable */}
            <div className="p-6 overflow-y-auto space-y-6">
              
              {/* 0. ĐỒNG BỘ CLOUD ĐA THIẾT BỊ */}
              <div className="space-y-3">
                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest border-b border-gray-100 pb-2 flex items-center gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Đồng bộ Cloud đa thiết bị</span>
                </h4>
                <p className="text-xs text-gray-500">
                  Nếu điện thoại hoặc máy khác còn sót đơn cũ đã xóa, hãy bấm <b>Tải chuẩn từ Cloud</b> để xóa bộ nhớ đệm trên máy này và lấy 100% dữ liệu chuẩn từ máy chủ.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <button
                    type="button"
                    disabled={isSyncingCloud}
                    onClick={handleManualCloudSync}
                    className="flex items-center justify-center gap-2 p-3 border border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50 rounded-xl transition cursor-pointer text-xs font-bold text-emerald-800 disabled:opacity-50"
                  >
                    <RefreshCw className={`w-4 h-4 shrink-0 ${isSyncingCloud ? 'animate-spin' : ''}`} />
                    <span>Đồng bộ 2 chiều (Gộp Cloud)</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSyncingCloud}
                    onClick={handleForcePullFromCloud}
                    className="flex items-center justify-center gap-2 p-3 border border-orange-200 bg-orange-50/50 hover:bg-orange-100/60 rounded-xl transition cursor-pointer text-xs font-bold text-orange-800 disabled:opacity-50"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>Tải chuẩn từ Cloud (Xóa cache máy này)</span>
                  </button>
                </div>
              </div>

              {/* 1. TẢI VỀ & NHẬP TỆP SAO LƯU */}
              <div className="space-y-3">
                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest border-b border-gray-100 pb-2 flex items-center gap-1.5">
                  <FileDown className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Quản lý tệp tin sao lưu (.json)</span>
                </h4>
                <p className="text-xs text-gray-500">
                  Xuất dữ liệu hệ thống (thiết bị, đơn thuê, đối tác, khoản chi) thành tệp tin JSON tải về máy cá nhân của bạn để cất giữ an toàn.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1.5">
                  
                  {/* Export Button */}
                  <button
                    type="button"
                    onClick={handleExportBackup}
                    className="flex flex-col items-center justify-center p-4 border border-indigo-100 bg-indigo-50/25 rounded-xl hover:bg-indigo-50/55 hover:border-indigo-200 transition cursor-pointer text-center group"
                  >
                    <Download className="w-6 h-6 text-indigo-600 mb-2 group-hover:scale-110 transition-transform" />
                    <span className="font-bold text-sm text-indigo-950">Xuất dữ liệu (.json)</span>
                    <span className="text-[10px] text-indigo-550 mt-1">Tải xuống tệp lưu trữ</span>
                  </button>

                   {/* Import Button with file input */}
                  <div className="relative">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const reader = new FileReader();
                          reader.onload = (evt) => {
                            const content = evt.target?.result as string;
                            if (content) {
                              if (confirm('CẢNH BÁO: Việc khôi phục dữ liệu từ tệp tin sẽ thay thế TOÀN BỘ dữ liệu hiện tại trên hệ thống. Bạn có muốn tiếp tục?')) {
                                handleImportBackup(content);
                              }
                            }
                            e.target.value = '';
                          };
                          reader.readAsText(file);
                        }
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex flex-col items-center justify-center p-4 border border-dashed border-gray-200 hover:border-orange-300 bg-gray-50/50 hover:bg-orange-50/20 rounded-xl transition cursor-pointer text-center group h-full w-full"
                    >
                      <Upload className="w-6 h-6 text-gray-400 group-hover:text-orange-500 mb-2 group-hover:scale-110 transition-transform" />
                      <span className="font-bold text-sm text-gray-800">Nhập dữ liệu từ máy</span>
                      <span className="text-[10px] text-gray-400 mt-1">Hỗ trợ định dạng .json</span>
                    </button>
                  </div>

                </div>

                {importError && (
                  <div className="p-3 bg-red-50 border border-red-100 text-xs text-red-650 rounded-xl font-medium mt-2">
                    🚫 Lỗi khôi phục: {importError}
                  </div>
                )}
              </div>

              {/* 2. ĐIỂM SAO LƯU NHANH CỤC BỘ */}
              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest border-b border-gray-100 pb-2 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-orange-500" />
                  <span>Điểm khôi phục nhanh (Lập tức)</span>
                </h4>
                <p className="text-xs text-gray-500">
                  Lưu tạm một bản sao lưu toàn bộ dữ liệu hiện tại trên bộ nhớ trình duyệt máy khách (LocalStorage). Giúp bạn khôi phục lại trạng thái cũ ngay lập tức nếu thao tác nhầm lẫn.
                </p>

                {/* Form to Create Snapshot */}
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    maxLength={50}
                    value={newSnapshotName}
                    onChange={(e) => setNewSnapshotName(e.target.value)}
                    placeholder="ví dụ: Trước khi chốt doanh số tháng..."
                    className="flex-1 px-3 py-2 text-sm border border-gray-250 rounded-lg focus:outline-hidden focus:border-orange-500 focus:ring-1 focus:ring-orange-500 font-semibold text-gray-800"
                  />
                  <button
                    type="button"
                    onClick={() => handleCreateLocalSnapshot(newSnapshotName)}
                    className="px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-lg transition shrink-0 cursor-pointer flex items-center gap-1"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Lưu nhanh</span>
                  </button>
                </div>

                {/* Auto-backup status banner */}
                <div className="bg-emerald-50/70 border border-emerald-200/80 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] text-emerald-800">
                  <span className="flex items-center gap-1.5 font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span>Tự động sao lưu: <strong>1 ngày/lần</strong> khi mở app (lưu 7 ngày gần nhất)</span>
                  </span>
                  <span className="text-[10px] text-emerald-600 font-bold bg-white border border-emerald-200 px-1.5 py-0.5 rounded">
                    Đã bật
                  </span>
                </div>

                {/* Snapshot List */}
                <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1 scrollbar-thin">
                  {snapshots.length === 0 ? (
                    <div className="p-6 border border-dashed border-gray-150 rounded-xl text-center text-xs text-gray-400 select-none">
                      Chưa có điểm khôi phục nhanh nào được lưu trữ cục bộ.
                    </div>
                  ) : (
                    snapshots.map((snap) => (
                      <div 
                        key={snap.id}
                        className="bg-gray-50 border border-gray-200/80 rounded-xl p-3 flex justify-between items-center gap-4 hover:border-gray-300 transition-colors"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 truncate">
                            <span className="font-bold text-xs text-gray-900 truncate">
                              {snap.name}
                            </span>
                            {(snap.isAuto || (snap.name || '').includes('[Tự động]')) && (
                              <span className="text-[9px] font-bold text-emerald-700 bg-emerald-100/90 border border-emerald-300/80 px-1.5 py-0.2 rounded shrink-0">
                                🤖 Tự động
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 text-[10px] text-gray-400 font-mono mt-1">
                            <span className="font-sans font-medium text-indigo-500 bg-indigo-50 border border-indigo-100/30 px-1 py-0.2 rounded shrink-0">
                              Hệ thống: {snap.systemDate || 'Không rõ'}
                            </span>
                            <span>•</span>
                            <span className="truncate">Lưu lúc: {new Date(snap.date).toLocaleString('vi-VN')}</span>
                          </div>
                          
                          {/* Snapshot indicators */}
                          {snap.data && (
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[9px] font-bold text-gray-500 font-mono mt-1.5 uppercase tracking-wider">
                              <span className="bg-slate-150 text-gray-600 rounded px-1.5 py-0.5">{(snap.data.contracts || []).length} Đơn lẻ</span>
                              <span className="bg-slate-150 text-gray-600 rounded px-1.5 py-0.5">{(snap.data.cameras || []).length} Thiết bị</span>
                              <span className="bg-slate-150 text-gray-600 rounded px-1.5 py-0.5">{(snap.data.customers || []).length} Khách hàng</span>
                            </div>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-1.5 shrink-0 select-none">
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Khôi phục toàn bộ trạng thái hệ thống về điểm chụp: "${snap.name}"? Dữ liệu hiện tại chưa được lưu sẽ mất.`)) {
                                handleRestoreSnapshot(snap);
                              }
                            }}
                            className="bg-white hover:bg-green-50 text-gray-650 hover:text-green-700 border border-gray-200 hover:border-green-300 text-[10.5px] font-bold px-2.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-0.5 shrink-0"
                            title="Khôi phục trạng thái này"
                          >
                            <RefreshCw className="w-3 h-3 text-green-600 shrink-0" />
                            <span>Phục hồi</span>
                          </button>
                          
                          <button
                            type="button"
                            onClick={() => handleDeleteSnapshot(snap.id, snap.name)}
                            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition shrink-0 cursor-pointer border border-transparent hover:border-red-150"
                            title="Xóa điểm chụp này"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

            </div>

            {/* Footer */}
            <div className="px-6 py-4.5 border-t border-gray-150 bg-gray-50/70 flex items-center justify-end select-none">
              <button
                type="button"
                onClick={() => setShowBackupModal(false)}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-850 text-white font-bold text-xs rounded-lg transition cursor-pointer shadow-xs"
              >
                Hoàn tất cài đặt
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* Global Toast Notifications Container */}
      <ToastContainer toasts={toasts} onClose={removeToast} />
    </div>
  );
}
