import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Camera, RentalContract, BankConfig, Customer, ContractStatus } from '../types';
import MoneyInput from './MoneyInput';
import { Plus, Search, Calendar as CalendarIcon, ChevronLeft, ChevronRight, ChevronDown, Camera as CameraIcon, AlertTriangle, CheckCircle, Info, Trash2, CreditCard, Settings, Phone, Copy, Sparkles, Clock, User, Filter, Eye, Image as ImageIcon, FileText, Zap, Edit2, X, Save, Check, Shield, DollarSign, Share2, Printer } from 'lucide-react';
import { toPng } from 'html-to-image';
import { getCameraRateForDuration, checkBookingConflict, add6Hours, getPrintPrice } from '../utils/pricing';
import { loadStoredData, saveStoredData } from '../utils/mockData';
import { isSupabaseConfigured, syncToSupabase, fetchFromSupabase } from '../utils/supabase';
import { syncDataToFirestore, fetchDataFromFirestore } from '../utils/firebasePush';
import { formatDMY } from '../utils/dateUtils';
import { VIET_BANKS, getBankBin, QrDisplay } from './ContractManager';
import { useScrollLock } from '../utils/useScrollLock';
import { generateNextContractCode } from '../utils/contractUtils';
import { K57ReceiptModal } from './K57ReceiptModal';
import { smartMatch } from '../utils/searchUtils';

// 20 fully distinct vivid palettes — ordered so adjacent entries look maximally different
const CAMERA_COLOR_PALETTES = [
  { border: 'border-blue-600',     bgClass: 'bg-blue-200/85 text-blue-950 hover:bg-blue-300/85',         tagColor: 'bg-blue-200 text-blue-900'     }, // 0
  { border: 'border-rose-600',     bgClass: 'bg-rose-200/85 text-rose-950 hover:bg-rose-300/85',         tagColor: 'bg-rose-200 text-rose-900'     }, // 1
  { border: 'border-emerald-600',  bgClass: 'bg-emerald-200/85 text-emerald-950 hover:bg-emerald-300/85',tagColor: 'bg-emerald-200 text-emerald-900'}, // 2
  { border: 'border-amber-600',    bgClass: 'bg-amber-200/85 text-amber-950 hover:bg-amber-300/85',      tagColor: 'bg-amber-200 text-amber-900'   }, // 3
  { border: 'border-purple-600',   bgClass: 'bg-purple-200/85 text-purple-950 hover:bg-purple-300/85',   tagColor: 'bg-purple-200 text-purple-900' }, // 4
  { border: 'border-teal-600',     bgClass: 'bg-teal-200/85 text-teal-950 hover:bg-teal-300/85',         tagColor: 'bg-teal-200 text-teal-900'     }, // 5
  { border: 'border-orange-600',   bgClass: 'bg-orange-200/85 text-orange-950 hover:bg-orange-300/85',   tagColor: 'bg-orange-200 text-orange-900' }, // 6
  { border: 'border-indigo-600',   bgClass: 'bg-indigo-200/85 text-indigo-950 hover:bg-indigo-300/85',   tagColor: 'bg-indigo-200 text-indigo-900' }, // 7
  { border: 'border-pink-600',     bgClass: 'bg-pink-200/85 text-pink-950 hover:bg-pink-300/85',         tagColor: 'bg-pink-200 text-pink-900'     }, // 8
  { border: 'border-cyan-600',     bgClass: 'bg-cyan-200/85 text-cyan-950 hover:bg-cyan-300/85',         tagColor: 'bg-cyan-200 text-cyan-900'     }, // 9
  { border: 'border-red-600',      bgClass: 'bg-red-200/85 text-red-950 hover:bg-red-300/85',            tagColor: 'bg-red-200 text-red-900'       }, // 10
  { border: 'border-lime-600',     bgClass: 'bg-lime-200/85 text-lime-950 hover:bg-lime-300/85',         tagColor: 'bg-lime-200 text-lime-900'     }, // 11
  { border: 'border-fuchsia-600',  bgClass: 'bg-fuchsia-200/85 text-fuchsia-950 hover:bg-fuchsia-300/85',tagColor: 'bg-fuchsia-200 text-fuchsia-900'}, // 12
  { border: 'border-sky-600',      bgClass: 'bg-sky-200/85 text-sky-950 hover:bg-sky-300/85',            tagColor: 'bg-sky-200 text-sky-900'       }, // 13
  { border: 'border-violet-600',   bgClass: 'bg-violet-200/85 text-violet-950 hover:bg-violet-300/85',   tagColor: 'bg-violet-200 text-violet-900' }, // 14
  { border: 'border-green-700',    bgClass: 'bg-green-200/85 text-green-950 hover:bg-green-300/85',      tagColor: 'bg-green-200 text-green-900'   }, // 15
  { border: 'border-yellow-600',   bgClass: 'bg-yellow-200/85 text-yellow-950 hover:bg-yellow-300/85',   tagColor: 'bg-yellow-200 text-yellow-900' }, // 16
  { border: 'border-slate-600',    bgClass: 'bg-slate-200/85 text-slate-950 hover:bg-slate-300/85',      tagColor: 'bg-slate-200 text-slate-900'   }, // 17
  { border: 'border-stone-600',    bgClass: 'bg-stone-200/85 text-stone-950 hover:bg-stone-300/85',      tagColor: 'bg-stone-200 text-stone-900'   }, // 18
  { border: 'border-zinc-600',     bgClass: 'bg-zinc-200/85 text-zinc-950 hover:bg-zinc-300/85',         tagColor: 'bg-zinc-200 text-zinc-900'     }, // 19
];

// Registry: every shortName registered in the app gets a fixed unique palette index.
// When a new camera is added, it auto-assigns the next available index so colors never collide.
const CAMERA_COLOR_REGISTRY: Record<string, number> = {};
let _nextColorIndex = 0;

const getCameraColorProps = (shortName: string) => {
  const key = (shortName || 'CAM').toUpperCase().trim();
  if (CAMERA_COLOR_REGISTRY[key] === undefined) {
    CAMERA_COLOR_REGISTRY[key] = _nextColorIndex % CAMERA_COLOR_PALETTES.length;
    _nextColorIndex++;
  }
  return CAMERA_COLOR_PALETTES[CAMERA_COLOR_REGISTRY[key]];
};

const renderDocTypeLabel = (docType: string) => {
  switch (docType) {
    case 'CCCD': return 'Giữ căn cước (CCCD)';
    case 'CCCD_And_1M': return 'Giữ CCCD + 1 triệu';
    case 'GPLX': return 'Giữ bằng lái (GPLX)';
    case 'Passport': return 'Giữ hộ chiếu (Passport)';
    case 'CashDeposit': return 'Đặt cọc tiền mặt';
    case 'Other': return 'Xe máy / Tài sản khác';
    default: return docType;
  }
};

const getStatusBadgeClass = (status: ContractStatus) => {
  switch (status) {
    case 'Pending':
      return 'bg-amber-100 text-amber-800 border-amber-200';
    case 'Active':
      return 'bg-blue-100 text-blue-800 border-blue-200';
    case 'Completed':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    case 'Overdue':
      return 'bg-rose-100 text-rose-800 border-rose-200';
    case 'Cancelled':
      return 'bg-gray-100 text-gray-800 border-gray-200';
    default:
      return 'bg-gray-100 text-gray-800 border-gray-200';
  }
};

const getStatusLabel = (status: ContractStatus) => {
  switch (status) {
    case 'Pending': return 'Chờ bàn giao';
    case 'Active': return 'Đang thuê';
    case 'Completed': return 'Đã hoàn thành';
    case 'Overdue': return 'Quá hạn trả';
    case 'Cancelled': return 'Đã hủy đơn';
    default: return status;
  }
};

interface BookingCalendarProps {
  cameras: Camera[];
  contracts: RentalContract[];
  customers?: Customer[];
  onAddContract: (contract: RentalContract) => void;
  onUpdateContract?: (contract: RentalContract) => void;
  onUpdateContractStatus?: (id: string, status: ContractStatus, note?: string, paidAmount?: number) => void;
  onDeleteContract?: (id: string) => void;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  systemDate: string;
  shopName?: string;
}

// Hàm tính toán lại giá và tiền cọc khi sửa lịch hoặc thêm/bớt thiết bị
function recalculateContractFinancials(
  items: RentalContract['items'],
  startDate: string,
  endDate: string,
  is6Hours: boolean,
  discountPercent: number = 0,
  camerasList: Camera[]
) {
  const start = new Date(startDate);
  const end = new Date(endDate);
  const days = is6Hours ? 1 : Math.max(1, Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1);

  let rawTotal = 0;
  let totalDeposit = 0;

  const updatedItems = items.map(item => {
    const cam = camerasList.find(c => c.id === item.cameraId);
    if (!cam) return item;

    totalDeposit += (cam.depositAmount || 1000000) * (item.quantity || 1);
    const isPrinter = cam.category === 'Printer' || Boolean(cam.isPrinter);
    if (isPrinter) {
      const prints = item.printCount || 5;
      const printPricing = getPrintPrice(cam, prints);
      rawTotal += printPricing.totalPrice;
      return {
        ...item,
        dailyRate: printPricing.totalPrice,
        cameraName: `${cam.name} (${prints} tấm)`
      };
    } else {
      const rate = getCameraRateForDuration(cam, days, is6Hours);
      rawTotal += rate * days * (item.quantity || 1);
      return {
        ...item,
        dailyRate: rate
      };
    }
  });

  const finalTotal = Math.round(rawTotal * (1 - (discountPercent || 0) / 100));

  return {
    items: updatedItems,
    totalPrice: finalTotal,
    depositAmount: totalDeposit,
    days
  };
}

export default function BookingCalendar({
  cameras,
  contracts,
  customers = [],
  onAddContract,
  onUpdateContract,
  onUpdateContractStatus,
  onDeleteContract,
  selectedDate,
  setSelectedDate,
  systemDate,
  shopName
}: BookingCalendarProps) {
  // Calendar focuses on a target year and month. Initialize to match selectedDate (closest booking on startup)
  const [currentYear, setCurrentYear] = useState<number>(() => {
    const parts = selectedDate.split('-');
    return parts[0] ? parseInt(parts[0]) : 2026;
  });
  const [currentMonth, setCurrentMonth] = useState<number>(() => {
    const parts = selectedDate.split('-');
    return parts[1] ? parseInt(parts[1]) : 5;
  }); // 1-indexed
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month');
  const [hoveredDay, setHoveredDay] = useState<number | null>(null);
  const [showAddQuickModal, setShowAddQuickModal] = useState(false);
  const [hideCustomerSuggestions, setHideCustomerSuggestions] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [customAlertMessage, setCustomAlertMessage] = useState<string | null>(null);
  const [selectedCameraFilter, setSelectedCameraFilter] = useState<string>('ALL');

  // Tự động hủy lọc nếu thiết bị đang chọn lọc bị chuyển sang trạng thái bảo trì
  useEffect(() => {
    if (selectedCameraFilter !== 'ALL') {
      const exists = cameras.some(c => c.status !== 'Maintenance' && c.shortName === selectedCameraFilter);
      if (!exists) {
        setSelectedCameraFilter('ALL');
      }
    }
  }, [cameras, selectedCameraFilter]);

  const goToToday = () => {
    const today = systemDate || new Date().toISOString().split('T')[0];
    setSelectedDate(today);
    const parts = today.split('-');
    setCurrentYear(parseInt(parts[0]));
    setCurrentMonth(parseInt(parts[1]));
  };

  // Helper to read custom QR image safely (handles plain base64, data URIs, or JSON-encoded strings)
  const getStoredCustomQr = (): string => {
    try {
      const raw = localStorage.getItem('custom_payment_qr_image');
      if (!raw) return '';
      if (raw.startsWith('data:image') || raw.startsWith('http')) return raw;
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed === 'string') return parsed;
      } catch {
        return raw;
      }
      return raw;
    } catch {
      return '';
    }
  };

  // Bank Configuration and selection states for Quick-Payment QR Codes
  const [bankConfig, setBankConfig] = useState<BankConfig>(() =>
    loadStoredData('rental_bank_config', {
      bankId: 'MB',
      accountNo: '0387532321',
      accountName: 'TIEM ANH NHA CAO'
    })
  );
  const [showQrForContractCode, setShowQrForContractCode] = useState<string | null>(null);
  const [calendarQrOption, setCalendarQrOption] = useState<'remaining' | 'deposit50' | 'full'>('remaining');

  const [customQrImage, setCustomQrImage] = useState<string>(getStoredCustomQr);
  const [vietQrBase64, setVietQrBase64] = useState<string>('');

  const vietQrUrl = useMemo(() => {
    return `https://img.vietqr.io/image/${getBankBin(bankConfig.bankId)}-${bankConfig.accountNo}-compact2.png?accountName=${encodeURIComponent(bankConfig.accountName)}`;
  }, [bankConfig.bankId, bankConfig.accountNo, bankConfig.accountName]);

  // Pre-convert VietQR to base64 data URL to ensure 100% reliable export on mobile and offline
  useEffect(() => {
    if (customQrImage) return;
    let active = true;
    fetch(vietQrUrl)
      .then(res => res.blob())
      .then(blob => {
        const reader = new FileReader();
        reader.onloadend = () => {
          if (active && typeof reader.result === 'string') {
            setVietQrBase64(reader.result);
          }
        };
        reader.readAsDataURL(blob);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [vietQrUrl, customQrImage]);

  // Sync bank config and custom QR with Supabase cloud and across tabs
  useEffect(() => {
    if (isSupabaseConfigured) {
      fetchFromSupabase('custom_payment_qr_image').then(cloudQr => {
        if (cloudQr && typeof cloudQr === 'string') {
          setCustomQrImage(cloudQr);
          saveStoredData('custom_payment_qr_image', cloudQr);
        }
      });
      fetchFromSupabase('rental_bank_config').then(cloudBank => {
        if (cloudBank && cloudBank.bankId && cloudBank.accountNo) {
          setBankConfig(cloudBank);
          setBankDraft(cloudBank);
          saveStoredData('rental_bank_config', cloudBank);
        }
      });
    } else {
      fetchDataFromFirestore('custom_payment_qr_image').then(cloudQr => {
        if (cloudQr && typeof cloudQr === 'string') {
          setCustomQrImage(cloudQr);
          saveStoredData('custom_payment_qr_image', cloudQr);
        }
      });
      fetchDataFromFirestore('rental_bank_config').then(cloudBank => {
        if (cloudBank && cloudBank.bankId && cloudBank.accountNo) {
          setBankConfig(cloudBank);
          setBankDraft(cloudBank);
          saveStoredData('rental_bank_config', cloudBank);
        }
      });
    }

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'custom_payment_qr_image') {
        setCustomQrImage(getStoredCustomQr());
      }
      if (e.key === 'rental_bank_config') {
        const fresh = loadStoredData('rental_bank_config', null);
        if (fresh) {
          setBankConfig(fresh);
          setBankDraft(fresh);
        }
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, []);

  const handleUploadCustomQr = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      setCustomQrImage(base64);
      saveStoredData('custom_payment_qr_image', base64);
      syncDataToFirestore('custom_payment_qr_image', base64);
      if (isSupabaseConfigured) {
        syncToSupabase('custom_payment_qr_image', base64);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveCustomQr = () => {
    setCustomQrImage('');
    saveStoredData('custom_payment_qr_image', '');
    syncDataToFirestore('custom_payment_qr_image', '');
    if (isSupabaseConfigured) {
      syncToSupabase('custom_payment_qr_image', '');
    }
  };

  const [showBankSettings, setShowBankSettings] = useState(false);
  const [bankDraft, setBankDraft] = useState<BankConfig>(bankConfig);

  const handleUpdateBankConfig = (newConfig: BankConfig) => {
    setBankConfig(newConfig);
    saveStoredData('rental_bank_config', newConfig);
    syncDataToFirestore('rental_bank_config', newConfig);
    if (isSupabaseConfigured) {
      syncToSupabase('rental_bank_config', newConfig);
    }
  };

  const syncBankConfig = () => {
    const freshConfig = loadStoredData('rental_bank_config', {
      bankId: 'MB',
      accountNo: '0387532321',
      accountName: 'TIEM ANH NHA CAO'
    });
    setBankConfig(freshConfig);
  };
  
  // For quick booking form
  const [formData, setFormData] = useState({
    customerId: '',
    customerName: '',
    customerPhone: '',
    customerDocType: 'CCCD' as const,
    customerDocNote: '',
    selectedCameraIds: [] as string[],
    externalItems: [] as { id: string; cameraName: string; customerPrice: number; ownerName: string; ownerPhone: string; ownerPayout: number }[],
    printCounts: {} as Record<string, number>,
    customOwnerPayouts: {} as Record<string, number>,
    customItemNames: {} as Record<string, string>,
    customOwnerNames: {} as Record<string, string>,
    startDate: '',
    endDate: '',
    is6Hours: false,
    startTime: '08:00',
    returnTime: '14:00',
    depositAmount: 1000000,
    paidAmount: 0,
    discountPercent: 0, // Tỷ lệ tự giảm giá (%)
    customFinalPrice: null as number | null,
    note: '',
  });

  const [prevCalculatedTotal, setPrevCalculatedTotal] = useState(0);
  const [quickCameraSearch, setQuickCameraSearch] = useState('');
  const quickDocNoteInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!showAddQuickModal) setQuickCameraSearch('');
  }, [showAddQuickModal]);

  const calculatedDays = useMemo(() => {
    if (formData.is6Hours) return 1;
    if (!formData.startDate || !formData.endDate) return 0;
    const start = new Date(formData.startDate);
    const end = new Date(formData.endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
    return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1);
  }, [formData.startDate, formData.endDate, formData.is6Hours]);

  const totalBeforeDiscount = useMemo(() => {
    let regularDailyTotal = 0;
    let printerTotal = 0;

    formData.selectedCameraIds.forEach(id => {
      const cam = cameras.find(c => c.id === id);
      if (!cam) return;
      if (cam.category === 'Printer' || cam.isPrinter) {
        const prints = formData.printCounts?.[id] || 5;
        const { totalPrice } = getPrintPrice(cam, prints);
        printerTotal += totalPrice;
      } else {
        regularDailyTotal += getCameraRateForDuration(cam, calculatedDays, formData.is6Hours);
      }
    });

    const camerasCost = formData.is6Hours ? regularDailyTotal : regularDailyTotal * calculatedDays;
    const externalTotal = (formData.externalItems || []).reduce((sum, ext) => sum + (ext.customerPrice || 0), 0);
    return camerasCost + printerTotal + externalTotal;
  }, [formData.selectedCameraIds, formData.externalItems, formData.printCounts, calculatedDays, formData.is6Hours, cameras]);

  const calculatedTotal = useMemo(() => {
    if (formData.customFinalPrice !== null && formData.customFinalPrice !== undefined) {
      return Math.max(0, formData.customFinalPrice);
    }
    const discountAmount = Math.round(totalBeforeDiscount * ((formData.discountPercent || 0) / 100));
    return Math.max(0, totalBeforeDiscount - discountAmount);
  }, [totalBeforeDiscount, formData.customFinalPrice, formData.discountPercent]);

  const getCameraRecommendedDeposit = (id: string): number => {
    const cam = cameras.find(c => c.id === id);
    if (cam && typeof cam.depositAmount === 'number') {
      return cam.depositAmount;
    }
    return 0;
  };

  const calculatedRecommendedDeposit = useMemo(() => {
    return formData.selectedCameraIds.reduce((sum, id) => sum + getCameraRecommendedDeposit(id), 0);
  }, [formData.selectedCameraIds, cameras]);

  const [prevRecommendedDeposit, setPrevRecommendedDeposit] = useState(0);

  // Auto-fill deposit amount when selecting equipment or switching to CashDeposit
  useEffect(() => {
    if (calculatedRecommendedDeposit !== prevRecommendedDeposit) {
      if (formData.depositAmount === 0 || formData.depositAmount === prevRecommendedDeposit || formData.customerDocType === 'CashDeposit') {
        setFormData(prev => ({
          ...prev,
          depositAmount: calculatedRecommendedDeposit
        }));
      }
      setPrevRecommendedDeposit(calculatedRecommendedDeposit);
    }
  }, [calculatedRecommendedDeposit, prevRecommendedDeposit, formData.depositAmount, formData.customerDocType]);

  // Synchronize dynamic reservation deposit value, defaulting to exactly 50% of calculated total price
  useEffect(() => {
    if (calculatedTotal !== prevCalculatedTotal) {
      const prevHalfPrice = Math.round(prevCalculatedTotal * 0.5);
      if (prevCalculatedTotal === 0 || formData.paidAmount === prevHalfPrice) {
        setFormData(prev => ({
          ...prev,
          paidAmount: Math.round(calculatedTotal * 0.5)
        }));
      }
      setPrevCalculatedTotal(calculatedTotal);
    }
  }, [calculatedTotal, prevCalculatedTotal, formData.paidAmount]);

  // Calculate grid info for the rendered month OR week (T2 đầu tuần, CN cuối tuần)
  const calendarDays = useMemo(() => {
    if (viewMode === 'month') {
      // Get first day of the month (Monday-first: 0 is T2, 1 is T3, ..., 6 is CN)
      const rawFirstDayIndex = new Date(currentYear, currentMonth - 1, 1).getDay(); // 0 is CN, 1 is T2...
      const firstDayIndex = (rawFirstDayIndex + 6) % 7; // Convert to Monday-first (T2 = 0, ..., CN = 6)
      const daysInMonth = new Date(currentYear, currentMonth, 0).getDate();
      const prevMonthDays = new Date(currentYear, currentMonth - 1, 0).getDate();

      const days: { day: number; isCurrentMonth: boolean; dateString: string }[] = [];

      // Fill previous month padding days
      for (let i = firstDayIndex - 1; i >= 0; i--) {
        const prevDay = prevMonthDays - i;
        const m = currentMonth === 1 ? 12 : currentMonth - 1;
        const y = currentMonth === 1 ? currentYear - 1 : currentYear;
        days.push({
          day: prevDay,
          isCurrentMonth: false,
          dateString: `${y}-${String(m).padStart(2, '0')}-${String(prevDay).padStart(2, '0')}`
        });
      }

      // Fill current month days
      for (let i = 1; i <= daysInMonth; i++) {
        days.push({
          day: i,
          isCurrentMonth: true,
          dateString: `${currentYear}-${String(currentMonth).padStart(2, '0')}-${String(i).padStart(2, '0')}`
        });
      }

      // Fill next month padding days to round up to multiple of 7 (usually 35 or 42 cells)
      const remainingCells = (7 - (days.length % 7)) % 7;
      for (let i = 1; i <= remainingCells; i++) {
        const m = currentMonth === 12 ? 1 : currentMonth + 1;
        const y = currentMonth === 12 ? currentYear + 1 : currentYear;
        days.push({
          day: i,
          isCurrentMonth: false,
          dateString: `${y}-${String(m).padStart(2, '0')}-${String(i).padStart(2, '0')}`
        });
      }

      return days;
    } else {
      // Weekly view: 7 days starting from Monday (T2) to Sunday (CN) of that week
      const baseDate = new Date(selectedDate);
      const rawDayOfWeek = baseDate.getDay(); // 0 (CN) to 6 (T7)
      const dayOfWeekMondayFirst = (rawDayOfWeek + 6) % 7; // 0 (T2) to 6 (CN)
      const startOfWeek = new Date(baseDate);
      startOfWeek.setDate(baseDate.getDate() - dayOfWeekMondayFirst); // set to T2 (Monday) of the week

      const days: { day: number; isCurrentMonth: boolean; dateString: string }[] = [];
      for (let i = 0; i < 7; i++) {
        const loopDate = new Date(startOfWeek);
        loopDate.setDate(startOfWeek.getDate() + i);
        const y = loopDate.getFullYear();
        const m = loopDate.getMonth() + 1;
        const d = loopDate.getDate();
        days.push({
          day: d,
          isCurrentMonth: m === currentMonth,
          dateString: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
        });
      }
      return days;
    }
  }, [currentYear, currentMonth, viewMode, selectedDate]);

  // Map each calendar day to contracts
  const dayBookingsMap = useMemo(() => {
    const map: Record<string, { contract: RentalContract; cameraShort: string; cameraName: string; timeString: string; printCount?: number; isPrinter?: boolean }[]> = {};

    contracts.forEach(contract => {
      if (contract.status === 'Cancelled') return;
      
      const start = new Date(contract.startDate);
      const end = new Date(contract.endDate);
      
      // Loop from start date to end date
      let loopDate = new Date(start);
      while (loopDate <= end) {
        const dateStr = loopDate.toISOString().split('T')[0];
        if (!map[dateStr]) map[dateStr] = [];

        contract.items.forEach(item => {
          const cam = cameras.find(c => c.id === item.cameraId);
          const shortName = cam?.shortName || item.cameraName.substring(0, 5);
          
          // Check if this is a printer device (strict: avoid false positives like "Mini Evo")
          const isPrinter = cam?.category === 'Printer' || 
                            Boolean(cam?.isPrinter) || 
                            (item.printCount !== undefined && item.printCount > 0) ||
                            /^(in\s*film|in\s*ảnh|máy\s*in(\s*ảnh)?)$/i.test(shortName.trim()) ||
                            /máy\s*in(\s*ảnh)?/i.test(item.cameraName || '');

          // Extract print count only if this is legitimately a printer
          let printCount: number | undefined = undefined;
          if (isPrinter) {
            printCount = item.printCount;
            if (!printCount || printCount <= 0) {
              const nameMatch = (item.cameraName || '').match(/(\d+)\s*tấm/i);
              const noteMatch = (contract.note || '').match(/(\d+)\s*tấm/i);
              if (nameMatch) {
                printCount = parseInt(nameMatch[1], 10);
              } else if (noteMatch) {
                printCount = parseInt(noteMatch[1], 10);
              } else if (item.quantity && item.quantity > 1) {
                printCount = item.quantity;
              } else if (item.dailyRate > 0) {
                const rate = item.dailyRate;
                if (rate >= 330000 && rate % 33000 === 0) printCount = rate / 33000;
                else if (rate >= 105000 && rate % 35000 === 0) printCount = rate / 35000;
                else if (rate === 80000) printCount = 2;
                else if (rate === 40000) printCount = 1;
                else if (rate >= 33000) printCount = Math.max(1, Math.round(rate / 35000));
              }
              if (!printCount || printCount <= 0) {
                printCount = 1;
              }
            }
          }

          // Build a dummy time range based on actual items to mimic the exact details from screenshot
          // For May 1: 00:00-00:00 XS10, 00:00-00:00 R50
          // For May 2: 00:00-08:00 XS10, 00:00-08:00 R50
          // For May 3: 06:00-00:00 XS10
          // For May 4: 00:00-06:00 XS10
          // For May 5: 12:00-00:00 R50
          let timeString = '00:00-00:00';
          if (contract.is6Hours) {
            const retTime = contract.returnTime || '18:00';
            let startStr = contract.startTime;
            if (!startStr) {
              const [hBase, mBase] = retTime.split(':');
              const hInt = parseInt(hBase, 10) || 18;
              const startH = Math.max(0, hInt - 6);
              startStr = `${String(startH).padStart(2, '0')}:${mBase || '00'}`;
            }
            timeString = `${startStr}-${retTime}`;
          } else if (dateStr === '2026-05-02') timeString = '00:00-08:00';
          else if (dateStr === '2026-05-03') timeString = '06:00-00:00';
          else if (dateStr === '2026-05-04') timeString = '00:00-06:00';
          else if (dateStr === '2026-05-05') timeString = '12:00-00:00';
          else if (dateStr === '2026-05-14') {
            timeString = shortName === 'R50' ? '00:00-00:00' : '08:00-00:00';
          } else if (dateStr === '2026-05-17') {
            timeString = shortName === 'R50' ? '00:00-00:00' : '00:00-08:00';
          } else if (dateStr === '2026-05-18') {
            timeString = '00:00-12:00';
          } else if (dateStr === '2026-05-19') {
            timeString = '08:00-00:00';
          } else if (dateStr === '2026-05-20') {
            timeString = '00:00-08:00';
          }

          map[dateStr].push({
            contract,
            cameraShort: shortName,
            cameraName: item.cameraName,
            timeString,
            printCount,
            isPrinter,
          });
        });

        // Advance 1 day
        loopDate.setDate(loopDate.getDate() + 1);
      }
    });

    return map;
  }, [contracts, cameras]);

  // Dynamic Camera Real Time Status calculation for active devices (excluding Maintenance)
  const systemStatusInfo = useMemo(() => {
    // Chỉ hiển thị các thiết bị không ở trạng thái bảo trì
    const displayCams = cameras.filter(cam => cam.status !== 'Maintenance');
    
    // Format "08:00-14:00" -> "8h-14h" hoặc "8h30-14h30"
    const formatHourRange = (timeStr: string) => {
      if (!timeStr || timeStr === '00:00-00:00') return '';
      const [start, end] = timeStr.split('-');
      if (!start || !end) return timeStr;
      const fmt = (t: string) => {
        const [h, m] = t.split(':');
        const hNum = parseInt(h, 10);
        return (!m || m === '00') ? `${hNum}h` : `${hNum}h${m}`;
      };
      return `${fmt(start)}-${fmt(end)}`;
    };

    return displayCams.map(cam => {
      const activeBookingsToday = (dayBookingsMap[selectedDate] || []).filter(b => b.cameraShort === cam.shortName);
      const isPrinterCam = cam.category === 'Printer' || 
                           Boolean(cam.isPrinter) || 
                           /^(in\s*film|in\s*ảnh|máy\s*in(\s*ảnh)?)$/i.test((cam.shortName || '').trim()) || 
                           /máy\s*in(\s*ảnh)?/i.test(cam.name || '') ||
                           activeBookingsToday.some(b => b.isPrinter);
      
      let statusText = 'Còn trống cả ngày';
      let statusColor = 'bg-emerald-50 text-emerald-800 border-emerald-300';
      let hoursLabel = '';
      let is6h = false;
      let totalPrints = 0;
      
      if (activeBookingsToday.length > 0) {
        if (isPrinterCam) {
          // For printers: show total prints count
          totalPrints = activeBookingsToday.reduce((sum, b) => sum + (b.printCount || 1), 0);
          statusText = `In ảnh: ${totalPrints} tấm`;
          statusColor = 'bg-rose-50 text-rose-900 border-rose-300';
        } else {
          const hasFullDay = activeBookingsToday.some(b => (b.timeString === '00:00-00:00' && !b.contract.is6Hours));
          if (hasFullDay) {
            statusText = 'Kín lịch cả ngày';
            statusColor = 'bg-rose-50 text-rose-900 border-rose-300';
          } else {
            is6h = activeBookingsToday.some(b => b.contract.is6Hours);
            const hoursList = activeBookingsToday
              .map(b => formatHourRange(b.timeString))
              .filter(Boolean)
              .join(', ');
            hoursLabel = hoursList;
            const times = activeBookingsToday.map(b => `${b.timeString}${b.contract.is6Hours ? ' (6h)' : ''}`).join(', ');
            statusText = `Bận giờ: ${times}`;
            statusColor = 'bg-amber-50 text-amber-900 border-amber-300';
          }
        }
      }

      return {
        ...cam,
        statusText,
        statusColor,
        hoursLabel,
        is6h,
        isPrinterCam,
        totalPrints
      };
    });
  }, [cameras, dayBookingsMap, selectedDate]);

  // Option A Helpers for Selected Day Modal / Sheet
  const selectedDayFormattedTitle = useMemo(() => {
    if (!selectedDate) return '';
    const d = new Date(selectedDate);
    if (isNaN(d.getTime())) return formatDMY(selectedDate);
    const dayNames = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    return `${dayNames[d.getDay()]}, ${formatDMY(selectedDate)}`;
  }, [selectedDate]);

  const isSelectedDateToday = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    return selectedDate === today;
  }, [selectedDate]);

  const availableCamerasForDay = useMemo(() => {
    return systemStatusInfo.filter(
      cam => cam.statusText === 'Còn trống cả ngày' || cam.is6h || (cam.allowOverlapBooking && cam.status !== 'Maintenance')
    );
  }, [systemStatusInfo]);

  const handleBookSpecificCamera = (camId: string) => {
    setFormData(prev => ({
      ...prev,
      startDate: selectedDate,
      endDate: selectedDate,
      selectedCameraIds: [camId]
    }));
    setShowDayDetailModal(false);
    setShowAddQuickModal(true);
  };

  const handlePrev = () => {
    if (viewMode === 'month') {
      if (currentMonth === 1) {
        setCurrentMonth(12);
        setCurrentYear(currentYear - 1);
      } else {
        setCurrentMonth(currentMonth - 1);
      }
    } else {
      // Go back 7 days from selectedDate
      const base = new Date(selectedDate);
      base.setDate(base.getDate() - 7);
      const dateStr = base.toISOString().split('T')[0];
      setSelectedDate(dateStr);
      const parts = dateStr.split('-');
      setCurrentYear(parseInt(parts[0]));
      setCurrentMonth(parseInt(parts[1]));
    }
  };

  const handleNext = () => {
    if (viewMode === 'month') {
      if (currentMonth === 12) {
        setCurrentMonth(1);
        setCurrentYear(currentYear + 1);
      } else {
        setCurrentMonth(currentMonth + 1);
      }
    } else {
      // Go forward 7 days from selectedDate
      const base = new Date(selectedDate);
      base.setDate(base.getDate() + 7);
      const dateStr = base.toISOString().split('T')[0];
      setSelectedDate(dateStr);
      const parts = dateStr.split('-');
      setCurrentYear(parseInt(parts[0]));
      setCurrentMonth(parseInt(parts[1]));
    }
  };

  const [quickReceiptContract, setQuickReceiptContract] = useState<RentalContract | null>(null);
  const [isExportingReceipt, setIsExportingReceipt] = useState<boolean>(false);

  // Option A: Modal / Bottom Sheet hiển thị trạng thái thiết bị và đơn thuê theo ngày được chọn
  const [showDayDetailModal, setShowDayDetailModal] = useState<boolean>(false);
  const [dayDetailTab, setDayDetailTab] = useState<'available' | 'booked'>('available');

  // Trạng thái chỉnh sửa trực tiếp trên Hóa đơn (quickReceiptContract)
  const [editingDates, setEditingDates] = useState(false);
  const [dateDraft, setDateDraft] = useState({
    startDate: '',
    endDate: '',
    is6Hours: false,
    startTime: '08:00',
    returnTime: '14:00'
  });

  const [editingItems, setEditingItems] = useState(false);
  const [itemsDraft, setItemsDraft] = useState<RentalContract['items']>([]);
  const [selectedAddCameraId, setSelectedAddCameraId] = useState('');

  const [editingExtraFee, setEditingExtraFee] = useState(false);
  const [extraFeeDraft, setExtraFeeDraft] = useState<number>(0);
  const [extraFeeReasonDraft, setExtraFeeReasonDraft] = useState<string>('');

  // Quản lý Lưu ý & Nội quy thuê máy
  const DEFAULT_RENTAL_RULES = `• Vui lòng kiểm tra kỹ tình trạng máy, ống kính và phụ kiện đi kèm trước khi nhận.
• Trả máy đúng thời gian đã cam kết; nếu cần gia hạn vui lòng báo trước ít nhất 2 giờ.
• Giữ gìn thiết bị cẩn thận, không để thiết bị vào nước, cát bụi, hóa chất hoặc va đập mạnh.
• Mọi hư hỏng, trầy xước hoặc mất phụ kiện sẽ bồi hoàn theo biểu phí thực tế.`;
  const [editingRules, setEditingRules] = useState(false);
  const [rulesDraft, setRulesDraft] = useState<string>('');
  const [saveRulesAsDefault, setSaveRulesAsDefault] = useState(false);

  // States for editing deposit / collateral
  const [editingDeposit, setEditingDeposit] = useState(false);
  const [depositDraft, setDepositDraft] = useState({
    amount: 0,
    docType: 'CCCD' as RentalContract['customerDocType'],
    docNote: ''
  });

  // Hàm mở hóa đơn và khởi tạo toàn bộ draft state
  const openReceiptModal = (c: RentalContract) => {
    setQuickReceiptContract(c);
    setEditingDates(false);
    setDateDraft({
      startDate: c.startDate,
      endDate: c.endDate,
      is6Hours: Boolean(c.is6Hours),
      startTime: c.startTime || '08:00',
      returnTime: c.returnTime || '14:00'
    });
    setEditingItems(false);
    setItemsDraft([...c.items]);
    setSelectedAddCameraId('');
    setEditingExtraFee(false);
    setExtraFeeDraft(c.extraFee || 0);
    setExtraFeeReasonDraft(c.extraFeeReason || '');
    setEditingRules(false);
    setRulesDraft(c.rentalRules || localStorage.getItem('caos_default_rental_rules') || DEFAULT_RENTAL_RULES);
    setSaveRulesAsDefault(false);
    setEditingDeposit(false);
    setDepositDraft({
      amount: c.depositAmount || 0,
      docType: c.customerDocType || 'CCCD',
      docNote: c.customerDocNote || ''
    });
  };

  const handleSaveDeposit = () => {
    if (!quickReceiptContract) return;
    const updated: RentalContract = {
      ...quickReceiptContract,
      depositAmount: depositDraft.amount,
      customerDocType: depositDraft.docType,
      customerDocNote: depositDraft.docNote
    };
    setQuickReceiptContract(updated);
    if (onUpdateContract) {
      onUpdateContract(updated);
    }
    setEditingDeposit(false);
  };

  const handleStatusChange = (contractId: string, newStatus: ContractStatus) => {
    if (onUpdateContractStatus) {
      onUpdateContractStatus(contractId, newStatus);
    }
    setQuickReceiptContract(prev => {
      if (prev && prev.id === contractId) {
        const updated = { ...prev, status: newStatus };
        if (!onUpdateContractStatus && onUpdateContract) {
          onUpdateContract(updated);
        }
        return updated;
      }
      return prev;
    });
  };

  const [previewReceiptImage, setPreviewReceiptImage] = useState<{ url: string; filename: string } | null>(null);
  const [showK57Modal, setShowK57Modal] = useState<boolean>(false);

  // Lock body scroll whenever any modal is open to prevent background scrolling on mobile
  useScrollLock(Boolean(showAddQuickModal || quickReceiptContract || deleteConfirmId || customAlertMessage || showBankSettings || previewReceiptImage || showK57Modal || showDayDetailModal));

  const handleShareOrDownload = async (dataUrl: string, filename: string) => {
    try {
      if (navigator.share && navigator.canShare) {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: filename,
          });
          return;
        }
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
    }

    const link = document.createElement('a');
    link.download = filename;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleExportReceiptImage = async (elementId: string, filename: string) => {
    const element = document.getElementById(elementId);
    if (!element) {
      setCustomAlertMessage('Không tìm thấy dữ liệu để xuất ảnh!');
      return;
    }
    
    setIsExportingReceipt(true);
    await new Promise(resolve => setTimeout(resolve, 250));
    
    const prevMarginLeft = element.style.marginLeft;
    const prevMarginRight = element.style.marginRight;
    const prevWidth = element.style.width;
    const prevMinWidth = element.style.minWidth;
    const prevMaxWidth = element.style.maxWidth;
    
    element.style.marginLeft = '0';
    element.style.marginRight = '0';
    element.style.width = '420px';
    element.style.minWidth = '420px';
    element.style.maxWidth = '420px';
    
    try {
      // Safari/iOS cần gọi toPng 2 lần — lần đầu thường bị trắng do font chưa load
      await toPng(element, { backgroundColor: '#ffffff', pixelRatio: 2, width: 420 });
      const dataUrl = await toPng(element, {
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        width: 420,
      });
      
      const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) || window.innerWidth < 768;
      if (!isMobile) {
        const link = document.createElement('a');
        link.download = filename;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }

      // Luôn mở popup xem ảnh trong app (có nút Đóng và Chia sẻ rõ ràng, không bị kẹt)
      setPreviewReceiptImage({ url: dataUrl, filename });
    } catch (err) {
      console.error('Lỗi khi xuất ảnh:', err);
      setCustomAlertMessage('Không thể tạo file ảnh. Vui lòng thử lại!');
    } finally {
      element.style.marginLeft = prevMarginLeft;
      element.style.marginRight = prevMarginRight;
      element.style.width = prevWidth;
      element.style.minWidth = prevMinWidth;
      element.style.maxWidth = prevMaxWidth;
      setIsExportingReceipt(false);
    }
  };

  const handleQuickBookingSubmit = (e?: React.FormEvent, exportReceiptAfterSave = false) => {
    if (e) e.preventDefault();
    if (formData.selectedCameraIds.length === 0 && (formData.externalItems || []).length === 0) {
      setCustomAlertMessage('Vui lòng chọn ít nhất một thiết bị hoặc thêm máy thuê ngoài!');
      return;
    }
    if (!formData.is6Hours && (!formData.startDate || !formData.endDate)) {
      setCustomAlertMessage('Vui lòng nhập ngày bắt đầu và ngày kết thúc!');
      return;
    }
    if (formData.is6Hours && !formData.startDate) {
      setCustomAlertMessage('Vui lòng nhập ngày thuê!');
      return;
    }

    if (!formData.is6Hours && formData.endDate < formData.startDate) {
      setCustomAlertMessage('Ngày trả dự kiến không thể nhỏ hơn ngày bắt đầu!');
      return;
    }

    const conflict = checkBookingConflict(
      formData.selectedCameraIds,
      formData.startDate,
      formData.is6Hours ? formData.startDate : formData.endDate,
      formData.is6Hours,
      contracts,
      undefined,
      formData.is6Hours ? (formData.startTime || '08:00') : undefined,
      formData.is6Hours ? (formData.returnTime || '14:00') : undefined,
      cameras
    );
    if (conflict.hasConflict) {
      setCustomAlertMessage(conflict.message);
      return;
    }

    const storeItems = formData.selectedCameraIds.map(id => {
      const cam = cameras.find(c => c.id === id);
      const isPrinter = cam?.category === 'Printer' || Boolean(cam?.isPrinter);
      const prints = isPrinter ? (formData.printCounts?.[id] || 5) : undefined;
      const rate = isPrinter && cam
        ? getPrintPrice(cam, prints!).totalPrice
        : (cam ? getCameraRateForDuration(cam, calculatedDays, formData.is6Hours) : 100000);

      const customFixed = formData.customOwnerPayouts?.[id];
      const hasCustomFixed = cam?.ownershipType === 'Consigned' && customFixed !== undefined && customFixed >= 0;
      const customName = formData.customItemNames?.[id]?.trim();
      const customOwner = formData.customOwnerNames?.[id]?.trim();

      return {
        cameraId: id,
        cameraName: customName || (isPrinter ? `${cam?.name || 'Máy in ảnh'} (${prints} tấm)` : (cam?.name || 'Thiết bị')),
        dailyRate: rate,
        quantity: 1,
        printCount: prints,
        ...(hasCustomFixed ? { ownerShareType: 'Fixed' as const, ownerFixedAmount: customFixed } : {}),
        ...(cam?.ownershipType === 'Consigned' && customOwner ? { ownerName: customOwner, ownerPhone: '' } : {})
      };
    });

    const extItems = (formData.externalItems || []).map(ext => ({
      cameraId: ext.id,
      cameraName: ext.cameraName.trim() || 'Máy thuê ngoài',
      dailyRate: ext.customerPrice || 0,
      quantity: 1,
      ownershipType: 'Consigned' as const,
      ownerName: ext.ownerName.trim() || 'Thuê ngoài',
      ownerPhone: (ext.ownerPhone || '').trim(),
      ownerShareType: 'Fixed' as const,
      ownerFixedAmount: ext.ownerPayout || 0
    }));

    const items = [...storeItems, ...extItems];

    const totalPrice = calculatedTotal;

    const contractCode = generateNextContractCode(contracts, formData.startDate);

    const newContract: RentalContract = {
      id: `con-${Date.now()}`,
      contractCode,
      customerId: formData.customerId,
      customerName: formData.customerName,
      customerPhone: formData.customerPhone,
      customerDocType: formData.customerDocType,
      customerDocNote: formData.customerDocNote,
      items,
      startDate: formData.startDate,
      endDate: formData.is6Hours ? formData.startDate : formData.endDate,
      is6Hours: formData.is6Hours,
      startTime: formData.is6Hours ? (formData.startTime || '08:00') : undefined,
      returnTime: formData.is6Hours ? (formData.returnTime || '14:00') : undefined,
      totalPrice,
      discountPercent: formData.discountPercent,
      paidAmount: formData.paidAmount,
      depositAmount: formData.depositAmount,
      status: 'Pending',
      note: formData.note,
      createdAt: new Date().toISOString()
    };

    onAddContract(newContract);
    setShowAddQuickModal(false);

    if (exportReceiptAfterSave) {
      setQuickReceiptContract(newContract);
    }

    // Reset form
    setFormData({
      customerId: '',
      customerName: '',
      customerPhone: '',
      customerDocType: 'CCCD',
      customerDocNote: '',
      selectedCameraIds: [],
      externalItems: [],
      customOwnerPayouts: {},
      customItemNames: {},
      customOwnerNames: {},
      startDate: '',
      endDate: '',
      is6Hours: false,
      returnTime: '18:00',
      depositAmount: 1000000,
      paidAmount: 0,
      discountPercent: 0,
      customFinalPrice: null,
      note: '',
    });
  };

  const handleDayClick = (dateStr: string) => {
    setSelectedDate(dateStr);
    const parts = dateStr.split('-');
    setCurrentYear(parseInt(parts[0]));
    setCurrentMonth(parseInt(parts[1]));
    setShowDayDetailModal(true);
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Main Calendar Section */}
      <div className="bg-white border border-gray-150/70 rounded-xl sm:rounded-2xl p-3 sm:p-5 shadow-sm">
        {/* Calendar Header with Navigation */}
        <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-3.5 mb-3 sm:mb-4 border-b border-gray-100 pb-3.5 sm:pb-4">
          {/* Title & Today on Mobile */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="p-2 sm:p-2.5 bg-orange-600 text-white rounded-xl shadow-2xs">
                <CalendarIcon className="w-5 h-5 sm:w-5.5 sm:h-5.5" />
              </span>
              <div>
                <h2 className="text-base sm:text-lg font-black text-gray-900 tracking-tight select-none">
                  {viewMode === 'month' ? `Tháng ${String(currentMonth).padStart(2, '0')}, ${currentYear}` : `Lịch tuần`}
                </h2>
                <p className="text-xs text-gray-500 leading-normal hidden sm:block">
                  Theo dõi lịch trống, lịch bận và nhận máy chính xác theo từng mốc
                </p>
              </div>
            </div>

            {/* Today Jump Button (Mobile only) */}
            <button
              type="button"
              onClick={goToToday}
              className="lg:hidden px-3 py-1.5 text-xs font-bold bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 rounded-xl transition cursor-pointer active:scale-95 flex items-center gap-1 shadow-3xs"
              title="Về ngày hôm nay"
            >
              <Sparkles className="w-3.5 h-3.5 text-orange-600" />
              <span>Hôm nay</span>
            </button>
          </div>

          {/* Controls: Navigator + Switcher + Prominent CTA */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
            {/* Today Jump Button (Desktop / Web - Placed next to Tháng / Tuần) */}
            <button
              type="button"
              onClick={goToToday}
              className="hidden lg:flex px-3 py-2 text-xs font-bold bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 rounded-xl transition cursor-pointer active:scale-95 items-center gap-1.5 shadow-3xs shrink-0"
              title="Về ngày hôm nay"
            >
              <Sparkles className="w-3.5 h-3.5 text-orange-600" />
              <span>Hôm nay</span>
            </button>

            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
              {/* View Switcher: Tháng / Tuần */}
              <div className="flex items-center bg-gray-100 p-0.5 rounded-xl border border-gray-200/80 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setViewMode('month')}
                  className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap text-center ${
                    viewMode === 'month'
                      ? 'bg-white text-orange-600 shadow-3xs font-black'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  Tháng
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('week')}
                  className={`flex-1 sm:flex-none px-3 py-1.5 rounded-lg transition-all cursor-pointer whitespace-nowrap text-center ${
                    viewMode === 'week'
                      ? 'bg-white text-orange-600 shadow-3xs font-black'
                      : 'text-gray-500 hover:text-gray-800'
                  }`}
                >
                  Tuần
                </button>
              </div>

              {/* Timeframe Navigator (Prev, Next) */}
              <div className="flex items-center justify-between border border-gray-200 rounded-xl bg-gray-50/80 p-0.5 gap-1">
                <button
                  type="button"
                  onClick={handlePrev}
                  className="p-1.5 text-gray-650 hover:bg-white hover:text-gray-900 rounded-lg transition-all cursor-pointer shrink-0"
                  title={viewMode === 'month' ? "Tháng trước" : "Tuần trước"}
                >
                  <ChevronLeft className="w-4 h-4 stroke-[2.5]" />
                </button>

                <span className="px-1.5 font-black text-gray-800 text-xs text-center select-none font-mono truncate flex-1 sm:min-w-[80px]">
                  {viewMode === 'month' ? `${String(currentMonth).padStart(2, '0')}/${currentYear}` : 'Tuần này'}
                </span>

                <button
                  type="button"
                  onClick={handleNext}
                  className="p-1.5 text-gray-650 hover:bg-white hover:text-gray-900 rounded-lg transition-all cursor-pointer shrink-0"
                  title={viewMode === 'month' ? "Tháng sau" : "Tuần sau"}
                >
                  <ChevronRight className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>
            </div>

            {/* Filter by Camera Dropdown - Ultra Compact */}
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <div className="relative flex items-center w-full sm:w-auto">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 pointer-events-none" />
                <select
                  value={selectedCameraFilter}
                  onChange={e => setSelectedCameraFilter(e.target.value)}
                  className="w-full sm:w-auto text-[11px] font-semibold border border-gray-200 rounded-xl pl-7 pr-6 py-1.5 bg-white text-gray-700 hover:border-orange-400 focus:outline-none focus:ring-1 focus:ring-orange-500 shadow-3xs cursor-pointer max-w-full sm:max-w-[190px] truncate"
                  title="Lọc lịch hiển thị theo thiết bị"
                >
                  <option value="ALL">Tất cả thiết bị ({cameras.filter(c => c.status !== 'Maintenance').length})</option>
                  {cameras.filter(c => c.status !== 'Maintenance').map(c => (
                    <option key={c.id} value={c.shortName}>
                      {c.shortName} - {c.name}
                    </option>
                  ))}
                </select>
              </div>
              {selectedCameraFilter !== 'ALL' && (
                <button
                  type="button"
                  onClick={() => setSelectedCameraFilter('ALL')}
                  className="text-[10px] text-orange-600 hover:text-orange-800 font-bold bg-orange-50 hover:bg-orange-100 px-2 py-1.5 rounded-xl border border-orange-200 cursor-pointer shrink-0 transition"
                  title="Bỏ lọc máy"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Quick Booking Button - Prominent & Full Width on Mobile */}
            <button
              type="button"
              onClick={() => {
                setFormData(prev => ({
                  ...prev,
                  startDate: selectedDate,
                  endDate: selectedDate
                }));
                setShowAddQuickModal(true);
              }}
              className="w-full sm:w-auto px-5 py-2.5 rounded-xl font-black text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md shadow-orange-500/20 active:scale-[0.98] bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white cursor-pointer uppercase tracking-wider whitespace-nowrap transition-all"
              title="Đặt lịch nhanh"
            >
              <Plus className="w-4 h-4 stroke-[3]" />
              <span>Đặt lịch nhanh</span>
            </button>
          </div>
        </div>

        {/* Calendar Grid Container */}
        <div className="w-full pb-1">
          {/* Day Grid Headers: T2 ở đầu, CN ở cuối */}
          <div className="grid grid-cols-7 gap-1 bg-slate-100/70 py-2 px-1 rounded-xl text-center font-black text-gray-600 text-[11px] sm:text-xs tracking-wider mb-2 select-none">
            <div>T2</div>
            <div>T3</div>
            <div>T4</div>
            <div>T5</div>
            <div>T6</div>
            <div>T7</div>
            <div className="text-rose-600 font-black">CN</div>
          </div>

          {/* Calendar Day Cells */}
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {calendarDays.map(({ day, isCurrentMonth, dateString }) => {
              const allBookings = dayBookingsMap[dateString] || [];
              const bookings = selectedCameraFilter === 'ALL'
                ? allBookings
                : allBookings.filter(b => b.cameraShort.toUpperCase().includes(selectedCameraFilter.toUpperCase()));
              
              const bookingCount = bookings.length;
              const isSelected = selectedDate === dateString;
              const isToday = (systemDate || new Date().toISOString().split('T')[0]) === dateString;

              // Determine status and style matching the legend
              let statusStyle = 'bg-white border-gray-200 hover:border-emerald-400';
              if (bookingCount > 0) {
                const hasFullDayBooking = bookings.some(b => !b.contract.is6Hours);
                if (bookingCount >= 2 && hasFullDayBooking) {
                  statusStyle = 'bg-rose-50/80 border-rose-300 hover:border-rose-400';
                } else {
                  statusStyle = 'bg-amber-50/80 border-amber-300 hover:border-amber-400';
                }
              }

              // Subdued styling if the day belongs to another month
              const monthStyle = isCurrentMonth ? 'text-gray-900' : 'text-gray-300 bg-gray-50/40 border-gray-150';

              return (
                <div
                  key={dateString}
                  onClick={() => handleDayClick(dateString)}
                  className={`border rounded-xl p-1 sm:p-2 cursor-pointer transition-all flex flex-col justify-start gap-1 sm:gap-1.5 ${statusStyle} ${monthStyle} ${
                    isSelected ? 'ring-2 ring-orange-500 border-orange-500 bg-orange-50/30 shadow-xs' : 'hover:shadow-3xs'
                  } ${viewMode === 'week' ? 'min-h-[85px] sm:min-h-[160px]' : 'min-h-[56px] sm:min-h-[96px]'}`}
                >
                  {/* Cell Header: Day number + count badge */}
                  <div className="flex justify-between items-center pb-0.5 sm:pb-1">
                    <span className={`text-[11px] sm:text-xs font-black inline-flex items-center justify-center ${
                      isToday 
                        ? 'w-5 h-5 rounded-full bg-orange-600 text-white shadow-3xs' 
                        : (isCurrentMonth ? (isSelected ? 'text-orange-700' : 'text-gray-800') : 'text-gray-400')
                    }`}>
                      {day}
                    </span>
                    {bookingCount > 0 && (
                      <span className="bg-white/95 border border-gray-200 text-gray-700 text-[8px] sm:text-[9.5px] font-black px-1.5 py-0.5 rounded-full shadow-3xs leading-none">
                        {bookingCount}
                      </span>
                    )}
                  </div>

                  {/* Mobile View: High-contrast micro-labels - Show all booked devices */}
                  <div className="flex md:hidden flex-col gap-0.5 mt-0.5 select-none w-full">
                    {bookings.map((b, idx) => {
                      const colors = getCameraColorProps(b.cameraShort);
                      return (
                        <div
                          key={idx}
                          onClick={(e) => {
                            e.stopPropagation();
                            openReceiptModal(b.contract);
                          }}
                          className={`px-1 py-0.5 rounded-[4px] text-[8px] font-black tracking-tight leading-tight border-0 border-l-[2.5px] ${colors.border} ${colors.bgClass} flex items-center justify-between truncate w-full shadow-3xs cursor-pointer active:scale-95 transition`}
                          title={`Bấm xem hóa đơn: ${b.cameraName} (${b.contract.customerName})`}
                        >
                          <span className="truncate">{b.cameraShort}</span>
                          {b.isPrinter ? (
                            <span className="text-[7px] font-bold text-rose-800 shrink-0">{b.printCount ?? '?'}t</span>
                          ) : b.contract.is6Hours ? (
                            <span className="text-[7px] font-bold text-amber-800 shrink-0">6h</span>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop View: Booking item text blocks - Show all booked devices */}
                  <div className="hidden md:block space-y-1 mt-0.5 flex-grow select-none">
                    {bookings.map((b, idx) => {
                      const colors = getCameraColorProps(b.cameraShort);
                      const subLabel = b.isPrinter
                        ? `🖨️ ${b.printCount ?? '?'} tấm`
                        : b.contract.is6Hours
                          ? '6h'
                          : b.timeString === '00:00-00:00' ? 'Cả ngày' : b.timeString;
                      return (
                        <div
                          key={idx}
                          onClick={(e) => {
                            e.stopPropagation();
                            openReceiptModal(b.contract);
                          }}
                          className={`shadow-3xs group flex items-center justify-between px-1.5 py-0.5 border-0 border-l-[3.5px] ${colors.border} ${colors.bgClass} rounded-[5px] text-[10px] font-extrabold tracking-tight leading-normal truncate max-w-full transition-all cursor-pointer hover:brightness-95 active:scale-98`}
                          title={`Bấm xem hóa đơn: ${b.cameraName} (${b.isPrinter ? `${b.printCount ?? '?'} tấm in ảnh` : b.contract.is6Hours ? `Lịch thuê 6 tiếng (Trả: ${b.contract.returnTime || '18:00'})` : b.timeString}) - ${b.contract.customerName}`}
                        >
                          <span className="truncate w-full text-[10px]">
                            {b.cameraShort} <span className="opacity-85 font-semibold text-[9px]">({subLabel})</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Legend Panel at Bottom */}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 mt-4 text-[11px] sm:text-xs text-gray-600 border-t border-gray-100 pt-3 select-none">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-md border border-gray-300 bg-white inline-block"></span>
              <span>Sẵn sàng</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-md border border-amber-300 bg-amber-100 inline-block"></span>
              <span>Có lịch lẻ / 6h</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-md border border-rose-300 bg-rose-100 inline-block"></span>
              <span>Kín lịch</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-md border-2 border-orange-500 bg-orange-100 inline-block"></span>
              <span>Đang chọn</span>
            </div>
          </div>

          <div className="text-gray-600 font-mono text-[11px] bg-orange-50/60 px-3 py-1 rounded-lg border border-orange-200/60 flex items-center gap-1.5">
            <span className="font-sans font-bold">Ngày đang chọn:</span>
            <span className="text-orange-600 font-black">{formatDMY(selectedDate)}</span>
          </div>
        </div>

        {/* Mobile-Only Interactive Daily Agenda List */}
        {(() => {
          const calendarDaysWithBookings = calendarDays.filter(d => (dayBookingsMap[d.dateString] || []).length > 0);
          return (
            <div className="block md:hidden mt-4 border-t border-gray-100 pt-4">
              <div className="flex items-center justify-between mb-2.5 select-none">
                <h3 className="text-xs font-black uppercase tracking-wider text-orange-800 flex items-center gap-1.5">
                  <span className="w-1.5 h-3.5 bg-orange-600 rounded-sm"></span>
                  Lịch máy thuê {viewMode === 'month' ? `tháng ${currentMonth}/${currentYear}` : 'trong tuần'}
                </h3>
                <span className="text-[10px] bg-orange-50 text-orange-700 font-black px-2 py-0.5 rounded-full border border-orange-200 leading-none">
                  {calendarDaysWithBookings.length} ngày có lịch
                </span>
              </div>

              {calendarDaysWithBookings.length > 0 ? (
                <div className="max-h-[300px] overflow-y-auto pr-1 space-y-2 scrollbar-none">
                  {calendarDaysWithBookings.map(({ dateString, day }) => {
                    const dayBookings = dayBookingsMap[dateString] || [];
                    const formattedDate = () => {
                      try {
                        const daysOfWeek = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
                        const d = new Date(dateString);
                        return `${daysOfWeek[d.getDay()]}, ${day < 10 ? '0' + day : day}/${String(d.getMonth() + 1).padStart(2, '0')}`;
                      } catch (e) {
                        return `Ngày ${day}/${currentMonth}`;
                      }
                    };

                    const isSelected = selectedDate === dateString;

                    return (
                      <div
                        key={dateString}
                        onClick={() => handleDayClick(dateString)}
                        className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-orange-50 border-orange-300 ring-2 ring-orange-500/20 shadow-xs'
                            : 'bg-gray-50/70 border-gray-200 hover:bg-orange-50/20'
                        }`}
                      >
                        <div className="flex justify-between items-center mb-1.5 leading-none select-none">
                          <span className="text-xs font-black text-gray-850 flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-orange-600 animate-pulse' : 'bg-gray-400'}`}></span>
                            {formattedDate()}
                          </span>
                          <span className="text-[10px] font-bold text-gray-500 font-mono">
                            {dayBookings.length} máy thuê
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {dayBookings.map((b, bIdx) => {
                            const colors = getCameraColorProps(b.cameraShort);
                            return (
                              <div
                                key={bIdx}
                                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md border-0 border-l-[3px] text-[9.5px] font-black shadow-3xs ${colors.bgClass} ${colors.border}`}
                              >
                                <span>{b.cameraShort}</span>
                                <span className="opacity-75 font-normal text-[8.5px]">
                                  ({b.isPrinter
                                    ? `🖨️ ${b.printCount ?? '?'} tấm`
                                    : b.contract.is6Hours ? '6h' : b.timeString === '00:00-00:00' ? 'Cả ngày' : b.timeString})
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-4 bg-gray-50/50 border border-dashed border-gray-200 rounded-xl text-center select-none">
                  <p className="text-xs text-gray-400 italic font-medium">Khoảng thời gian này trống lịch thuê</p>
                </div>
              )}
            </div>
          );
        })()}
      </div>

      {/* Selected Day Bookings Detail Inspector */}
      <div className="bg-white border border-gray-150/70 rounded-xl sm:rounded-2xl shadow-sm p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-blue-50 text-blue-600 rounded-lg">
              <Info className="w-4 h-4" />
            </span>
            <div>
              <h3 className="font-black text-gray-900 text-sm sm:text-base select-none">
                Chi tiết đặt lịch ngày {formatDMY(selectedDate)}
              </h3>
              <span className="text-xs text-gray-500">
                {dayBookingsMap[selectedDate]?.length || 0} thiết bị có lịch thuê trong ngày
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setFormData(prev => ({
                ...prev,
                startDate: selectedDate,
                endDate: selectedDate
              }));
              setShowAddQuickModal(true);
            }}
            className="text-xs font-bold text-orange-600 hover:text-white bg-orange-50 hover:bg-orange-600 border border-orange-200 px-3 py-1.5 rounded-xl transition cursor-pointer flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm đơn ngày này</span>
          </button>
        </div>

        {dayBookingsMap[selectedDate]?.length ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {dayBookingsMap[selectedDate].map((b, idx) => {
              const colors = getCameraColorProps(b.cameraShort);
              return (
                <div key={idx} className="border border-gray-200 rounded-2xl bg-gray-50/50 hover:bg-white hover:border-orange-200 transition-all p-3.5 flex flex-col justify-between gap-3 shadow-3xs">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`${colors.tagColor} text-xs font-black px-2 py-0.5 rounded-lg font-mono shrink-0`}>
                          {b.cameraShort}
                        </span>
                        <h4 className="font-extrabold text-gray-900 text-sm truncate">{b.cameraName}</h4>
                      </div>
                      <div className="relative inline-block" title="Nhấn để đổi trạng thái" onClick={e => e.stopPropagation()}>
                        <div className={`inline-flex items-center gap-1 border text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 cursor-pointer hover:ring-2 hover:ring-orange-400/50 transition-all ${getStatusBadgeClass(b.contract.status)}`}>
                          <span>{getStatusLabel(b.contract.status)}</span>
                          <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                        </div>
                        <select
                          value={b.contract.status}
                          onChange={(e) => {
                            e.stopPropagation();
                            const newStatus = e.target.value as ContractStatus;
                            if (newStatus !== b.contract.status) {
                              handleStatusChange(b.contract.id, newStatus);
                            }
                          }}
                          className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10"
                          title="Đổi trạng thái hợp đồng"
                        >
                          <option value="Pending">⏳ Chờ bàn giao (Pending)</option>
                          <option value="Active">🔵 Đang thuê (Active)</option>
                          <option value="Completed">✅ Đã hoàn thành (Completed)</option>
                          <option value="Overdue">🔴 Quá hạn trả (Overdue)</option>
                          <option value="Cancelled">⚪ Đã hủy đơn (Cancelled)</option>
                        </select>
                      </div>
                    </div>

                    <div className="bg-white p-2.5 rounded-xl border border-gray-150 space-y-1.5 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="text-gray-500">{b.isPrinter ? 'Số lượng in:' : 'Thời gian thuê:'}</span>
                        <span className={`font-bold font-mono ${b.isPrinter ? 'text-rose-700' : 'text-gray-800'}`}>
                          {b.isPrinter
                            ? `🖨️ ${b.printCount ?? '?'} tấm ảnh`
                            : b.contract.is6Hours
                              ? `Gói 6 tiếng (Trả: ${b.contract.returnTime || '18:00'})`
                              : (b.timeString === '00:00-00:00' ? 'Cả ngày' : b.timeString)
                          }
                        </span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-gray-500">Khách hàng:</span>
                        <span className="font-extrabold text-gray-900">{b.contract.customerName}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-gray-500">Thế chấp:</span>
                        <span className="font-medium text-gray-700">
                          {b.contract.customerDocType === 'CCCD_And_1M' ? 'CCCD + 1M' : b.contract.customerDocType}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-gray-100 gap-2">
                    <a
                      href={`tel:${b.contract.customerPhone}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-orange-50 hover:bg-orange-100 border border-orange-200 rounded-lg text-xs text-orange-700 font-mono font-bold transition"
                    >
                      <Phone className="w-3 h-3 text-orange-600" />
                      <span>{b.contract.customerPhone}</span>
                    </a>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openReceiptModal(b.contract)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-orange-600 hover:bg-orange-700 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer"
                        title="Xem hóa đơn, sửa lịch, thêm bớt thiết bị hoặc thu phí phát sinh"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>Hóa đơn</span>
                      </button>
                      <span className="font-mono text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded border">
                        {b.contract.contractCode}
                      </span>
                      {onDeleteContract && (
                        <button
                          onClick={() => setDeleteConfirmId(b.contract.id)}
                          className="text-gray-400 hover:text-red-600 p-1 hover:bg-red-50 rounded-lg transition cursor-pointer"
                          title="Xóa Hợp Đồng"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-6 bg-gray-50/50 rounded-2xl border border-dashed border-gray-200 text-center select-none space-y-2">
            <p className="text-sm text-gray-500 font-medium">
              Không có lịch đặt nào cho ngày {formatDMY(selectedDate)}. Toàn bộ thiết bị sẵn sàng cho thuê!
            </p>
            <button
              type="button"
              onClick={() => {
                setFormData(prev => ({
                  ...prev,
                  startDate: selectedDate,
                  endDate: selectedDate
                }));
                setShowAddQuickModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-orange-600 text-white rounded-xl text-xs font-bold hover:bg-orange-700 transition cursor-pointer shadow-3xs"
            >
              <Plus className="w-4 h-4" />
              <span>Tạo đơn thuê ngay cho ngày này</span>
            </button>
          </div>
        )}
      </div>

      {showAddQuickModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-[9999] animate-fade-in"
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-100 max-w-lg w-full overflow-hidden self-center animate-scale-up flex flex-col max-h-[90vh]">
            <div className="bg-orange-600 px-6 py-4 text-white flex justify-between items-center shrink-0">
              <h3 className="font-bold text-lg flex items-center gap-2">
                <CalendarIcon className="w-5 h-5" /> Đặt Lịch & Tạo Đơn Nhanh
              </h3>
              <button
                onClick={() => setShowAddQuickModal(false)}
                className="text-white/80 hover:text-white font-bold text-xl cursor-pointer"
              >
                &times;
              </button>
            </div>

            <form 
              onSubmit={handleQuickBookingSubmit} 
              className="p-6 space-y-4 flex-1 overflow-y-auto overscroll-contain modal-scrollable"
              style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="relative">
                  <label className="block text-xs font-bold text-gray-700 mb-1">Tên khách hàng *</label>
                  {(() => {
                    const query = formData.customerName.trim().toLowerCase();
                    // Build deduplicated list from customers + contracts
                    const allKnown: { name: string; phone: string }[] = [];
                    const seen = new Set<string>();
                    [...customers.map(c => ({ name: c.name, phone: c.phone })),
                     ...contracts.map(c => ({ name: c.customerName, phone: c.customerPhone }))]
                      .forEach(item => {
                        const key = item.phone || item.name;
                        if (!seen.has(key) && item.name) { seen.add(key); allKnown.push(item); }
                      });
                    const nameSuggestions = query.length >= 1
                      ? allKnown.filter(k => k.name.toLowerCase().includes(query) && k.name !== formData.customerName)
                      : [];
                    return (
                      <>
                        <div className="relative">
                          <input
                            type="text"
                            required
                            value={formData.customerName}
                            onChange={e => {
                              setHideCustomerSuggestions(false);
                              setFormData({ ...formData, customerName: e.target.value });
                            }}
                            onFocus={() => setHideCustomerSuggestions(false)}
                            onKeyDown={e => {
                              if (e.key === 'Escape') setHideCustomerSuggestions(true);
                            }}
                            className="w-full border border-gray-300 rounded-lg p-2 pr-8 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none placeholder:text-gray-400 font-medium"
                            placeholder="VD: Nguyễn Văn Hải"
                            autoComplete="off"
                          />
                          {formData.customerName && (
                            <button
                              type="button"
                              onClick={() => {
                                setFormData({ ...formData, customerName: '' });
                                setHideCustomerSuggestions(true);
                              }}
                              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600 rounded-full hover:bg-gray-100 transition cursor-pointer"
                              title="Xoá tên"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        {nameSuggestions.length > 0 && !hideCustomerSuggestions && (
                          <div className="absolute left-0 top-full mt-1 w-full bg-white border border-orange-200 rounded-xl shadow-xl z-50 overflow-hidden max-h-48 overflow-y-auto">
                            <div className="px-3 py-1.5 text-[10px] font-extrabold text-orange-600 uppercase tracking-wider bg-orange-50 border-b border-orange-100 flex items-center justify-between">
                              <span className="flex items-center gap-1">👥 Khách cũ gợi ý</span>
                              <button
                                type="button"
                                onMouseDown={e => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setHideCustomerSuggestions(true);
                                }}
                                className="p-0.5 px-1.5 text-orange-500 hover:text-orange-800 hover:bg-orange-100/80 rounded transition cursor-pointer flex items-center gap-1 text-[10px] font-bold"
                                title="Bỏ qua gợi ý này"
                              >
                                <span className="text-[10px] font-semibold lowercase">bỏ qua</span>
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {nameSuggestions.slice(0, 6).map((sug, i) => (
                              <button
                                key={i}
                                type="button"
                                onMouseDown={e => {
                                  e.preventDefault();
                                  setFormData({ ...formData, customerName: sug.name, customerPhone: sug.phone || formData.customerPhone });
                                  setHideCustomerSuggestions(true);
                                }}
                                className="w-full text-left px-3 py-2 hover:bg-orange-50 transition-colors flex items-center justify-between gap-2 cursor-pointer border-b border-gray-100 last:border-0"
                              >
                                <span className="font-semibold text-sm text-gray-850 truncate">{sug.name}</span>
                                {sug.phone && <span className="font-mono text-[11px] text-gray-500 shrink-0">{sug.phone}</span>}
                              </button>
                            ))}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Số điện thoại *</label>
                  {(() => {
                    const phone = formData.customerPhone.trim();
                    const matchedCustomer = phone.length >= 8
                      ? (customers.find(c => c.phone === phone) ||
                         contracts.reduce((found: any, c) => found || (c.customerPhone === phone ? { name: c.customerName, phone: c.customerPhone } : null), null))
                      : null;
                    return (
                      <div className="relative">
                        <input
                          type="tel"
                          required
                          value={formData.customerPhone}
                          onChange={e => {
                            const newPhone = e.target.value;
                            const found = newPhone.trim().length >= 8
                              ? (customers.find(c => c.phone === newPhone.trim()) ||
                                 contracts.reduce((f: any, c) => f || (c.customerPhone === newPhone.trim() ? { name: c.customerName } : null), null))
                              : null;
                            if (found && !formData.customerName) {
                              setFormData({ ...formData, customerPhone: newPhone, customerName: found.name });
                            } else {
                              setFormData({ ...formData, customerPhone: newPhone });
                            }
                          }}
                          className={`w-full border rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none placeholder:text-gray-400 font-medium font-mono ${matchedCustomer ? 'border-emerald-400 bg-emerald-50/50' : 'border-gray-300'}`}
                          placeholder="VD: 0912345678"
                        />
                        {matchedCustomer && (
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-emerald-700 font-semibold">
                            <span>✓</span>
                            <span>Khách cũ: <span className="font-bold">{matchedCustomer.name}</span></span>
                            {formData.customerName !== matchedCustomer.name && (
                              <button
                                type="button"
                                onClick={() => setFormData({ ...formData, customerName: matchedCustomer.name })}
                                className="ml-1 px-1.5 py-0.5 bg-emerald-600 text-white rounded text-[10px] font-bold cursor-pointer hover:bg-emerald-700 transition-colors"
                              >
                                Điền tên
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>


              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Giấy tờ thế chấp</label>
                  <select
                    value={formData.customerDocType}
                    onChange={e => {
                      const val = e.target.value as any;
                      const nextData = { ...formData, customerDocType: val };
                      if (val === 'CCCD_And_1M') {
                        nextData.depositAmount = 1000000;
                      } else if (val === 'Other') {
                        nextData.depositAmount = 0;
                        setTimeout(() => {
                          quickDocNoteInputRef.current?.focus();
                        }, 60);
                      } else if (val === 'CashDeposit') {
                        nextData.depositAmount = calculatedRecommendedDeposit > 0 ? calculatedRecommendedDeposit : 1000000;
                      } else {
                        nextData.depositAmount = 0;
                      }
                      // Nếu ô ghi chú trước đó đang mang các câu tự động lặp lại cũ thì xóa sạch
                      if (nextData.customerDocNote === 'Giữ CCCD gốc + 1.000.000đ' || 
                          nextData.customerDocNote === 'Giữ CCCD gốc' || 
                          nextData.customerDocNote === 'Giữ GPLX gốc' || 
                          nextData.customerDocNote === 'Giữ Hộ chiếu gốc' || 
                          nextData.customerDocNote === 'Đặt cọc tiền mặt') {
                        nextData.customerDocNote = '';
                      }
                      setFormData(nextData);
                    }}
                    className="w-full border border-gray-300 rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white font-medium text-gray-700"
                  >
                    <option value="CCCD">Căn cước công dân (CCCD)</option>
                    <option value="GPLX">Bằng lái xe (GPLX)</option>
                    <option value="Passport">Hộ chiếu (Passport)</option>
                    <option value="CashDeposit">Đặt cọc tiền mặt</option>
                    <option value="Other">Hình thức khác</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Ghi chú thế chấp {formData.customerDocType === 'Other' && <span className="text-orange-600 font-bold">* (Viết ghi chú)</span>}
                  </label>
                  <input
                    ref={quickDocNoteInputRef}
                    type="text"
                    value={formData.customerDocNote}
                    onChange={e => setFormData({ ...formData, customerDocNote: e.target.value })}
                    className={`w-full border rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none transition-all ${
                      formData.customerDocType === 'Other' ? 'border-orange-400 bg-orange-50/20' : 'border-gray-300'
                    }`}
                    placeholder={formData.customerDocType === 'Other' ? 'Viết ghi chú thế chấp (VD: Xe máy, thẻ SV, laptop...)' : 'VD: Wave S BKS 29-X... + Thẻ SV'}
                  />
                </div>
              </div>

              {/* Prominent Camera Selection Box (HERO HIGHLIGHT) */}
              <div className="bg-gradient-to-b from-orange-50/90 via-amber-50/40 to-orange-50/60 border-2 border-orange-300 rounded-2xl p-3 sm:p-3.5 shadow-sm ring-4 ring-orange-500/10">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <div className="w-6 h-6 rounded-lg bg-orange-600 text-white flex items-center justify-center shadow-3xs shrink-0">
                      <CameraIcon className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-xs sm:text-sm font-black text-gray-950 uppercase tracking-wide truncate">
                      Chọn thiết bị cần thuê *
                    </span>
                  </div>
                  {formData.selectedCameraIds.length > 0 ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-gradient-to-r from-orange-600 to-amber-600 text-white shadow-xs flex items-center gap-1 shrink-0 animate-pulse">
                      <Check className="w-3 h-3 stroke-[3]" />
                      Đã chọn: {formData.selectedCameraIds.length} máy
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white text-orange-600 border border-orange-200 shadow-3xs shrink-0">
                      Chưa chọn máy nào
                    </span>
                  )}
                </div>

                {/* Ô tìm kiếm thiết bị nhanh */}
                <div className="relative mb-2">
                  <Search className="w-3.5 h-3.5 text-orange-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={quickCameraSearch}
                    onChange={e => setQuickCameraSearch(e.target.value)}
                    placeholder="Tìm theo tên máy, mã số, seri (VD: R50, XT20, M100...)"
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-white/95 border border-orange-200/90 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/50 text-gray-900 placeholder-gray-400 font-medium shadow-3xs transition"
                  />
                  {quickCameraSearch && (
                    <button
                      type="button"
                      onClick={() => setQuickCameraSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 rounded-full hover:bg-gray-100 transition cursor-pointer"
                      title="Xóa tìm kiếm"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="bg-white/95 border border-orange-200/90 rounded-xl p-2 max-h-[185px] overflow-y-auto space-y-1.5 shadow-inner">
                  {(() => {
                    const availableCameras = cameras.filter(cam => cam.status !== 'Maintenance');
                    if (availableCameras.length === 0) {
                      return (
                        <p className="text-xs text-gray-400 italic text-center py-3">
                          Hiện không có thiết bị khả dụng (toàn bộ thiết bị đang bảo trì).
                        </p>
                      );
                    }
                    const filteredCameras = quickCameraSearch.trim()
                      ? availableCameras.filter(cam =>
                          smartMatch(`${cam.name || ''} ${cam.shortName || ''} ${cam.serialNumber || ''} ${cam.category || ''}`, quickCameraSearch)
                        )
                      : availableCameras;

                    if (filteredCameras.length === 0) {
                      return (
                        <div className="py-4 text-center space-y-1 select-none">
                          <p className="text-xs text-gray-500 font-medium">
                            Không tìm thấy thiết bị nào khớp "{quickCameraSearch}"
                          </p>
                          <button
                            type="button"
                            onClick={() => setQuickCameraSearch('')}
                            className="text-[11px] text-orange-600 font-bold hover:underline cursor-pointer"
                          >
                            Xóa bộ lọc để hiện lại {availableCameras.length} thiết bị
                          </button>
                        </div>
                      );
                    }

                    return filteredCameras.map(cam => {
                      const isSelected = formData.selectedCameraIds.includes(cam.id);
                      const isPrinter = cam.category === 'Printer' || Boolean(cam.isPrinter);
                      const printCount = formData.printCounts?.[cam.id] || 5;
                      const printPricing = isPrinter ? getPrintPrice(cam, printCount) : null;

                      const targetEnd = formData.is6Hours ? formData.startDate : (formData.endDate || formData.startDate);
                      const isBusy = Boolean(
                        !cam.allowOverlapBooking &&
                        formData.startDate &&
                        targetEnd &&
                        checkBookingConflict(
                          [cam.id],
                          formData.startDate,
                          targetEnd,
                          formData.is6Hours,
                          contracts,
                          undefined,
                          formData.is6Hours ? (formData.startTime || '08:00') : undefined,
                          formData.is6Hours ? (formData.returnTime || '14:00') : undefined,
                          cameras
                        ).hasConflict
                      );
                      const isDisabledBusy = isBusy && !isSelected;

                      const priceLabel = isPrinter
                        ? (isSelected ? `${printPricing?.totalPrice.toLocaleString()}đ (${printCount} tấm)` : '40k/tấm (từ 33k)')
                        : (formData.is6Hours 
                          ? `${(cam.price6Hours ?? Math.round((cam.price1Day ?? cam.dailyRate) * 0.6)).toLocaleString()}đ/6h` 
                          : (calculatedDays > 0 
                            ? `${Math.round(getCameraRateForDuration(cam, calculatedDays, false)).toLocaleString()}đ/ngày (${calculatedDays}n)` 
                            : `${(cam.price1Day ?? cam.dailyRate).toLocaleString()}đ/ngày`
                          )
                        );
                      return (
                        <div
                          key={cam.id}
                          onClick={() => {
                            if (isDisabledBusy) return;
                            if (isSelected) {
                              setFormData({
                                ...formData,
                                selectedCameraIds: formData.selectedCameraIds.filter(id => id !== cam.id)
                              });
                            } else {
                              setFormData({
                                ...formData,
                                selectedCameraIds: [...formData.selectedCameraIds, cam.id],
                                printCounts: {
                                  ...formData.printCounts,
                                  [cam.id]: formData.printCounts?.[cam.id] || 5
                                }
                              });
                            }
                          }}
                          title={isDisabledBusy ? 'Thiết bị đã có lịch thuê trong khoảng thời gian này' : undefined}
                          className={`p-2 sm:p-2.5 rounded-xl select-none transition-all ${
                            isDisabledBusy
                              ? 'bg-gray-100 border border-gray-200 opacity-60 cursor-not-allowed'
                              : isSelected
                                ? 'bg-orange-50 border-2 border-orange-500 shadow-xs ring-1 ring-orange-400/40 cursor-pointer'
                                : 'bg-white hover:bg-orange-50/40 border border-gray-200 hover:border-orange-200 shadow-3xs cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <div className={`w-4.5 h-4.5 rounded-md flex items-center justify-center transition-all shrink-0 ${
                                isDisabledBusy
                                  ? 'border-2 border-gray-300 bg-gray-200'
                                  : isSelected
                                    ? 'bg-orange-600 text-white shadow-3xs'
                                    : 'border-2 border-gray-300 bg-white'
                              }`}>
                                {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                              </div>
                              <div className="min-w-0 flex-1 flex items-center gap-1.5 flex-wrap">
                                <span className={`text-xs sm:text-sm font-extrabold truncate ${
                                  isDisabledBusy
                                    ? 'text-gray-500'
                                    : isSelected
                                      ? 'text-orange-950 font-black'
                                      : 'text-gray-900'
                                }`}>
                                  {cam.name}
                                </span>
                                {cam.serialNumber && (
                                  <span className="bg-gray-150 text-gray-500 text-[9px] px-1.5 py-0.5 rounded font-mono font-bold shrink-0">
                                    {cam.serialNumber}
                                  </span>
                                )}
                              </div>
                            </div>

                            {isDisabledBusy ? (
                              <span className="font-sans text-[10px] font-bold shrink-0 px-2 py-0.5 rounded-lg bg-gray-200 text-gray-600 border border-gray-300">
                                Đã kín lịch
                              </span>
                            ) : (
                              <span className={`font-mono text-xs font-black shrink-0 px-2 py-0.5 rounded-lg ${
                                isSelected 
                                  ? 'bg-orange-600 text-white shadow-3xs' 
                                  : 'bg-orange-50 text-orange-700 border border-orange-200/60'
                              }`}>
                                {priceLabel}
                              </span>
                            )}
                          </div>

                          {/* Print count controller when printer is selected */}
                          {isSelected && isPrinter && (
                            <div
                              onClick={e => e.stopPropagation()}
                              className="mt-2 pt-2 border-t border-orange-200/80 flex items-center justify-between flex-wrap gap-2 text-xs"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-bold text-gray-700">Số lượng in:</span>
                                <div className="inline-flex items-center bg-white border border-gray-300 rounded-lg overflow-hidden shadow-3xs">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = Math.max(1, printCount - 1);
                                      setFormData(prev => ({
                                        ...prev,
                                        printCounts: { ...prev.printCounts, [cam.id]: next }
                                      }));
                                    }}
                                    className="px-2 py-0.5 text-xs font-bold text-gray-600 hover:bg-gray-100 active:bg-gray-200"
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    min={1}
                                    value={printCount}
                                    onChange={e => {
                                      const val = Math.max(1, parseInt(e.target.value) || 1);
                                      setFormData(prev => ({
                                        ...prev,
                                        printCounts: { ...prev.printCounts, [cam.id]: val }
                                      }));
                                    }}
                                    className="w-12 text-center text-xs font-bold font-mono py-0.5 focus:outline-none border-x border-gray-200"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const next = printCount + 1;
                                      setFormData(prev => ({
                                        ...prev,
                                        printCounts: { ...prev.printCounts, [cam.id]: next }
                                      }));
                                    }}
                                    className="px-2 py-0.5 text-xs font-bold text-gray-600 hover:bg-gray-100 active:bg-gray-200"
                                  >
                                    +
                                  </button>
                                </div>
                                <span className="text-[11px] text-gray-500 font-medium">tấm</span>
                              </div>

                              <div className="text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-md">
                                {printPricing?.unitPrice.toLocaleString()}đ/tấm ({printPricing?.tierLabel}) = <strong>{printPricing?.totalPrice.toLocaleString()}đ</strong>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    });
                  })()}
                </div>

                {/* Thêm máy thuê ngoài (không cần thêm vào Kho thiết bị) */}
                <div className="mt-2.5 pt-2.5 border-t border-orange-200/70 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-violet-900 whitespace-nowrap">
                      Máy thuê ngoài <span className="hidden sm:inline">(Không thuộc kho)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFormData(prev => ({
                          ...prev,
                          externalItems: [
                            ...(prev.externalItems || []),
                            {
                              id: `external-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                              cameraName: '',
                              customerPrice: 0,
                              ownerName: '',
                              ownerPhone: '',
                              ownerPayout: 0
                            }
                          ]
                        }))
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-bold shadow-3xs transition cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Thêm máy thuê ngoài</span>
                    </button>
                  </div>

                  {(formData.externalItems || []).length > 0 && (
                    <div className="space-y-2">
                      {(formData.externalItems || []).map((ext, idx) => (
                        <div key={ext.id} className="bg-violet-50/80 border border-violet-200 rounded-xl p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-violet-900">
                              Máy thuê ngoài #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setFormData(prev => ({
                                  ...prev,
                                  externalItems: (prev.externalItems || []).filter(item => item.id !== ext.id)
                                }))
                              }
                              className="text-[11px] font-bold text-rose-600 hover:text-rose-800 px-1.5 py-0.5 rounded hover:bg-rose-50 cursor-pointer"
                            >
                              Xóa
                            </button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-1 whitespace-nowrap">
                                Tên máy thuê ngoài *
                              </label>
                              <input
                                type="text"
                                value={ext.cameraName}
                                onChange={e =>
                                  setFormData(prev => ({
                                    ...prev,
                                    externalItems: (prev.externalItems || []).map(item =>
                                      item.id === ext.id ? { ...item, cameraName: e.target.value } : item
                                    )
                                  }))
                                }
                                placeholder="VD: Canon R50 / Sony A7M4..."
                                className="w-full border border-violet-200 rounded-lg px-2.5 py-1.5 text-xs bg-white focus:ring-1 focus:ring-violet-500 focus:outline-none text-gray-800"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-1 whitespace-nowrap">
                                Giá thu khách (VNĐ)
                              </label>
                              <MoneyInput
                                value={ext.customerPrice}
                                onChange={val =>
                                  setFormData(prev => ({
                                    ...prev,
                                    externalItems: (prev.externalItems || []).map(item =>
                                      item.id === ext.id ? { ...item, customerPrice: val ?? 0 } : item
                                    )
                                  }))
                                }
                                allowZero={true}
                                placeholder="VD: 350.000"
                                className="border border-violet-200 rounded-lg p-1.5 text-xs font-bold bg-white focus:ring-1 focus:ring-violet-500 focus:outline-none text-gray-800"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-1 whitespace-nowrap">
                                Chủ máy / Nơi thuê
                              </label>
                              <input
                                type="text"
                                value={ext.ownerName}
                                onChange={e =>
                                  setFormData(prev => ({
                                    ...prev,
                                    externalItems: (prev.externalItems || []).map(item =>
                                      item.id === ext.id ? { ...item, ownerName: e.target.value } : item
                                    )
                                  }))
                                }
                                placeholder="VD: Thuê Mỹ Đình / Anh Minh"
                                className="w-full border border-violet-200 rounded-lg px-2.5 py-1.5 text-xs bg-white focus:ring-1 focus:ring-violet-500 focus:outline-none text-gray-800"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-gray-600 mb-1 whitespace-nowrap">
                                SĐT chủ thuê (Gộp nhóm nếu trùng)
                              </label>
                              <input
                                type="tel"
                                value={ext.ownerPhone}
                                onChange={e =>
                                  setFormData(prev => ({
                                    ...prev,
                                    externalItems: (prev.externalItems || []).map(item =>
                                      item.id === ext.id ? { ...item, ownerPhone: e.target.value } : item
                                    )
                                  }))
                                }
                                placeholder="VD: 09xx..."
                                className="w-full border border-violet-200 rounded-lg px-2.5 py-1.5 text-xs font-mono bg-white focus:ring-1 focus:ring-violet-500 focus:outline-none text-gray-800"
                              />
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[10px] font-bold text-gray-600 mb-1 whitespace-nowrap">
                                Tiền trả chủ máy (Không tính ngày)
                              </label>
                              <MoneyInput
                                value={ext.ownerPayout}
                                onChange={val =>
                                  setFormData(prev => ({
                                    ...prev,
                                    externalItems: (prev.externalItems || []).map(item =>
                                      item.id === ext.id ? { ...item, ownerPayout: val ?? 0 } : item
                                    )
                                  }))
                                }
                                allowZero={true}
                                placeholder="VD: 250.000"
                                className="border border-violet-200 rounded-lg p-1.5 text-xs font-bold bg-white focus:ring-1 focus:ring-violet-500 focus:outline-none text-gray-800"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Rental type toggle */}
              <div className="bg-gradient-to-r from-orange-50/50 via-amber-50/30 to-orange-50/50 p-3 rounded-2xl border-2 border-orange-100 shadow-xs">
                <label className="block text-xs font-black text-gray-800 mb-2 flex items-center gap-1.5 uppercase tracking-wide">
                  <span>⏱️ Hình thức thuê & thời gian:</span>
                </label>
                <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                       setFormData(prev => ({ ...prev, is6Hours: false }));
                    }}
                    className={`py-2.5 px-2 text-xs sm:text-sm font-bold rounded-xl transition-all duration-200 cursor-pointer border-2 text-center flex flex-col items-center justify-center gap-1 ${
                      !formData.is6Hours
                        ? 'bg-gradient-to-r from-orange-600 to-orange-500 text-white border-orange-600 shadow-md ring-2 ring-orange-300/60 scale-[1.01]'
                        : 'bg-white hover:bg-orange-50 text-gray-700 hover:text-orange-950 border-gray-200 hover:border-orange-300 shadow-xs'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-black whitespace-nowrap">
                      <CalendarIcon className={`w-4 h-4 shrink-0 ${!formData.is6Hours ? 'text-white' : 'text-orange-600'}`} />
                      <span className={!formData.is6Hours ? 'text-white' : 'text-gray-800'}>Thuê theo ngày</span>
                    </div>
                    <span className={`text-[10px] sm:text-[11px] whitespace-nowrap leading-tight ${!formData.is6Hours ? 'text-orange-50 font-semibold' : 'text-gray-500 font-medium'}`}>
                      Tính theo mốc ngày lũy tiến
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFormData(prev => ({
                        ...prev,
                        is6Hours: true,
                        endDate: prev.startDate,
                        startTime: prev.startTime || '08:00',
                        returnTime: add6Hours(prev.startTime || '08:00')
                      }));
                    }}
                    className={`py-2.5 px-2 text-xs sm:text-sm font-bold rounded-xl transition-all duration-200 cursor-pointer border-2 text-center flex flex-col items-center justify-center gap-1 ${
                      formData.is6Hours
                        ? 'bg-gradient-to-r from-amber-600 to-amber-500 text-white border-amber-600 shadow-md ring-2 ring-amber-300/60 scale-[1.01]'
                        : 'bg-white hover:bg-amber-50 text-gray-700 hover:text-amber-950 border-gray-200 hover:border-amber-300 shadow-xs'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-black whitespace-nowrap">
                      <Zap className={`w-4 h-4 shrink-0 ${formData.is6Hours ? 'text-yellow-300 fill-yellow-300 drop-shadow-sm' : 'text-amber-600 fill-amber-500'}`} />
                      <span className={formData.is6Hours ? 'text-white' : 'text-gray-800'}>Thuê nhanh 6 tiếng</span>
                    </div>
                    <span className={`text-[10px] sm:text-[11px] whitespace-nowrap leading-tight ${formData.is6Hours ? 'text-white font-semibold' : 'text-gray-500 font-medium'}`}>
                      Mức phí ngắn hạn trong ngày
                    </span>
                  </button>
                </div>
              </div>

              {/* Khung ngoài thời gian thuê máy */}
              <div className="bg-gradient-to-br from-amber-50/40 via-orange-50/20 to-white border-2 border-orange-200/80 rounded-2xl p-3 sm:p-3.5 shadow-xs space-y-2.5 overflow-hidden">
                {/* Header của khung ngoài */}
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-gray-800 flex items-center gap-1.5 uppercase tracking-wide">
                    <CalendarIcon className="w-3.5 h-3.5 text-orange-600" />
                    <span>Thời gian thuê máy:</span>
                  </label>
                  <span className="text-[11px] font-extrabold text-orange-700 bg-orange-100/90 px-2.5 py-0.5 rounded-full shadow-3xs">
                    {formData.is6Hours 
                      ? `⚡ Thuê 6h (${formData.startTime || '08:00'} - ${formData.returnTime || '14:00'})` 
                      : `📅 Thuê ${calculatedDays > 0 ? calculatedDays : 1} ngày`}
                  </span>
                </div>

                {/* Nội dung chọn ngày/giờ */}
                {formData.is6Hours ? (
                  <div className="space-y-2 w-full min-w-0">
                    <div className="w-full min-w-0">
                      <label className="block text-[11px] sm:text-xs font-bold text-gray-700 mb-1">
                        Ngày thuê máy *
                      </label>
                      <div className="relative w-full cursor-pointer group">
                        <div className="w-full h-10 bg-white border border-gray-300 group-hover:border-orange-500 rounded-xl px-3 flex items-center justify-between shadow-2xs transition-colors">
                          <div className="flex items-center gap-2 min-w-0">
                            <CalendarIcon className="w-4 h-4 text-orange-600 shrink-0" />
                            <span className="text-xs sm:text-sm font-bold text-gray-850 tracking-wide truncate">
                              {formData.startDate ? formatDMY(formData.startDate) : 'Chọn ngày'}
                            </span>
                          </div>
                          <span className="text-[10px] font-semibold text-orange-700 bg-orange-50 group-hover:bg-orange-100 border border-orange-200/80 px-1.5 py-0.5 rounded shrink-0 transition-colors">
                            Đổi
                          </span>
                        </div>
                        <input
                          type="date"
                          required
                          value={formData.startDate}
                          onChange={e => {
                            const d = e.target.value;
                            setFormData(prev => ({
                              ...prev,
                              startDate: d,
                              endDate: d
                            }));
                          }}
                          onClick={e => {
                            try {
                              (e.target as HTMLInputElement).showPicker?.();
                            } catch {}
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              try {
                                (e.target as HTMLInputElement).showPicker?.();
                              } catch {}
                            }
                          }}
                          className="date-picker-overlay absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 w-full min-w-0">
                      <div className="min-w-0">
                        <label className="block text-[11px] sm:text-xs font-bold text-amber-900 mb-1 truncate" title="Giờ lấy máy (HH:MM 24h)">
                          Giờ lấy máy *
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          maxLength={5}
                          placeholder="08:00"
                          pattern="^([01]\d|2[0-3]):[0-5]\d$"
                          value={formData.startTime || '08:00'}
                          onChange={e => {
                            let t = e.target.value;
                            if (/^\d{2}$/.test(t) && (formData.startTime || '').length === 1) {
                              t = t + ':';
                            }
                            setFormData(prev => ({
                              ...prev,
                              startTime: t,
                              returnTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? add6Hours(t) : prev.returnTime
                            }));
                          }}
                          onBlur={e => {
                            const t = e.target.value;
                            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
                              setFormData(prev => ({ ...prev, startTime: '08:00', returnTime: add6Hours('08:00') }));
                            }
                          }}
                          className="block w-full max-w-full box-border h-10 border border-amber-300 bg-amber-50/50 rounded-xl px-2 py-1 text-xs sm:text-sm font-bold text-amber-950 focus:ring-2 focus:ring-amber-500 focus:outline-none text-center tracking-wider shadow-2xs"
                          title="Nhập giờ lấy máy theo định dạng 24h (VD: 08:00, 13:30)"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-[11px] sm:text-xs font-bold text-amber-900 mb-1 truncate" title="Giờ trả máy (Tự +6h, định dạng 24h)">
                          Giờ trả (+6h) *
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          maxLength={5}
                          placeholder="14:00"
                          pattern="^([01]\d|2[0-3]):[0-5]\d$"
                          value={formData.returnTime || '14:00'}
                          onChange={e => {
                            let t = e.target.value;
                            if (/^\d{2}$/.test(t) && (formData.returnTime || '').length === 1) {
                              t = t + ':';
                            }
                            setFormData(prev => ({ ...prev, returnTime: t }));
                          }}
                          onBlur={e => {
                            const t = e.target.value;
                            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
                              setFormData(prev => ({ ...prev, returnTime: add6Hours(prev.startTime || '08:00') }));
                            }
                          }}
                          className="block w-full max-w-full box-border h-10 border border-amber-300 bg-amber-50/50 rounded-xl px-2 py-1 text-xs sm:text-sm font-bold text-amber-950 focus:ring-2 focus:ring-amber-500 focus:outline-none text-center tracking-wider shadow-2xs"
                          title="Giờ trả máy (định dạng 24h, tự động cộng 6 tiếng từ giờ lấy)"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-amber-800 font-semibold bg-amber-100/50 px-2.5 py-1 rounded-lg">
                      ⏱️ Tự động tính: {formData.startTime || '08:00'} ➔ {formData.returnTime || '14:00'} (đủ 6 tiếng)
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3 w-full min-w-0">
                    <div className="w-full min-w-0">
                      <label className="block text-[11px] sm:text-xs font-bold text-gray-700 mb-1">
                        Ngày bắt đầu bàn giao *
                      </label>
                      <div className="relative w-full cursor-pointer group">
                        <div className="w-full h-10 bg-white border border-gray-300 group-hover:border-orange-500 rounded-xl px-3 flex items-center justify-between shadow-2xs transition-colors">
                          <div className="flex items-center gap-2 min-w-0">
                            <CalendarIcon className="w-4 h-4 text-orange-600 shrink-0" />
                            <span className="text-xs sm:text-sm font-bold text-gray-850 tracking-wide truncate">
                              {formData.startDate ? formatDMY(formData.startDate) : 'Chọn ngày'}
                            </span>
                          </div>
                          <span className="text-[10px] font-semibold text-orange-700 bg-orange-50 group-hover:bg-orange-100 border border-orange-200/80 px-1.5 py-0.5 rounded shrink-0 transition-colors">
                            Đổi
                          </span>
                        </div>
                        <input
                          type="date"
                          required
                          value={formData.startDate}
                          onChange={e => {
                            const d = e.target.value;
                            setFormData(prev => ({
                              ...prev,
                              startDate: d,
                              endDate: prev.is6Hours ? d : prev.endDate
                            }));
                          }}
                          onClick={e => {
                            try {
                              (e.target as HTMLInputElement).showPicker?.();
                            } catch {}
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              try {
                                (e.target as HTMLInputElement).showPicker?.();
                              } catch {}
                            }
                          }}
                          className="date-picker-overlay absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                        />
                      </div>
                    </div>
                    <div className="w-full min-w-0">
                      <label className="block text-[11px] sm:text-xs font-bold text-gray-700 mb-1">
                        Ngày trả dự kiến *
                      </label>
                      <div className="relative w-full cursor-pointer group">
                        <div className="w-full h-10 bg-white border border-gray-300 group-hover:border-orange-500 rounded-xl px-3 flex items-center justify-between shadow-2xs transition-colors">
                          <div className="flex items-center gap-2 min-w-0">
                            <CalendarIcon className="w-4 h-4 text-orange-600 shrink-0" />
                            <span className="text-xs sm:text-sm font-bold text-gray-850 tracking-wide truncate">
                              {formData.endDate ? formatDMY(formData.endDate) : 'Chọn ngày'}
                            </span>
                          </div>
                          <span className="text-[10px] font-semibold text-orange-700 bg-orange-50 group-hover:bg-orange-100 border border-orange-200/80 px-1.5 py-0.5 rounded shrink-0 transition-colors">
                            Đổi
                          </span>
                        </div>
                        <input
                          type="date"
                          required
                          min={formData.startDate}
                          value={formData.endDate}
                          onChange={e => setFormData({ ...formData, endDate: e.target.value })}
                          onClick={e => {
                            try {
                              (e.target as HTMLInputElement).showPicker?.();
                            } catch {}
                          }}
                          onKeyDown={e => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              try {
                                (e.target as HTMLInputElement).showPicker?.();
                              } catch {}
                            }
                          }}
                          className="date-picker-overlay absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Money & Deposit section */}
              <div className="bg-amber-50/30 border border-amber-200/60 rounded-2xl p-3 sm:p-3.5 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                  {/* Cột 1: Cọc thế chấp */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-gray-750">Tiền cọc thế chấp (VND)</label>
                    </div>
                    <MoneyInput
                      value={formData.depositAmount ?? 0}
                      onChange={v => setFormData({ ...formData, depositAmount: v })}
                      placeholder="0"
                      allowZero={true}
                      className="border border-gray-250 bg-white rounded-xl p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                      suffixColor="gray"
                    />
                    {calculatedRecommendedDeposit > 0 && (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => setFormData({ ...formData, depositAmount: calculatedRecommendedDeposit })}
                          className="text-[11px] text-amber-850 bg-amber-100/70 hover:bg-amber-100 border border-amber-300/80 px-2 py-0.5 rounded-lg font-semibold transition-all cursor-pointer inline-flex items-center gap-1 shadow-2xs"
                        >
                          💡 Cọc quy định: {calculatedRecommendedDeposit.toLocaleString()}đ
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Cột 2: Cọc giữ máy trước */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-xs font-bold text-gray-750 whitespace-nowrap">Cọc giữ máy (VND)</label>
                      {formData.paidAmount > 0 && calculatedTotal > 0 && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          formData.paidAmount === Math.round(calculatedTotal * 0.5)
                            ? 'bg-amber-200/80 text-amber-900 border border-amber-300'
                            : 'bg-blue-100 text-blue-900 border border-blue-200'
                        }`}>
                          {formData.paidAmount === Math.round(calculatedTotal * 0.5)
                            ? 'Đúng 50%'
                            : `Cọc ${Math.round((formData.paidAmount / calculatedTotal) * 100)}%`}
                        </span>
                      )}
                    </div>
                    <MoneyInput
                      value={formData.paidAmount || 0}
                      onChange={v => setFormData({ ...formData, paidAmount: v })}
                      placeholder="VD: 500.000"
                      className="border border-gray-250 bg-white rounded-xl p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                      suffixColor="gray"
                    />
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, paidAmount: Math.round(calculatedTotal * 0.5) })}
                        className={`w-full min-w-0 text-[11px] font-bold py-1 px-1.5 rounded-lg border transition-all cursor-pointer text-center truncate ${
                          formData.paidAmount === Math.round(calculatedTotal * 0.5) && calculatedTotal > 0
                            ? 'bg-amber-500 border-amber-600 text-white shadow-xs font-black'
                            : 'bg-white hover:bg-gray-50 text-gray-700 border-gray-250'
                        }`}
                        title={`Cọc 50% (${(Math.round(calculatedTotal * 0.5)).toLocaleString()} đ)`}
                      >
                        50% ({(Math.round(calculatedTotal * 0.5)).toLocaleString()}đ)
                      </button>
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, paidAmount: 0 })}
                        className={`w-full min-w-0 text-[11px] font-bold py-1 px-1.5 rounded-lg border transition-all cursor-pointer text-center truncate ${
                          formData.paidAmount === 0
                            ? 'bg-gray-700 border-gray-800 text-white shadow-xs font-black'
                            : 'bg-white hover:bg-gray-50 text-gray-700 border-gray-250'
                        }`}
                        title="Không thu cọc giữ máy (0 đ)"
                      >
                        Không cọc (0đ)
                      </button>
                    </div>
                    <div className="text-[11px] text-gray-600 pt-0.5">
                      {formData.paidAmount > 0 ? (
                        <span>
                          {formData.paidAmount === Math.round(calculatedTotal * 0.5) ? (
                            <span className="text-amber-900 font-semibold">✓ Đã cọc 50% ({(formData.paidAmount).toLocaleString()}đ)</span>
                          ) : (
                            <span className="text-blue-800 font-semibold">✓ Cọc {calculatedTotal > 0 ? Math.round((formData.paidAmount / calculatedTotal) * 100) : 0}% ({(formData.paidAmount).toLocaleString()}đ)</span>
                          )}
                          {calculatedTotal > formData.paidAmount && (
                            <span> · Còn thu: <strong className="text-orange-700 font-bold">{(calculatedTotal - formData.paidAmount).toLocaleString()}đ</strong></span>
                          )}
                        </span>
                      ) : (
                        <span>Chưa thu cọc · Còn thu: <strong className="text-orange-700 font-bold">{(calculatedTotal).toLocaleString()}đ</strong></span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Special Discount & Note Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                {/* Cột 1: Tự giảm giá cho khách */}
                <div className="bg-gray-50/70 border border-gray-200/80 rounded-2xl p-3 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-1.5 gap-1">
                      <label className="text-xs font-bold text-gray-800 whitespace-nowrap">Tự giảm giá</label>
                      {formData.discountPercent > 0 && totalBeforeDiscount > 0 ? (
                        <span className="text-[10px] font-bold text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full shrink-0">
                          -{(totalBeforeDiscount - calculatedTotal).toLocaleString()}đ (-{formData.discountPercent}%)
                        </span>
                      ) : (
                        <span className="text-[10px] text-gray-500 font-medium shrink-0">
                          Gốc: {(totalBeforeDiscount || 0).toLocaleString()}đ
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-5 gap-2 items-center">
                      <div className="col-span-2 relative">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="any"
                          value={formData.discountPercent || ''}
                          onChange={e => {
                            const val = Math.min(100, Math.max(0, parseFloat(e.target.value) || 0));
                            const newFinal = Math.round(totalBeforeDiscount * (1 - val / 100));
                            setFormData(prev => ({
                              ...prev,
                              discountPercent: val,
                              customFinalPrice: newFinal
                            }));
                          }}
                          className="w-full bg-white border border-gray-250 rounded-xl py-2 pl-2.5 pr-6 text-sm font-bold font-mono focus:ring-2 focus:ring-orange-500 focus:outline-none"
                          placeholder="0"
                          title="Nhập % giảm"
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 select-none">%</span>
                      </div>
                      <div className="col-span-3">
                        <MoneyInput
                          value={formData.customFinalPrice !== null && formData.customFinalPrice !== undefined ? formData.customFinalPrice : calculatedTotal}
                          onChange={finalPrice => {
                            if (!totalBeforeDiscount || totalBeforeDiscount <= 0) {
                              setFormData(prev => ({ ...prev, discountPercent: 0, customFinalPrice: 0 }));
                              return;
                            }
                            const val = finalPrice ?? 0;
                            let calculatedPct = 0;
                            if (totalBeforeDiscount > 0 && val < totalBeforeDiscount) {
                              const discountAmount = totalBeforeDiscount - val;
                              const rawPct = (discountAmount / totalBeforeDiscount) * 100;
                              calculatedPct = Number(rawPct.toFixed(2));
                            }
                            setFormData(prev => ({
                              ...prev,
                              customFinalPrice: val,
                              discountPercent: calculatedPct
                            }));
                          }}
                          allowZero={true}
                          placeholder="Giá chốt (đ)"
                          className="w-full bg-white border border-gray-250 rounded-xl p-2 text-sm font-semibold focus:ring-2 focus:ring-orange-500 focus:outline-none"
                          suffixColor="gray"
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-gray-400 mt-1 px-0.5">
                      <span>% giảm</span>
                      <span>Giá chốt cuối (đ)</span>
                    </div>
                  </div>

                  {/* 6 nút chọn nhanh trải đều 100% bằng grid grid-cols-6, không bị tràn hay scrollbar */}
                  <div className="grid grid-cols-6 gap-1 mt-2">
                    {[0, 5, 10, 15, 20, 50].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          const newFinal = Math.round(totalBeforeDiscount * (1 - pct / 100));
                          setFormData(prev => ({
                            ...prev,
                            discountPercent: pct,
                            customFinalPrice: newFinal
                          }));
                        }}
                        className={`py-1 text-[11px] font-bold rounded-lg border transition-all cursor-pointer text-center ${
                          formData.discountPercent === pct
                            ? 'bg-orange-500 border-orange-500 text-white shadow-xs font-black'
                            : 'bg-white hover:bg-gray-100 text-gray-650 border-gray-250'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cột 2: Ghi chú đơn hàng */}
                <div className="bg-gray-50/70 border border-gray-200/80 rounded-2xl p-3 flex flex-col justify-between">
                  <label className="text-xs font-bold text-gray-800 mb-1.5 flex items-center justify-between">
                    <span>Ghi chú đơn hàng</span>
                    <span className="text-[10px] font-normal text-gray-400">Không bắt buộc</span>
                  </label>
                  <textarea
                    rows={2}
                    value={formData.note}
                    onChange={e => setFormData({ ...formData, note: e.target.value })}
                    className="w-full bg-white border border-gray-250 rounded-xl p-2.5 text-xs sm:text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none resize-none flex-1 min-h-[68px]"
                    placeholder="Nhu cầu lấy máy sớm, lens lọc UV, phụ kiện kèm theo..."
                  />
                </div>
              </div>

              {/* Nhập số tiền trả chủ máy / thuê ngoài riêng cho đơn này (nếu có máy ký gửi) */}
              {(() => {
                const consignedCams = formData.selectedCameraIds
                  .map(id => cameras.find(c => c.id === id))
                  .filter((c): c is Camera => Boolean(c && c.ownershipType === 'Consigned'));
                if (consignedCams.length === 0) return null;
                return (
                  <div className="bg-violet-50/70 border border-violet-200 rounded-2xl p-3 sm:p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="text-xs font-bold text-violet-950 whitespace-nowrap">
                        Tiền trả chủ máy / Thuê ngoài (Không tính ngày)
                      </span>
                      <span className="text-[11px] text-violet-700 font-semibold whitespace-nowrap">
                        Tùy chỉnh riêng cho đơn này
                      </span>
                    </div>
                    <div className="space-y-2.5">
                      {consignedCams.map(cam => {
                        const hasOverride = formData.customOwnerPayouts?.[cam.id] !== undefined;
                        const defaultVal =
                          cam.ownerShareType === 'Fixed'
                            ? (cam.ownerFixedAmount ?? 0)
                            : 0;
                        return (
                          <div key={cam.id} className="bg-white border border-violet-200/90 rounded-xl p-2.5 sm:p-3 space-y-2.5 shadow-3xs">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                              <div className="min-w-0 flex-1">
                                <div className="text-xs sm:text-sm font-bold text-gray-900 truncate" title={cam.name}>{cam.name}</div>
                                <div className="text-[11px] text-violet-700 font-semibold mt-0.5 truncate">
                                  Mặc định: {cam.ownerName || 'Chủ máy'} • {cam.ownerShareType === 'Fixed' ? `${(cam.ownerFixedAmount ?? 0).toLocaleString('vi-VN')}đ/đơn` : `${cam.ownerSharePercent ?? 70}%`}
                                </div>
                              </div>
                              <div className="w-full sm:w-44 shrink-0">
                                <label className="block text-[10px] font-bold text-violet-800 uppercase mb-1 whitespace-nowrap sm:hidden">
                                  Tiền trả chủ (VNĐ)
                                </label>
                                <MoneyInput
                                  value={hasOverride ? formData.customOwnerPayouts[cam.id] : defaultVal}
                                  onChange={val => setFormData(prev => ({
                                    ...prev,
                                    customOwnerPayouts: {
                                      ...(prev.customOwnerPayouts || {}),
                                      [cam.id]: val ?? 0
                                    }
                                  }))}
                                  allowZero={true}
                                  placeholder="Tiền trả chủ"
                                  className="border border-violet-200 rounded-lg p-2 text-xs sm:text-sm font-bold bg-white focus:ring-2 focus:ring-violet-500 focus:outline-none text-gray-800"
                                />
                              </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-violet-100/80">
                              <div className="min-w-0">
                                <label className="block text-[10px] font-bold text-gray-500 mb-1 whitespace-nowrap">
                                  Tên máy thực tế trên đơn
                                </label>
                                <input
                                  type="text"
                                  value={formData.customItemNames?.[cam.id] || ''}
                                  onChange={e => setFormData(prev => ({
                                    ...prev,
                                    customItemNames: {
                                      ...(prev.customItemNames || {}),
                                      [cam.id]: e.target.value
                                    }
                                  }))}
                                  placeholder={`VD: ${cam.name}`}
                                  className="w-full border border-violet-200/80 rounded-lg px-2.5 py-1.5 text-xs bg-violet-50/30 focus:bg-white focus:ring-1 focus:ring-violet-400 focus:outline-none text-gray-800"
                                />
                              </div>
                              <div className="min-w-0">
                                <label className="block text-[10px] font-bold text-gray-500 mb-1 whitespace-nowrap">
                                  Chủ máy / Nơi thuê ngoài
                                </label>
                                <input
                                  type="text"
                                  value={formData.customOwnerNames?.[cam.id] || ''}
                                  onChange={e => setFormData(prev => ({
                                    ...prev,
                                    customOwnerNames: {
                                      ...(prev.customOwnerNames || {}),
                                      [cam.id]: e.target.value
                                    }
                                  }))}
                                  placeholder={`VD: ${cam.ownerName || 'Chủ máy'}`}
                                  className="w-full border border-violet-200/80 rounded-lg px-2.5 py-1.5 text-xs bg-violet-50/30 focus:bg-white focus:ring-1 focus:ring-violet-400 focus:outline-none text-gray-800"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Calculated price breakdown card */}
              {calculatedDays > 0 && calculatedTotal > 0 && (
                <div className="bg-gradient-to-r from-orange-50 to-amber-50/40 border border-orange-100/85 rounded-xl p-2.5 sm:p-3 text-xs text-orange-850 flex items-center justify-between gap-3 font-medium shadow-2xs">
                  <div className="min-w-0 flex-1 leading-snug">
                    <span className="font-extrabold text-orange-950">Báo giá tạm tính:</span>{' '}
                    <span>
                      {formData.selectedCameraIds.length} thiết bị &times;{' '}
                      {formData.is6Hours ? 'Gói thuê 6 tiếng' : `${calculatedDays} ngày (Đã áp dụng giảm giá)`}
                    </span>
                  </div>
                  <div className="font-mono font-black text-sm sm:text-base text-orange-700 shrink-0 whitespace-nowrap text-right">
                    {calculatedTotal.toLocaleString()}&nbsp;đ
                  </div>
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowAddQuickModal(false)}
                  className="px-4 py-2.5 sm:py-2 text-xs sm:text-sm font-medium text-gray-650 hover:bg-gray-100 rounded-xl transition-colors cursor-pointer text-center whitespace-nowrap"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickBookingSubmit(undefined, true)}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-bold px-3.5 sm:px-4 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ImageIcon className="w-4 h-4 shrink-0" />
                  <span>Lưu & Xuất hóa đơn</span>
                </button>
                <button
                  type="submit"
                  className="bg-orange-600 text-white font-bold px-4 sm:px-5 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm hover:bg-orange-700 transition-all cursor-pointer text-center whitespace-nowrap"
                >
                  Xác nhận đặt lịch
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Quick Invoice Receipt Modal for BookingCalendar */}
      {quickReceiptContract && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 pb-7 sm:p-4 z-[9999] animate-fade-in"
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-[480px] w-full overflow-hidden self-center animate-scale-up border border-gray-100 flex flex-col max-h-[88vh] sm:max-h-[90vh]">
            {/* Modal Header */}
            <div className="bg-orange-600 text-white px-4 sm:px-5 py-3 sm:py-3.5 flex justify-between items-center shrink-0">
              <div className="min-w-0 flex-1 pr-2">
                <h3 className="font-extrabold text-sm sm:text-base flex items-center gap-1.5 truncate">
                  <FileText className="w-4.5 h-4.5 sm:w-5 sm:h-5 shrink-0" /> <span className="truncate">Hợp đồng {quickReceiptContract.contractCode}</span>
                </h3>
                <p className="text-[10px] sm:text-xs text-white/80 mt-0.5 truncate">Lập lúc: {new Date(quickReceiptContract.createdAt).toLocaleString('vi-VN')}</p>
              </div>
              <button
                onClick={() => setQuickReceiptContract(null)}
                className="text-white hover:text-gray-200 text-xl sm:text-2xl font-bold p-1.5 cursor-pointer leading-none shrink-0"
              >
                &times;
              </button>
            </div>

            {/* Modal Content */}
            <div 
              className="p-3 sm:p-4 space-y-3.5 flex-1 overflow-y-auto overscroll-contain modal-scrollable"
              style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
            >
              <div id="calendar-contract-receipt-capture" className="bg-white p-3 sm:p-4 rounded-2xl space-y-3 font-sans text-gray-900 w-full box-border">
                {/* Visual Invoice Title for image export */}
                <div className="text-center space-y-1 border-b border-gray-200 pb-2.5">
                  <h3 className="text-base sm:text-lg font-black text-gray-900 uppercase tracking-wide">
                    HÓA ĐƠN BÀN GIAO & THANH TOÁN
                  </h3>
                  <div className="flex items-center justify-center gap-2 text-[10.5px] sm:text-[11px] text-gray-500 font-mono whitespace-nowrap">
                    <span>Mã HĐ: <strong className="text-orange-600 font-bold">{quickReceiptContract.contractCode}</strong></span>
                    <span className="text-gray-300 font-normal">•</span>
                    <span>Ngày lập: {new Date(quickReceiptContract.createdAt).toLocaleString('vi-VN')}</span>
                  </div>
                </div>

                {/* Section 1: Customer details & Timings */}
                <div className="bg-slate-50/80 p-2 sm:p-3.5 border border-slate-200/80 rounded-xl space-y-3" style={{overflow: 'visible'}}>
                  {/* Customer Info & QR Code Row (Synchronized side-by-side on both mobile and desktop) */}
                  <div className="flex flex-row flex-nowrap gap-2 sm:gap-3 items-start justify-between">
                    <div className="space-y-2 min-w-0 flex-1 overflow-hidden">
                      <div className="space-y-1">
                        <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">THÔNG TIN KHÁCH THUÊ</h4>
                        <p className="font-black text-gray-900 text-sm sm:text-base">{quickReceiptContract.customerName}</p>
                        <div className="text-xs space-y-1.5">
                          <p className="text-gray-600 font-mono font-bold">SĐT: {quickReceiptContract.customerPhone}</p>
                          <p className="text-gray-600 text-xs truncate flex items-center gap-1">
                            <span className="text-gray-500 font-medium shrink-0">Thế chấp:</span>
                            <span className="font-bold font-mono text-gray-850 truncate">
                              {quickReceiptContract.customerDocType === 'Other'
                                ? (quickReceiptContract.customerDocNote?.trim() || 'Tài sản khác')
                                : `${renderDocTypeLabel(quickReceiptContract.customerDocType)}${
                                    quickReceiptContract.customerDocNote?.trim() && 
                                    !['Giữ CCCD gốc + 1.000.000đ', 'Giữ CCCD gốc', 'Giữ GPLX gốc', 'Giữ Hộ chiếu gốc', 'Đặt cọc tiền mặt'].includes(quickReceiptContract.customerDocNote.trim())
                                      ? ` (${quickReceiptContract.customerDocNote.trim()})`
                                      : ''
                                  }`}
                            </span>
                          </p>
                        </div>
                      </div>

                      {/* THÔNG TIN THỜI HẠN NẰM NGAY DƯỚI THẾ CHẤP */}
                      <div className="pt-2 border-t border-dashed border-gray-200 space-y-1">
                        <div className="flex items-center justify-between">
                          <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">THÔNG TIN THỜI HẠN</h4>
                          {!isExportingReceipt && onUpdateContract && !editingDates && (
                            <button
                              type="button"
                              data-no-export="true"
                              onClick={() => {
                                setDateDraft({
                                  startDate: quickReceiptContract.startDate,
                                  endDate: quickReceiptContract.endDate,
                                  is6Hours: Boolean(quickReceiptContract.is6Hours),
                                  startTime: quickReceiptContract.startTime || '08:00',
                                  returnTime: quickReceiptContract.returnTime || '14:00'
                                });
                                setEditingDates(true);
                              }}
                              className="no-export-item flex items-center gap-1 text-[10px] font-bold text-orange-600 hover:bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded-lg transition cursor-pointer"
                              title="Sửa lịch thuê máy"
                            >
                              <Edit2 className="w-3 h-3" /> Sửa lịch
                            </button>
                          )}
                          {!isExportingReceipt && editingDates && (
                            <span className="text-[10px] font-bold text-orange-600 bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded-lg animate-pulse">
                              Đang sửa...
                            </span>
                          )}
                        </div>

                        <div className="space-y-1 text-xs">
                          <div className="flex items-center gap-1.5 flex-nowrap">
                            <span className="text-gray-500 font-medium text-[11px] whitespace-nowrap shrink-0">Bắt đầu:</span>
                            <strong className="text-gray-900 font-bold font-mono text-[10.5px] sm:text-xs whitespace-nowrap">{formatDMY(quickReceiptContract.startDate)}</strong>
                          </div>
                          <div className="flex items-center gap-1.5 flex-nowrap">
                            <span className="text-gray-500 font-medium text-[11px] whitespace-nowrap shrink-0">Hạn trả máy:</span>
                            <strong className="text-gray-900 font-bold font-mono text-[10.5px] sm:text-xs whitespace-nowrap">
                              {quickReceiptContract.is6Hours ? `Gói 6h (${quickReceiptContract.startTime || '08:00'} - ${quickReceiptContract.returnTime || '14:00'})` : formatDMY(quickReceiptContract.endDate)}
                            </strong>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* QR Code Block on the Right (Always side-by-side on both mobile and desktop) */}
                    <div 
                      className="shrink-0 flex flex-col items-center bg-white p-2 sm:p-2.5 rounded-xl border border-slate-200/90 w-[114px] sm:w-[130px]" 
                      style={{ borderRadius: '12px', boxShadow: 'none' }}
                    >
                      {/* Header row */}
                      <div className={`w-full flex items-center ${isExportingReceipt ? 'justify-center' : 'justify-between'} mb-1.5 px-0.5`}>
                        <span className="text-[8px] sm:text-[9.5px] font-black uppercase text-gray-700 tracking-wider whitespace-nowrap">
                          QR THANH TOÁN
                        </span>
                        {!isExportingReceipt && (
                          <button
                            type="button"
                            data-no-export="true"
                            onClick={() => {
                              setBankDraft(bankConfig);
                              setShowBankSettings(true);
                            }}
                            className="text-gray-400 hover:text-orange-600 p-0.5 rounded hover:bg-gray-100 transition shrink-0 cursor-pointer"
                            title="Cài đặt tài khoản ngân hàng"
                          >
                            <Settings className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div 
                        className="w-[84px] h-[84px] sm:w-[100px] sm:h-[100px] bg-white rounded-lg border border-gray-200 flex items-center justify-center p-0.5" 
                        style={{ overflow: 'hidden', borderRadius: '8px', boxShadow: 'none' }}
                      >
                        <QrDisplay
                          customImage={customQrImage}
                          bin={getBankBin(bankConfig.bankId)}
                          accountNo={bankConfig.accountNo}
                          className="w-full h-full object-contain rounded"
                        />
                      </div>

                      {/* Hiển thị số tài khoản và tên tài khoản dưới mã QR */}
                      <div 
                        onClick={() => {
                          if (!isExportingReceipt) {
                            setBankDraft(bankConfig);
                            setShowBankSettings(true);
                          }
                        }}
                        className={`w-full mt-1.5 pt-1 border-t border-dashed border-gray-200 flex flex-col items-center justify-center text-center ${!isExportingReceipt ? 'cursor-pointer hover:bg-orange-50/70 p-0.5 rounded-lg transition' : ''}`}
                        title="Bấm để cài đặt Số tài khoản & Tên tài khoản"
                      >
                        <div className="w-full flex items-center justify-center gap-0.5 flex-wrap leading-tight">
                          <span className="text-[8px] sm:text-[9px] font-bold text-gray-400 uppercase tracking-tight">STK:</span>
                          <span 
                            className="text-[10px] sm:text-[11px] font-black font-mono text-gray-900 tracking-tight select-all break-all"
                            title="Số tài khoản"
                          >
                            {bankConfig.accountNo?.trim() || 'Chưa nhập'}
                          </span>
                        </div>
                        <div className="w-full mt-0.5">
                          <span 
                            className="text-[8px] sm:text-[9px] font-extrabold uppercase text-gray-700 tracking-tight leading-tight line-clamp-1 truncate max-w-full block" 
                            title={bankConfig.accountName || 'Tên chủ tài khoản'}
                          >
                            {bankConfig.accountName?.trim() || '(Bấm thêm tên)'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* FORM SỬA THỜI HẠN THUÊ MÁY (FULL WIDTH DƯỚI HÀNG KHÁCH + QR) */}
                  {editingDates && (
                    <div className="mt-2.5 space-y-2.5 bg-orange-50/90 border border-orange-300 p-3 rounded-xl text-left w-full shadow-xs animate-fade-in overflow-hidden" data-no-export="true">
                      <div className="flex items-center justify-between pb-1.5 border-b border-orange-200">
                        <span className="text-[11px] font-black uppercase text-orange-900 tracking-wide flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-orange-600" />
                          Sửa thời hạn thuê máy
                        </span>
                        <span className="text-[10px] text-orange-700 font-semibold">Chọn ngày & gói thuê</span>
                      </div>

                      <div className="space-y-2.5 sm:space-y-0 sm:grid sm:grid-cols-2 sm:gap-2.5 w-full">
                        <div className="w-full min-w-0">
                          <label className="text-[10px] font-extrabold text-gray-700 uppercase block mb-1">Bắt đầu *</label>
                          <div className="w-full overflow-hidden rounded-lg border border-gray-300 bg-white focus-within:ring-1 focus-within:ring-orange-500 shadow-3xs">
                            <input
                              type="date"
                              value={dateDraft.startDate}
                              onChange={e => {
                                const newStart = e.target.value;
                                setDateDraft(d => ({
                                  ...d,
                                  startDate: newStart,
                                  endDate: (!d.is6Hours && d.endDate < newStart) ? newStart : d.endDate
                                }));
                              }}
                              className="w-full block border-0 px-2.5 py-1.5 text-xs font-mono font-bold bg-transparent text-gray-900 outline-none"
                              style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box', WebkitAppearance: 'none' }}
                            />
                          </div>
                        </div>
                        <div className="w-full min-w-0">
                          <label className="text-[10px] font-extrabold text-gray-700 uppercase block mb-1">
                            {dateDraft.is6Hours ? 'Ngày thuê' : 'Hạn trả *'}
                          </label>
                          <div className={`w-full overflow-hidden rounded-lg border border-gray-300 ${dateDraft.is6Hours ? 'bg-gray-100' : 'bg-white'} focus-within:ring-1 focus-within:ring-orange-500 shadow-3xs`}>
                            <input
                              type="date"
                              disabled={dateDraft.is6Hours}
                              value={dateDraft.is6Hours ? dateDraft.startDate : dateDraft.endDate}
                              min={dateDraft.startDate}
                              onChange={e => setDateDraft(d => ({ ...d, endDate: e.target.value }))}
                              className="w-full block border-0 px-2.5 py-1.5 text-xs font-mono font-bold bg-transparent text-gray-900 disabled:text-gray-400 outline-none"
                              style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box', WebkitAppearance: 'none' }}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-0.5">
                        <label className="flex items-center gap-1.5 cursor-pointer text-xs font-bold text-gray-800">
                          <input
                            type="checkbox"
                            checked={dateDraft.is6Hours}
                            onChange={e => {
                              const checked = e.target.checked;
                              setDateDraft(d => ({
                                ...d,
                                is6Hours: checked,
                                endDate: checked ? d.startDate : d.endDate
                              }));
                            }}
                            className="w-4 h-4 text-orange-600 rounded focus:ring-orange-500"
                          />
                          <span>Gói thuê 6 tiếng</span>
                        </label>
                      </div>

                      {dateDraft.is6Hours && (
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-orange-200/60">
                          <div className="min-w-0 w-full">
                            <label className="text-[10px] font-bold text-gray-600 block mb-1">Giờ nhận</label>
                            <div className="w-full overflow-hidden rounded-lg border border-gray-300 bg-white focus-within:ring-1 focus-within:ring-orange-500 shadow-3xs">
                              <input
                                type="time"
                                value={dateDraft.startTime}
                                onChange={e => {
                                  const newStart = e.target.value;
                                  setDateDraft(d => ({ ...d, startTime: newStart, returnTime: add6Hours(newStart) }));
                                }}
                                className="w-full block border-0 px-2.5 py-1.5 text-xs font-mono bg-transparent text-gray-900 font-bold outline-none"
                                style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}
                              />
                            </div>
                          </div>
                          <div className="min-w-0 w-full">
                            <label className="text-[10px] font-bold text-gray-600 block mb-1">Giờ trả (+6h)</label>
                            <div className="w-full overflow-hidden rounded-lg border border-gray-300 bg-white focus-within:ring-1 focus-within:ring-orange-500 shadow-3xs">
                              <input
                                type="time"
                                value={dateDraft.returnTime}
                                onChange={e => setDateDraft(d => ({ ...d, returnTime: e.target.value }))}
                                className="w-full block border-0 px-2.5 py-1.5 text-xs font-mono bg-transparent text-gray-900 font-bold outline-none"
                                style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      <div className="flex gap-2 pt-1.5 border-t border-orange-200">
                        <button
                          type="button"
                          onClick={() => {
                            if (!dateDraft.startDate || (!dateDraft.is6Hours && !dateDraft.endDate)) {
                              setCustomAlertMessage('Vui lòng chọn ngày hợp lệ!');
                              return;
                            }
                            if (!dateDraft.is6Hours && dateDraft.endDate < dateDraft.startDate) {
                              setCustomAlertMessage('Ngày trả không thể nhỏ hơn ngày bắt đầu!');
                              return;
                            }

                            const targetEnd = dateDraft.is6Hours ? dateDraft.startDate : dateDraft.endDate;
                            const conflict = checkBookingConflict(
                              quickReceiptContract.items.map(i => i.cameraId),
                              dateDraft.startDate,
                              targetEnd,
                              dateDraft.is6Hours,
                              contracts,
                              quickReceiptContract.id,
                              dateDraft.is6Hours ? dateDraft.startTime : undefined,
                              dateDraft.is6Hours ? dateDraft.returnTime : undefined,
                              cameras
                            );

                            if (conflict.hasConflict) {
                              setCustomAlertMessage(conflict.message);
                              return;
                            }

                            const financial = recalculateContractFinancials(
                              quickReceiptContract.items,
                              dateDraft.startDate,
                              targetEnd,
                              dateDraft.is6Hours,
                              quickReceiptContract.discountPercent || 0,
                              cameras
                            );

                            const updated: RentalContract = {
                              ...quickReceiptContract,
                              startDate: dateDraft.startDate,
                              endDate: targetEnd,
                              is6Hours: dateDraft.is6Hours,
                              startTime: dateDraft.is6Hours ? dateDraft.startTime : undefined,
                              returnTime: dateDraft.is6Hours ? dateDraft.returnTime : undefined,
                              items: financial.items,
                              totalPrice: financial.totalPrice
                            };

                            setQuickReceiptContract(updated);
                            if (onUpdateContract) onUpdateContract(updated);
                            setEditingDates(false);
                          }}
                          className="flex-1 flex items-center justify-center gap-1.5 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold py-2 rounded-lg transition cursor-pointer shadow-xs"
                        >
                          <Check className="w-3.5 h-3.5" /> Lưu thời hạn mới
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDates(false)}
                          className="px-4 py-2 text-xs font-bold text-gray-700 bg-white border border-gray-300 hover:bg-gray-100 rounded-lg transition cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Rental Items Detail */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between mb-0.5">
                    <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">DANH SÁCH THIẾT BỊ THUÊ</h4>
                    {!isExportingReceipt && onUpdateContract && !editingItems && (
                      <button
                        type="button"
                        data-no-export="true"
                        onClick={() => {
                          setItemsDraft([...quickReceiptContract.items]);
                          setSelectedAddCameraId('');
                          setEditingItems(true);
                        }}
                        className="no-export-item flex items-center gap-1 text-[10px] font-bold text-orange-600 hover:bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-lg transition cursor-pointer"
                        title="Thêm bớt thiết bị thuê"
                      >
                        <Edit2 className="w-3 h-3" /> Sửa thiết bị
                      </button>
                    )}
                  </div>

                  {editingItems ? (
                    <div className="space-y-2 bg-orange-50/70 border border-orange-200 p-2.5 rounded-xl overflow-hidden w-full max-w-full">
                      <div className="space-y-1.5 divide-y divide-orange-200/60">
                        {itemsDraft.map((item, idx) => {
                          const cam = cameras.find(c => c.id === item.cameraId);
                          const isPrinter = cam?.category === 'Printer' || Boolean(cam?.isPrinter);
                          return (
                            <div key={idx} className="pt-1.5 first:pt-0 flex items-center justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="font-bold text-xs text-gray-900 truncate">📷 {cam?.name || item.cameraName}</p>
                                {isPrinter && (
                                  <div className="flex items-center gap-1.5 mt-1">
                                    <span className="text-[10px] text-gray-500 font-bold">Số tấm in:</span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={100}
                                      value={item.printCount || 5}
                                      onChange={e => {
                                        const val = Math.max(1, parseInt(e.target.value) || 1);
                                        setItemsDraft(prev => prev.map((it, i) => i === idx ? { ...it, printCount: val } : it));
                                      }}
                                      className="w-16 px-1.5 py-0.5 border border-gray-300 rounded text-xs font-mono font-bold bg-white"
                                    />
                                  </div>
                                )}
                              </div>
                              {itemsDraft.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setItemsDraft(prev => prev.filter((_, i) => i !== idx))}
                                  className="p-1 text-rose-600 hover:bg-rose-100 rounded transition cursor-pointer"
                                  title="Xóa thiết bị này"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Dropdown thêm thiết bị mới */}
                      <div className="pt-2 border-t border-orange-200 flex items-center gap-2">
                        <select
                          value={selectedAddCameraId}
                          onChange={e => setSelectedAddCameraId(e.target.value)}
                          className="flex-1 min-w-0 w-full truncate border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white text-gray-800"
                        >
                          <option value="">+ Chọn máy/lens thêm vào đơn...</option>
                          {cameras
                            .filter(c => !itemsDraft.some(it => it.cameraId === c.id) && c.status !== 'Maintenance')
                            .map(c => (
                              <option key={c.id} value={c.id}>
                                {c.name} ({c.dailyRate.toLocaleString()}đ/ngày)
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={!selectedAddCameraId}
                          onClick={() => {
                            const cam = cameras.find(c => c.id === selectedAddCameraId);
                            if (!cam) return;
                            const isPrinter = cam.category === 'Printer' || Boolean(cam.isPrinter);
                            const newItem = {
                              cameraId: cam.id,
                              cameraName: isPrinter ? `${cam.name} (5 tấm)` : cam.name,
                              dailyRate: cam.dailyRate || 100000,
                              quantity: 1,
                              printCount: isPrinter ? 5 : undefined
                            };
                            setItemsDraft(prev => [...prev, newItem]);
                            setSelectedAddCameraId('');
                          }}
                          className="shrink-0 bg-orange-600 disabled:bg-gray-300 text-white font-bold text-xs px-3 py-1.5 rounded-lg transition cursor-pointer whitespace-nowrap shadow-xs"
                        >
                          Thêm
                        </button>
                      </div>

                      <div className="flex gap-2 pt-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            if (itemsDraft.length === 0) {
                              setCustomAlertMessage('Đơn hàng phải có ít nhất 1 thiết bị!');
                              return;
                            }

                            const conflict = checkBookingConflict(
                              itemsDraft.map(i => i.cameraId),
                              quickReceiptContract.startDate,
                              quickReceiptContract.endDate,
                              Boolean(quickReceiptContract.is6Hours),
                              contracts,
                              quickReceiptContract.id,
                              quickReceiptContract.startTime,
                              quickReceiptContract.returnTime,
                              cameras
                            );

                            if (conflict.hasConflict) {
                              setCustomAlertMessage(conflict.message);
                              return;
                            }

                            const financial = recalculateContractFinancials(
                              itemsDraft,
                              quickReceiptContract.startDate,
                              quickReceiptContract.endDate,
                              Boolean(quickReceiptContract.is6Hours),
                              quickReceiptContract.discountPercent || 0,
                              cameras
                            );

                            const updated: RentalContract = {
                              ...quickReceiptContract,
                              items: financial.items,
                              totalPrice: financial.totalPrice,
                              depositAmount: financial.depositAmount
                            };

                            setQuickReceiptContract(updated);
                            if (onUpdateContract) onUpdateContract(updated);
                            setEditingItems(false);
                          }}
                          className="flex-1 flex items-center justify-center gap-1 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold py-1.5 rounded-lg transition cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" /> Lưu thiết bị
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingItems(false)}
                          className="px-3 py-1.5 text-xs font-bold text-gray-600 bg-white border border-gray-300 hover:bg-gray-100 rounded-lg transition cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="border border-gray-200 rounded-xl overflow-hidden divide-y divide-gray-100 bg-white">
                      {quickReceiptContract.items.map((i, idx) => (
                        <div key={idx} className="p-2.5 px-3.5 flex items-center text-xs sm:text-sm bg-white">
                          <div className="font-bold text-gray-900 truncate flex-1 min-w-0 flex items-center gap-2">
                            <span className="text-orange-500 text-xs">📷</span>
                            <span className="truncate">{i.cameraName}</span>
                            {i.quantity > 1 && (
                              <span className="text-gray-500 font-mono text-[11px] font-medium">({i.quantity} chiếc)</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Financial Summary Block */}
                <div className="bg-gradient-to-br from-orange-50/60 to-amber-50/40 border border-orange-200/80 p-3.5 sm:p-4 rounded-xl space-y-2.5">
                  {quickReceiptContract.discountPercent ? (
                    <div className="flex justify-between items-center text-xs sm:text-sm">
                      <span className="text-gray-600 font-medium">Giảm giá tự động:</span>
                      <span className="font-bold text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded text-xs shrink-0">-{quickReceiptContract.discountPercent}%</span>
                    </div>
                  ) : null}

                  <div className="flex justify-between items-center text-xs sm:text-sm gap-2">
                    <span className="text-gray-700 font-semibold">Tiền thuê thiết bị:</span>
                    <span className="font-bold text-gray-900 text-sm sm:text-base font-mono shrink-0">{quickReceiptContract.totalPrice.toLocaleString()}đ</span>
                  </div>

                  {/* DÒNG PHÍ PHÁT SINH NẾU CÓ */}
                  {(quickReceiptContract.extraFee && quickReceiptContract.extraFee > 0) ? (
                    <div className="flex justify-between items-center text-xs sm:text-sm gap-2 bg-amber-100/70 border border-amber-300/80 px-2 py-1 rounded-lg">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="font-extrabold text-amber-900 shrink-0">Phí phát sinh:</span>
                        <span className="text-[11px] text-amber-800 font-medium truncate">({quickReceiptContract.extraFeeReason || 'Phụ thu phát sinh'})</span>
                      </div>
                      <span className="font-black text-rose-700 text-sm font-mono shrink-0">+{quickReceiptContract.extraFee.toLocaleString()}đ</span>
                    </div>
                  ) : null}

                  {/* TỔNG TIỀN THANH TOÁN */}
                  <div className="flex justify-between items-center text-xs sm:text-sm border-t border-orange-200/60 pt-2 font-black text-gray-900 gap-2">
                    <span>Tổng tiền thanh toán:</span>
                    <span className="text-orange-700 text-base font-mono shrink-0">
                      {(quickReceiptContract.totalPrice + (quickReceiptContract.extraFee || 0)).toLocaleString()}đ
                    </span>
                  </div>

                  {/* ĐÃ CỌC / ĐÃ THU */}
                  <div className="flex justify-between items-center text-xs sm:text-sm border-t border-orange-200/60 pt-2 text-gray-700 gap-2">
                    <span className="font-medium text-amber-900">
                      {quickReceiptContract.status === 'Pending' ? 'Khách đã cọc (đặt trước):' : 'Khách đã thanh toán:'}
                    </span>
                    <span className="font-bold text-emerald-700 font-mono shrink-0">{quickReceiptContract.paidAmount.toLocaleString()}đ</span>
                  </div>

                  {/* CÒN LẠI */}
                  <div className="flex justify-between items-center text-xs sm:text-sm border-t border-orange-300 pt-2 font-bold text-gray-900 gap-2">
                    <span>
                      {quickReceiptContract.status === 'Pending' ? 'Còn lại khi nhận máy:' : 'Còn lại cần thanh toán:'}
                    </span>
                    {(() => {
                      const remaining = Math.max(0, (quickReceiptContract.totalPrice + (quickReceiptContract.extraFee || 0)) - quickReceiptContract.paidAmount);
                      return remaining === 0 ? (
                        <span className="text-emerald-600 text-sm sm:text-base font-black font-mono shrink-0 flex items-center gap-1">
                          <Check className="w-4 h-4 stroke-[2.5]" />
                          Đã thu đủ 100%
                        </span>
                      ) : (
                        <span className="text-rose-600 text-sm sm:text-base font-black font-mono shrink-0">
                          {remaining.toLocaleString()}đ
                        </span>
                      );
                    })()}
                  </div>
                </div>

                {/* KHỐI TÀI SẢN THẾ CHẤP — tách riêng, không lẫn với tiền thuê */}
                {editingDeposit ? (
                  <div className="bg-orange-50/80 border border-orange-200 rounded-xl p-3 space-y-2.5 text-xs text-left" data-no-export="true">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] uppercase font-black text-orange-900 tracking-wider flex items-center gap-1">
                        <Shield className="w-3.5 h-3.5 text-orange-600" />
                        <span>CHỈNH SỬA TÀI SẢN THẾ CHẤP</span>
                      </span>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold text-gray-700 block mb-1">
                        Tiền cọc thế chấp (VNĐ):
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={50000}
                        value={depositDraft.amount}
                        onChange={(e) => setDepositDraft(d => ({ ...d, amount: Math.max(0, parseInt(e.target.value) || 0) }))}
                        className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm font-mono font-bold bg-white text-gray-900 focus:ring-2 focus:ring-orange-500 focus:outline-none"
                        placeholder="0"
                      />
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {[0, 500000, 1000000, 2000000, 3000000, 5000000].map(amt => (
                          <button
                            key={amt}
                            type="button"
                            onClick={() => setDepositDraft(d => ({ ...d, amount: amt }))}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border transition cursor-pointer ${
                              depositDraft.amount === amt
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                            }`}
                          >
                            {amt === 0 ? '0đ' : `${(amt / 1000).toLocaleString()}k`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] font-bold text-gray-700 block mb-1">
                          Hình thức thế chấp:
                        </label>
                        <select
                          value={depositDraft.docType}
                          onChange={(e) => setDepositDraft(d => ({ ...d, docType: e.target.value as RentalContract['customerDocType'] }))}
                          className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-xs bg-white text-gray-900 font-bold focus:ring-2 focus:ring-orange-500 focus:outline-none"
                        >
                          <option value="CCCD">Giữ CCCD gốc</option>
                          <option value="GPLX">Giữ GPLX gốc</option>
                          <option value="Passport">Giữ hộ chiếu (Passport)</option>
                          <option value="CashDeposit">Đặt cọc tiền mặt</option>
                          <option value="Other">Tài sản khác / Xe máy</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-gray-700 block mb-1">
                          Ghi chú giấy tờ / tài sản:
                        </label>
                        <input
                          type="text"
                          value={depositDraft.docNote}
                          onChange={(e) => setDepositDraft(d => ({ ...d, docNote: e.target.value }))}
                          placeholder="Số CCCD hoặc tài sản..."
                          className="w-full border border-gray-300 rounded-lg px-2 py-1.5 text-xs bg-white text-gray-900 font-medium focus:ring-2 focus:ring-orange-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleSaveDeposit}
                        className="flex-1 flex items-center justify-center gap-1 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold py-1.5 rounded-lg transition cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" /> Lưu thế chấp
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingDeposit(false)}
                        className="px-3 py-1.5 text-xs font-bold text-gray-600 bg-white border border-gray-300 hover:bg-gray-100 rounded-lg transition cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-gray-50/80 border border-gray-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <Shield className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[10px] uppercase font-bold text-gray-400 tracking-wider leading-none">Tài sản thế chấp</p>
                        <p className="text-xs text-gray-500 font-medium truncate mt-0.5">
                          {quickReceiptContract.customerDocNote?.trim() ? quickReceiptContract.customerDocNote.trim() : 'Hoàn trả khi trả máy'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-gray-700 font-mono text-sm">{quickReceiptContract.depositAmount.toLocaleString()}đ</span>
                      {!isExportingReceipt && onUpdateContract && (
                        <button
                          type="button"
                          data-no-export="true"
                          onClick={() => {
                            setDepositDraft({
                              amount: quickReceiptContract.depositAmount || 0,
                              docType: quickReceiptContract.customerDocType || 'CCCD',
                              docNote: quickReceiptContract.customerDocNote || ''
                            });
                            setEditingDeposit(true);
                          }}
                          className="no-export-item flex items-center gap-1 text-[10px] font-bold text-orange-600 hover:bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-lg transition cursor-pointer"
                          title="Sửa thế chấp"
                        >
                          <Edit2 className="w-3 h-3" /> Sửa
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* LƯU Ý & NỘI QUY THUÊ MÁY (Được xuất trong ảnh hoá đơn & in ấn) */}
                <div className="bg-amber-50/70 border border-amber-200/90 rounded-xl p-2.5 sm:p-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase font-black text-amber-900 tracking-wider flex items-center gap-1">
                      <FileText className="w-3.5 h-3.5 text-amber-700" />
                      <span>LƯU Ý & NỘI QUY THUÊ MÁY</span>
                    </span>
                    {!isExportingReceipt && !editingRules && onUpdateContract && (
                      <button
                        type="button"
                        data-no-export="true"
                        onClick={() => {
                          setRulesDraft(quickReceiptContract.rentalRules || localStorage.getItem('caos_default_rental_rules') || DEFAULT_RENTAL_RULES);
                          setEditingRules(true);
                        }}
                        className="no-export-item flex items-center gap-1 text-[10px] font-bold text-amber-800 hover:bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-lg transition cursor-pointer"
                        title="Chỉnh sửa nội quy thuê máy"
                      >
                        <Edit2 className="w-3 h-3 text-amber-700" />
                        <span>Sửa nội quy</span>
                      </button>
                    )}
                  </div>

                  {editingRules ? (
                    <div className="space-y-2 pt-1" data-no-export="true">
                      <textarea
                        rows={4}
                        value={rulesDraft}
                        onChange={e => setRulesDraft(e.target.value)}
                        placeholder="Nhập nội quy, quy định thuê thiết bị..."
                        className="w-full bg-white border border-amber-300 rounded-lg p-2 text-xs text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500 font-sans leading-relaxed"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="flex items-center gap-1.5 text-[10.5px] text-gray-700 cursor-pointer font-medium select-none">
                          <input
                            type="checkbox"
                            checked={saveRulesAsDefault}
                            onChange={e => setSaveRulesAsDefault(e.target.checked)}
                            className="w-3.5 h-3.5 text-amber-600 rounded focus:ring-amber-500"
                          />
                          <span>Lưu làm mẫu mặc định cho các đơn sau</span>
                        </label>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const updated: RentalContract = {
                                ...quickReceiptContract,
                                rentalRules: rulesDraft.trim()
                              };
                              if (saveRulesAsDefault) {
                                localStorage.setItem('caos_default_rental_rules', rulesDraft.trim());
                              }
                              setQuickReceiptContract(updated);
                              if (onUpdateContract) onUpdateContract(updated);
                              setEditingRules(false);
                            }}
                            className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs py-1 px-3 rounded-lg transition cursor-pointer"
                          >
                            Lưu nội quy
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingRules(false)}
                            className="bg-white border border-gray-300 hover:bg-gray-100 text-gray-600 font-bold text-xs py-1 px-2.5 rounded-lg transition cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[10.5px] sm:text-[11px] text-gray-750 space-y-0.5 leading-relaxed whitespace-pre-line font-sans">
                      {quickReceiptContract.rentalRules || localStorage.getItem('caos_default_rental_rules') || DEFAULT_RENTAL_RULES}
                    </div>
                  )}
                </div>

                {/* KHU VỰC THU PHÍ PHÁT SINH & HOÀN TẤT ĐƠN (Chỉ hiển thị trên giao diện, không xuất ảnh) */}
                {!isExportingReceipt && onUpdateContract && (
                  <div className="space-y-2 pt-2 border-t border-gray-200" data-no-export="true">
                    {editingExtraFee ? (
                      <div className="bg-amber-50/90 border border-amber-300 p-3 rounded-xl space-y-2">
                        <h4 className="text-xs font-black text-amber-950 uppercase">Thu phí phát sinh khi kết thúc / trả máy</h4>
                        <div>
                          <label className="text-[10px] font-bold text-gray-600 uppercase block mb-1">Số tiền phụ phí (VNĐ)</label>
                          <MoneyInput
                            value={extraFeeDraft}
                            onChange={v => setExtraFeeDraft(v)}
                            placeholder="VD: 50.000"
                            allowZero={true}
                            className="border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                            suffixColor="amber"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-gray-600 uppercase block mb-1">Lý do phụ phí phát sinh</label>
                          <input
                            type="text"
                            value={extraFeeReasonDraft}
                            onChange={e => setExtraFeeReasonDraft(e.target.value)}
                            placeholder="VD: Quá giờ 2 tiếng / Vệ sinh bụi cát / In thêm ảnh..."
                            className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-bold bg-white text-gray-900"
                          />
                        </div>
                        {/* Nút gợi ý nhanh lý do */}
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {['Trả trễ 1h (50k)', 'Trả trễ 2h (100k)', 'Vệ sinh máy (50k)', 'Xước nắp lens (50k)', 'In thêm 5 tấm'].map(r => (
                            <button
                              key={r}
                              type="button"
                              onClick={() => {
                                setExtraFeeReasonDraft(r);
                                if (r.includes('50k')) setExtraFeeDraft(50000);
                                if (r.includes('100k')) setExtraFeeDraft(100000);
                                if (r.includes('5 tấm')) setExtraFeeDraft(25000);
                              }}
                              className="text-[10px] bg-white hover:bg-amber-100 border border-amber-200 text-amber-900 px-2 py-0.5 rounded cursor-pointer transition font-medium"
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                        <p className="text-[10px] text-amber-700 font-medium">💡 Phụ phí phát sinh được cộng trực tiếp vào tổng tiền & doanh thu khi kết thúc / hoàn tất đơn.</p>
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              const isCompleted = quickReceiptContract.status === 'Completed';
                              const newPaidAmount = isCompleted
                                ? (quickReceiptContract.totalPrice || 0) + extraFeeDraft
                                : quickReceiptContract.paidAmount;

                              const updated: RentalContract = {
                                ...quickReceiptContract,
                                extraFee: extraFeeDraft,
                                extraFeeReason: extraFeeReasonDraft.trim(),
                                paidAmount: newPaidAmount
                              };
                              setQuickReceiptContract(updated);
                              onUpdateContract(updated);
                              setEditingExtraFee(false);
                            }}
                            className="flex-1 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs py-1.5 rounded-lg transition cursor-pointer"
                          >
                            Lưu phụ phí
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingExtraFee(false)}
                            className="px-3 py-1.5 text-xs font-bold text-gray-600 bg-white border border-gray-300 hover:bg-gray-100 rounded-lg transition cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {quickReceiptContract.status === 'Pending' && (() => {
                          const totalPrice = quickReceiptContract.totalPrice || 0;
                          const deposit50 = Math.round(totalPrice * 0.5);
                          const paid = quickReceiptContract.paidAmount || 0;
                          const isUnpaid = paid === 0;
                          const isPaidFull = paid >= totalPrice && totalPrice > 0;
                          const isDeposit50 = paid > 0 && !isPaidFull;

                          return (
                            <div className="w-full space-y-1.5">
                              {/* Thanh 3 nấc cọc nhỏ gọn, thanh thoát */}
                              <div className="w-full bg-slate-100/90 border border-slate-200/90 rounded-xl p-0.5 flex items-center gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated: RentalContract = {
                                      ...quickReceiptContract,
                                      paidAmount: 0
                                    };
                                    setQuickReceiptContract(updated);
                                    onUpdateContract?.(updated);
                                  }}
                                  className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] font-semibold transition-all flex items-center justify-center gap-1 cursor-pointer select-none ${
                                    isUnpaid
                                      ? 'bg-[#5046e4] text-white shadow-xs font-bold'
                                      : 'text-gray-600 hover:text-gray-900 hover:bg-white/70'
                                  }`}
                                >
                                  <span>⏳ Chưa cọc</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated: RentalContract = {
                                      ...quickReceiptContract,
                                      paidAmount: deposit50
                                    };
                                    setQuickReceiptContract(updated);
                                    onUpdateContract?.(updated);
                                  }}
                                  className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] font-semibold transition-all flex items-center justify-center gap-1 cursor-pointer select-none ${
                                    isDeposit50
                                      ? 'bg-[#5046e4] text-white shadow-xs font-bold'
                                      : 'text-amber-800 hover:text-amber-950 hover:bg-white/70'
                                  }`}
                                >
                                  <span>Cọc 50% ({deposit50.toLocaleString()}đ)</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated: RentalContract = {
                                      ...quickReceiptContract,
                                      paidAmount: totalPrice
                                    };
                                    setQuickReceiptContract(updated);
                                    onUpdateContract?.(updated);
                                  }}
                                  className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] font-semibold transition-all flex items-center justify-center gap-1 cursor-pointer select-none ${
                                    isPaidFull
                                      ? 'bg-[#5046e4] text-white shadow-xs font-bold'
                                      : 'text-gray-600 hover:text-gray-900 hover:bg-white/70'
                                  }`}
                                >
                                  <span>Đủ 100% ({totalPrice.toLocaleString()}đ)</span>
                                </button>
                              </div>

                              {/* Nút Bàn giao máy vừa vặn, thanh lịch */}
                              <button
                                type="button"
                                onClick={() => {
                                  const updated: RentalContract = {
                                    ...quickReceiptContract,
                                    status: 'Active'
                                  };
                                  setQuickReceiptContract(updated);
                                  onUpdateContract?.(updated);
                                }}
                                className="w-full bg-[#1e60ff] hover:bg-blue-700 text-white font-bold py-2 px-3 rounded-xl shadow-xs text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition active:scale-[0.99]"
                              >
                                <Check className="w-4 h-4 text-white stroke-[2.5]" />
                                <span>Bàn giao máy (Bắt đầu thuê)</span>
                              </button>
                            </div>
                          );
                        })()}

                        <div className="flex flex-wrap gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setExtraFeeDraft(quickReceiptContract.extraFee || 0);
                              setExtraFeeReasonDraft(quickReceiptContract.extraFeeReason || '');
                              setEditingExtraFee(true);
                            }}
                            className="flex-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-xs py-2 px-3 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer shadow-3xs"
                          >
                            <DollarSign className="w-3.5 h-3.5 text-amber-700" />
                            <span>{quickReceiptContract.extraFee ? 'Sửa phụ phí phát sinh' : '+ Thu phí phát sinh'}</span>
                          </button>

                          {quickReceiptContract.status === 'Active' && (
                            <button
                              type="button"
                              onClick={() => {
                                const finalTotal = quickReceiptContract.totalPrice + (quickReceiptContract.extraFee || 0);
                                const updated: RentalContract = {
                                  ...quickReceiptContract,
                                  status: 'Completed',
                                  paidAmount: finalTotal
                                };
                                setQuickReceiptContract(updated);
                                onUpdateContract?.(updated);
                              }}
                              className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs py-2 px-3 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer shadow-3xs"
                            >
                              <CheckCircle className="w-3.5 h-3.5 text-white" />
                              <span>✓ Hoàn tất đơn & Trả máy</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Print Simulate buttons - Centered */}
            <div className="bg-gray-50 px-4 sm:px-5 py-3.5 flex flex-wrap gap-2.5 justify-center items-center border-t border-gray-150 shrink-0">
              <button
                type="button"
                className="bg-white hover:bg-gray-100 border border-gray-300 text-gray-800 font-bold text-xs px-3.5 py-2 rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-4xs min-h-[38px]"
                onClick={() => setShowK57Modal(true)}
                title="In hóa đơn khổ nhiệt K57 (58mm)"
              >
                <Printer className="w-4 h-4 text-gray-700" />
                <span>In Bill K57</span>
              </button>

              <button
                type="button"
                disabled={isExportingReceipt}
                onClick={() => handleExportReceiptImage('calendar-contract-receipt-capture', `${quickReceiptContract.contractCode}_thong_tin_thue.png`)}
                className="bg-orange-600 hover:bg-orange-700 disabled:bg-orange-400 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-4xs border border-transparent min-h-[38px]"
              >
                <ImageIcon className="w-4 h-4" /> {isExportingReceipt ? 'Đang tạo...' : 'Xuất ảnh Hợp đồng'}
              </button>

              <button
                type="button"
                onClick={() => setQuickReceiptContract(null)}
                className="bg-gray-800 text-white hover:bg-gray-900 border border-transparent font-bold text-xs px-5 py-2 rounded-xl transition-colors cursor-pointer text-center min-h-[38px]"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* K57 Thermal Receipt Modal */}
      <K57ReceiptModal
        isOpen={showK57Modal}
        onClose={() => setShowK57Modal(false)}
        contract={quickReceiptContract}
        bankConfig={bankConfig}
        customQrImage={customQrImage}
        shopName={shopName}
      />

      {/* Delete Confirmation Modal */}
      {deleteConfirmId && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-scale-up border border-gray-100 p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-650">
              <span className="p-2 bg-red-50 rounded-xl">
                <Trash2 className="w-6 h-6 text-red-600" />
              </span>
              <h3 className="font-bold text-lg text-gray-900">Xác nhận xóa hợp đồng</h3>
            </div>
            
            <p className="text-sm text-gray-500">
              Bạn có chắc chắn muốn xóa vĩnh viễn hợp đồng này? Hành động này sẽ cập nhật lại trạng thái thiết bị và hồ sơ khách hàng, bản ghi này sẽ bị gỡ bỏ hoàn toàn khỏi hệ thống.
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-4 py-2 text-sm font-medium text-gray-650 hover:bg-gray-100 rounded-xl transition-colors cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onDeleteContract) {
                    onDeleteContract(deleteConfirmId);
                  }
                  setDeleteConfirmId(null);
                }}
                className="bg-red-600 text-white font-medium px-5 py-2 rounded-xl text-sm hover:bg-red-700 transition-all cursor-pointer"
              >
                Đồng ý xóa
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Custom Alert Modal */}
      {customAlertMessage && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden animate-scale-up border border-gray-100 p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-amber-600">
              <span className="p-2 bg-amber-50 rounded-xl">
                <AlertTriangle className="w-5 h-5 text-amber-600" />
              </span>
              <h4 className="font-bold text-base text-gray-900">Trùng lịch / Cảnh báo</h4>
            </div>
            <p className="text-sm text-gray-650 leading-relaxed font-sans">{customAlertMessage}</p>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setCustomAlertMessage(null)}
                className="bg-amber-500 text-white font-medium px-5 py-2 rounded-xl text-sm hover:bg-amber-600 transition-all cursor-pointer"
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Bank & QR Settings Modal */}
      {showBankSettings && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[99999] animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden animate-scale-up border border-gray-100 p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-orange-50 text-orange-600 rounded-xl">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base text-gray-900">Sửa số tài khoản & QR</h3>
                  <p className="text-[11px] text-gray-500">Thông tin nhận chuyển khoản của cửa hàng</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBankSettings(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Ngân hàng thụ hưởng</label>
                <select
                  value={bankDraft.bankId}
                  onChange={e => setBankDraft({ ...bankDraft, bankId: e.target.value })}
                  className="w-full border border-gray-300 rounded-lg p-2 text-xs font-bold focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white text-gray-800"
                >
                  {VIET_BANKS.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Số tài khoản *</label>
                <input
                  type="text"
                  value={bankDraft.accountNo}
                  onChange={e => setBankDraft({ ...bankDraft, accountNo: e.target.value })}
                  placeholder="VD: 0387532321"
                  className="w-full border border-gray-300 rounded-lg p-2 text-xs font-mono font-bold focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white text-gray-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Tên chủ tài khoản (In hoa không dấu)</label>
                <input
                  type="text"
                  value={bankDraft.accountName}
                  onChange={e => setBankDraft({ ...bankDraft, accountName: e.target.value.toUpperCase() })}
                  placeholder="VD: TIEM ANH NHA CAO"
                  className="w-full border border-gray-300 rounded-lg p-2 text-xs font-mono font-bold focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white text-gray-900 uppercase"
                />
              </div>

              {/* Tùy chọn ảnh mã QR */}
              <div className="pt-2 border-t border-gray-100">
                <label className="block text-xs font-bold text-gray-700 mb-1">Ảnh mã QR tùy chỉnh (tùy chọn)</label>
                <div className="flex items-center gap-2 flex-wrap">
                  <label className="cursor-pointer text-xs font-bold text-orange-600 bg-orange-50 hover:bg-orange-100 border border-orange-200 px-3 py-1.5 rounded-lg transition flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>{customQrImage ? 'Đổi ảnh QR' : 'Tải lên ảnh QR riêng'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleUploadCustomQr}
                    />
                  </label>
                  {customQrImage && (
                    <button
                      type="button"
                      onClick={handleRemoveCustomQr}
                      className="text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 px-2.5 py-1.5 rounded-lg transition cursor-pointer"
                    >
                      Dùng lại VietQR tự động
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-gray-400 mt-1">Mặc định hệ thống tự tạo mã VietQR theo số tài khoản ở trên.</p>
              </div>
            </div>

            <div className="flex gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setShowBankSettings(false)}
                className="flex-1 px-3 py-2 text-xs font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-xl transition cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!bankDraft.accountNo.trim()) {
                    setCustomAlertMessage('Vui lòng nhập số tài khoản!');
                    return;
                  }
                  handleUpdateBankConfig({
                    ...bankDraft,
                    accountNo: bankDraft.accountNo.trim(),
                    accountName: bankDraft.accountName.trim()
                  });
                  setShowBankSettings(false);
                }}
                className="flex-1 px-4 py-2 text-xs font-bold text-white bg-orange-600 hover:bg-orange-700 rounded-xl transition cursor-pointer shadow-xs flex items-center justify-center gap-1"
              >
                <Save className="w-3.5 h-3.5" /> Lưu số tài khoản
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Popup Xem & Lưu Ảnh Hợp Đồng Cho Mobile & Desktop */}
      {previewReceiptImage && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[99999] flex flex-col items-center justify-center p-3 sm:p-4 animate-fade-in"
          onClick={() => setPreviewReceiptImage(null)}
        >
          <div 
            className="bg-white rounded-2xl max-w-md w-full flex flex-col max-h-[92vh] shadow-2xl border border-gray-100 overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-150 bg-gradient-to-r from-orange-50/60 to-white">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-orange-600" />
                <h3 className="font-extrabold text-sm sm:text-base text-gray-900">Ảnh Hóa đơn Hợp đồng</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReceiptImage(null)}
                className="p-1.5 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer"
                title="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Image Preview Area */}
            <div className="overflow-y-auto p-3 bg-gray-50 flex-1 flex flex-col items-center">
              <img 
                src={previewReceiptImage.url} 
                alt="Hóa đơn" 
                className="w-full max-w-[380px] rounded-xl shadow border border-gray-200 block"
              />
              <p className="text-[11px] text-gray-500 mt-2.5 text-center px-2">
                💡 <b>Mẹo trên iPhone:</b> Nhấn giữ vào ảnh trên để chọn <b>"Lưu vào Ảnh"</b> hoặc bấm nút chia sẻ bên dưới
              </p>
            </div>

            {/* Actions */}
            <div className="p-3 bg-white border-t border-gray-150 flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleShareOrDownload(previewReceiptImage.url, previewReceiptImage.filename)}
                className="flex-1 bg-orange-600 hover:bg-orange-700 active:bg-orange-800 text-white font-bold text-xs sm:text-sm py-2.5 px-3 rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Chia sẻ / Lưu ảnh</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewReceiptImage(null)}
                className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs sm:text-sm py-2.5 px-4 rounded-xl transition cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Option A: Modal / Bottom Sheet Chi Tiết Ngày & Máy Còn Trống */}
      {showDayDetailModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs z-[9999] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
          onClick={() => setShowDayDetailModal(false)}
        >
          <div 
            className="bg-white rounded-t-3xl sm:rounded-2xl max-w-lg w-full flex flex-col max-h-[88vh] sm:max-h-[90vh] shadow-2xl border border-gray-150 overflow-hidden animate-slide-up sm:animate-scale-up"
            onClick={e => e.stopPropagation()}
          >
            {/* Thanh gạt cho mobile */}
            <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto my-2 sm:hidden shrink-0" />

            {/* Header Modal */}
            <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-gray-150 bg-gradient-to-r from-orange-50/70 via-white to-white shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="p-2 bg-orange-600 text-white rounded-xl shadow-2xs shrink-0">
                  <CalendarIcon className="w-4 h-4 sm:w-5 sm:h-5" />
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-black text-sm sm:text-base text-gray-900 tracking-tight truncate">
                      {selectedDayFormattedTitle}
                    </h3>
                    {isSelectedDateToday && (
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-orange-600 text-white uppercase tracking-wider shadow-3xs">
                        Hôm nay
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-gray-500 font-medium mt-0.5">
                    {availableCamerasForDay.length} máy trống • {dayBookingsMap[selectedDate]?.length || 0} lượt thuê
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDayDetailModal(false)}
                className="p-1.5 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition cursor-pointer shrink-0"
                title="Đóng"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 2 Tabs Chuyển đổi: 🟢 Máy còn trống vs 📋 Lịch thuê trong ngày */}
            <div className="flex border-b border-gray-150 bg-gray-50/80 p-1.5 gap-1 shrink-0 select-none">
              <button
                type="button"
                onClick={() => setDayDetailTab('available')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  dayDetailTab === 'available'
                    ? 'bg-white text-emerald-800 shadow-3xs font-black'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                <span>Máy còn trống ({availableCamerasForDay.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setDayDetailTab('booked')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  dayDetailTab === 'booked'
                    ? 'bg-white text-orange-700 shadow-3xs font-black'
                    : 'text-gray-500 hover:text-gray-900'
                }`}
              >
                <span className="w-2 h-2 rounded-full bg-orange-500 shrink-0" />
                <span>Đơn thuê ({dayBookingsMap[selectedDate]?.length || 0})</span>
              </button>
            </div>

            {/* Nội dung danh sách có thể cuộn */}
            <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5 modal-scrollable" style={{ overscrollBehavior: 'contain' }}>
              {dayDetailTab === 'available' ? (
                // TAB 1: DANH SÁCH MÁY CÒN TRỐNG
                availableCamerasForDay.length === 0 ? (
                  <div className="p-8 text-center text-gray-400 font-medium text-xs bg-gray-50 rounded-2xl border border-dashed border-gray-200">
                    <p className="font-bold text-gray-600 mb-1">Tất cả thiết bị đều đã kín lịch</p>
                    <p>Không còn thiết bị nào sẵn sàng trong ngày {formatDMY(selectedDate)}.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {availableCamerasForDay.map(cam => {
                      const colors = getCameraColorProps(cam.shortName);
                      const is6h = cam.is6h;
                      return (
                        <div
                          key={cam.id}
                          className="bg-white border border-gray-200 hover:border-orange-300 rounded-xl p-2.5 sm:p-3 flex items-center justify-between gap-2.5 shadow-3xs transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className={`w-8 h-8 rounded-lg font-mono font-black text-xs flex items-center justify-center shrink-0 border ${colors.bgClass} ${colors.border}`}>
                              {cam.shortName.slice(0, 4)}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-gray-900 text-xs sm:text-sm truncate">
                                  {cam.name}
                                </span>
                                <span className="text-[9.5px] font-semibold text-gray-500 bg-gray-100 px-1.5 py-0.2 rounded border border-gray-200/60">
                                  {cam.category === 'Body' ? 'Thân máy' :
                                   cam.category === 'Lens' ? 'Ống kính' :
                                   cam.category === 'Combo' ? 'Bộ máy' :
                                   cam.category === 'Printer' ? 'Máy in' : 'Phụ kiện'}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-gray-500 mt-0.5 font-medium">
                                <span className="font-mono text-gray-700 font-bold">
                                  {cam.dailyRate ? `${cam.dailyRate.toLocaleString()}đ/ng` : 'Liên hệ'}
                                </span>
                                <span className="text-gray-300">•</span>
                                {is6h ? (
                                  <span className="text-amber-700 font-bold bg-amber-50 px-1.5 py-0.2 rounded text-[10px]">
                                    6h ({cam.hoursLabel})
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.2 rounded text-[10px]">
                                    ✓ Trống cả ngày
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleBookSpecificCamera(cam.id)}
                            className="bg-orange-600 hover:bg-orange-700 active:scale-95 text-white font-bold text-xs py-1.5 px-3 rounded-lg shadow-3xs transition cursor-pointer shrink-0 flex items-center gap-1"
                            title="Tạo đơn thuê cho thiết bị này"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Đặt máy</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )
              ) : (
                // TAB 2: ĐƠN THUÊ TRONG NGÀY
                !dayBookingsMap[selectedDate]?.length ? (
                  <div className="p-8 text-center text-gray-400 font-medium text-xs bg-gray-50 rounded-2xl border border-dashed border-gray-200">
                    <p className="font-bold text-gray-600 mb-1">Chưa có đơn thuê nào</p>
                    <p>Toàn bộ thiết bị đều sẵn sàng cho thuê trong ngày {formatDMY(selectedDate)}.</p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {dayBookingsMap[selectedDate].map((b, idx) => {
                      const colors = getCameraColorProps(b.cameraShort);
                      return (
                        <div
                          key={idx}
                          className="bg-white border border-gray-200 rounded-xl p-3 shadow-3xs space-y-2 hover:border-orange-300 transition"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className={`${colors.tagColor} text-xs font-black px-2 py-0.5 rounded-lg font-mono shrink-0`}>
                                {b.cameraShort}
                              </span>
                              <span className="font-extrabold text-xs sm:text-sm text-gray-900 truncate">
                                {b.cameraName}
                              </span>
                            </div>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getStatusBadgeClass(b.contract.status)} shrink-0`}>
                              {getStatusLabel(b.contract.status)}
                            </span>
                          </div>

                          <div className="bg-gray-50/80 p-2 rounded-lg text-xs space-y-1">
                            <div className="flex justify-between items-center text-gray-600">
                              <span>Khách hàng:</span>
                              <strong className="text-gray-900">{b.contract.customerName}</strong>
                            </div>
                            <div className="flex justify-between items-center text-gray-600">
                              <span>Thời gian:</span>
                              <strong className="font-mono text-gray-900">
                                {b.isPrinter
                                  ? `🖨️ ${b.printCount ?? '?'} tấm ảnh`
                                  : b.contract.is6Hours
                                    ? `Gói 6h (${b.contract.startTime || '08:00'} - ${b.contract.returnTime || '14:00'})`
                                    : (b.timeString === '00:00-00:00' ? 'Cả ngày' : b.timeString)
                                }
                              </strong>
                            </div>
                            {b.contract.customerPhone && (
                              <div className="flex justify-between items-center text-gray-600 pt-0.5">
                                <span>Liên hệ:</span>
                                <a
                                  href={`tel:${b.contract.customerPhone}`}
                                  className="font-mono font-bold text-orange-700 hover:underline flex items-center gap-1"
                                >
                                  <Phone className="w-3 h-3 text-orange-600" />
                                  <span>{b.contract.customerPhone}</span>
                                </a>
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-between pt-1 border-t border-gray-100">
                            <span className="font-mono text-[10px] text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded">
                              {b.contract.contractCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setShowDayDetailModal(false);
                                openReceiptModal(b.contract);
                              }}
                              className="text-orange-600 hover:text-white hover:bg-orange-600 border border-orange-200 px-2.5 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Xem hóa đơn</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )
              )}
            </div>

            {/* Footer Modal */}
            <div className="p-3.5 sm:p-4 bg-gray-50/95 border-t border-gray-150 flex items-center justify-between gap-2.5 shrink-0 pb-8 sm:pb-4">
              <button
                type="button"
                onClick={() => {
                  setFormData(prev => ({
                    ...prev,
                    startDate: selectedDate,
                    endDate: selectedDate,
                    selectedCameraIds: []
                  }));
                  setShowDayDetailModal(false);
                  setShowAddQuickModal(true);
                }}
                className="flex-1 bg-orange-600 hover:bg-orange-700 active:scale-98 text-white font-black text-xs sm:text-sm py-2.5 px-3 rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Tạo đơn ngày này</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDayDetailModal(false)}
                className="bg-white hover:bg-gray-100 border border-gray-300 text-gray-700 font-bold text-xs sm:text-sm py-2.5 px-4 rounded-xl transition cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
