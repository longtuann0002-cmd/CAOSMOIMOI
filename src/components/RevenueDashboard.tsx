import React, { useMemo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { RentalContract, Expense, Camera, BankConfig } from '../types';
import { cleanSystemNote, loadStoredData } from '../utils/mockData';
import { 
  DollarSign, Landmark, TrendingUp, TrendingDown, ClipboardList, 
  Calendar, FileText, Activity, Info, PieChart, ShoppingBag, 
  User, ChevronLeft, ChevronRight, BarChart3, CalendarDays, Filter,
  Camera as CameraIcon, Search, X, Clock, Layers, ArrowUpRight, CheckCircle2,
  AlertTriangle, Phone, Zap, Check, Printer, Eye, Users, Copy
} from 'lucide-react';
import { useScrollLock } from '../utils/useScrollLock';
import { formatDMY } from '../utils/dateUtils';
import { smartMatch } from '../utils/searchUtils';
import { calculateContractOwnerSplit, buildConsignmentOwnerGroups } from '../utils/consignmentUtils';
import { K57ReceiptModal } from './K57ReceiptModal';

interface RevenueDashboardProps {
  contracts: RentalContract[];
  expenses: Expense[];
  cameras: Camera[];
  onMarkOwnerSettled?: (contractIds: string[], settled: boolean) => void;
  onUpdateConsignmentItemPayout?: (contractId: string, cameraId: string, fixedAmount: number) => void;
  onRenameConsignmentOwner?: (contractIds: string[], oldOwnerName: string, newOwnerName: string) => void;
  onRenameConsignmentItem?: (contractId: string, cameraId: string, newCameraName: string) => void;
  onUpdateConsignmentOwnerPhone?: (contractIds: string[], ownerKey: string, newPhone: string) => void;
}

export default function RevenueDashboard({
  contracts,
  expenses,
  cameras,
  onMarkOwnerSettled,
  onUpdateConsignmentItemPayout,
  onRenameConsignmentOwner,
  onRenameConsignmentItem,
  onUpdateConsignmentOwnerPhone
}: RevenueDashboardProps) {
  // Extract all available years from contracts & expenses + current real-time year
  const availableYears = useMemo(() => {
    const yearsSet = new Set<number>();
    const realCurrentYear = new Date().getFullYear();
    yearsSet.add(realCurrentYear - 1);
    yearsSet.add(realCurrentYear);
    // Add 5 future years
    for (let i = 1; i <= 5; i++) {
      yearsSet.add(realCurrentYear + i);
    }

    (contracts || []).forEach(c => {
      if (c.startDate) {
        const y = parseInt(c.startDate.substring(0, 4), 10);
        if (!isNaN(y)) yearsSet.add(y);
      }
    });

    (expenses || []).forEach(e => {
      if (e.date) {
        const y = parseInt(e.date.substring(0, 4), 10);
        if (!isNaN(y)) yearsSet.add(y);
      }
    });

    return Array.from(yearsSet).sort((a, b) => a - b);
  }, [contracts, expenses]);

  // Determine initial year (real-time current year)
  const initialYear = useMemo(() => {
    return new Date().getFullYear();
  }, []);

  // Selected Year for the long-term monthly chart and breakdown
  const [selectedYear, setSelectedYear] = useState<number>(initialYear);
  // selectedMonth: null means "All months in selectedYear"
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);

  // Top timeframe filter state (default to all)
  const [timeframe, setTimeframe] = useState<string>('all');
  const [customStart, setCustomStart] = useState<string>(`${selectedYear}-01-01`);
  const [customEnd, setCustomEnd] = useState<string>(`${selectedYear}-12-31`);

  // Selected equipment state for opening detail modal
  const [selectedCameraForModal, setSelectedCameraForModal] = useState<{
    id: string;
    name: string;
    shortName?: string;
    category?: string;
    serialNumber?: string;
    dailyRate?: number;
    image?: string;
  } | null>(null);

  // State for opening uncollected receivables drill-down modal
  const [showReceivablesModal, setShowReceivablesModal] = useState<boolean>(false);
  const [receivablesModalTab, setReceivablesModalTab] = useState<'debt' | 'deposit'>('debt');

  // State for KPI card detail modals ('revenue' | 'expenses' | 'profit')
  const [kpiDetailModal, setKpiDetailModal] = useState<'revenue' | 'expenses' | 'profit' | null>(null);

  // View mode switcher: 'overview' | 'daily_closing' | 'consignment'
  const [dashboardViewMode, setDashboardViewMode] = useState<'overview' | 'daily_closing' | 'consignment'>('overview');

  // Helper to extract local YYYY-MM-DD from contract createdAt (or fallback to startDate)
  const getContractCreatedDate = (c: RentalContract): string => {
    if (c.createdAt) {
      try {
        const d = new Date(c.createdAt);
        if (!isNaN(d.getTime())) {
          const y = d.getFullYear();
          const m = String(d.getMonth() + 1).padStart(2, '0');
          const day = String(d.getDate()).padStart(2, '0');
          return `${y}-${m}-${day}`;
        }
      } catch {
        // fallback
      }
      if (c.createdAt.length >= 10) return c.createdAt.slice(0, 10);
    }
    return c.startDate || '';
  };

  const getContractCreatedTime = (c: RentalContract): string => {
    if (c.createdAt) {
      try {
        const d = new Date(c.createdAt);
        if (!isNaN(d.getTime())) {
          const h = String(d.getHours()).padStart(2, '0');
          const m = String(d.getMinutes()).padStart(2, '0');
          return `${h}:${m}`;
        }
      } catch {
        // fallback
      }
    }
    return '';
  };

  // Real-time today string YYYY-MM-DD
  const todayStr = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, []);

  // Today closing summary for top badge
  const todayClosingSummary = useMemo(() => {
    const list = (contracts || []).filter(c => c && c.status !== 'Cancelled' && getContractCreatedDate(c) === todayStr);
    const total = list.reduce((sum, c) => sum + (c.totalPrice || 0) + (c.extraFee || 0), 0);
    let totalFormatted = '';
    if (total >= 1000000) {
      totalFormatted = `${(total / 1000000).toFixed(1).replace('.0', '')}M`;
    } else if (total >= 1000) {
      totalFormatted = `${Math.round(total / 1000)}k`;
    } else {
      totalFormatted = `${total}đ`;
    }
    return { count: list.length, total, totalFormatted };
  }, [contracts, todayStr]);

  // Yesterday string YYYY-MM-DD
  const yesterdayStr = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }, []);

  // Most recent contract date (fallback when current day has no contracts)
  const latestContractDate = useMemo(() => {
    const dates = (contracts || [])
      .filter(c => c && c.status !== 'Cancelled')
      .map(c => getContractCreatedDate(c))
      .filter(Boolean)
      .sort()
      .reverse();
    return dates[0] || todayStr;
  }, [contracts, todayStr]);

  // Selected date for daily closing view
  const [closingDate, setClosingDate] = useState<string>(todayStr);
  const [dailyContractSearch, setDailyContractSearch] = useState<string>('');

  // Contracts created/closed on the selected closingDate
  const contractsClosedOnDate = useMemo(() => {
    return (contracts || []).filter(c => {
      if (!c || c.status === 'Cancelled') return false;
      return getContractCreatedDate(c) === closingDate;
    });
  }, [contracts, closingDate]);

  // Financial summary for this closing date
  const closingDateSummary = useMemo(() => {
    let totalRevenue = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let totalExtraFee = 0;

    contractsClosedOnDate.forEach(c => {
      const fullTotal = (c.totalPrice || 0) + (c.extraFee || 0);
      const paid = c.paidAmount || 0;
      const remaining = Math.max(0, fullTotal - paid);

      totalRevenue += fullTotal;
      totalPaid += paid;
      totalRemaining += remaining;
      totalExtraFee += (c.extraFee || 0);
    });

    return {
      count: contractsClosedOnDate.length,
      totalRevenue,
      totalPaid,
      totalRemaining,
      totalExtraFee
    };
  }, [contractsClosedOnDate]);

  // Filtered contracts by dailyContractSearch
  const filteredDailyContracts = useMemo(() => {
    if (!dailyContractSearch.trim()) return contractsClosedOnDate;
    return contractsClosedOnDate.filter(c => {
      const itemsText = (c.items || []).map(i => i.cameraName || '').join(' ');
      return smartMatch(`${c.contractCode || ''} ${c.customerName || ''} ${c.customerPhone || ''} ${itemsText}`, dailyContractSearch);
    });
  }, [contractsClosedOnDate, dailyContractSearch]);

  // State for K57 receipt modal
  const [selectedReceiptContract, setSelectedReceiptContract] = useState<RentalContract | null>(null);
  const [showReceiptModal, setShowReceiptModal] = useState<boolean>(false);
  const [bankConfig] = useState<BankConfig>(() => {
    return loadStoredData('bankConfig', {
      bankId: 'MB',
      accountNo: '0965312389',
      accountName: 'HOANG DUY CAO'
    });
  });

  const handleSelectToday = () => {
    setClosingDate(todayStr);
  };

  const handleSelectYesterday = () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    setClosingDate(`${y}-${m}-${day}`);
  };

  const handleChangeClosingDay = (offset: number) => {
    const parts = closingDate.split('-');
    if (parts.length !== 3) return;
    const current = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    if (isNaN(current.getTime())) return;
    current.setDate(current.getDate() + offset);
    const y = current.getFullYear();
    const m = String(current.getMonth() + 1).padStart(2, '0');
    const day = String(current.getDate()).padStart(2, '0');
    setClosingDate(`${y}-${m}-${day}`);
  };

  const formatVietnameseDateLabel = (dateStr: string) => {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
    if (isNaN(d.getTime())) return dateStr;
    const days = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    const dayName = days[d.getDay()];
    return `${dayName}, ${parts[2]}/${parts[1]}/${parts[0]}`;
  };

  // Lock body scroll whenever modal is open
  useScrollLock(Boolean(selectedCameraForModal || showReceivablesModal || showReceiptModal || kpiDetailModal));

  // Equipment table search and filter
  const [equipmentSearch, setEquipmentSearch] = useState<string>('');
  const [equipmentCategoryFilter, setEquipmentCategoryFilter] = useState<string>('all');
  const [equipmentCurrentPage, setEquipmentCurrentPage] = useState<number>(1);
  const [equipmentPageSize, setEquipmentPageSize] = useState<number>(10);

  useEffect(() => {
    setEquipmentCurrentPage(1);
  }, [equipmentSearch, equipmentCategoryFilter]);

  // Compute boundaries for top timeframe filters dynamically using REAL-TIME clock
  const dateRange = useMemo(() => {
    let start: Date | null = null;
    let end: Date | null = null;
    let label = 'Toàn bộ thời gian';

    const currentY = selectedYear;
    const now = new Date();

    if (timeframe.startsWith('month-')) {
      const mNum = parseInt(timeframe.replace('month-', ''), 10);
      if (!isNaN(mNum) && mNum >= 1 && mNum <= 12) {
        const lastDay = new Date(currentY, mNum, 0).getDate();
        const mStr = String(mNum).padStart(2, '0');
        start = new Date(`${currentY}-${mStr}-01T00:00:00`);
        end = new Date(`${currentY}-${mStr}-${String(lastDay).padStart(2, '0')}T23:59:59`);
        label = `Tháng ${mStr}/${currentY}`;
      }
    } else {
      switch (timeframe) {
        case 'today': {
          const yyyy = now.getFullYear();
          const mm = String(now.getMonth() + 1).padStart(2, '0');
          const dd = String(now.getDate()).padStart(2, '0');
          start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
          end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
          label = `Hôm nay (${dd}/${mm}/${yyyy})`;
          break;
        }
        case 'this-week': {
          const dayIndex = (now.getDay() + 6) % 7; // Monday = 0, Sunday = 6
          const monday = new Date(now);
          monday.setDate(now.getDate() - dayIndex);
          const sunday = new Date(monday);
          sunday.setDate(monday.getDate() + 6);
          start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate(), 0, 0, 0);
          end = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate(), 23, 59, 59);
          label = `Tuần này (${monday.toLocaleDateString('vi-VN')} - ${sunday.toLocaleDateString('vi-VN')})`;
          break;
        }
        case 'last-week': {
          const dayIndex = (now.getDay() + 6) % 7;
          const lastMonday = new Date(now);
          lastMonday.setDate(now.getDate() - dayIndex - 7);
          const lastSunday = new Date(lastMonday);
          lastSunday.setDate(lastMonday.getDate() + 6);
          start = new Date(lastMonday.getFullYear(), lastMonday.getMonth(), lastMonday.getDate(), 0, 0, 0);
          end = new Date(lastSunday.getFullYear(), lastSunday.getMonth(), lastSunday.getDate(), 23, 59, 59);
          label = `Tuần trước (${lastMonday.toLocaleDateString('vi-VN')} - ${lastSunday.toLocaleDateString('vi-VN')})`;
          break;
        }
        case 'this-month': {
          const y = now.getFullYear();
          const m = now.getMonth();
          const lastDay = new Date(y, m + 1, 0).getDate();
          start = new Date(y, m, 1, 0, 0, 0);
          end = new Date(y, m, lastDay, 23, 59, 59);
          label = `Tháng ${String(m + 1).padStart(2, '0')}/${y}`;
          break;
        }
        case 'last-month': {
          const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
          const y = prevMonthDate.getFullYear();
          const m = prevMonthDate.getMonth();
          const lastDay = new Date(y, m + 1, 0).getDate();
          start = new Date(y, m, 1, 0, 0, 0);
          end = new Date(y, m, lastDay, 23, 59, 59);
          label = `Tháng ${String(m + 1).padStart(2, '0')}/${y}`;
          break;
        }
        case 'this-quarter': {
          const y = now.getFullYear();
          const qIndex = Math.floor(now.getMonth() / 3);
          const startMonth = qIndex * 3;
          const endMonth = startMonth + 2;
          const lastDay = new Date(y, endMonth + 1, 0).getDate();
          start = new Date(y, startMonth, 1, 0, 0, 0);
          end = new Date(y, endMonth, lastDay, 23, 59, 59);
          label = `Quý ${qIndex + 1}/${y}`;
          break;
        }
        case 'last-quarter': {
          let y = now.getFullYear();
          let qIndex = Math.floor(now.getMonth() / 3) - 1;
          if (qIndex < 0) {
            qIndex = 3;
            y -= 1;
          }
          const startMonth = qIndex * 3;
          const endMonth = startMonth + 2;
          const lastDay = new Date(y, endMonth + 1, 0).getDate();
          start = new Date(y, startMonth, 1, 0, 0, 0);
          end = new Date(y, endMonth, lastDay, 23, 59, 59);
          label = `Quý ${qIndex + 1}/${y}`;
          break;
        }
        case 'this-year': {
          start = new Date(currentY, 0, 1, 0, 0, 0);
          end = new Date(currentY, 11, 31, 23, 59, 59);
          label = `Cả năm ${currentY}`;
          break;
        }
        case 'custom': {
          if (customStart) start = new Date(`${customStart}T00:00:00`);
          if (customEnd) end = new Date(`${customEnd}T23:59:59`);
          label = `Từ ${customStart ? new Date(customStart).toLocaleDateString('vi-VN') : 'khởi đầu'} đến ${customEnd ? new Date(customEnd).toLocaleDateString('vi-VN') : 'vô hạn'}`;
          break;
        }
        default:
          label = 'Toàn bộ thời gian';
      }
    }

    return { start, end, label };
  }, [timeframe, customStart, customEnd, selectedYear]);

  // Helper date checker
  const isBetween = (dateStr: string, start: Date | null, end: Date | null): boolean => {
    if (!dateStr) return false;
    const itemDate = new Date(dateStr + 'T00:00:00');
    if (isNaN(itemDate.getTime())) return true;
    
    if (start) {
      const s = new Date(start);
      s.setHours(0, 0, 0, 0);
      if (itemDate < s) return false;
    }
    if (end) {
      const e = new Date(end);
      e.setHours(23, 59, 59, 999);
      if (itemDate > e) return false;
    }
    return true;
  };

  // Top Filtered contracts & expenses
  const filteredContracts = useMemo(() => {
    return (contracts || []).filter(c => {
      if (!c || c.status === 'Cancelled') return false;
      return isBetween(c.startDate, dateRange.start, dateRange.end);
    });
  }, [contracts, dateRange]);

  const filteredExpenses = useMemo(() => {
    return (expenses || []).filter(e => {
      if (!e) return false;
      return isBetween(e.date, dateRange.start, dateRange.end);
    });
  }, [expenses, dateRange]);

  // Contracts that currently have uncollected debt (totalPrice + extraFee > paidAmount)
  const receivableContracts = useMemo(() => {
    return filteredContracts
      .filter(c => c.status !== 'Cancelled' && ((((c.totalPrice || 0) + (c.extraFee || 0)) - (c.paidAmount || 0)) > 0))
      .map(c => {
        const fullTotal = (c.totalPrice || 0) + (c.extraFee || 0);
        return {
          ...c,
          remainingDebt: Math.max(0, fullTotal - (c.paidAmount || 0))
        };
      })
      .sort((a, b) => b.remainingDebt - a.remainingDebt);
  }, [filteredContracts]);

  // Contracts waiting for reservation deposit (Chưa thanh toán cọc 50% để giữ máy - chỉ tính đơn chưa cọc đủ 50%)
  const pendingDepositContracts = useMemo(() => {
    return filteredContracts
      .filter(c => {
        if (!c || c.status !== 'Pending') return false;
        const reqDeposit = Math.round((c.totalPrice || 0) * 0.5);
        return (c.paidAmount || 0) < reqDeposit;
      })
      .map(c => {
        const reqDeposit = Math.round((c.totalPrice || 0) * 0.5);
        return {
          ...c,
          depositNeeded: Math.max(0, reqDeposit - (c.paidAmount || 0))
        };
      })
      .sort((a, b) => b.depositNeeded - a.depositNeeded);
  }, [filteredContracts]);

  const totalPendingDeposit = useMemo(() => {
    return pendingDepositContracts.reduce((sum, c) => sum + c.depositNeeded, 0);
  }, [pendingDepositContracts]);

  // Overall Financials for the selected top timeframe
  const financials = useMemo(() => {
    const totalRevenue = filteredContracts
      .filter(c => c.status !== 'Cancelled')
      .reduce((sum, c) => {
        const actualPaid = c.status === 'Completed'
          ? Math.max(c.paidAmount || 0, (c.totalPrice || 0) + (c.extraFee || 0))
          : (c.paidAmount || 0);
        return sum + actualPaid;
      }, 0);

    const totalExtraFee = filteredContracts
      .filter(c => c.status !== 'Cancelled')
      .reduce((sum, c) => sum + (c.extraFee || 0), 0);

    const totalReceivables = filteredContracts
      .filter(c => c.status !== 'Cancelled')
      .reduce((sum, c) => {
        const fullTotal = (c.totalPrice || 0) + (c.extraFee || 0);
        return sum + Math.max(0, fullTotal - (c.paidAmount || 0));
      }, 0);

    const activeRentalsCount = filteredContracts.filter(c => c.status === 'Active' || c.status === 'Overdue').length;
    const totalExpenses = filteredExpenses.reduce((sum, e) => sum + e.amount, 0);
    const totalOwnerPayout = filteredContracts
      .filter(c => c.status !== 'Cancelled')
      .reduce((sum, c) => sum + calculateContractOwnerSplit(c, cameras, true).ownerPayoutTotal, 0);
    const shopNetRevenue = totalRevenue - totalOwnerPayout;
    const netProfit = shopNetRevenue - totalExpenses;

    return {
      totalRevenue,
      totalExtraFee,
      totalReceivables,
      activeRentalsCount,
      totalExpenses,
      totalOwnerPayout,
      shopNetRevenue,
      netProfit
    };
  }, [filteredContracts, filteredExpenses, cameras]);

  const consignmentGroups = useMemo(() => {
    return buildConsignmentOwnerGroups(filteredContracts, cameras);
  }, [filteredContracts, cameras]);

  const [expandedOwnerKey, setExpandedOwnerKey] = useState<string | null>(null);
  const [copiedOwnerKey, setCopiedOwnerKey] = useState<string | null>(null);
  const [editingLineKey, setEditingLineKey] = useState<string | null>(null);
  const [editingLineAmount, setEditingLineAmount] = useState<string>('');
  const [editingOwnerKey, setEditingOwnerKey] = useState<string | null>(null);
  const [editingOwnerName, setEditingOwnerName] = useState<string>('');
  const [editingItemNameKey, setEditingItemNameKey] = useState<string | null>(null);
  const [editingItemNameValue, setEditingItemNameValue] = useState<string>('');
  const [editingPhoneKey, setEditingPhoneKey] = useState<string | null>(null);
  const [editingPhoneValue, setEditingPhoneValue] = useState<string>('');
  const [consignmentSearch, setConsignmentSearch] = useState<string>('');
  const [consignmentStatusFilter, setConsignmentStatusFilter] = useState<'all' | 'unsettled' | 'settled'>('all');

  const filteredConsignmentGroups = useMemo(() => {
    const q = consignmentSearch.trim();
    return consignmentGroups.filter(group => {
      if (consignmentStatusFilter === 'unsettled' && group.unsettledPayout <= 0) return false;
      if (consignmentStatusFilter === 'settled' && group.unsettledPayout > 0) return false;
      if (!q) return true;
      const groupText = `${group.ownerName} ${group.ownerPhone} ${group.lines.map(l => `${l.contractCode} ${l.cameraName} ${l.customerName}`).join(' ')}`;
      return smartMatch(groupText, q);
    });
  }, [consignmentGroups, consignmentSearch, consignmentStatusFilter]);

  const filteredConsignmentTotals = useMemo(() => {
    return filteredConsignmentGroups.reduce(
      (acc, g) => ({
        totalOwnerPayout: acc.totalOwnerPayout + g.totalOwnerPayout,
        totalShopNet: acc.totalShopNet + g.totalShopNet,
        unsettledPayout: acc.unsettledPayout + g.unsettledPayout
      }),
      { totalOwnerPayout: 0, totalShopNet: 0, unsettledPayout: 0 }
    );
  }, [filteredConsignmentGroups]);

  const handleCopyOwnerStatement = (group: ReturnType<typeof buildConsignmentOwnerGroups>[number]) => {
    const linesText = group.lines
      .map(
        (l, idx) => {
          const shareText =
            l.ownerShareType === 'Fixed'
              ? `Cố định ${l.ownerFixedAmount.toLocaleString('vi-VN')}đ/đơn`
              : `x ${l.ownerSharePercent}%`;
          const dateLabel =
            l.endDate && l.endDate !== l.startDate
              ? `${formatDMY(l.startDate)} → ${formatDMY(l.endDate)}`
              : formatDMY(l.startDate);
          return `${idx + 1}. ${l.contractCode} (${dateLabel}): ${l.cameraName} - Thu ${l.allocatedRevenue.toLocaleString('vi-VN')}đ (${shareText}) = ${l.ownerPayout.toLocaleString('vi-VN')}đ [${l.ownerSettled ? 'Đã trả' : 'Chưa trả'}]`;
        }
      )
      .join('\n');
    const summaryText =
      `📊 ĐỐI SOÁT KÝ GỬI - ${group.ownerName} (${dateRange.label})\n` +
      `• Số lượt thuê: ${group.contractCount} đơn\n` +
      `• Tổng doanh thu khách trả: ${group.totalGrossRevenue.toLocaleString('vi-VN')}đ\n` +
      `• Phần chủ máy nhận: ${group.totalOwnerPayout.toLocaleString('vi-VN')}đ\n` +
      `• Đã thanh toán: ${group.settledPayout.toLocaleString('vi-VN')}đ | Còn lại: ${group.unsettledPayout.toLocaleString('vi-VN')}đ\n\n` +
      `Chi tiết:\n${linesText}`;
    navigator.clipboard?.writeText(summaryText).then(() => {
      setCopiedOwnerKey(group.ownerKey);
      setTimeout(() => setCopiedOwnerKey(null), 2000);
    }).catch(() => {});
  };

  // Comprehensive Equipment Revenue & Specific Rental Dates Computation
  const equipmentRentalAnalytics = useMemo(() => {
    const map = new Map<string, {
      cameraId: string;
      cameraName: string;
      shortName: string;
      category: string;
      serialNumber: string;
      dailyRate: number;
      image?: string;
      totalRevenue: number;
      totalDays: number;
      rentalCount: number;
      isPrinter?: boolean;
      totalPrints?: number;
      printPrice1To2?: number;
      printPrice3To9?: number;
      printPrice10Plus?: number;
      bookings: {
        contractId: string;
        contractCode: string;
        customerName: string;
        customerPhone: string;
        startDate: string;
        endDate: string;
        is6Hours: boolean;
        durationDays: number;
        quantity: number;
        itemDailyRate: number;
        discountPercent?: number;
        originalItemPrice: number;
        itemRevenue: number;
        contractPaidAmount: number;
        contractTotalPrice: number;
        status: RentalContract['status'];
        note?: string;
        isPrinter?: boolean;
        printCount?: number;
      }[];
    }>();

    // Initialize all existing cameras in catalog
    cameras.forEach(cam => {
      const isPrinter = cam.category === 'Printer' || 
                        Boolean(cam.isPrinter) || 
                        /^(in\s*film|in\s*ảnh|máy\s*in(\s*ảnh)?)$/i.test((cam.shortName || '').trim()) || 
                        /máy\s*in(\s*ảnh)?/i.test(cam.name || '');

      map.set(cam.id, {
        cameraId: cam.id,
        cameraName: cam.name,
        shortName: cam.shortName,
        category: cam.category,
        serialNumber: cam.serialNumber,
        dailyRate: cam.dailyRate,
        image: cam.image,
        totalRevenue: 0,
        totalDays: 0,
        rentalCount: 0,
        isPrinter,
        totalPrints: 0,
        printPrice1To2: cam.printPrice1To2,
        printPrice3To9: cam.printPrice3To9,
        printPrice10Plus: cam.printPrice10Plus,
        bookings: []
      });
    });

    // Populate from filteredContracts
    filteredContracts.forEach(c => {
      const is6H = !!c.is6Hours;
      const durationDays = is6H 
        ? 0.5 
        : Math.max(1, Math.ceil((new Date(c.endDate).getTime() - new Date(c.startDate).getTime()) / (1000 * 60 * 60 * 24)) + 1);
      const discountPct = Math.max(0, Math.min(100, c.discountPercent || 0));

      c.items.forEach(item => {
        let entry = map.get(item.cameraId);
        if (!entry) {
          const matched = cameras.find(cam => cam.name.toLowerCase() === item.cameraName.toLowerCase());
          if (matched) {
            entry = map.get(matched.id);
          }
          if (!entry) {
            const isPrinterGuess = Boolean(item.printCount) || 
                                   /^(in\s*film|in\s*ảnh|máy\s*in(\s*ảnh)?)$/i.test((item.cameraName || '').trim()) || 
                                   /máy\s*in(\s*ảnh)?/i.test(item.cameraName || '');
            entry = {
              cameraId: item.cameraId,
              cameraName: item.cameraName,
              shortName: item.cameraName,
              category: isPrinterGuess ? 'Printer' : 'Body',
              serialNumber: 'N/A',
              dailyRate: item.dailyRate,
              image: undefined,
              totalRevenue: 0,
              totalDays: 0,
              rentalCount: 0,
              isPrinter: isPrinterGuess,
              totalPrints: 0,
              bookings: []
            };
            map.set(item.cameraId, entry);
          }
        }

        const isPrinterItem = Boolean(entry.isPrinter) || 
                              Boolean(item.printCount) || 
                              /^(in\s*film|in\s*ảnh|máy\s*in(\s*ảnh)?)$/i.test((item.cameraName || '').trim()) || 
                              /máy\s*in(\s*ảnh)?/i.test(item.cameraName || '');

        let printCount = item.printCount;
        if (isPrinterItem && (!printCount || printCount <= 0)) {
          const nameMatch = (item.cameraName || '').match(/(\d+)\s*tấm/i);
          const noteMatch = (c.note || '').match(/(\d+)\s*tấm/i);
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

        const itemEstPrice = is6H ? (item.dailyRate * (item.quantity || 1)) : (item.dailyRate * durationDays * (item.quantity || 1));
        const itemDiscountedEstPrice = Math.round(itemEstPrice * (1 - discountPct / 100));

        let itemRevenue = itemDiscountedEstPrice;
        if (c.totalPrice > 0 && c.paidAmount !== undefined) {
          const effectivePaid = c.status === 'Completed'
            ? Math.max(c.paidAmount || 0, (c.totalPrice || 0) + (c.extraFee || 0))
            : c.paidAmount;
          itemRevenue = Math.round((itemDiscountedEstPrice / c.totalPrice) * effectivePaid);
        }

        entry.rentalCount += 1;
        entry.totalDays += durationDays * (item.quantity || 1);
        if (isPrinterItem && printCount) {
          entry.totalPrints = (entry.totalPrints || 0) + printCount;
          entry.isPrinter = true;
        }
        entry.totalRevenue += itemRevenue;

        entry.bookings.push({
          contractId: c.id,
          contractCode: c.contractCode,
          customerName: c.customerName,
          customerPhone: c.customerPhone,
          startDate: c.startDate,
          endDate: c.endDate,
          is6Hours: is6H,
          durationDays,
          quantity: item.quantity || 1,
          itemDailyRate: item.dailyRate,
          discountPercent: discountPct,
          originalItemPrice: itemEstPrice,
          itemRevenue,
          contractPaidAmount: c.paidAmount,
          contractTotalPrice: c.totalPrice,
          status: c.status,
          note: c.note,
          isPrinter: isPrinterItem,
          printCount: printCount
        });
      });
    });

    // Sort bookings for each camera by startDate descending
    map.forEach(entry => {
      entry.bookings.sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
    });

    return Array.from(map.values());
  }, [cameras, filteredContracts]);

  // Top rented equipment
  const topRentedComponents = useMemo(() => {
    return equipmentRentalAnalytics
      .filter(item => item.rentalCount > 0)
      .sort((a, b) => b.rentalCount - a.rentalCount || b.totalRevenue - a.totalRevenue)
      .slice(0, 5);
  }, [equipmentRentalAnalytics]);

  // Filtered equipment list for full equipment revenue table & mobile cards
  const displayEquipmentList = useMemo(() => {
    return equipmentRentalAnalytics
      .filter(item => {
        if (equipmentCategoryFilter !== 'all' && item.category !== equipmentCategoryFilter) {
          return false;
        }
        if (equipmentSearch.trim()) {
          const q = equipmentSearch.toLowerCase();
          const matchName = item.cameraName.toLowerCase().includes(q);
          const matchShort = item.shortName?.toLowerCase().includes(q);
          const matchSerial = item.serialNumber?.toLowerCase().includes(q);
          return matchName || matchShort || matchSerial;
        }
        return true;
      })
      .sort((a, b) => b.totalRevenue - a.totalRevenue || b.rentalCount - a.rentalCount);
  }, [equipmentRentalAnalytics, equipmentCategoryFilter, equipmentSearch]);

  const totalEquipmentPages = Math.max(1, Math.ceil(displayEquipmentList.length / equipmentPageSize));

  const paginatedEquipmentList = useMemo(() => {
    const start = (equipmentCurrentPage - 1) * equipmentPageSize;
    return displayEquipmentList.slice(start, start + equipmentPageSize);
  }, [displayEquipmentList, equipmentCurrentPage, equipmentPageSize]);

  // Specific selected camera detail for Modal
  const modalCameraDetail = useMemo(() => {
    if (!selectedCameraForModal) return null;
    const analytics = equipmentRentalAnalytics.find(
      it => it.cameraId === selectedCameraForModal.id || it.cameraName.toLowerCase() === selectedCameraForModal.name.toLowerCase()
    );

    if (analytics) return analytics;

    const isPrinterFallback = selectedCameraForModal.category === 'Printer' || 
                              /^(in\s*film|in\s*ảnh|máy\s*in(\s*ảnh)?)$/i.test((selectedCameraForModal.shortName || '').trim()) || 
                              /máy\s*in(\s*ảnh)?/i.test(selectedCameraForModal.name || '');
    return {
      cameraId: selectedCameraForModal.id,
      cameraName: selectedCameraForModal.name,
      shortName: selectedCameraForModal.shortName || selectedCameraForModal.name,
      category: selectedCameraForModal.category || (isPrinterFallback ? 'Printer' : 'Body'),
      serialNumber: selectedCameraForModal.serialNumber || 'N/A',
      dailyRate: selectedCameraForModal.dailyRate || 0,
      image: selectedCameraForModal.image,
      totalRevenue: 0,
      totalDays: 0,
      rentalCount: 0,
      isPrinter: isPrinterFallback,
      totalPrints: 0,
      bookings: []
    };
  }, [selectedCameraForModal, equipmentRentalAnalytics]);

  // 12-Month Long Term Data for selectedYear
  const yearMonthlyData = useMemo(() => {
    const months = Array.from({ length: 12 }, (_, i) => {
      const monthNum = i + 1;
      const monthStr = String(monthNum).padStart(2, '0');
      const prefix = `${selectedYear}-${monthStr}`;

      let revenue = 0;
      let expectedRevenue = 0;
      const monthContracts: RentalContract[] = [];

      contracts.forEach(c => {
        if (c.status === 'Cancelled') return;
        if (c.startDate && c.startDate.startsWith(prefix)) {
          const effectivePaid = c.status === 'Completed'
            ? Math.max(c.paidAmount || 0, (c.totalPrice || 0) + (c.extraFee || 0))
            : (c.paidAmount || 0);
          revenue += effectivePaid;
          expectedRevenue += ((c.totalPrice || 0) + (c.extraFee || 0));
          monthContracts.push(c);
        }
      });

      let expenseTotal = 0;
      const monthExpenses: Expense[] = [];

      expenses.forEach(e => {
        if (e.date && e.date.startsWith(prefix)) {
          expenseTotal += e.amount;
          monthExpenses.push(e);
        }
      });

      const netProfit = revenue - expenseTotal;
      const profitMargin = revenue > 0 ? (netProfit / revenue) * 100 : 0;

      return {
        monthIndex: monthNum,
        monthLabel: `Tháng ${monthNum}`,
        shortLabel: `T${monthNum}`,
        monthKey: prefix,
        revenue,
        expectedRevenue,
        expense: expenseTotal,
        netProfit,
        profitMargin,
        contracts: monthContracts,
        expenses: monthExpenses,
        hasData: monthContracts.length > 0 || monthExpenses.length > 0
      };
    });

    return months;
  }, [contracts, expenses, selectedYear]);

  // Max value for scaling SVG chart bars across all 12 months
  const chartMaxHeightValue = useMemo(() => {
    const allValues = yearMonthlyData.flatMap(d => [d.revenue, d.expense]);
    const max = Math.max(...allValues, 1000000);
    return max * 1.15;
  }, [yearMonthlyData]);

  // Yearly Summary Totals for selectedYear
  const yearTotals = useMemo(() => {
    const totalRev = yearMonthlyData.reduce((sum, m) => sum + m.revenue, 0);
    const totalExp = yearMonthlyData.reduce((sum, m) => sum + m.expense, 0);
    const totalExpected = yearMonthlyData.reduce((sum, m) => sum + m.expectedRevenue, 0);
    const totalNet = totalRev - totalExp;
    const margin = totalRev > 0 ? (totalNet / totalRev) * 100 : 0;
    const allYearContracts = yearMonthlyData.flatMap(m => m.contracts);
    const allYearExpenses = yearMonthlyData.flatMap(m => m.expenses);

    return {
      totalRev,
      totalExp,
      totalExpected,
      totalNet,
      margin,
      contracts: allYearContracts,
      expenses: allYearExpenses
    };
  }, [yearMonthlyData]);

  // Data for the Interactive Detailed Breakdown Section (Specific Month or Entire Year)
  const activeDetailData = useMemo(() => {
    if (selectedMonth !== null && selectedMonth >= 1 && selectedMonth <= 12) {
      const monthData = yearMonthlyData[selectedMonth - 1];
      return {
        title: `Tháng ${selectedMonth}/${selectedYear}`,
        monthNum: selectedMonth,
        revenue: monthData.revenue,
        expected: monthData.expectedRevenue,
        unpaid: Math.max(0, monthData.expectedRevenue - monthData.revenue),
        expense: monthData.expense,
        netProfit: monthData.netProfit,
        profitMargin: monthData.profitMargin,
        contracts: monthData.contracts,
        expenses: monthData.expenses
      };
    }

    // Full selected year
    return {
      title: `Cả năm ${selectedYear}`,
      monthNum: null,
      revenue: yearTotals.totalRev,
      expected: yearTotals.totalExpected,
      unpaid: Math.max(0, yearTotals.totalExpected - yearTotals.totalRev),
      expense: yearTotals.totalExp,
      netProfit: yearTotals.totalNet,
      profitMargin: yearTotals.margin,
      contracts: yearTotals.contracts,
      expenses: yearTotals.expenses
    };
  }, [selectedMonth, yearMonthlyData, yearTotals, selectedYear]);

  // Year Navigation Handlers
  const handlePrevYear = () => {
    setSelectedYear(prev => prev - 1);
  };

  const handleNextYear = () => {
    setSelectedYear(prev => prev + 1);
  };

  const handleBarClick = (monthNum: number) => {
    if (selectedMonth === monthNum && timeframe === `month-${monthNum}`) {
      setSelectedMonth(null);
      setTimeframe('this-year');
    } else {
      setSelectedMonth(monthNum);
      setTimeframe(`month-${monthNum}`);
    }
  };

  const handleTimeframeSelect = (id: string) => {
    setTimeframe(id);
    const now = new Date();
    if (id === 'this-month') {
      setSelectedYear(now.getFullYear());
      setSelectedMonth(now.getMonth() + 1);
    } else if (id === 'last-month') {
      const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      setSelectedYear(lm.getFullYear());
      setSelectedMonth(lm.getMonth() + 1);
    } else if (id === 'this-year') {
      setSelectedYear(now.getFullYear());
      setSelectedMonth(null);
    } else {
      setSelectedMonth(null);
    }
  };

  const openCameraDetailModal = (item: {
    cameraId: string;
    cameraName: string;
    shortName?: string;
    category?: string;
    serialNumber?: string;
    dailyRate?: number;
    image?: string;
  }) => {
    setSelectedCameraForModal({
      id: item.cameraId,
      name: item.cameraName,
      shortName: item.shortName,
      category: item.category,
      serialNumber: item.serialNumber,
      dailyRate: item.dailyRate,
      image: item.image
    });
  };

  return (
    <div className="space-y-4 sm:space-y-6 w-full max-w-full overflow-hidden">
      {/* Top View Mode Switcher: Pill Slider gọn gàng, tinh tế chuẩn SaaS */}
      <div className="flex items-center justify-start select-none overflow-x-auto pb-1 sm:pb-0">
        <div className="inline-flex items-center p-1 bg-gray-200/75 rounded-xl sm:rounded-2xl border border-gray-300/60 shadow-inner gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setDashboardViewMode('overview')}
            className={`inline-flex items-center gap-1.5 sm:gap-2 py-1.5 sm:py-2 px-2.5 sm:px-4 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer whitespace-nowrap ${
              dashboardViewMode === 'overview'
                ? 'bg-white text-gray-950 font-black shadow-xs ring-1 ring-black/5'
                : 'text-gray-600 hover:text-gray-950 hover:bg-white/50'
            }`}
          >
            <BarChart3 className={`w-4 h-4 shrink-0 ${dashboardViewMode === 'overview' ? 'text-orange-600' : 'text-gray-500'}`} />
            <span>Báo Cáo Tổng Hợp</span>
          </button>

          <button
            type="button"
            onClick={() => setDashboardViewMode('daily_closing')}
            className={`inline-flex items-center gap-1.5 sm:gap-2 py-1.5 sm:py-2 px-2.5 sm:px-4 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer whitespace-nowrap ${
              dashboardViewMode === 'daily_closing'
                ? 'bg-gradient-to-r from-orange-600 to-amber-600 text-white font-black shadow-xs shadow-orange-500/20'
                : 'text-gray-600 hover:text-gray-950 hover:bg-white/50'
            }`}
          >
            <Zap className={`w-4 h-4 shrink-0 ${dashboardViewMode === 'daily_closing' ? 'text-amber-200' : 'text-orange-500'}`} />
            <span>Chốt Đơn Ngày</span>
            {todayClosingSummary.count > 0 && (
              <span className={`px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-black whitespace-nowrap ${
                dashboardViewMode === 'daily_closing' 
                  ? 'bg-white/20 text-white' 
                  : 'bg-orange-100 text-orange-700 border border-orange-200'
              }`}>
                {todayClosingSummary.count} đơn ({todayClosingSummary.totalFormatted})
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setDashboardViewMode('consignment')}
            className={`inline-flex items-center gap-1.5 sm:gap-2 py-1.5 sm:py-2 px-2.5 sm:px-4 rounded-lg sm:rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 cursor-pointer whitespace-nowrap ${
              dashboardViewMode === 'consignment'
                ? 'bg-violet-600 text-white font-black shadow-xs shadow-violet-500/20'
                : 'text-gray-600 hover:text-gray-950 hover:bg-white/50'
            }`}
          >
            <Users className={`w-4 h-4 shrink-0 ${dashboardViewMode === 'consignment' ? 'text-violet-100' : 'text-violet-600'}`} />
            <span>Đối Soát Ký Gửi</span>
            {consignmentGroups.length > 0 && (() => {
              const totalUnsettled = consignmentGroups.reduce((s, g) => s + g.unsettledPayout, 0);
              return (
                <span className={`px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-black whitespace-nowrap ${
                  dashboardViewMode === 'consignment'
                    ? 'bg-white/20 text-white'
                    : totalUnsettled > 0
                      ? 'bg-amber-100 text-amber-800 border border-amber-200'
                      : 'bg-violet-100 text-violet-700 border border-violet-200'
                }`}>
                  {totalUnsettled > 0
                    ? `Nợ ${totalUnsettled.toLocaleString('vi-VN')}đ`
                    : `${consignmentGroups.length} chủ`}
                </span>
              );
            })()}
          </button>
        </div>
      </div>

      {dashboardViewMode === 'daily_closing' ? (
        <div className="space-y-4 sm:space-y-6 animate-fade-in">
          {/* Header Card with Modern, Clean Integrated Date Controller */}
          <div className="bg-white border border-gray-200/90 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3 sm:space-y-4">
            {/* Top row: Title + Quick Day Presets */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center text-white shadow-xs shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base sm:text-lg font-black text-gray-900 tracking-tight flex items-center gap-2">
                    Doanh Thu Chốt Đơn Ngày
                  </h3>
                  <p className="text-xs text-gray-500">
                    Thống kê doanh số các đơn thuê được tạo mới / chốt hợp đồng theo ngày.
                  </p>
                </div>
              </div>

              {/* Quick filter presets */}
              <div className="inline-flex items-center p-1 bg-gray-100/90 rounded-xl border border-gray-200/70 self-start sm:self-auto select-none gap-1">
                <button
                  type="button"
                  onClick={() => setClosingDate(todayStr)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    closingDate === todayStr
                      ? 'bg-white text-orange-600 font-black shadow-xs border border-gray-200/80'
                      : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/50'
                  }`}
                >
                  ⚡ Hôm nay
                </button>
                <button
                  type="button"
                  onClick={() => setClosingDate(yesterdayStr)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    closingDate === yesterdayStr
                      ? 'bg-white text-orange-600 font-black shadow-xs border border-gray-200/80'
                      : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/50'
                  }`}
                >
                  ⏮️ Hôm qua
                </button>
                {latestContractDate && latestContractDate !== todayStr && latestContractDate !== yesterdayStr && (
                  <button
                    type="button"
                    onClick={() => setClosingDate(latestContractDate)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      closingDate === latestContractDate
                        ? 'bg-white text-orange-600 font-black shadow-xs border border-gray-200/80'
                        : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/50'
                    }`}
                    title={`Xem ngày có đơn gần nhất (${formatDMY(latestContractDate)})`}
                  >
                    🔥 Gần nhất ({formatDMY(latestContractDate).slice(0, 5)})
                  </button>
                )}
              </div>
            </div>

            {/* Bottom row: Integrated Date Selector & Result Badge */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-gray-100">
              {/* Date navigator */}
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => handleChangeClosingDay(-1)}
                  className="w-8 h-8 flex items-center justify-center rounded-lg bg-gray-50 hover:bg-orange-50 hover:text-orange-600 text-gray-600 transition cursor-pointer border border-gray-200 shadow-3xs shrink-0"
                  title="Ngày trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>

                {/* Modern Clickable Date Picker Pill */}
                <label className="relative flex items-center gap-2 bg-gradient-to-r from-orange-50/70 to-amber-50/70 hover:from-orange-50 hover:to-amber-50 border border-orange-200 hover:border-orange-300 px-3 py-1.5 rounded-lg shadow-3xs cursor-pointer transition select-none group min-w-0">
                  <Calendar className="w-4 h-4 text-orange-600 shrink-0 group-hover:scale-110 transition-transform" />
                  <span className="font-black text-xs sm:text-sm text-gray-900 truncate">
                    {formatVietnameseDateLabel(closingDate)}
                  </span>
                  {closingDate === todayStr && (
                    <span className="bg-orange-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded tracking-wide shrink-0">
                      HÔM NAY
                    </span>
                  )}
                  {/* Native date picker input overlay */}
                  <input
                    type="date"
                    value={closingDate}
                    onChange={(e) => {
                      if (e.target.value) setClosingDate(e.target.value);
                    }}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                    title="Bấm để chọn ngày khác trong lịch"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => handleChangeClosingDay(1)}
                  className="w-8 h-8 flex items-center justify-center rounded-lg bg-gray-50 hover:bg-orange-50 hover:text-orange-600 text-gray-600 transition cursor-pointer border border-gray-200 shadow-3xs shrink-0"
                  title="Ngày sau"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              {/* Status summary tag */}
              <div className="flex items-center gap-2 self-start sm:self-auto text-xs font-mono font-bold">
                <span className="text-gray-500 font-sans">Chốt đơn:</span>
                <span className="px-2.5 py-1 rounded-lg bg-gray-50 border border-gray-200 text-gray-800 font-black shadow-3xs flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${closingDateSummary.count > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`}></span>
                  <span>{closingDateSummary.count} hợp đồng</span>
                  <span className="text-gray-300">|</span>
                  <span className="text-emerald-700">{closingDateSummary.totalRevenue.toLocaleString()}đ</span>
                </span>
              </div>
            </div>
          </div>

          {/* 4 Financial KPI Cards - Modern, Spacious, No Truncation */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
            {/* Card 1: Contracts Count */}
            <div className="bg-white border border-gray-200/90 hover:border-orange-300 p-3.5 sm:p-4 rounded-xl sm:rounded-2xl shadow-xs transition-all relative overflow-hidden flex flex-col justify-between group">
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[11px] sm:text-xs font-bold text-gray-500 uppercase tracking-tight">
                  Số Đơn Chốt
                </span>
                <div className="w-7 h-7 rounded-lg bg-orange-50 text-orange-600 flex items-center justify-center shrink-0">
                  <FileText className="w-3.5 h-3.5" />
                </div>
              </div>
              <div>
                <div className="font-mono text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
                  {closingDateSummary.count} <span className="text-xs font-bold font-sans text-gray-400">đơn</span>
                </div>
                <div className="text-[10px] text-gray-400 mt-1 font-medium truncate">
                  Ký mới trong ngày
                </div>
              </div>
            </div>

            {/* Card 2: Total Closed Revenue */}
            <div className="bg-white border border-gray-200/90 hover:border-emerald-300 p-3.5 sm:p-4 rounded-xl sm:rounded-2xl shadow-xs transition-all relative overflow-hidden flex flex-col justify-between group">
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[11px] sm:text-xs font-bold text-gray-500 uppercase tracking-tight truncate" title="Tổng Doanh Số Chốt">
                  Tổng Doanh Số Chốt
                </span>
                <div className="w-7 h-7 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <DollarSign className="w-3.5 h-3.5" />
                </div>
              </div>
              <div>
                <div className="font-mono text-xl sm:text-2xl font-black text-emerald-600 tracking-tight">
                  {closingDateSummary.totalRevenue.toLocaleString()} <span className="text-xs font-bold font-sans text-emerald-700/60">đ</span>
                </div>
                <div className="text-[10px] text-emerald-600 font-medium mt-1 truncate">
                  {closingDateSummary.totalExtraFee > 0 ? `(Gồm +${closingDateSummary.totalExtraFee.toLocaleString()}đ phụ phí)` : 'Tổng giá trị hợp đồng'}
                </div>
              </div>
            </div>

            {/* Card 3: Paid / Deposited */}
            <div className="bg-white border border-gray-200/90 hover:border-blue-300 p-3.5 sm:p-4 rounded-xl sm:rounded-2xl shadow-xs transition-all relative overflow-hidden flex flex-col justify-between group">
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[11px] sm:text-xs font-bold text-gray-500 uppercase tracking-tight">
                  Tiền Đã Cọc / Thu
                </span>
                <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                </div>
              </div>
              <div>
                <div className="font-mono text-xl sm:text-2xl font-black text-blue-600 tracking-tight">
                  {closingDateSummary.totalPaid.toLocaleString()} <span className="text-xs font-bold font-sans text-blue-700/60">đ</span>
                </div>
                <div className="text-[10px] text-blue-600 font-medium mt-1 truncate">
                  Thực thu khi chốt
                </div>
              </div>
            </div>

            {/* Card 4: Remaining to collect */}
            <div className="bg-white border border-gray-200/90 hover:border-amber-300 p-3.5 sm:p-4 rounded-xl sm:rounded-2xl shadow-xs transition-all relative overflow-hidden flex flex-col justify-between group">
              <div className="flex items-center justify-between gap-1 mb-2">
                <span className="text-[11px] sm:text-xs font-bold text-gray-500 uppercase tracking-tight truncate" title="Chờ Thu (Giao/Trả)">
                  Chờ Thu (Giao/Trả)
                </span>
                <div className="w-7 h-7 rounded-lg bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                </div>
              </div>
              <div>
                <div className="font-mono text-xl sm:text-2xl font-black text-amber-600 tracking-tight">
                  {closingDateSummary.totalRemaining.toLocaleString()} <span className="text-xs font-bold font-sans text-amber-700/60">đ</span>
                </div>
                <div className="text-[10px] text-amber-600 font-medium mt-1 truncate">
                  Thu nốt khi trả máy
                </div>
              </div>
            </div>
          </div>

          {/* List of Contracts closed on that day */}
          <div className="bg-white border border-gray-200 rounded-xl sm:rounded-2xl p-3.5 sm:p-5 shadow-xs space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm sm:text-base font-black text-gray-900 flex items-center gap-2">
                  <ClipboardList className="w-4 h-4 text-orange-600" />
                  Danh Sách Đơn Chốt Ngày {formatDMY(closingDate)}
                </h4>
                <p className="text-xs text-gray-500">
                  Chi tiết từng hợp đồng ký mới trong ngày và tiến độ thanh toán.
                </p>
              </div>

              {/* Search box if there are contracts */}
              {contractsClosedOnDate.length > 0 && (
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={dailyContractSearch}
                    onChange={(e) => setDailyContractSearch(e.target.value)}
                    placeholder="Tìm mã đơn, khách, SĐT, máy..."
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-gray-50 border border-gray-250 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/50 text-gray-900 placeholder-gray-400 font-medium"
                  />
                  {dailyContractSearch && (
                    <button
                      type="button"
                      onClick={() => setDailyContractSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 rounded-full hover:bg-gray-200 transition cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* List / Cards */}
            {contractsClosedOnDate.length === 0 ? (
              <div className="p-8 sm:p-12 text-center bg-gray-50/50 rounded-xl border border-dashed border-gray-250 select-none space-y-2.5">
                <div className="w-12 h-12 rounded-full bg-orange-100 text-orange-600 flex items-center justify-center mx-auto">
                  <Calendar className="w-6 h-6" />
                </div>
                <h5 className="text-sm font-bold text-gray-800">
                  Chưa có đơn thuê nào được chốt trong ngày {formatDMY(closingDate)}
                </h5>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  Hợp đồng tạo mới trong ngày này sẽ tự động xuất hiện tại đây để bạn theo dõi doanh số chốt đơn.
                </p>
                <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                  {closingDate !== todayStr && (
                    <button
                      type="button"
                      onClick={() => setClosingDate(todayStr)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-orange-600 text-white rounded-lg text-xs font-bold hover:bg-orange-700 transition cursor-pointer shadow-3xs"
                    >
                      <span>⚡ Xem ngày Hôm nay</span>
                    </button>
                  )}
                  {latestContractDate && latestContractDate !== closingDate && (
                    <button
                      type="button"
                      onClick={() => setClosingDate(latestContractDate)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 text-gray-800 hover:bg-gray-200 border border-gray-300 rounded-lg text-xs font-bold transition cursor-pointer shadow-3xs"
                    >
                      <span>🔥 Xem ngày có đơn gần nhất ({formatDMY(latestContractDate)})</span>
                    </button>
                  )}
                </div>
              </div>
            ) : filteredDailyContracts.length === 0 ? (
              <div className="p-6 text-center text-xs text-gray-500 italic">
                Không tìm thấy đơn nào khớp với từ khóa "{dailyContractSearch}".
              </div>
            ) : (
              <div className="space-y-3">
                {filteredDailyContracts.map((c) => {
                  const fullTotal = (c.totalPrice || 0) + (c.extraFee || 0);
                  const paid = c.paidAmount || 0;
                  const remaining = Math.max(0, fullTotal - paid);
                  const createdTime = getContractCreatedTime(c);

                  let statusBadge = (
                    <span className="bg-gray-100 text-gray-700 text-[10px] font-bold px-2 py-0.5 rounded-full border border-gray-200">
                      {c.status}
                    </span>
                  );
                  if (c.status === 'Completed') {
                    statusBadge = (
                      <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Check className="w-3 h-3 stroke-[3]" /> Hoàn tất
                      </span>
                    );
                  } else if (c.status === 'Active') {
                    statusBadge = (
                      <span className="bg-blue-50 text-blue-700 border border-blue-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                        Đang thuê
                      </span>
                    );
                  } else if (c.status === 'Pending') {
                    if (paid >= (c.totalPrice || 0) * 0.5 && (c.totalPrice || 0) > 0) {
                      statusBadge = (
                        <span className="bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                          Đã cọc 50%
                        </span>
                      );
                    } else {
                      statusBadge = (
                        <span className="bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-bold px-2 py-0.5 rounded-full">
                          Chờ cọc
                        </span>
                      );
                    }
                  }

                  return (
                    <div
                      key={c.id}
                      className="border border-gray-200 rounded-xl p-3 sm:p-4 hover:border-orange-300 hover:shadow-xs transition-all bg-white space-y-2.5"
                    >
                      {/* Top row */}
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-black text-xs sm:text-sm text-orange-700 bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-lg shadow-3xs">
                            {c.contractCode}
                          </span>
                          {createdTime && (
                            <span className="text-[10px] text-gray-500 font-mono flex items-center gap-1">
                              <Clock className="w-3 h-3 text-gray-400" />
                              {createdTime}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {statusBadge}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedReceiptContract(c);
                              setShowReceiptModal(true);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-orange-50 hover:bg-orange-100 text-orange-700 rounded-lg text-xs font-bold transition border border-orange-200 cursor-pointer shadow-3xs"
                            title="Xem hóa đơn / Phiếu K57"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>Hóa đơn</span>
                          </button>
                        </div>
                      </div>

                      {/* Info grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 text-xs text-gray-700 pt-1 border-t border-gray-100">
                        {/* Customer */}
                        <div className="space-y-0.5">
                          <span className="text-[10px] font-bold text-gray-400 uppercase block">Khách hàng</span>
                          <span className="font-black text-gray-900 block truncate">{c.customerName}</span>
                          <a
                            href={`tel:${c.customerPhone}`}
                            className="inline-flex items-center gap-1 text-orange-600 font-mono font-bold hover:underline"
                          >
                            <Phone className="w-3 h-3" />
                            <span>{c.customerPhone}</span>
                          </a>
                        </div>

                        {/* Equipment */}
                        <div className="space-y-0.5">
                          <span className="text-[10px] font-bold text-gray-400 uppercase block">Thiết bị thuê</span>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {(c.items || []).map((item, idx) => (
                              <span
                                key={idx}
                                className="bg-gray-100 text-gray-800 text-[11px] font-bold px-1.5 py-0.5 rounded inline-flex items-center gap-1"
                              >
                                <CameraIcon className="w-3 h-3 text-orange-600" />
                                <span>{item.cameraName}</span>
                                {item.quantity > 1 && <span className="text-gray-500 font-mono">x{item.quantity}</span>}
                              </span>
                            ))}
                          </div>
                          {c.customerDocNote && (
                            <span className="text-[10px] text-gray-500 italic block truncate">
                              Thế chấp: {c.customerDocNote}
                            </span>
                          )}
                        </div>

                        {/* Duration */}
                        <div className="space-y-0.5 sm:col-span-2 md:col-span-1">
                          <span className="text-[10px] font-bold text-gray-400 uppercase block">Thời gian thuê</span>
                          <span className="font-medium text-gray-800 block">
                            {c.is6Hours
                              ? `Thuê 6h (${c.startTime || '08:00'} - ${c.returnTime || '14:00'}) ngày ${formatDMY(c.startDate)}`
                              : `Từ ${formatDMY(c.startDate)} đến ${formatDMY(c.endDate)}`}
                          </span>
                        </div>
                      </div>

                      {/* Pricing strip */}
                      <div className="bg-gray-50 rounded-lg p-2 flex items-center justify-between flex-wrap gap-2 text-xs font-mono">
                        <div>
                          <span className="text-gray-500 text-[10px] block font-sans font-bold">Tổng doanh số đơn</span>
                          <span className="font-black text-gray-950 text-sm">{fullTotal.toLocaleString()} đ</span>
                        </div>
                        <div>
                          <span className="text-gray-500 text-[10px] block font-sans font-bold">Đã cọc / thu</span>
                          <span className="font-bold text-blue-700">{paid.toLocaleString()} đ</span>
                        </div>
                        <div>
                          <span className="text-gray-500 text-[10px] block font-sans font-bold">Còn lại khi trả</span>
                          <span className={`font-black ${remaining > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {remaining > 0 ? `${remaining.toLocaleString()} đ` : 'Đã thanh toán đủ'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : dashboardViewMode === 'consignment' ? (
        <div className="space-y-4 sm:space-y-5 animate-fade-in">
          {/* Bộ lọc riêng cho Đối Soát Ký Gửi */}
          <div className="bg-white border border-violet-200/80 p-3 sm:p-4 rounded-xl sm:rounded-2xl shadow-xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              {/* Ô tìm kiếm */}
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-violet-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={consignmentSearch}
                  onChange={(e) => setConsignmentSearch(e.target.value)}
                  placeholder="Tìm tên chủ máy, SĐT, mã đơn, tên máy, khách..."
                  className="w-full pl-9 pr-8 py-2 text-xs sm:text-sm bg-gray-50 focus:bg-white border border-gray-200 focus:border-violet-400 rounded-xl focus:outline-none focus:ring-2 focus:ring-violet-500/20 text-gray-800"
                />
                {consignmentSearch && (
                  <button
                    type="button"
                    onClick={() => setConsignmentSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Lọc trạng thái thanh toán */}
              <div className="grid grid-cols-3 sm:flex items-center gap-1.5 shrink-0">
                {[
                  { id: 'all' as const, label: 'Tất cả', count: consignmentGroups.length },
                  { id: 'unsettled' as const, label: 'Còn nợ', count: consignmentGroups.filter(g => g.unsettledPayout > 0).length },
                  { id: 'settled' as const, label: 'Đã trả đủ', count: consignmentGroups.filter(g => g.unsettledPayout <= 0).length }
                ].map(st => {
                  const active = consignmentStatusFilter === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setConsignmentStatusFilter(st.id)}
                      className={`px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold border transition cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
                        active
                          ? st.id === 'unsettled'
                            ? 'bg-amber-500 border-amber-500 text-white shadow-xs'
                            : st.id === 'settled'
                              ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                              : 'bg-violet-600 border-violet-600 text-white shadow-xs'
                          : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      <span>{st.label}</span>
                      <span className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-extrabold ${
                        active ? 'bg-white/25 text-white' : 'bg-gray-200/80 text-gray-600'
                      }`}>
                        {st.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lọc khoảng thời gian */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap pt-2 border-t border-gray-100">
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mr-1 whitespace-nowrap shrink-0">
                Thời gian:
              </span>
              {[
                { id: 'all', label: 'Tất cả' },
                { id: 'today', label: 'Hôm nay' },
                { id: 'this-week', label: 'Tuần này' },
                { id: 'this-month', label: 'Tháng này' },
                { id: 'last-month', label: 'Tháng trước' },
                { id: 'custom', label: 'Tùy chỉnh ngày' }
              ].map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTimeframe(t.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer whitespace-nowrap shrink-0 border ${
                    timeframe === t.id
                      ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                      : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              {timeframe === 'custom' && (
                <div className="flex items-center gap-1.5 ml-1 shrink-0">
                  <input
                    type="date"
                    value={customStart}
                    onChange={(e) => setCustomStart(e.target.value)}
                    className="border border-gray-200 rounded-lg px-2 py-1 text-[11px] font-mono bg-white"
                  />
                  <span className="text-gray-400 text-xs">→</span>
                  <input
                    type="date"
                    value={customEnd}
                    onChange={(e) => setCustomEnd(e.target.value)}
                    className="border border-gray-200 rounded-lg px-2 py-1 text-[11px] font-mono bg-white"
                  />
                </div>
              )}
            </div>
          </div>

          {filteredConsignmentGroups.length === 0 ? (
            <div className="bg-white border border-violet-200/80 p-8 rounded-2xl text-center space-y-2 shadow-xs">
              <Users className="w-10 h-10 text-violet-300 mx-auto" />
              <h3 className="text-sm sm:text-base font-bold text-gray-800">
                {consignmentGroups.length === 0
                  ? `Chưa có đơn ký gửi / thuê ngoài nào (${dateRange.label})`
                  : 'Không tìm thấy nhóm đối soát nào khớp bộ lọc'}
              </h3>
              <p className="text-xs text-gray-500">
                {consignmentGroups.length === 0
                  ? 'Khi lên đơn có chọn máy ký gửi hoặc bấm "+ Thêm máy thuê ngoài", số liệu đối soát sẽ tự động hiện tại đây.'
                  : 'Thử đổi từ khóa tìm kiếm, trạng thái thanh toán hoặc khoảng thời gian.'}
              </p>
              {(consignmentSearch || consignmentStatusFilter !== 'all' || timeframe !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setConsignmentSearch('');
                    setConsignmentStatusFilter('all');
                    setTimeframe('all');
                  }}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-violet-50 text-violet-700 border border-violet-200 text-xs font-bold hover:bg-violet-100 cursor-pointer"
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white border border-violet-200/80 p-3 sm:p-6 rounded-xl sm:rounded-2xl shadow-xs space-y-3.5 sm:space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 pb-3 border-b border-violet-100">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <Users className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-violet-600 shrink-0" />
                    <h3 className="text-sm sm:text-lg font-black text-gray-900 tracking-tight truncate">
                      Đối Soát Ký Gửi / Thuê Ngoài ({dateRange.label})
                    </h3>
                  </div>
                  <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5 leading-snug">
                    Đang hiển thị {filteredConsignmentGroups.length} chủ máy / nơi thuê.
                  </p>
                </div>
                <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
                  <div className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-violet-50 border border-violet-200 text-[11px] sm:text-xs font-bold text-violet-800 whitespace-nowrap flex items-center justify-between sm:justify-start gap-1">
                    <span>Tổng chia chủ:</span>
                    <span className="font-mono font-black">{filteredConsignmentTotals.totalOwnerPayout.toLocaleString('vi-VN')}đ</span>
                  </div>
                  <div className="px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] sm:text-xs font-bold text-emerald-800 whitespace-nowrap flex items-center justify-between sm:justify-start gap-1">
                    <span>Tiệm giữ:</span>
                    <span className="font-mono font-black">{filteredConsignmentTotals.totalShopNet.toLocaleString('vi-VN')}đ</span>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                {filteredConsignmentGroups.map(group => {
                  const isExpanded = expandedOwnerKey === group.ownerKey;
                  const unsettledIds = Array.from(
                    new Set<string>(group.lines.filter(l => !l.ownerSettled).map(l => l.contractId))
                  );
                  const allIds = Array.from(new Set<string>(group.lines.map(l => l.contractId)));

                  return (
                    <div key={group.ownerKey} className="border border-gray-200 rounded-xl overflow-hidden bg-gray-50/40">
                      <div className="p-3 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white">
                        <div className="min-w-0 space-y-2 lg:space-y-1">
                          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
                            {editingOwnerKey === group.ownerKey && onRenameConsignmentOwner ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  if (editingOwnerName.trim()) {
                                    onRenameConsignmentOwner(allIds, group.ownerName, editingOwnerName.trim());
                                  }
                                  setEditingOwnerKey(null);
                                }}
                                className="inline-flex items-center gap-1.5"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingOwnerName}
                                  onChange={(e) => setEditingOwnerName(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') setEditingOwnerKey(null);
                                  }}
                                  onFocus={(e) => e.target.select()}
                                  className="w-36 sm:w-44 px-2 py-1 text-xs sm:text-sm font-bold border border-violet-400 rounded-lg bg-violet-50 text-gray-900 focus:outline-none focus:ring-1 focus:ring-violet-500"
                                  placeholder="Nhập tên mới"
                                />
                                <button
                                  type="submit"
                                  className="px-2 py-1 rounded-lg bg-violet-600 text-white text-xs font-bold hover:bg-violet-700 cursor-pointer whitespace-nowrap"
                                >
                                  Lưu
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingOwnerKey(null)}
                                  className="px-2 py-1 rounded-lg bg-gray-100 text-gray-600 text-xs font-bold hover:bg-gray-200 cursor-pointer whitespace-nowrap"
                                >
                                  Hủy
                                </button>
                              </form>
                            ) : (
                              <div className="inline-flex items-center gap-1 min-w-0 max-w-full">
                                <span className="font-black text-sm sm:text-base text-gray-900 truncate">{group.ownerName}</span>
                                {onRenameConsignmentOwner && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingOwnerKey(group.ownerKey);
                                      setEditingOwnerName(group.ownerName);
                                    }}
                                    className="text-[11px] text-violet-600 hover:text-violet-800 hover:bg-violet-50 px-1 py-0.5 rounded cursor-pointer transition shrink-0"
                                    title="Đổi tên chủ máy / nhóm đơn"
                                  >
                                    ✎
                                  </button>
                                )}
                              </div>
                            )}
                            {editingPhoneKey === group.ownerKey && onUpdateConsignmentOwnerPhone ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  onUpdateConsignmentOwnerPhone(allIds, group.ownerKey, editingPhoneValue);
                                  setEditingPhoneKey(null);
                                }}
                                className="inline-flex items-center gap-1"
                              >
                                <input
                                  type="tel"
                                  autoFocus
                                  value={editingPhoneValue}
                                  onChange={(e) => setEditingPhoneValue(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') setEditingPhoneKey(null);
                                  }}
                                  onFocus={(e) => e.target.select()}
                                  className="w-28 sm:w-32 px-2 py-0.5 text-xs font-mono border border-violet-400 rounded-md bg-violet-50 text-gray-900 focus:outline-none focus:ring-1 focus:ring-violet-500"
                                  placeholder="Nhập SĐT..."
                                />
                                <button
                                  type="submit"
                                  className="px-2 py-0.5 rounded-md bg-violet-600 text-white text-[11px] font-bold hover:bg-violet-700 cursor-pointer whitespace-nowrap"
                                >
                                  Lưu
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingPhoneKey(null)}
                                  className="px-1.5 py-0.5 rounded-md bg-gray-100 text-gray-600 text-[11px] font-bold hover:bg-gray-200 cursor-pointer whitespace-nowrap"
                                >
                                  Hủy
                                </button>
                              </form>
                            ) : onUpdateConsignmentOwnerPhone ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPhoneKey(group.ownerKey);
                                  setEditingPhoneValue(group.ownerPhone || '');
                                }}
                                className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-mono text-gray-600 hover:text-violet-700 bg-gray-100 hover:bg-violet-50 px-2 py-0.5 rounded-md border border-transparent hover:border-violet-200 cursor-pointer transition whitespace-nowrap shrink-0"
                                title="Bấm để sửa / thêm SĐT chủ máy"
                              >
                                <span>{group.ownerPhone || '+ Thêm SĐT'}</span>
                                <span className="text-[10px] text-violet-500 font-sans">✎</span>
                              </button>
                            ) : (
                              group.ownerPhone && (
                                <span className="text-[11px] sm:text-xs font-mono text-gray-500 bg-gray-100 px-2 py-0.5 rounded-md whitespace-nowrap shrink-0">
                                  {group.ownerPhone}
                                </span>
                              )
                            )}
                            <span className="text-[11px] font-bold text-violet-700 bg-violet-50 px-2 py-0.5 rounded-full border border-violet-200 whitespace-nowrap shrink-0">
                              {group.contractCount} đơn
                            </span>
                          </div>

                          <div className="grid grid-cols-3 gap-1.5 sm:flex sm:items-center sm:gap-4 text-[11px] sm:text-xs text-gray-500 bg-gray-50/80 sm:bg-transparent p-2 sm:p-0 rounded-lg border border-gray-100 sm:border-0">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:gap-1 min-w-0">
                              <span className="text-[10px] sm:text-xs text-gray-400 sm:text-gray-500 whitespace-nowrap">Tổng thu:</span>
                              <strong className="font-mono text-gray-800 whitespace-nowrap truncate">{group.totalGrossRevenue.toLocaleString('vi-VN')}đ</strong>
                            </div>
                            <div className="flex flex-col sm:flex-row sm:items-center sm:gap-1 min-w-0">
                              <span className="text-[10px] sm:text-xs text-gray-400 sm:text-gray-500 whitespace-nowrap">Chủ nhận:</span>
                              <strong className="font-mono text-violet-700 whitespace-nowrap truncate">{group.totalOwnerPayout.toLocaleString('vi-VN')}đ</strong>
                            </div>
                            <div className="flex flex-col sm:flex-row sm:items-center sm:gap-1 min-w-0">
                              <span className="text-[10px] sm:text-xs text-gray-400 sm:text-gray-500 whitespace-nowrap">Tiệm giữ:</span>
                              <strong className={`font-mono whitespace-nowrap truncate ${group.totalShopNet < 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
                                {group.totalShopNet.toLocaleString('vi-VN')}đ
                              </strong>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 sm:gap-2 shrink-0">
                          {group.unsettledPayout > 0 ? (
                            <span className="px-2.5 py-1.5 sm:py-1 rounded-lg bg-amber-50 border border-amber-200 text-[11px] sm:text-xs font-black text-amber-800 font-mono whitespace-nowrap text-center">
                              Nợ: {group.unsettledPayout.toLocaleString('vi-VN')}đ
                            </span>
                          ) : (
                            <span className="px-2.5 py-1.5 sm:py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] sm:text-xs font-bold text-emerald-700 flex items-center justify-center gap-1 whitespace-nowrap">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> Đã trả đủ
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => handleCopyOwnerStatement(group)}
                            className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-[11px] sm:text-xs font-bold text-gray-700 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                            title="Copy bảng kê để gửi Zalo cho chủ máy"
                          >
                            <Copy className="w-3.5 h-3.5 shrink-0" />
                            <span>{copiedOwnerKey === group.ownerKey ? 'Đã copy!' : 'Copy Zalo'}</span>
                          </button>

                          {onMarkOwnerSettled && unsettledIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => onMarkOwnerSettled(unsettledIds, true)}
                              className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Check className="w-3.5 h-3.5 shrink-0" />
                              <span>Chốt đã trả</span>
                            </button>
                          )}

                          {onMarkOwnerSettled && unsettledIds.length === 0 && allIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => onMarkOwnerSettled(allIds, false)}
                              className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 text-gray-600 text-[11px] sm:text-xs font-bold cursor-pointer whitespace-nowrap text-center"
                            >
                              Hoàn tác
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setExpandedOwnerKey(isExpanded ? null : group.ownerKey)}
                            className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-[11px] sm:text-xs font-bold text-gray-700 cursor-pointer whitespace-nowrap text-center"
                          >
                            {isExpanded ? 'Thu gọn' : `Chi tiết (${group.lines.length})`}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="border-t border-gray-200">
                          {/* Mobile Card Layout */}
                          <div className="md:hidden divide-y divide-gray-200 bg-white">
                            {group.lines.map((line, i) => {
                              const nameKey = `name::${line.contractId}::${line.cameraId}::${i}`;
                              const rowKey = `${line.contractId}::${line.cameraId}::${i}`;
                              const dateText =
                                line.endDate && line.endDate !== line.startDate
                                  ? `${formatDMY(line.startDate)} → ${formatDMY(line.endDate)}`
                                  : formatDMY(line.startDate);
                              return (
                                <div key={`${line.contractId}-mob-${i}`} className="p-3 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-mono text-xs font-black text-gray-900 whitespace-nowrap">{line.contractCode}</span>
                                      <span className="font-mono text-[11px] text-gray-500 whitespace-nowrap truncate">{dateText}</span>
                                    </div>
                                    {onMarkOwnerSettled ? (
                                      <button
                                        type="button"
                                        onClick={() => onMarkOwnerSettled([line.contractId], !line.ownerSettled)}
                                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer border whitespace-nowrap shrink-0 ${
                                          line.ownerSettled
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-amber-50 text-amber-800 border-amber-200'
                                        }`}
                                      >
                                        {line.ownerSettled ? 'Đã trả' : 'Chưa trả'}
                                      </button>
                                    ) : (
                                      <span className="text-[10px] font-bold text-gray-500 whitespace-nowrap shrink-0">
                                        {line.ownerSettled ? 'Đã trả' : 'Chưa trả'}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <div className="min-w-0 flex-1 font-semibold text-gray-800">
                                      {editingItemNameKey === nameKey && onRenameConsignmentItem ? (
                                        <form
                                          onSubmit={(e) => {
                                            e.preventDefault();
                                            if (editingItemNameValue.trim()) {
                                              onRenameConsignmentItem(line.contractId, line.cameraId, editingItemNameValue.trim());
                                            }
                                            setEditingItemNameKey(null);
                                          }}
                                          className="inline-flex items-center gap-1 w-full"
                                        >
                                          <input
                                            type="text"
                                            autoFocus
                                            value={editingItemNameValue}
                                            onChange={(e) => setEditingItemNameValue(e.target.value)}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Escape') setEditingItemNameKey(null);
                                            }}
                                            onFocus={(e) => e.target.select()}
                                            className="flex-1 min-w-0 px-1.5 py-0.5 text-xs font-semibold border border-violet-400 rounded bg-violet-50 text-gray-900 focus:outline-none"
                                          />
                                          <button type="submit" className="px-2 py-0.5 rounded bg-violet-600 text-white text-[10px] font-bold whitespace-nowrap">
                                            Lưu
                                          </button>
                                        </form>
                                      ) : onRenameConsignmentItem ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingItemNameKey(nameKey);
                                            setEditingItemNameValue(line.cameraName);
                                          }}
                                          className="inline-flex items-center gap-1 max-w-full text-left cursor-pointer"
                                        >
                                          <span className="truncate">{line.cameraName}</span>
                                          <span className="text-[10px] text-violet-400 shrink-0">✎</span>
                                        </button>
                                      ) : (
                                        <span className="truncate block">{line.cameraName}</span>
                                      )}
                                    </div>
                                    <span className="text-[11px] text-gray-500 truncate max-w-[40%] shrink-0">
                                      {line.customerName}
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-3 gap-1.5 bg-gray-50 rounded-lg p-2 border border-gray-100 text-[11px]">
                                    <div className="min-w-0">
                                      <span className="text-[9.5px] text-gray-400 block whitespace-nowrap">Thu món</span>
                                      <span className="font-mono font-bold text-gray-800 whitespace-nowrap block truncate">
                                        {line.allocatedRevenue.toLocaleString('vi-VN')}đ
                                      </span>
                                    </div>
                                    <div className="min-w-0 text-center">
                                      <span className="text-[9.5px] text-gray-400 block whitespace-nowrap">Tỷ lệ</span>
                                      <span className="font-mono font-bold text-violet-700 whitespace-nowrap block truncate">
                                        {line.ownerShareType === 'Fixed'
                                          ? `${line.ownerFixedAmount.toLocaleString('vi-VN')}đ`
                                          : `${line.ownerSharePercent}%`}
                                      </span>
                                    </div>
                                    <div className="min-w-0 text-right">
                                      <span className="text-[9.5px] text-gray-400 block whitespace-nowrap">Trả chủ</span>
                                      {editingLineKey === rowKey && onUpdateConsignmentItemPayout ? (
                                        <form
                                          onSubmit={(e) => {
                                            e.preventDefault();
                                            const rawNum = parseInt(editingLineAmount.replace(/\D/g, ''), 10);
                                            onUpdateConsignmentItemPayout(line.contractId, line.cameraId, isNaN(rawNum) ? 0 : rawNum);
                                            setEditingLineKey(null);
                                          }}
                                          className="inline-flex items-center justify-end gap-1"
                                        >
                                          <input
                                            type="text"
                                            inputMode="numeric"
                                            autoFocus
                                            value={editingLineAmount}
                                            onChange={(e) => setEditingLineAmount(e.target.value.replace(/\D/g, ''))}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Escape') setEditingLineKey(null);
                                            }}
                                            onFocus={(e) => e.target.select()}
                                            className="w-16 text-right px-1 py-0.5 text-[11px] font-mono font-bold border border-violet-400 rounded bg-violet-50 text-violet-900 focus:outline-none"
                                          />
                                          <button type="submit" className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9.5px] font-bold whitespace-nowrap">
                                            Lưu
                                          </button>
                                        </form>
                                      ) : onUpdateConsignmentItemPayout ? (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingLineKey(rowKey);
                                            setEditingLineAmount(String(line.ownerShareType === 'Fixed' ? line.ownerFixedAmount : line.ownerPayout));
                                          }}
                                          className="inline-flex items-center justify-end gap-0.5 font-mono font-black text-violet-700 whitespace-nowrap cursor-pointer"
                                        >
                                          <span>{line.ownerPayout.toLocaleString('vi-VN')}đ</span>
                                          <span className="text-[10px] text-violet-500 font-sans">✎</span>
                                        </button>
                                      ) : (
                                        <span className="font-mono font-black text-violet-700 whitespace-nowrap">
                                          {line.ownerPayout.toLocaleString('vi-VN')}đ
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          {/* Desktop Table Layout */}
                          <div className="hidden md:block overflow-x-auto">
                            <table className="w-full text-xs text-left">
                              <thead className="bg-gray-100/80 text-gray-600 uppercase text-[10px] font-bold">
                                <tr>
                                  <th className="py-2 px-3 whitespace-nowrap">Mã đơn</th>
                                  <th className="py-2 px-3 whitespace-nowrap">Thiết bị</th>
                                  <th className="py-2 px-3 whitespace-nowrap">Khách thuê</th>
                                  <th className="py-2 px-3 whitespace-nowrap">Ngày thuê</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">Doanh thu món</th>
                                  <th className="py-2 px-3 text-center whitespace-nowrap">Tỷ lệ</th>
                                  <th className="py-2 px-3 text-right whitespace-nowrap">Trả chủ máy</th>
                                  <th className="py-2 px-3 text-center whitespace-nowrap">Trạng thái</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-100 bg-white">
                                {group.lines.map((line, i) => (
                                  <tr key={`${line.contractId}-${i}`} className="hover:bg-gray-50/70">
                                    <td className="py-2 px-3 font-mono font-bold text-gray-800 whitespace-nowrap">{line.contractCode}</td>
                                    <td className="py-2 px-3 font-semibold text-gray-700 whitespace-nowrap">
                                      {(() => {
                                        const nameKey = `name::${line.contractId}::${line.cameraId}::${i}`;
                                        if (editingItemNameKey === nameKey && onRenameConsignmentItem) {
                                          return (
                                            <form
                                              onSubmit={(e) => {
                                                e.preventDefault();
                                                if (editingItemNameValue.trim()) {
                                                  onRenameConsignmentItem(line.contractId, line.cameraId, editingItemNameValue.trim());
                                                }
                                                setEditingItemNameKey(null);
                                              }}
                                              className="inline-flex items-center gap-1"
                                            >
                                              <input
                                                type="text"
                                                autoFocus
                                                value={editingItemNameValue}
                                                onChange={(e) => setEditingItemNameValue(e.target.value)}
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Escape') setEditingItemNameKey(null);
                                                }}
                                                onFocus={(e) => e.target.select()}
                                                className="w-36 px-1.5 py-0.5 text-xs font-semibold border border-violet-400 rounded bg-violet-50 text-gray-900 focus:outline-none focus:ring-1 focus:ring-violet-500"
                                              />
                                              <button
                                                type="submit"
                                                className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[10px] font-bold hover:bg-violet-700 cursor-pointer whitespace-nowrap"
                                              >
                                                Lưu
                                              </button>
                                            </form>
                                          );
                                        }
                                        return onRenameConsignmentItem ? (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingItemNameKey(nameKey);
                                              setEditingItemNameValue(line.cameraName);
                                            }}
                                            className="inline-flex items-center gap-1 hover:text-violet-700 cursor-pointer text-left"
                                            title="Bấm để đổi tên máy trên đơn này"
                                          >
                                            <span>{line.cameraName}</span>
                                            <span className="text-[10px] text-violet-400">✎</span>
                                          </button>
                                        ) : (
                                          <span>{line.cameraName}</span>
                                        );
                                      })()}
                                    </td>
                                    <td className="py-2 px-3 text-gray-600 whitespace-nowrap">{line.customerName}</td>
                                    <td className="py-2 px-3 font-mono text-gray-500 whitespace-nowrap">
                                      {line.endDate && line.endDate !== line.startDate
                                        ? `${formatDMY(line.startDate)} → ${formatDMY(line.endDate)}`
                                        : formatDMY(line.startDate)}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono text-gray-700 whitespace-nowrap">{line.allocatedRevenue.toLocaleString('vi-VN')}đ</td>
                                    <td className="py-2 px-3 text-center font-mono font-bold text-violet-700 whitespace-nowrap">
                                      {line.ownerShareType === 'Fixed'
                                        ? `${line.ownerFixedAmount.toLocaleString('vi-VN')}đ/đơn`
                                        : `${line.ownerSharePercent}%`}
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono font-black text-violet-700 whitespace-nowrap">
                                      {(() => {
                                        const rowKey = `${line.contractId}::${line.cameraId}::${i}`;
                                        if (editingLineKey === rowKey && onUpdateConsignmentItemPayout) {
                                          return (
                                            <form
                                              onSubmit={(e) => {
                                                e.preventDefault();
                                                const rawNum = parseInt(editingLineAmount.replace(/\D/g, ''), 10);
                                                onUpdateConsignmentItemPayout(
                                                  line.contractId,
                                                  line.cameraId,
                                                  isNaN(rawNum) ? 0 : rawNum
                                                );
                                                setEditingLineKey(null);
                                              }}
                                              className="inline-flex items-center justify-end gap-1"
                                            >
                                              <input
                                                type="text"
                                                inputMode="numeric"
                                                autoFocus
                                                value={editingLineAmount}
                                                onChange={(e) => setEditingLineAmount(e.target.value.replace(/\D/g, ''))}
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Escape') setEditingLineKey(null);
                                                }}
                                                onFocus={(e) => e.target.select()}
                                                className="w-24 text-right px-1.5 py-0.5 text-xs font-mono font-bold border border-violet-400 rounded bg-violet-50 text-violet-900 focus:outline-none focus:ring-1 focus:ring-violet-500"
                                                placeholder="0"
                                              />
                                              <button
                                                type="submit"
                                                className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[10px] font-bold hover:bg-violet-700 cursor-pointer whitespace-nowrap"
                                              >
                                                Lưu
                                              </button>
                                            </form>
                                          );
                                        }
                                        return onUpdateConsignmentItemPayout ? (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingLineKey(rowKey);
                                              setEditingLineAmount(String(line.ownerShareType === 'Fixed' ? line.ownerFixedAmount : line.ownerPayout));
                                            }}
                                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-violet-50 border border-transparent hover:border-violet-200 transition cursor-pointer"
                                            title="Bấm để sửa số tiền trả chủ máy / thuê ngoài riêng cho đơn này"
                                          >
                                            <span>{line.ownerPayout.toLocaleString('vi-VN')}đ</span>
                                            <span className="text-[10px] text-violet-500 font-sans font-semibold">✎</span>
                                          </button>
                                        ) : (
                                          <span>{line.ownerPayout.toLocaleString('vi-VN')}đ</span>
                                        );
                                      })()}
                                    </td>
                                    <td className="py-2 px-3 text-center whitespace-nowrap">
                                      {onMarkOwnerSettled ? (
                                        <button
                                          type="button"
                                          onClick={() => onMarkOwnerSettled([line.contractId], !line.ownerSettled)}
                                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer border whitespace-nowrap ${
                                            line.ownerSettled
                                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                              : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                          }`}
                                        >
                                          {line.ownerSettled ? 'Đã trả' : 'Chưa trả'}
                                        </button>
                                      ) : (
                                        <span className="text-[10px] font-bold text-gray-500 whitespace-nowrap">
                                          {line.ownerSettled ? 'Đã trả' : 'Chưa trả'}
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4 sm:space-y-6">
      {/* Timeframe selector card */}
      <div className="bg-white border border-gray-200 p-3 sm:p-5 rounded-xl sm:rounded-2xl shadow-xs space-y-3 sm:space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-2.5">
            <span className="p-1.5 sm:p-2 bg-orange-50 rounded-lg sm:rounded-xl text-orange-600 shrink-0">
              <Calendar className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
            </span>
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-black text-gray-900 tracking-tight truncate">
                Bộ Lọc Khoảng Thời Gian Báo Cáo
              </h3>
              <p className="text-xs text-gray-500 truncate leading-normal">
                Xem thống kê thu chi theo tuần, tháng, quý, cả năm hoặc tùy chọn.
              </p>
            </div>
          </div>
          
          {/* Active filter badge */}
          <div className="bg-orange-50 border border-orange-200 text-orange-800 px-2.5 py-1 rounded-lg sm:rounded-xl text-[10.5px] sm:text-xs font-black flex items-center gap-1.5 self-start sm:self-auto max-w-full">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-orange-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-orange-600"></span>
            </span>
            <span className="truncate">Đang lọc: <span className="text-orange-700 font-black">{dateRange.label}</span></span>
          </div>
        </div>

        {/* Quick Filters Options Buttons - Horizontal Touch Scroll for Mobile */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-3 px-3 sm:mx-0 sm:px-0 sm:flex-wrap scrollbar-none select-none">
          {timeframe.startsWith('month-') && selectedMonth !== null && (
            <button
              type="button"
              onClick={() => handleTimeframeSelect(`month-${selectedMonth}`)}
              className="px-3 py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-black border transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-sm bg-orange-600 text-white border-orange-600 ring-2 ring-orange-400/40"
            >
              📅 Tháng {String(selectedMonth).padStart(2, '0')}/{selectedYear}
            </button>
          )}
          {[
            { id: 'all', label: '🗓️ Tất cả' },
            { id: 'today', label: '⚡ Hôm nay' },
            { id: 'this-week', label: '📅 Tuần này' },
            { id: 'last-week', label: '⏮️ Tuần trước' },
            { id: 'this-month', label: '📈 Tháng này' },
            { id: 'last-month', label: '📦 Tháng trước' },
            { id: 'this-quarter', label: '💎 Quý này' },
            { id: 'this-year', label: `📅 Cả năm ${selectedYear}` },
            { id: 'custom', label: '⚙️ Tùy chỉnh ngày' }
          ].map((btn) => {
            const isActive = timeframe === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => handleTimeframeSelect(btn.id)}
                className={`px-3 py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold border transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
                  isActive
                    ? 'bg-orange-600 text-white border-orange-600 ring-2 ring-orange-400/40 shadow-sm font-black'
                    : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-100 hover:text-gray-950 font-bold'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>

        {/* Custom Range Input fields */}
        {timeframe === 'custom' && (
          <div className="bg-gray-50 rounded-xl p-3 sm:p-3.5 border border-dashed border-gray-300 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 sm:gap-3 animate-fade-in">
            <div className="space-y-1">
              <label className="text-[10px] font-extrabold text-gray-500 uppercase block">Từ ngày</label>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="w-full bg-white border border-gray-300 rounded-lg py-1.5 px-2.5 font-mono text-xs focus:ring-2 focus:ring-orange-500 font-bold cursor-pointer text-gray-800"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-extrabold text-gray-500 uppercase block">Đến ngày</label>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="w-full bg-white border border-gray-300 rounded-lg py-1.5 px-2.5 font-mono text-xs focus:ring-2 focus:ring-orange-500 font-bold cursor-pointer text-gray-800"
              />
            </div>
            <div className="flex items-end gap-2 sm:col-span-2 md:col-span-1">
              <button
                type="button"
                onClick={() => {
                  setCustomStart(`${selectedYear}-01-01`);
                  setCustomEnd(`${selectedYear}-12-31`);
                }}
                className="bg-orange-100 border border-orange-300 text-orange-900 hover:bg-orange-200 transition text-xs font-bold py-1.5 px-3 rounded-lg flex-1 text-center cursor-pointer"
              >
                Đặt nhanh Năm {selectedYear}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomStart('');
                  setCustomEnd('');
                }}
                className="text-gray-700 font-bold bg-white hover:bg-gray-100 border border-gray-300 py-1.5 px-3 rounded-lg text-xs cursor-pointer"
              >
                Đặt lại
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Financial KPIs Cards Grid - Highly optimized for Mobile */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
        {/* Card 1: Total Revenue */}
        <div
          onClick={() => setKpiDetailModal('revenue')}
          className="bg-white border border-gray-200 p-2.5 sm:p-5 rounded-xl sm:rounded-2xl shadow-xs flex items-center gap-2 sm:gap-4 hover:shadow-md hover:border-orange-300 hover:ring-2 hover:ring-orange-200/50 transition-all cursor-pointer group"
          title="Bấm để xem chi tiết các đơn tạo doanh thu"
        >
          <div className="p-2 sm:p-3.5 rounded-lg sm:rounded-xl bg-orange-50 text-orange-600 shrink-0 group-hover:scale-105 transition-transform">
            <DollarSign className="w-4 h-4 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-gray-500 text-[9px] sm:text-xs font-bold block uppercase tracking-wider truncate">
                {financials.totalOwnerPayout > 0 ? 'Doanh Thu Tiệm Nhận' : 'Tổng Doanh Thu'}
              </span>
              <span className="text-[8px] sm:text-[9px] text-orange-600 bg-orange-50 px-1 py-0.2 rounded font-black hidden sm:inline-block shrink-0">Chi tiết ➔</span>
            </div>
            <span className="font-mono text-xs sm:text-xl font-black text-gray-900 block truncate mt-0.5">
              {(financials.totalOwnerPayout > 0 ? financials.shopNetRevenue : financials.totalRevenue).toLocaleString()} đ
            </span>
            <span className="text-[9px] sm:text-[10px] text-green-600 font-bold block mt-0.5 truncate flex items-center gap-1">
              <span className="truncate">
                {financials.totalOwnerPayout > 0
                  ? `Tổng thu khách: ${financials.totalRevenue.toLocaleString()}đ • Chia chủ: ${financials.totalOwnerPayout.toLocaleString()}đ`
                  : financials.totalExtraFee > 0
                    ? `Thực thu (gồm +${financials.totalExtraFee.toLocaleString()}đ phụ phí)`
                    : 'Thực thu'}
              </span>
              <span className="text-gray-400 font-normal sm:hidden shrink-0">• Xem ➔</span>
            </span>
          </div>
        </div>

        {/* Card 2: Total Outstanding Receivables (Clickable to view debt details) */}
        <div 
          onClick={() => setShowReceivablesModal(true)}
          className="bg-white border border-gray-200 p-2.5 sm:p-5 rounded-xl sm:rounded-2xl shadow-xs flex items-center gap-2 sm:gap-4 hover:shadow-md hover:border-rose-300 hover:ring-2 hover:ring-rose-200/50 transition-all cursor-pointer group"
          title="Bấm để xem danh sách khách hàng và đơn thuê còn nợ tiền"
        >
          <div className="p-2 sm:p-3.5 rounded-lg sm:rounded-xl bg-rose-50 text-rose-600 shrink-0 group-hover:scale-105 transition-transform">
            <Landmark className="w-4 h-4 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between">
              <span className="text-gray-500 text-[9px] sm:text-xs font-bold block uppercase tracking-wider truncate">Dư Nợ Chưa Thu</span>
              <span className="text-[8px] sm:text-[9px] text-rose-600 bg-rose-50 px-1 py-0.2 rounded font-black hidden sm:inline-block">Chi tiết ➔</span>
            </div>
            <span className="font-mono text-xs sm:text-xl font-black text-rose-700 block truncate mt-0.5">{financials.totalReceivables.toLocaleString()} đ</span>
            <span className="text-[9px] sm:text-[10px] text-rose-600 font-bold block mt-0.5 truncate flex items-center gap-1">
              <span>{receivableContracts.length} đơn nợ</span>
              <span className="text-gray-400 font-normal sm:hidden">• Xem ➔</span>
            </span>
          </div>
        </div>

        {/* Card 3: Total Expenses */}
        <div
          onClick={() => setKpiDetailModal('expenses')}
          className="bg-white border border-gray-200 p-2.5 sm:p-5 rounded-xl sm:rounded-2xl shadow-xs flex items-center gap-2 sm:gap-4 hover:shadow-md hover:border-rose-300 hover:ring-2 hover:ring-rose-200/50 transition-all cursor-pointer group"
          title="Bấm để xem chi tiết các khoản chi phí kho"
        >
          <div className="p-2 sm:p-3.5 rounded-lg sm:rounded-xl bg-rose-50 text-rose-600 shrink-0 group-hover:scale-105 transition-transform">
            <TrendingDown className="w-4 h-4 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-gray-500 text-[9px] sm:text-xs font-bold block uppercase tracking-wider truncate">Tổng Chi Phí Kho</span>
              <span className="text-[8px] sm:text-[9px] text-rose-600 bg-rose-50 px-1 py-0.2 rounded font-black hidden sm:inline-block shrink-0">Chi tiết ➔</span>
            </div>
            <span className="font-mono text-xs sm:text-xl font-black text-gray-900 block truncate mt-0.5">{financials.totalExpenses.toLocaleString()} đ</span>
            <span className="text-[9px] sm:text-[10px] text-rose-600 font-bold mt-0.5 truncate flex items-center gap-1">
              <span className="truncate">{filteredExpenses.length} khoản chi • Bảo dưỡng & máy</span>
              <span className="text-gray-400 font-normal sm:hidden shrink-0">• Xem ➔</span>
            </span>
          </div>
        </div>

        {/* Card 4: Net Profits */}
        <div
          onClick={() => setKpiDetailModal('profit')}
          className="bg-white border border-gray-200 p-2.5 sm:p-5 rounded-xl sm:rounded-2xl shadow-xs flex items-center gap-2 sm:gap-4 hover:shadow-md hover:border-indigo-300 hover:ring-2 hover:ring-indigo-200/50 transition-all cursor-pointer group"
          title="Bấm để xem bảng phân tích Lợi Nhuận Thuần"
        >
          <div className={`p-2 sm:p-3.5 rounded-lg sm:rounded-xl shrink-0 group-hover:scale-105 transition-transform ${financials.netProfit >= 0 ? 'bg-indigo-50 text-indigo-600' : 'bg-red-50 text-red-600'}`}>
            <TrendingUp className="w-4 h-4 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <span className="text-gray-500 text-[9px] sm:text-xs font-bold block uppercase tracking-wider truncate font-sans">Lợi Nhuận Thuần</span>
              <span className="text-[8px] sm:text-[9px] text-indigo-600 bg-indigo-50 px-1 py-0.2 rounded font-black hidden sm:inline-block shrink-0">Chi tiết ➔</span>
            </div>
            <span className="font-mono text-xs sm:text-xl font-black text-gray-900 block truncate mt-0.5">{(financials.netProfit).toLocaleString()} đ</span>
            <span className="text-[9px] sm:text-[10px] text-indigo-600 font-bold mt-0.5 truncate flex items-center gap-1">
              <span className="truncate">{financials.totalOwnerPayout > 0 ? 'Đã trừ chia chủ & chi phí' : 'Tạm tính ròng'}</span>
              <span className="text-gray-400 font-normal sm:hidden shrink-0">• Xem ➔</span>
            </span>
          </div>
        </div>
      </div>

      {/* Long-Term Monthly Analytics Chart & Equipment widgets */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
        {/* Full 12-Month SVG Chart with Year Navigation */}
        <div className="bg-white border border-gray-200 p-3.5 sm:p-6 rounded-xl sm:rounded-2xl shadow-xs lg:col-span-2 space-y-3 sm:space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2 border-b border-gray-100">
            <div>
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-orange-600 shrink-0" />
                <h3 className="text-base sm:text-lg font-black text-gray-900 tracking-tight">Thống Kê Thu Chi (Theo Tháng)</h3>
              </div>
              <p className="text-xs text-gray-500 leading-normal mt-0.5">
                Báo cáo thu chi toàn bộ 12 tháng năm {selectedYear}. Bấm vào cột tháng để xem chi tiết.
              </p>
            </div>

            {/* Year Selector Control */}
            <div className="flex items-center justify-between sm:justify-start gap-1.5 bg-gray-100 border border-gray-300 p-1 rounded-xl select-none shadow-xs self-stretch sm:self-auto">
              <button
                type="button"
                onClick={handlePrevYear}
                className="p-1 sm:p-1.5 rounded-lg hover:bg-white text-gray-700 hover:text-gray-950 transition cursor-pointer"
                title="Xem năm trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1 px-2 py-0.5">
                <CalendarDays className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                <select
                  value={selectedYear}
                  onChange={(e) => {
                    setSelectedYear(parseInt(e.target.value, 10));
                    setSelectedMonth(null);
                  }}
                  className="bg-transparent font-black text-xs sm:text-sm text-gray-900 focus:outline-none cursor-pointer"
                >
                  {availableYears.map(yr => (
                    <option key={yr} value={yr}>Năm {yr}</option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleNextYear}
                className="p-1 sm:p-1.5 rounded-lg hover:bg-white text-gray-700 hover:text-gray-950 transition cursor-pointer"
                title="Xem năm sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Sub-header status badge */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 text-xs">
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <span className="text-[10px] sm:text-[11px] text-gray-600 font-bold">Thu {selectedYear}:</span>
              <span className="font-mono font-black text-orange-600 text-xs sm:text-sm">{yearTotals.totalRev.toLocaleString()}đ</span>
              <span className="text-gray-300">|</span>
              <span className="text-[10px] sm:text-[11px] text-gray-600 font-bold">Chi:</span>
              <span className="font-mono font-black text-rose-600 text-xs sm:text-sm">{yearTotals.totalExp.toLocaleString()}đ</span>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelectedMonth(null);
                setTimeframe('this-year');
              }}
              className={`text-[11px] sm:text-xs font-black px-2.5 sm:px-3 py-1 rounded-lg transition cursor-pointer shadow-xs self-start sm:self-auto ${
                selectedMonth === null 
                  ? 'bg-orange-600 text-white border border-orange-600 ring-2 ring-orange-300' 
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200 hover:text-gray-950 border border-gray-200'
              }`}
            >
              {selectedMonth === null ? `Đang xem: Cả năm ${selectedYear}` : '👁️ Xem cả năm'}
            </button>
          </div>

          {/* 12-Month Bar Chart Container */}
          <div className="h-56 sm:h-64 flex items-end justify-between px-0.5 sm:px-2 pt-4 pb-2 border-b border-gray-200 select-none bg-gray-50/80 rounded-xl overflow-x-auto gap-0.5 sm:gap-1">
            {yearMonthlyData.map((d) => {
              const revPercent = (d.revenue / chartMaxHeightValue) * 100;
              const expPercent = (d.expense / chartMaxHeightValue) * 100;
              const isSelected = selectedMonth === d.monthIndex;

              return (
                <div 
                  key={d.monthIndex} 
                  onClick={() => handleBarClick(d.monthIndex)}
                  className={`flex flex-col items-center gap-1 sm:gap-1.5 flex-1 min-w-[24px] sm:min-w-[40px] p-0.5 sm:p-1 rounded-lg sm:rounded-xl transition-all cursor-pointer border ${
                    isSelected 
                      ? 'bg-orange-100/90 border-orange-400 shadow-xs ring-2 ring-orange-500/30' 
                      : 'border-transparent hover:bg-gray-200/60'
                  }`}
                  title={`Click để xem chi tiết ${d.monthLabel}/${selectedYear}`}
                >
                  <div className="flex gap-0.5 sm:gap-1.5 items-end justify-center w-full h-34 sm:h-38">
                    {/* Revenue Bar */}
                    <div
                      className={`${d.revenue > 0 ? 'bg-orange-500 hover:bg-orange-600' : 'bg-gray-200'} transition-all w-2 sm:w-3 md:w-4 rounded-t-sm shadow-xs relative group cursor-pointer`}
                      style={{ height: `${Math.max(d.revenue > 0 ? 6 : 2, revPercent)}%` }}
                    >
                      {/* Tooltip */}
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full left-1/2 transform -translate-x-1/2 bg-gray-900 text-white font-mono text-[9px] sm:text-[10px] py-1 px-1.5 sm:px-2 rounded -translate-y-1.5 whitespace-nowrap z-20 pointer-events-none shadow-lg">
                        <span className="font-bold block text-orange-400">{d.monthLabel}</span>
                        <span>Thu: {d.revenue.toLocaleString()}đ</span>
                      </div>
                    </div>

                    {/* Expense Bar */}
                    <div
                      className={`${d.expense > 0 ? 'bg-rose-500 hover:bg-rose-600' : 'bg-gray-200'} transition-all w-2 sm:w-3 md:w-4 rounded-t-sm shadow-xs relative group cursor-pointer`}
                      style={{ height: `${Math.max(d.expense > 0 ? 6 : 2, expPercent)}%` }}
                    >
                      {/* Tooltip */}
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full left-1/2 transform -translate-x-1/2 bg-gray-900 text-white font-mono text-[9px] sm:text-[10px] py-1 px-1.5 sm:px-2 rounded -translate-y-1.5 whitespace-nowrap z-20 pointer-events-none shadow-lg">
                        <span className="font-bold block text-rose-400">{d.monthLabel}</span>
                        <span>Chi: {d.expense.toLocaleString()}đ</span>
                      </div>
                    </div>
                  </div>

                  {/* Month Label with Active Dot if has data */}
                  <div className="flex flex-col items-center">
                    <span className={`text-[9.5px] sm:text-xs font-black font-sans ${
                      isSelected 
                        ? 'text-orange-950 underline decoration-orange-600 decoration-2 font-black' 
                        : d.hasData ? 'text-gray-800' : 'text-gray-400'
                    }`}>
                      {d.shortLabel}
                    </span>
                    {d.hasData && (
                      <span className={`w-1 h-1 sm:w-1.5 sm:h-1.5 rounded-full ${isSelected ? 'bg-orange-600' : 'bg-indigo-600'} mt-0.5`}></span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Chart Legends */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-1.5 sm:gap-2 pt-1 text-[10.5px] sm:text-xs text-gray-500">
            <div className="flex items-center gap-3 sm:gap-4 font-medium">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-2 bg-orange-500 rounded-xs inline-block"></span>
                <span className="text-gray-700">Thu (Thực thu)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-2 bg-rose-500 rounded-xs inline-block"></span>
                <span className="text-gray-700">Khoản chi</span>
              </div>
            </div>

            <span className="text-[10px] sm:text-[11px] text-gray-500 font-medium italic">
              💡 Hiển thị 12 tháng năm {selectedYear}
            </span>
          </div>
        </div>

        {/* Hot gears leaderboard section */}
        <div className="bg-white border border-gray-200 p-3.5 sm:p-6 rounded-xl sm:rounded-2xl shadow-xs space-y-3 sm:space-y-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base sm:text-lg font-black text-gray-900 tracking-tight">Top Thiết Bị Sinh Lời</h3>
              <p className="text-xs text-gray-500 leading-normal">Nhấp để xem cụ thể các ngày cho thuê.</p>
            </div>
            <span className="text-[10px] sm:text-xs bg-orange-100 text-orange-900 border border-orange-300 px-2 py-0.5 rounded-full font-black">
              {topRentedComponents.length} máy
            </span>
          </div>

          <div className="space-y-2 flex-1 py-1">
            {topRentedComponents.length > 0 ? (
              topRentedComponents.map((item) => (
                <div 
                  key={item.cameraId} 
                  onClick={() => openCameraDetailModal(item)}
                  className="group flex justify-between items-center bg-gray-50 hover:bg-orange-50/70 p-2.5 sm:p-3 rounded-xl border border-gray-200 hover:border-orange-300 hover:shadow-xs transition-all cursor-pointer"
                  title={`Nhấp để xem chi tiết ngày thuê của ${item.cameraName}`}
                >
                  <div className="space-y-0.5 sm:space-y-1 max-w-[170px] min-w-0">
                    <div className="flex items-center gap-1.5">
                      <CameraIcon className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                      <h4 className="font-bold text-gray-900 text-xs truncate group-hover:text-orange-900" title={item.cameraName}>
                        {item.cameraName}
                      </h4>
                    </div>
                    <span className="text-[10px] text-gray-600 font-sans block font-medium truncate">
                      Doanh thu: <span className="font-bold text-orange-600 font-mono">{item.totalRevenue.toLocaleString()}đ</span> ({item.totalDays}n)
                    </span>
                  </div>

                  <div className="text-right shrink-0 flex items-center gap-1.5">
                    <span className="bg-orange-100 text-orange-900 text-[11px] font-black px-2 py-0.5 rounded-full font-sans whitespace-nowrap">
                      <span className="font-mono">{item.rentalCount}</span> lượt
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-gray-400 group-hover:text-orange-600 transition-transform" />
                  </div>
                </div>
              ))
            ) : (
              <p className="text-gray-400 text-xs font-medium italic text-center py-4">
                Chưa có dữ liệu thống kê thuê thực tế.
              </p>
            )}
          </div>

          <div className="bg-amber-50 border border-amber-200 p-2.5 sm:p-3 rounded-xl text-[11px] sm:text-xs text-amber-900 font-medium leading-relaxed">
            <span>💡 <b>Mẹo:</b> Chạm vào thiết bị để tra cứu ngày bàn giao, ngày trả và khách thuê tương ứng.</span>
          </div>
        </div>
      </div>

      {/* FULL EQUIPMENT REVENUE & SPECIFIC RENTAL DATES SECTION */}
      <div className="bg-white border border-gray-200 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 shadow-xs space-y-3 sm:space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-gray-100">
          <div>
            <div className="flex items-center gap-2">
              <CameraIcon className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-indigo-600 shrink-0" />
              <h3 className="text-base sm:text-lg font-black text-gray-900 tracking-tight">
                Chi Tiết Doanh Thu & Ngày Thuê Từng Thiết Bị
              </h3>
            </div>
            <p className="text-xs text-gray-500 leading-normal mt-0.5">
              Doanh thu thực thu, tổng số ngày khai thác và nhật ký ngày thuê chi tiết của từng máy/lens.
            </p>
          </div>

          {/* Search & Category Filter Controls */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 sm:w-52">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Tìm tên máy, mã serial..."
                value={equipmentSearch}
                onChange={(e) => setEquipmentSearch(e.target.value)}
                className="w-full pl-8 pr-2.5 py-1.5 bg-gray-50 border border-gray-300 rounded-lg text-xs font-semibold focus:ring-2 focus:ring-orange-500 focus:bg-white transition text-gray-800"
              />
            </div>

            <div className="flex gap-1 bg-gray-100 p-1 rounded-lg text-xs select-none shrink-0 justify-between sm:justify-start">
              {[
                { id: 'all', label: 'Tất cả' },
                { id: 'Body', label: 'Body Máy' },
                { id: 'Lens', label: 'Ống kính' }
              ].map((cat) => {
                const isCatActive = equipmentCategoryFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setEquipmentCategoryFilter(cat.id)}
                    className={`px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer shadow-xs flex-1 sm:flex-initial text-center ${
                      isCatActive
                        ? 'bg-orange-600 text-white font-black'
                        : 'text-gray-700 hover:text-gray-950 hover:bg-gray-200'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* MOBILE CARD VIEW: Rendered on mobile screens (<640px) */}
        <div className="grid grid-cols-1 gap-2.5 sm:hidden">
          {displayEquipmentList.length === 0 ? (
            <div className="text-center py-6 text-gray-400 italic text-xs bg-gray-50 rounded-xl border border-gray-200">
              Không tìm thấy thiết bị nào phù hợp.
            </div>
          ) : (
            paginatedEquipmentList.map((item) => {
              const latestBooking = item.bookings[0];
              return (
                <div
                  key={item.cameraId}
                  onClick={() => openCameraDetailModal(item)}
                  className="bg-white border border-gray-200 rounded-xl p-3 shadow-xs space-y-2.5 hover:border-orange-300 active:bg-orange-50/40 transition cursor-pointer"
                >
                  {/* Card Top: Image + Name + Category + Rate */}
                  <div className="flex items-start gap-2.5">
                    {item.image ? (
                      <img src={item.image} alt={item.cameraName} className="w-10 h-10 rounded-lg object-cover border border-gray-200 shrink-0" />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center font-bold text-sm shrink-0">
                        📷
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1">
                        <h4 className="font-extrabold text-gray-900 text-xs truncate">
                          {item.cameraName}
                        </h4>
                        <span className={`px-1.5 py-0.5 rounded text-[9px] font-black shrink-0 ${
                          item.category === 'Body' ? 'bg-blue-100 text-blue-800 border border-blue-200' :
                          item.category === 'Lens' ? 'bg-purple-100 text-purple-800 border border-purple-200' :
                          'bg-gray-200 text-gray-800'
                        }`}>
                          {item.category}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-gray-500 mt-0.5">
                        <span className="font-mono">SN: {item.serialNumber}</span>
                        <span className="font-mono font-bold text-gray-700">{item.dailyRate ? `${item.dailyRate.toLocaleString()}đ/ng` : '-'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Card Middle: Metrics Row */}
                  <div className="bg-slate-50 p-2 rounded-lg border border-gray-150 grid grid-cols-3 gap-1 text-center">
                    <div>
                      <span className="text-[9px] text-gray-400 uppercase font-bold block">Lượt thuê</span>
                      <span className="font-mono text-xs font-black text-gray-800">{item.rentalCount}</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-gray-400 uppercase font-bold block">Tổng ngày</span>
                      <span className="font-mono text-xs font-black text-gray-800">{item.totalDays}n</span>
                    </div>
                    <div>
                      <span className="text-[9px] text-gray-400 uppercase font-bold block">Doanh thu</span>
                      <span className="font-mono text-xs font-black text-orange-600 truncate block">
                        {item.totalRevenue.toLocaleString()}đ
                      </span>
                    </div>
                  </div>

                  {/* Card Bottom: Latest Rental + Action Button */}
                  <div className="flex items-center justify-between pt-1 border-t border-gray-100 gap-2">
                    <div className="min-w-0 flex-1">
                      {latestBooking ? (
                        <span className="text-[10px] text-gray-700 font-mono font-bold block truncate">
                          Gần nhất: {new Date(latestBooking.startDate).toLocaleDateString('vi-VN')}
                        </span>
                      ) : (
                        <span className="text-[10px] text-gray-400 italic">Chưa phát sinh thuê</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCameraDetailModal(item);
                      }}
                      className="bg-orange-50 hover:bg-orange-600 text-orange-700 hover:text-white border border-orange-200 px-2.5 py-1 rounded-lg text-[10.5px] font-black transition flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <span>Xem ngày ({item.bookings.length})</span>
                      <ChevronRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* DESKTOP TABLE VIEW: Rendered on tablet & desktop (>=640px) */}
        <div className="hidden sm:block overflow-x-auto rounded-xl border border-gray-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-100 text-gray-600 font-black uppercase text-[10px] tracking-wider border-b border-gray-200">
              <tr>
                <th className="py-3 px-4">Thiết bị</th>
                <th className="py-3 px-3 text-center">Phân loại</th>
                <th className="py-3 px-3 text-right">Đơn giá thuê</th>
                <th className="py-3 px-3 text-center">Lượt thuê</th>
                <th className="py-3 px-3 text-center">Tổng ngày phục vụ</th>
                <th className="py-3 px-3 text-right">Doanh thu thiết bị</th>
                <th className="py-3 px-3">Lần thuê gần nhất (Ngày thuê)</th>
                <th className="py-3 px-4 text-center">Chi tiết ngày</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-medium">
              {displayEquipmentList.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-gray-400 italic">
                    Không tìm thấy thiết bị nào phù hợp với bộ lọc tìm kiếm.
                  </td>
                </tr>
              ) : (
                paginatedEquipmentList.map((item) => {
                  const latestBooking = item.bookings[0];
                  return (
                    <tr 
                      key={item.cameraId}
                      onClick={() => openCameraDetailModal(item)}
                      className="hover:bg-orange-50/50 transition-colors cursor-pointer group"
                    >
                      {/* Name & Serial */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          {item.image ? (
                            <img src={item.image} alt={item.cameraName} className="w-8 h-8 rounded-lg object-cover border border-gray-200 shrink-0" />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-orange-100 text-orange-700 flex items-center justify-center font-bold text-xs shrink-0">
                              📷
                            </div>
                          )}
                          <div className="min-w-0">
                            <span className="font-extrabold text-gray-900 block truncate group-hover:text-orange-700">
                              {item.cameraName}
                            </span>
                            <span className="text-[10px] text-gray-500 font-mono block">
                              SN: {item.serialNumber}
                            </span>
                          </div>
                        </div>
                      </td>

                      {/* Category */}
                      <td className="py-3 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-black ${
                          item.category === 'Body' ? 'bg-blue-100 text-blue-800 border border-blue-200' :
                          item.category === 'Lens' ? 'bg-purple-100 text-purple-800 border border-purple-200' :
                          'bg-gray-200 text-gray-800'
                        }`}>
                          {item.category === 'Body' ? 'Body' : item.category === 'Lens' ? 'Lens' : item.category}
                        </span>
                      </td>

                      {/* Daily Rate */}
                      <td className="py-3 px-3 text-right font-mono text-gray-800 font-bold">
                        {item.dailyRate ? `${item.dailyRate.toLocaleString()}đ/ng` : '-'}
                      </td>

                      {/* Rental Count */}
                      <td className="py-3 px-3 text-center">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-black font-mono ${
                          item.rentalCount > 0 ? 'bg-orange-100 text-orange-900' : 'bg-gray-100 text-gray-500'
                        }`}>
                          {item.rentalCount}
                        </span>
                      </td>

                      {/* Total Days */}
                      <td className="py-3 px-3 text-center font-mono font-bold text-gray-800">
                        {item.totalDays > 0 ? `${item.totalDays} ngày` : '-'}
                      </td>

                      {/* Total Revenue */}
                      <td className="py-3 px-3 text-right font-mono text-xs font-black text-orange-600">
                        {item.totalRevenue.toLocaleString()}đ
                      </td>

                      {/* Latest Booking Dates */}
                      <td className="py-3 px-3 text-[11px] text-gray-700">
                        {latestBooking ? (
                          <div className="space-y-0.5">
                            <span className="font-black text-gray-900 flex items-center gap-1 font-mono">
                              <Calendar className="w-3 h-3 text-orange-600" />
                              {new Date(latestBooking.startDate).toLocaleDateString('vi-VN')} ➔ {new Date(latestBooking.endDate).toLocaleDateString('vi-VN')}
                            </span>
                            <span className="text-[10px] text-gray-500 truncate block">
                              Khách: {latestBooking.customerName}
                            </span>
                          </div>
                        ) : (
                          <span className="text-gray-400 italic">Chưa phát sinh thuê</span>
                        )}
                      </td>

                      {/* Action View Detail */}
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openCameraDetailModal(item);
                          }}
                          className="bg-orange-50 hover:bg-orange-600 text-orange-700 hover:text-white border border-orange-200 px-3 py-1 rounded-lg text-xs font-bold transition flex items-center gap-1 mx-auto shadow-xs cursor-pointer"
                        >
                          <span>Xem ngày thuê ({item.bookings.length})</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination controls for equipment */}
        {displayEquipmentList.length > 0 && (
          <div className="pt-2.5 sm:pt-3 border-t border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 select-none text-xs">
            {/* Left side on desktop / Top row on mobile: Balanced row */}
            <div className="w-full sm:w-auto flex items-center justify-between sm:justify-start gap-2.5 text-gray-500 font-medium text-[11px] sm:text-xs">
              <span className="truncate">
                Hiển thị <b className="font-mono text-gray-900 font-bold">{(equipmentCurrentPage - 1) * equipmentPageSize + 1}</b>–<b className="font-mono text-gray-900 font-bold">{Math.min(equipmentCurrentPage * equipmentPageSize, displayEquipmentList.length)}</b> trên <b className="font-mono text-orange-600 font-black">{displayEquipmentList.length}</b> thiết bị
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="text-gray-300 hidden sm:inline">|</span>
                <span className="text-gray-400 hidden sm:inline">Cỡ trang:</span>
                <select
                  value={equipmentPageSize}
                  onChange={(e) => {
                    setEquipmentPageSize(Number(e.target.value));
                    setEquipmentCurrentPage(1);
                  }}
                  className="bg-gray-50 hover:bg-white border border-gray-200 rounded-md sm:rounded-lg px-2 py-0.5 sm:py-1 font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-orange-500 cursor-pointer text-[11px] sm:text-xs transition shadow-3xs"
                >
                  <option value={5}>5 / trang</option>
                  <option value={10}>10 / trang</option>
                  <option value={20}>20 / trang</option>
                  <option value={50}>50 / trang</option>
                  <option value={1000}>Tất cả</option>
                </select>
              </div>
            </div>

            {/* Pagination buttons: compact, refined & balanced */}
            {totalEquipmentPages > 1 && (
              <div className="flex items-center justify-center sm:justify-end gap-1 self-center sm:self-auto">
                <button
                  type="button"
                  disabled={equipmentCurrentPage === 1}
                  onClick={() => setEquipmentCurrentPage(prev => Math.max(1, prev - 1))}
                  className="w-7 h-7 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer shrink-0 shadow-3xs"
                  title="Trang trước"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>

                {Array.from({ length: totalEquipmentPages }, (_, idx) => idx + 1)
                  .filter(page => page === 1 || page === totalEquipmentPages || Math.abs(page - equipmentCurrentPage) <= 1)
                  .reduce<(number | 'dot')[]>((acc, page, i, arr) => {
                    if (i > 0 && (page as number) - (arr[i - 1] as number) > 1) acc.push('dot');
                    acc.push(page);
                    return acc;
                  }, [])
                  .map((item, i) =>
                    item === 'dot' ? (
                      <span key={`dot-${i}`} className="px-1 text-gray-400 text-xs shrink-0 select-none">…</span>
                    ) : (
                      <button
                        key={item}
                        type="button"
                        onClick={() => setEquipmentCurrentPage(item as number)}
                        className={`w-7 h-7 flex items-center justify-center rounded-lg text-xs font-bold transition cursor-pointer shrink-0 shadow-3xs ${
                          equipmentCurrentPage === item
                            ? 'bg-orange-600 border border-orange-600 text-white font-black'
                            : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-100 hover:text-gray-950'
                        }`}
                      >
                        {item}
                      </button>
                    )
                  )}

                <button
                  type="button"
                  disabled={equipmentCurrentPage === totalEquipmentPages}
                  onClick={() => setEquipmentCurrentPage(prev => Math.min(totalEquipmentPages, prev + 1))}
                  className="w-7 h-7 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-30 disabled:cursor-not-allowed transition cursor-pointer shrink-0 shadow-3xs"
                  title="Trang sau"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Detailed Interactive Monthly Visual Report */}
      <div id="monthly-details-section" className="bg-white border border-gray-200 rounded-xl sm:rounded-2xl p-3.5 sm:p-6 shadow-xs space-y-4 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-3 sm:pb-5">
          <div className="space-y-0.5 sm:space-y-1">
            <h3 className="text-base sm:text-lg font-black text-gray-900 flex items-center gap-2">
              <PieChart className="w-4 h-4 sm:w-5 sm:h-5 text-orange-600 shrink-0" />
              <span>
                Chi Tiết Hoạt Động Doanh Thu - <span className="text-orange-600 font-black">{activeDetailData.title}</span>
              </span>
            </h3>
            <p className="text-xs text-gray-500 leading-normal">
              Danh sách chi tiết các hợp đồng cọc thuê và các khoản chi thực thu trong kỳ.
            </p>
          </div>

          {/* Quick 12-Month horizontal tab selector with HIGH CONTRAST ACTIVE STATE */}
          <div className="flex gap-1 bg-gray-100 p-1 sm:p-1.5 rounded-xl shrink-0 overflow-x-auto max-w-full scrollbar-none border border-gray-200 select-none shadow-xs -mx-3.5 px-3.5 sm:mx-0 sm:px-1.5">
            {/* Full Year button */}
            <button
              type="button"
              onClick={() => {
                setSelectedMonth(null);
                setTimeframe('this-year');
              }}
              className={`px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-black transition-all whitespace-nowrap cursor-pointer shadow-xs shrink-0 ${
                selectedMonth === null
                  ? 'bg-orange-600 text-white shadow-md ring-2 ring-orange-400/50'
                  : 'bg-white text-gray-700 hover:text-gray-950 hover:bg-gray-50'
              }`}
            >
              Cả năm {selectedYear}
            </button>

            {/* Individual month buttons T1 -> T12 */}
            {yearMonthlyData.map((d) => {
              const isMonthActive = selectedMonth === d.monthIndex;
              return (
                <button
                  key={d.monthIndex}
                  type="button"
                  onClick={() => {
                    setSelectedMonth(d.monthIndex);
                    setTimeframe(`month-${d.monthIndex}`);
                  }}
                  className={`px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg text-[11px] sm:text-xs font-black transition-all whitespace-nowrap cursor-pointer flex items-center gap-1 shadow-xs shrink-0 ${
                    isMonthActive
                      ? 'bg-orange-600 text-white shadow-md ring-2 ring-orange-400/50'
                      : d.hasData 
                        ? 'bg-white text-gray-900 hover:bg-gray-50 border border-gray-200'
                        : 'bg-gray-50/70 text-gray-400 hover:text-gray-700 hover:bg-white'
                  }`}
                >
                  <span>{d.shortLabel}</span>
                  {d.hasData && (
                    <span className={`w-1.5 h-1.5 rounded-full ${isMonthActive ? 'bg-white' : 'bg-orange-600'}`}></span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Period Stats Overview Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-4">
          <div className="bg-slate-50 border border-gray-200 p-2.5 sm:p-4.5 rounded-xl space-y-0.5 sm:space-y-1">
            <span className="text-[9px] sm:text-[10px] text-gray-500 font-extrabold uppercase tracking-wider block truncate">Thực thu trong kỳ</span>
            <div className="font-mono text-xs sm:text-lg font-black text-orange-600 block truncate">
              {activeDetailData.revenue.toLocaleString()}đ
            </div>
            <div className="text-[9px] sm:text-[10px] text-gray-600 font-bold truncate">
              Dự kiến: <span className="font-black text-gray-900">{activeDetailData.expected.toLocaleString()}đ</span>
            </div>
          </div>

          <div className="bg-slate-50 border border-gray-200 p-2.5 sm:p-4.5 rounded-xl space-y-0.5 sm:space-y-1">
            <span className="text-[9px] sm:text-[10px] text-gray-500 font-extrabold uppercase tracking-wider block truncate">Chi phí phát sinh</span>
            <div className="font-mono text-xs sm:text-lg font-black text-rose-600 block truncate">
              {activeDetailData.expense.toLocaleString()}đ
            </div>
            <div className="text-[9px] sm:text-[10px] text-gray-600 font-bold font-sans truncate">
              Bảo dưỡng & kho
            </div>
          </div>

          <div className={`p-2.5 sm:p-4.5 rounded-xl space-y-0.5 sm:space-y-1 border ${
            activeDetailData.netProfit >= 0 
              ? 'bg-emerald-50/70 border-emerald-200' 
              : 'bg-rose-50/70 border-rose-200'
          }`}>
            <span className="text-[9px] sm:text-[10px] text-gray-500 font-extrabold uppercase tracking-wider block truncate">Lợi nhuận ròng</span>
            <div className={`font-mono text-xs sm:text-lg font-black block truncate ${activeDetailData.netProfit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
              {activeDetailData.netProfit.toLocaleString()}đ
            </div>
            <div className="text-[9px] sm:text-[10px] text-gray-600 font-bold font-sans truncate">
              Đối trừ ròng
            </div>
          </div>

          <div className="bg-slate-50 border border-gray-200 p-2.5 sm:p-4.5 rounded-xl space-y-0.5 sm:space-y-1">
            <span className="text-[9px] sm:text-[10px] text-gray-500 font-extrabold uppercase tracking-wider block truncate">Tỷ suất biên ròng</span>
            <div className="font-mono text-xs sm:text-lg font-black text-indigo-700 flex items-center gap-1 block truncate">
              <Activity className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-indigo-600 shrink-0" />
              {activeDetailData.profitMargin.toFixed(1)}%
            </div>
            <div className="text-[9px] sm:text-[10px] text-gray-600 font-bold truncate">
              Hiệu suất ròng
            </div>
          </div>
        </div>

        {/* Detailed Transactions and Expenses of the Selected Period */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 sm:gap-6">
          {/* Contracts list (Span 3 columns) */}
          <div className="lg:col-span-3 space-y-2.5 sm:space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black text-gray-800 uppercase tracking-widest flex items-center gap-1.5">
                <ClipboardList className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-600" />
                Hợp đồng phát sinh trong kỳ ({activeDetailData.contracts.length})
              </h4>
              <span className="text-[10px] text-gray-500 italic font-medium">Thực thi</span>
            </div>

            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-0.5 sm:pr-1">
              {activeDetailData.contracts.length === 0 ? (
                <div className="bg-slate-50 border border-gray-200 rounded-xl p-6 sm:p-8 text-center text-gray-400 italic text-xs font-medium">
                  Không phát sinh giao dịch cho thuê máy nào trong {activeDetailData.title}.
                </div>
              ) : (
                activeDetailData.contracts.map((c) => {
                  const isMock = c.id.startsWith('mock-');
                  const statusStyles = 
                    c.status === 'Completed' ? 'bg-green-100 text-green-800 border-green-200' :
                    c.status === 'Active' ? 'bg-blue-100 text-blue-800 border-blue-200 font-black' :
                    c.status === 'Overdue' ? 'bg-rose-100 text-rose-800 border-rose-200 font-black' :
                    'bg-gray-100 text-gray-800 border-gray-200';

                  return (
                    <div 
                      key={c.id} 
                      className="bg-white border border-gray-200 rounded-xl p-3 sm:p-3.5 hover:border-orange-300 hover:shadow-xs transition-all space-y-2 relative"
                    >
                      {/* Contract short header */}
                      <div className="flex justify-between items-start gap-2">
                        <div className="space-y-1 flex-grow min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="bg-gray-900 text-white font-mono text-[9.5px] sm:text-[10px] font-black px-1.5 py-0.5 rounded-md shadow-xs">
                              {c.contractCode}
                            </span>
                            {isMock && (
                              <span className="bg-amber-100 text-amber-900 text-[8.5px] sm:text-[9px] px-1 py-0.5 rounded-md font-bold uppercase tracking-wider">
                                Lịch sử
                              </span>
                            )}
                          </div>
                          
                          <div className="flex items-start gap-1.5 pt-0.5">
                            <User className="w-3.5 h-3.5 text-gray-400 shrink-0 mt-0.5" />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs sm:text-[13px] font-black text-gray-900 break-words leading-tight">
                                {c.customerName}
                              </div>
                              <div className="text-[10.5px] sm:text-[11px] text-gray-500 font-mono font-medium mt-0.5">
                                {c.customerPhone}
                              </div>
                            </div>
                          </div>
                        </div>

                        <span className={`text-[9.5px] sm:text-[10px] px-2 py-0.5 rounded-full border shrink-0 font-bold ${statusStyles}`}>
                          ● {c.status === 'Completed' ? 'Hoàn thành' : c.status === 'Active' ? 'Đang thuê' : c.status === 'Overdue' ? 'Quá hạn' : 'Chờ giao'}
                        </span>
                      </div>

                      {/* Line Items info */}
                      <div className="bg-slate-50 p-2 sm:p-2.5 rounded-lg border border-gray-150 space-y-1">
                        {c.items.map((it, idx) => (
                           <div key={idx} className="flex justify-between items-center text-[10.5px] sm:text-[11px] gap-2">
                             <span className="text-gray-800 font-bold flex items-center gap-1 truncate">
                               <span>📷</span>
                               <span className="truncate">{it.cameraName}</span>
                             </span>
                             <span className="text-gray-600 font-mono shrink-0 font-bold">
                               ({it.quantity}c) × {it.dailyRate.toLocaleString()}đ
                             </span>
                           </div>
                        ))}
                      </div>

                      {/* Payment summary footer */}
                      <div className="flex justify-between items-center text-xs pt-1.5 border-t border-gray-100 gap-2 flex-wrap sm:flex-nowrap">
                        <div className="text-gray-500 flex items-center gap-1 font-bold text-[10px] sm:text-[11px] shrink-0">
                          <Calendar className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-gray-400" />
                          <span>Thuê: {new Date(c.startDate).toLocaleDateString('vi-VN')}</span>
                        </div>
                        <div className="text-right shrink-0 flex items-center gap-1 ml-auto">
                          <span className="text-gray-500 font-bold text-[10px] sm:text-[11px]">thực thu:</span>
                          <span className="font-mono font-black text-orange-600 text-xs sm:text-sm">
                            {c.paidAmount.toLocaleString()}đ
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Expenses list (Span 2 columns) */}
          <div className="lg:col-span-2 space-y-2.5 sm:space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black text-gray-800 uppercase tracking-widest flex items-center gap-1.5">
                <ShoppingBag className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-600" />
                Các khoản chi ({activeDetailData.expenses.length})
              </h4>
            </div>

            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-0.5 sm:pr-1">
              {activeDetailData.expenses.length === 0 ? (
                <div className="bg-slate-50 border border-gray-200 rounded-xl p-6 sm:p-8 text-center text-gray-400 italic text-xs font-medium">
                  Không phát sinh khoản chi nào trong {activeDetailData.title}.
                </div>
              ) : (
                activeDetailData.expenses.map((e) => {
                  const categoryLabels: Record<string, { label: string; bg: string }> = {
                    'Equipment': { label: 'Mua máy mới', bg: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
                    'Maintenance': { label: 'Bảo dưỡng', bg: 'bg-amber-100 text-amber-800 border-amber-200' },
                    'Marketing': { label: 'Marketing', bg: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
                    'Salary': { label: 'Lương', bg: 'bg-blue-100 text-blue-800 border-blue-200' },
                    'Other': { label: 'Khác', bg: 'bg-gray-100 text-gray-800 border-gray-200' }
                  };
                  const catInfo = categoryLabels[e.category] || { label: e.category, bg: 'bg-gray-100 text-gray-800 border-gray-200' };

                  return (
                    <div 
                      key={e.id} 
                      className="bg-white border border-gray-200 rounded-xl p-3 hover:border-rose-300 transition-all space-y-1.5"
                    >
                      <div className="flex justify-between items-start gap-1">
                        <span className={`text-[9.5px] sm:text-[10px] px-2 py-0.5 rounded border ${catInfo.bg} font-black`}>
                          {catInfo.label}
                        </span>
                        <span className="text-[9.5px] sm:text-[10px] text-gray-500 font-mono font-bold">{new Date(e.date).toLocaleDateString('vi-VN')}</span>
                      </div>

                      <p className="text-xs text-gray-900 font-bold leading-relaxed">
                        {e.description}
                      </p>

                      <div className="text-right pt-1 border-t border-gray-100 flex justify-between items-center">
                        <span className="text-[10px] text-gray-500 font-bold">Rút quỹ:</span>
                        <span className="font-mono font-black text-rose-600 text-xs sm:text-[13px]">
                          -{e.amount.toLocaleString()}đ
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )}

      {/* POPUP MODAL: SPECIFIC RENTAL DATES & REVENUE DETAILS FOR SELECTED EQUIPMENT */}
      {modalCameraDetail && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 pt-[max(16px,env(safe-area-inset-top,16px))] pb-[max(28px,calc(env(safe-area-inset-bottom,0px)+16px))] z-[9999] animate-fade-in"
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <div className="bg-white rounded-2xl sm:rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-gray-100 flex flex-col max-h-[85vh] sm:max-h-[88vh] animate-scale-up my-auto">
            
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-gray-200 flex justify-between items-center bg-gray-50/90 shrink-0">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                {modalCameraDetail.image ? (
                  <img 
                    src={modalCameraDetail.image} 
                    alt={modalCameraDetail.cameraName} 
                    className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl object-cover border border-gray-200 shadow-xs shrink-0" 
                  />
                ) : (
                  <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center font-bold text-base sm:text-lg shrink-0">
                    📷
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="font-black text-gray-900 text-xs sm:text-base leading-tight truncate">
                      {modalCameraDetail.cameraName}
                    </h3>
                    <span className={`text-[9px] sm:text-[10px] font-black px-1.5 py-0.5 rounded border shrink-0 ${
                      modalCameraDetail.isPrinter
                        ? 'bg-rose-100 text-rose-900 border-rose-200'
                        : 'bg-orange-100 text-orange-900 border-orange-200'
                    }`}>
                      {modalCameraDetail.isPrinter ? 'Máy in ảnh' : modalCameraDetail.category}
                    </span>
                  </div>
                  <span className="text-[10px] sm:text-xs text-gray-500 font-mono block mt-0.5 truncate">
                    SN: <span className="font-black text-gray-800">{modalCameraDetail.serialNumber}</span>
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedCameraForModal(null)}
                className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-200 transition cursor-pointer shrink-0 ml-2"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Summary KPI Cards */}
            <div className="p-3 sm:p-6 bg-slate-50 border-b border-gray-200 grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 shrink-0">
              <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-gray-200 shadow-xs space-y-0.5">
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-gray-500 block">
                  {modalCameraDetail.isPrinter ? 'Doanh thu in ảnh' : 'Doanh thu tạo ra'}
                </span>
                <span className="font-mono text-xs sm:text-base font-black text-orange-600 block truncate">
                  {modalCameraDetail.totalRevenue.toLocaleString()}đ
                </span>
                <span className="text-[9px] text-green-700 font-bold block">Thực thu</span>
              </div>

              <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-gray-200 shadow-xs space-y-0.5">
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-gray-500 block">
                  {modalCameraDetail.isPrinter ? 'Tổng lượt in' : 'Tổng lượt thuê'}
                </span>
                <span className="font-mono text-xs sm:text-base font-black text-gray-900 block">
                  {modalCameraDetail.rentalCount} {modalCameraDetail.isPrinter ? 'lần' : 'lượt'}
                </span>
                <span className="text-[9px] text-gray-500 font-bold block">{modalCameraDetail.bookings.length} hợp đồng</span>
              </div>

              <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-gray-200 shadow-xs space-y-0.5">
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-gray-500 block">
                  {modalCameraDetail.isPrinter ? 'Tổng số tấm in' : 'Tổng ngày thuê'}
                </span>
                <span className={`font-mono text-xs sm:text-base font-black block ${modalCameraDetail.isPrinter ? 'text-rose-700' : 'text-emerald-700'}`}>
                  {modalCameraDetail.isPrinter 
                    ? `${modalCameraDetail.totalPrints || 0} tấm` 
                    : `${modalCameraDetail.totalDays} ngày`}
                </span>
                <span className="text-[9px] text-gray-500 font-bold block">
                  {modalCameraDetail.isPrinter ? 'Tổng ảnh đã in' : 'Thời gian thuê'}
                </span>
              </div>

              <div className="bg-white p-2.5 sm:p-3 rounded-xl border border-gray-200 shadow-xs space-y-0.5">
                <span className="text-[9px] sm:text-[10px] font-bold uppercase tracking-wider text-gray-500 block truncate">
                  {modalCameraDetail.isPrinter ? 'Đơn giá in ảnh' : 'Đơn giá niêm yết'}
                </span>
                <span className="font-mono text-xs sm:text-base font-black text-gray-900 block truncate">
                  {modalCameraDetail.isPrinter ? '33k - 40k' : `${modalCameraDetail.dailyRate.toLocaleString()}đ`}
                </span>
                <span className="text-[9px] text-gray-500 font-bold block truncate">
                  {modalCameraDetail.isPrinter ? '1-2: 40k · 3-9: 35k · ≥10: 33k' : 'Giá thuê 1 ngày'}
                </span>
              </div>
            </div>

            {/* Modal Body: Specific Rental Dates List */}
            <div 
              className="p-3.5 sm:p-6 overflow-y-auto space-y-3 flex-1 overscroll-contain modal-scrollable"
              style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
            >
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-black text-gray-900 uppercase tracking-wider flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-orange-600" />
                  <span>
                    {modalCameraDetail.isPrinter 
                      ? `Chi tiết các lần in ảnh (${modalCameraDetail.bookings.length})` 
                      : `Chi tiết các ngày thuê (${modalCameraDetail.bookings.length})`}
                  </span>
                </h4>
                <span className="text-[9.5px] sm:text-[10px] text-gray-500 italic font-medium">Mới nhất</span>
              </div>

              {modalCameraDetail.bookings.length === 0 ? (
                <div className="p-6 sm:p-8 text-center bg-gray-50 rounded-xl border border-dashed border-gray-300 text-gray-500 text-xs italic font-medium">
                  {modalCameraDetail.isPrinter 
                    ? `Chưa có lịch sử in ảnh nào trong khoảng thời gian (${dateRange.label}).`
                    : `Chưa có lịch sử cho thuê máy nào trong khoảng thời gian (${dateRange.label}).`}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {modalCameraDetail.bookings.map((booking, bIdx) => {
                    const statusClass = 
                      booking.status === 'Completed' ? 'bg-green-100 text-green-800 border-green-200' :
                      booking.status === 'Active' ? 'bg-blue-100 text-blue-800 border-blue-200 font-black' :
                      booking.status === 'Overdue' ? 'bg-rose-100 text-rose-800 border-rose-200 font-black' :
                      'bg-gray-100 text-gray-800 border-gray-200';

                    const statusText = 
                      booking.status === 'Completed' ? 'Hoàn thành' :
                      booking.status === 'Active' ? 'Đang thuê' :
                      booking.status === 'Overdue' ? 'Quá hạn' : 'Chờ giao';

                    return (
                      <div 
                        key={bIdx}
                        className="bg-white p-3 sm:p-3.5 rounded-xl border border-gray-200 hover:border-orange-300 hover:shadow-xs transition space-y-2"
                      >
                        {/* Header row */}
                        <div className="flex justify-between items-start gap-2">
                          <div className="space-y-1 flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="bg-gray-900 text-white font-mono text-[9.5px] sm:text-[10px] font-black px-1.5 py-0.5 rounded-md">
                                {booking.contractCode}
                              </span>
                              {booking.isPrinter ? (
                                <span className="text-[9.5px] sm:text-[10px] font-black text-rose-900 bg-rose-100 border border-rose-300 px-1.5 py-0.5 rounded-md flex items-center gap-1">
                                  <span>🖨️</span>
                                  <span>{booking.printCount ?? 1} tấm</span>
                                </span>
                              ) : (
                                <span className="text-[9.5px] sm:text-[10px] font-black text-orange-900 bg-orange-100 border border-orange-300 px-1.5 py-0.5 rounded-md">
                                  {booking.is6Hours ? '⚡ 6 tiếng' : `⏱️ ${booking.durationDays} ngày`}
                                </span>
                              )}
                              {booking.quantity > 1 && (
                                <span className="text-[9.5px] sm:text-[10px] font-black text-gray-800 bg-gray-100 px-1.5 py-0.5 rounded">
                                  x{booking.quantity}c
                                </span>
                              )}
                              {booking.discountPercent && booking.discountPercent > 0 ? (
                                <span className="text-[9.5px] sm:text-[10px] font-black text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
                                  🏷️ Giảm {booking.discountPercent}%
                                </span>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-1.5 pt-0.5">
                              <User className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-gray-400 shrink-0" />
                              <span className="font-black text-gray-900 text-xs truncate">{booking.customerName}</span>
                              <span className="text-gray-500 font-mono text-[10px] sm:text-[11px] font-bold shrink-0">({booking.customerPhone})</span>
                            </div>
                          </div>

                          <span className={`text-[9.5px] sm:text-[10px] px-2 py-0.5 rounded-full border shrink-0 font-black ${statusClass}`}>
                            ● {statusText}
                          </span>
                        </div>

                        {/* Exact Dates & Revenue Row */}
                        <div className="bg-slate-50 p-2 sm:p-2.5 rounded-lg border border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-gray-900 font-mono">
                            <CalendarDays className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                            <span className="bg-white px-1.5 py-0.5 rounded border border-gray-300 font-black text-gray-900">
                              {new Date(booking.startDate).toLocaleDateString('vi-VN')}
                            </span>
                            <span className="text-gray-400">➔</span>
                            <span className="bg-white px-1.5 py-0.5 rounded border border-gray-300 font-black text-gray-900">
                              {new Date(booking.endDate).toLocaleDateString('vi-VN')}
                            </span>
                          </div>

                          <div className="text-right shrink-0 flex items-center sm:block">
                            <span className="text-[10px] text-gray-500 mr-1 font-bold">
                              {booking.isPrinter ? 'Thu từ in ảnh:' : 'Thu từ máy:'}
                            </span>
                            {booking.discountPercent && booking.discountPercent > 0 && booking.originalItemPrice > booking.itemRevenue ? (
                              <span className="inline-flex sm:inline-flex items-baseline gap-1">
                                <span className="font-mono text-gray-400 line-through text-[10px] sm:text-[11px] font-semibold">
                                  {booking.originalItemPrice.toLocaleString()}đ
                                </span>
                                <span className="font-mono font-black text-orange-600 text-xs sm:text-sm">
                                  {booking.itemRevenue.toLocaleString()}đ
                                </span>
                              </span>
                            ) : (
                              <span className="font-mono font-black text-orange-600 text-xs sm:text-sm">
                                {booking.itemRevenue.toLocaleString()}đ
                              </span>
                            )}
                          </div>
                        </div>

                        {booking.note && (
                          <p className="text-[10.5px] sm:text-[11px] text-gray-700 italic bg-amber-50 p-2 rounded-lg border border-amber-200 font-medium">
                            💬 {booking.note}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-6 py-3 pb-3.5 sm:py-3.5 border-t border-gray-200 bg-gray-50 flex items-center justify-between shrink-0">
              <span className="text-[10.5px] sm:text-xs text-gray-600 font-medium truncate mr-2">
                Kỳ áp dụng: <b className="text-gray-900">{dateRange.label}</b>
              </span>
              <button
                type="button"
                onClick={() => setSelectedCameraForModal(null)}
                className="px-5 py-2 bg-gray-900 hover:bg-gray-800 text-white font-black text-xs rounded-xl transition cursor-pointer shadow-xs shrink-0"
              >
                Đóng
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: UNCOLLECTED RECEIVABLES & PENDING DEPOSITS DRILL-DOWN MODAL       */}
      {/* ========================================================================= */}
      {showReceivablesModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 pt-[max(16px,env(safe-area-inset-top,16px))] pb-[max(28px,calc(env(safe-area-inset-bottom,0px)+16px))] z-[9999] animate-fade-in"
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <div className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl max-w-2xl w-full overflow-hidden self-center animate-scale-up border border-gray-200 flex flex-col max-h-[85vh] sm:max-h-[88vh] my-auto">
            
            {/* Modal Header */}
            <div className={`text-white px-4 sm:px-6 py-3.5 sm:py-4 flex justify-between items-center shrink-0 transition-colors ${
              receivablesModalTab === 'debt' 
                ? 'bg-gradient-to-r from-rose-600 to-rose-700' 
                : 'bg-gradient-to-r from-amber-600 to-amber-700'
            }`}>
              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                <div className="p-2 bg-white/20 rounded-xl shrink-0">
                  <Landmark className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm sm:text-lg flex items-center gap-2 truncate">
                    <span>{receivablesModalTab === 'debt' ? 'Danh Sách Dư Nợ Chưa Thu' : 'Danh Sách Chưa Cọc 50% Giữ Máy'}</span>
                    <span className="text-xs bg-white text-gray-900 px-2 py-0.5 rounded-full font-black">
                      {receivablesModalTab === 'debt' ? `${receivableContracts.length} đơn` : `${pendingDepositContracts.length} đơn`}
                    </span>
                  </h3>
                  <p className="text-[10px] sm:text-xs text-white/80 mt-0.5 truncate">
                    Kỳ thống kê: <b>{dateRange.label}</b>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowReceivablesModal(false)}
                className="text-white hover:text-white/70 text-2xl font-bold p-1 leading-none shrink-0 cursor-pointer"
              >
                &times;
              </button>
            </div>

            {/* Modal Tab Switcher */}
            <div className="bg-gray-100 p-1.5 border-b border-gray-200 flex gap-1.5 shrink-0 select-none">
              <button
                type="button"
                onClick={() => setReceivablesModalTab('debt')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  receivablesModalTab === 'debt'
                    ? 'bg-white text-rose-700 shadow-3xs'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/60'
                }`}
              >
                <span>⚠️ Dư Nợ Chưa Thu</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                  receivablesModalTab === 'debt' ? 'bg-rose-100 text-rose-800' : 'bg-gray-200 text-gray-700'
                }`}>
                  {receivableContracts.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setReceivablesModalTab('deposit')}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                  receivablesModalTab === 'deposit'
                    ? 'bg-white text-amber-800 shadow-3xs'
                    : 'text-gray-600 hover:text-gray-900 hover:bg-gray-200/60'
                }`}
              >
                <span>⏳ Chưa Cọc 50% Giữ Máy</span>
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                  receivablesModalTab === 'deposit' ? 'bg-amber-100 text-amber-900' : 'bg-gray-200 text-gray-700'
                }`}>
                  {pendingDepositContracts.length}
                </span>
              </button>
            </div>

            {/* Total summary bar inside modal */}
            {receivablesModalTab === 'debt' ? (
              <div className="bg-rose-50 border-b border-rose-100 px-4 sm:px-6 py-3 flex items-center justify-between shrink-0">
                <div>
                  <span className="text-[10px] sm:text-xs font-bold text-rose-800 uppercase tracking-wider block">Tổng Tiền Dư Nợ Cần Thu</span>
                  <span className="font-mono text-base sm:text-xl font-black text-rose-700 block">
                    {financials.totalReceivables.toLocaleString()}đ
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-gray-500 font-bold block">Tổng giá trị đơn nợ:</span>
                  <span className="font-mono text-xs sm:text-sm font-bold text-gray-800">
                    {receivableContracts.reduce((sum, c) => sum + (c.totalPrice || 0), 0).toLocaleString()}đ
                  </span>
                </div>
              </div>
            ) : (
              <div className="bg-amber-50 border-b border-amber-100 px-4 sm:px-6 py-3 flex items-center justify-between shrink-0">
                <div>
                  <span className="text-[10px] sm:text-xs font-bold text-amber-800 uppercase tracking-wider block">Tổng Tiền Cọc 50% Giữ Máy Cần Thu</span>
                  <span className="font-mono text-base sm:text-xl font-black text-amber-700 block">
                    {totalPendingDeposit.toLocaleString()}đ
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-gray-500 font-bold block">Tổng giá trị đơn chờ cọc:</span>
                  <span className="font-mono text-xs sm:text-sm font-bold text-gray-800">
                    {pendingDepositContracts.reduce((sum, c) => sum + (c.totalPrice || 0), 0).toLocaleString()}đ
                  </span>
                </div>
              </div>
            )}

            {/* List of debtor or pending deposit contracts */}
            <div 
              className="p-3.5 sm:p-6 overflow-y-auto space-y-3 flex-1 overscroll-contain modal-scrollable"
              style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
            >
              {receivablesModalTab === 'debt' ? (
                receivableContracts.length === 0 ? (
                  <div className="p-8 text-center bg-gray-50 rounded-xl border border-gray-200 text-gray-400 font-medium text-xs sm:text-sm">
                    🎉 Tuyệt vời! Không có khoản dư nợ chưa thu nào trong kỳ này.
                  </div>
                ) : (
                  receivableContracts.map((c) => {
                    let statusText = 'Chờ bàn giao';
                    let statusClass = 'bg-amber-50 text-amber-800 border-amber-200';
                    if (c.status === 'Active') {
                      statusText = 'Đang thuê';
                      statusClass = 'bg-blue-50 text-blue-800 border-blue-200';
                    } else if (c.status === 'Completed') {
                      statusText = 'Đã trả máy';
                      statusClass = 'bg-emerald-50 text-emerald-800 border-emerald-200';
                    } else if (c.status === 'Overdue') {
                      statusText = 'Quá hạn';
                      statusClass = 'bg-rose-50 text-rose-800 border-rose-200 animate-pulse';
                    }

                    return (
                      <div
                        key={c.id}
                        className="bg-white border border-rose-200/80 rounded-xl p-3 sm:p-4 shadow-3xs space-y-2.5 hover:shadow-sm transition-all"
                      >
                        {/* Header row: Code, Customer & Status */}
                        <div className="flex items-start justify-between gap-2 border-b border-gray-100 pb-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-mono font-black text-xs text-gray-900 bg-gray-100 px-2 py-0.5 rounded border border-gray-200">
                                {c.contractCode}
                              </span>
                              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusClass}`}>
                                ● {statusText}
                              </span>
                            </div>
                            <div className="font-black text-gray-900 text-sm mt-1 flex items-center gap-1.5 truncate">
                              <User className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                              <span className="truncate">{c.customerName}</span>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="text-[10px] text-gray-400 font-bold block uppercase">Dư nợ chưa thu</span>
                            <span className="font-mono font-black text-rose-700 text-sm sm:text-base block">
                              +{c.remainingDebt.toLocaleString()}đ
                            </span>
                          </div>
                        </div>

                        {/* Financial values breakdown */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-slate-50 p-2 rounded-lg border border-gray-150">
                          <div>
                            <span className="text-[9.5px] text-gray-400 font-bold uppercase block">Tổng tiền</span>
                            <span className="font-mono font-bold text-gray-800">
                              {((c.totalPrice || 0) + (c.extraFee || 0)).toLocaleString()}đ
                              {c.extraFee && c.extraFee > 0 ? (
                                <span className="text-[10px] text-amber-700 font-semibold block sm:inline sm:ml-1">(+{c.extraFee.toLocaleString()}đ phụ phí)</span>
                              ) : null}
                            </span>
                          </div>
                          <div>
                            <span className="text-[9.5px] text-emerald-700 font-bold uppercase block">Đã thanh toán</span>
                            <span className="font-mono font-bold text-emerald-700">{c.paidAmount.toLocaleString()}đ</span>
                          </div>
                          <div>
                            <span className="text-[9.5px] text-gray-400 font-bold uppercase block">Ngày thuê</span>
                            <span className="font-mono text-gray-700 text-[11px]">{c.startDate ? new Date(c.startDate).toLocaleDateString('vi-VN') : '---'}</span>
                          </div>
                          <div>
                            <span className="text-[9.5px] text-gray-400 font-bold uppercase block">Liên hệ</span>
                            <a
                              href={`tel:${c.customerPhone}`}
                              className="inline-flex items-center gap-1 text-orange-600 hover:underline font-mono font-bold text-[11px]"
                            >
                              <Phone className="w-3 h-3 text-orange-500 shrink-0" />
                              <span>{c.customerPhone}</span>
                            </a>
                          </div>
                        </div>

                        {/* Equipment items summary */}
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[10px] font-bold text-gray-400 uppercase mr-1">Thiết bị:</span>
                          {(c.items || []).map((item, idx) => (
                            <span
                              key={idx}
                              className="bg-orange-50 text-orange-800 border border-orange-100 text-[10px] font-bold px-2 py-0.5 rounded"
                            >
                              {item.cameraName}
                            </span>
                          ))}
                        </div>

                        {cleanSystemNote(c.note) && (
                          <p className="text-[10.5px] text-gray-600 bg-amber-50/70 border border-amber-100 p-1.5 rounded font-medium italic">
                            💬 {cleanSystemNote(c.note)}
                          </p>
                        )}
                      </div>
                    );
                  })
                )
              ) : (
                pendingDepositContracts.length === 0 ? (
                  <div className="p-8 text-center bg-gray-50 rounded-xl border border-gray-200 text-gray-400 font-medium text-xs sm:text-sm">
                    🎉 Không có đơn nào đang chờ khách thanh toán tiền cọc trong kỳ này.
                  </div>
                ) : (
                  pendingDepositContracts.map((c) => (
                    <div
                      key={c.id}
                      className="bg-white border border-amber-200/90 rounded-xl p-3 sm:p-4 shadow-3xs space-y-2.5 hover:shadow-sm transition-all"
                    >
                      {/* Header row: Code, Customer & Status */}
                      <div className="flex items-start justify-between gap-2 border-b border-gray-100 pb-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono font-black text-xs text-gray-900 bg-gray-100 px-2 py-0.5 rounded border border-gray-200">
                              {c.contractCode}
                            </span>
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-amber-50 text-amber-800 border-amber-200">
                              ● Chờ thanh toán cọc
                            </span>
                          </div>
                          <div className="font-black text-gray-900 text-sm mt-1 flex items-center gap-1.5 truncate">
                            <User className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                            <span className="truncate">{c.customerName}</span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span className="text-[10px] text-amber-700 font-bold block uppercase">Tiền cọc cần đóng</span>
                          <span className="font-mono font-black text-amber-700 text-sm sm:text-base block">
                            +{c.paidAmount.toLocaleString()}đ
                          </span>
                        </div>
                      </div>

                      {/* Financial values breakdown */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-amber-50/40 p-2 rounded-lg border border-amber-100">
                        <div>
                          <span className="text-[9.5px] text-gray-400 font-bold uppercase block">Tổng tiền thuê</span>
                          <span className="font-mono font-bold text-gray-800">{c.totalPrice.toLocaleString()}đ</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] text-amber-800 font-bold uppercase block">Tiền cọc giữ máy</span>
                          <span className="font-mono font-bold text-amber-700">{c.paidAmount.toLocaleString()}đ</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] text-gray-400 font-bold uppercase block">Ngày nhận máy</span>
                          <span className="font-mono text-gray-700 text-[11px]">{c.startDate ? new Date(c.startDate).toLocaleDateString('vi-VN') : '---'}</span>
                        </div>
                        <div>
                          <span className="text-[9.5px] text-gray-400 font-bold uppercase block">Liên hệ nhắc cọc</span>
                          <a
                            href={`tel:${c.customerPhone}`}
                            className="inline-flex items-center gap-1 text-orange-600 hover:underline font-mono font-bold text-[11px]"
                          >
                            <Phone className="w-3 h-3 text-orange-500 shrink-0" />
                            <span>{c.customerPhone}</span>
                          </a>
                        </div>
                      </div>

                      {/* Equipment items summary */}
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[10px] font-bold text-gray-400 uppercase mr-1">Thiết bị:</span>
                        {(c.items || []).map((item, idx) => (
                          <span
                            key={idx}
                            className="bg-orange-50 text-orange-800 border border-orange-100 text-[10px] font-bold px-2 py-0.5 rounded"
                          >
                            {item.cameraName}
                          </span>
                        ))}
                      </div>

                      {cleanSystemNote(c.note) && (
                        <p className="text-[10.5px] text-gray-600 bg-amber-50/70 border border-amber-100 p-1.5 rounded font-medium italic">
                          💬 {cleanSystemNote(c.note)}
                        </p>
                      )}
                    </div>
                  ))
                )
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-4 sm:px-6 py-3 pb-3.5 sm:py-3.5 border-t border-gray-200 bg-gray-50 flex items-center justify-between shrink-0">
              <span className="text-[10.5px] sm:text-xs text-gray-600 font-medium truncate mr-2">
                {receivablesModalTab === 'debt' ? (
                  <>Tổng cộng: <b className="text-rose-700">{receivableContracts.length}</b> hợp đồng có dư nợ</>
                ) : (
                  <>Tổng cộng: <b className="text-amber-700">{pendingDepositContracts.length}</b> đơn đang chờ cọc</>
                )}
              </span>
              <button
                type="button"
                onClick={() => setShowReceivablesModal(false)}
                className="px-5 py-2 bg-gray-900 hover:bg-gray-800 text-white font-black text-xs rounded-xl transition cursor-pointer shadow-xs shrink-0"
              >
                Đóng
              </button>
            </div>

          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL 2B: KPI CARDS DETAIL MODAL (REVENUE / EXPENSES / NET PROFIT)        */}
      {/* ========================================================================= */}
      {kpiDetailModal && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 pt-[max(16px,env(safe-area-inset-top,16px))] pb-[max(28px,calc(env(safe-area-inset-bottom,0px)+16px))] z-[9999] animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setKpiDetailModal(null);
          }}
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <div className="bg-white rounded-2xl sm:rounded-3xl shadow-2xl max-w-2xl w-full overflow-hidden self-center animate-scale-up border border-gray-200 flex flex-col max-h-[85vh] sm:max-h-[88vh] my-auto">
            {/* Header */}
            <div className={`text-white px-4 sm:px-6 py-3.5 sm:py-4 flex justify-between items-center shrink-0 ${
              kpiDetailModal === 'revenue'
                ? 'bg-gradient-to-r from-orange-600 to-amber-600'
                : kpiDetailModal === 'expenses'
                  ? 'bg-gradient-to-r from-rose-600 to-pink-700'
                  : financials.netProfit >= 0
                    ? 'bg-gradient-to-r from-indigo-600 to-violet-700'
                    : 'bg-gradient-to-r from-red-600 to-rose-700'
            }`}>
              <div className="flex items-center gap-2.5 min-w-0 pr-2">
                <div className="p-2 bg-white/20 rounded-xl shrink-0">
                  {kpiDetailModal === 'revenue' ? (
                    <DollarSign className="w-5 h-5 text-white" />
                  ) : kpiDetailModal === 'expenses' ? (
                    <TrendingDown className="w-5 h-5 text-white" />
                  ) : (
                    <TrendingUp className="w-5 h-5 text-white" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-sm sm:text-lg truncate">
                    {kpiDetailModal === 'revenue'
                      ? (financials.totalOwnerPayout > 0 ? 'Chi Tiết Doanh Thu Tiệm Nhận' : 'Chi Tiết Tổng Doanh Thu')
                      : kpiDetailModal === 'expenses'
                        ? 'Chi Tiết Tổng Chi Phí Kho'
                        : 'Phân Tích Lợi Nhuận Thuần'}
                  </h3>
                  <p className="text-[10px] sm:text-xs text-white/85 mt-0.5 truncate">
                    Kỳ thống kê: <b>{dateRange.label}</b>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setKpiDetailModal(null)}
                className="text-white hover:text-white/70 text-2xl font-bold p-1 leading-none shrink-0 cursor-pointer"
              >
                &times;
              </button>
            </div>

            {/* Body */}
            <div className="p-3.5 sm:p-5 overflow-y-auto flex-1 space-y-3 bg-gray-50/60">
              {kpiDetailModal === 'revenue' && (() => {
                const revenueContracts = filteredContracts
                  .filter(c => c.status !== 'Cancelled')
                  .map(c => {
                    const actualPaid = c.status === 'Completed'
                      ? Math.max(c.paidAmount || 0, (c.totalPrice || 0) + (c.extraFee || 0))
                      : (c.paidAmount || 0);
                    const split = calculateContractOwnerSplit(c, cameras, true);
                    return {
                      contract: c,
                      actualPaid,
                      ownerPayout: split.ownerPayoutTotal,
                      shopNet: actualPaid - split.ownerPayoutTotal
                    };
                  })
                  .filter(item => item.actualPaid > 0 || item.ownerPayout > 0)
                  .sort((a, b) => (b.contract.startDate || '').localeCompare(a.contract.startDate || ''));

                return (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="bg-white border border-gray-200 rounded-xl p-2.5">
                        <span className="text-[10px] font-bold text-gray-500 uppercase block">Tổng thu khách</span>
                        <span className="font-mono text-xs sm:text-sm font-black text-gray-900">{financials.totalRevenue.toLocaleString()}đ</span>
                      </div>
                      <div className="bg-white border border-purple-200 rounded-xl p-2.5">
                        <span className="text-[10px] font-bold text-purple-600 uppercase block">Chia chủ máy</span>
                        <span className="font-mono text-xs sm:text-sm font-black text-purple-700">{financials.totalOwnerPayout.toLocaleString()}đ</span>
                      </div>
                      <div className="bg-white border border-emerald-200 rounded-xl p-2.5">
                        <span className="text-[10px] font-bold text-emerald-700 uppercase block">Tiệm thực nhận</span>
                        <span className="font-mono text-xs sm:text-sm font-black text-emerald-700">{financials.shopNetRevenue.toLocaleString()}đ</span>
                      </div>
                    </div>

                    {revenueContracts.length === 0 ? (
                      <div className="text-center py-8 text-sm text-gray-500 font-medium bg-white rounded-xl border border-gray-200">
                        Chưa có đơn hàng nào phát sinh tiền thu trong kỳ này.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {revenueContracts.map(({ contract: c, actualPaid, ownerPayout, shopNet }) => (
                          <div key={c.id} className="bg-white border border-gray-200 rounded-xl p-3 space-y-1.5 shadow-3xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-mono text-[11px] font-black text-orange-700 bg-orange-50 px-1.5 py-0.5 rounded">
                                    {c.contractCode || c.id.slice(0, 8)}
                                  </span>
                                  <span className="font-bold text-xs sm:text-sm text-gray-900 truncate">{c.customerName}</span>
                                </div>
                                <p className="text-[11px] text-gray-500 mt-0.5">
                                  Ngày thuê: {(c.startDate || '').split('-').reverse().join('/')} → {(c.endDate || '').split('-').reverse().join('/')}
                                </p>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="font-mono text-xs sm:text-sm font-black text-emerald-700 block">
                                  {shopNet.toLocaleString()}đ
                                </span>
                                <span className="text-[10px] text-gray-500 block">
                                  Thu: {actualPaid.toLocaleString()}đ{ownerPayout > 0 ? ` • Chủ: ${ownerPayout.toLocaleString()}đ` : ''}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {(c.items || []).map((item, idx) => (
                                <span key={idx} className="text-[10px] font-semibold bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded">
                                  {item.cameraName}{item.quantity > 1 ? ` x${item.quantity}` : ''}
                                </span>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}

              {kpiDetailModal === 'expenses' && (() => {
                const categoryLabels: Record<string, string> = {
                  Maintenance: 'Bảo dưỡng',
                  Equipment: 'Nhập máy / Thiết bị',
                  Marketing: 'Marketing',
                  Utilities: 'Điện nước / Internet',
                  Rent: 'Thuê mặt bằng',
                  Other: 'Chi phí khác'
                };
                const sortedExpenses = [...filteredExpenses].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
                const byCategory = sortedExpenses.reduce<Record<string, number>>((acc, e) => {
                  const key = e.category || 'Other';
                  acc[key] = (acc[key] || 0) + (e.amount || 0);
                  return acc;
                }, {});

                return (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {Object.entries(byCategory).map(([cat, total]) => (
                        <div key={cat} className="bg-white border border-rose-100 rounded-xl p-2.5">
                          <span className="text-[10px] font-bold text-gray-500 uppercase block truncate">{categoryLabels[cat] || cat}</span>
                          <span className="font-mono text-xs sm:text-sm font-black text-rose-700">{total.toLocaleString()}đ</span>
                        </div>
                      ))}
                    </div>

                    {sortedExpenses.length === 0 ? (
                      <div className="text-center py-8 text-sm text-gray-500 font-medium bg-white rounded-xl border border-gray-200">
                        Không có khoản chi phí kho nào trong kỳ này.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {sortedExpenses.map(e => (
                          <div key={e.id} className="bg-white border border-gray-200 rounded-xl p-3 flex items-center justify-between gap-2 shadow-3xs">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[10px] font-bold bg-rose-50 text-rose-700 px-1.5 py-0.5 rounded">
                                  {categoryLabels[e.category] || e.category}
                                </span>
                                <span className="font-bold text-xs sm:text-sm text-gray-900 truncate">{e.description}</span>
                              </div>
                              <p className="text-[11px] text-gray-500 mt-0.5">
                                Ngày: {(e.date || '').split('-').reverse().join('/')} {e.operator ? `• Người chi: ${e.operator}` : ''}
                              </p>
                            </div>
                            <span className="font-mono text-xs sm:text-sm font-black text-rose-700 shrink-0">
                              -{e.amount.toLocaleString()}đ
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                );
              })()}

              {kpiDetailModal === 'profit' && (
                <div className="space-y-3">
                  <div className="bg-white border border-gray-200 rounded-2xl divide-y divide-gray-100 overflow-hidden shadow-3xs">
                    <div className="p-3 sm:p-3.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-xs sm:text-sm font-bold text-gray-900 block">1. Tổng thu khách (đã thu)</span>
                        <span className="text-[11px] text-gray-500">Tiền khách đã thanh toán trong kỳ</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono text-xs sm:text-sm font-black text-emerald-700 block">
                          +{financials.totalRevenue.toLocaleString()}đ
                        </span>
                        <button
                          type="button"
                          onClick={() => setKpiDetailModal('revenue')}
                          className="text-[10px] font-bold text-orange-600 hover:underline cursor-pointer"
                        >
                          Xem đơn thu ➔
                        </button>
                      </div>
                    </div>

                    <div className="p-3 sm:p-3.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-xs sm:text-sm font-bold text-gray-900 block">2. Chia chủ ký gửi / thuê ngoài</span>
                        <span className="text-[11px] text-gray-500">Phần doanh thu trả lại cho chủ máy</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono text-xs sm:text-sm font-black text-purple-700 block">
                          -{financials.totalOwnerPayout.toLocaleString()}đ
                        </span>
                        {financials.totalOwnerPayout > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setKpiDetailModal(null);
                              setDashboardViewMode('consignment');
                            }}
                            className="text-[10px] font-bold text-purple-600 hover:underline cursor-pointer"
                          >
                            Mở Đối Soát ➔
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="p-3 sm:p-3.5 flex items-center justify-between gap-2 bg-orange-50/40">
                      <div>
                        <span className="text-xs sm:text-sm font-black text-gray-900 block">= Doanh thu tiệm nhận</span>
                        <span className="text-[11px] text-gray-500">Tổng thu khách trừ phần chia chủ</span>
                      </div>
                      <span className="font-mono text-xs sm:text-base font-black text-gray-900">
                        {financials.shopNetRevenue.toLocaleString()}đ
                      </span>
                    </div>

                    <div className="p-3 sm:p-3.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="text-xs sm:text-sm font-bold text-gray-900 block">3. Tổng chi phí kho</span>
                        <span className="text-[11px] text-gray-500">Bảo dưỡng, nhập máy & chi phí vận hành ({filteredExpenses.length} khoản)</span>
                      </div>
                      <div className="text-right">
                        <span className="font-mono text-xs sm:text-sm font-black text-rose-700 block">
                          -{financials.totalExpenses.toLocaleString()}đ
                        </span>
                        <button
                          type="button"
                          onClick={() => setKpiDetailModal('expenses')}
                          className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer"
                        >
                          Xem chi phí ➔
                        </button>
                      </div>
                    </div>

                    <div className={`p-3.5 sm:p-4 flex items-center justify-between gap-2 ${
                      financials.netProfit >= 0 ? 'bg-indigo-50/70' : 'bg-red-50/80'
                    }`}>
                      <div>
                        <span className="text-xs sm:text-base font-black text-gray-900 block">= LỢI NHUẬN THUẦN</span>
                        <span className="text-[11px] text-gray-600">Doanh thu tiệm nhận trừ tổng chi phí kho</span>
                      </div>
                      <span className={`font-mono text-sm sm:text-lg font-black ${
                        financials.netProfit >= 0 ? 'text-indigo-700' : 'text-red-700'
                      }`}>
                        {financials.netProfit.toLocaleString()}đ
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-4 sm:px-6 py-3 pb-3.5 sm:py-3.5 border-t border-gray-200 bg-gray-50 flex items-center justify-between shrink-0">
              <span className="text-[10.5px] sm:text-xs text-gray-600 font-medium truncate mr-2">
                {kpiDetailModal === 'revenue' && (
                  <>Tiệm thực nhận: <b className="text-emerald-700">{financials.shopNetRevenue.toLocaleString()}đ</b></>
                )}
                {kpiDetailModal === 'expenses' && (
                  <>Tổng chi ({filteredExpenses.length} khoản): <b className="text-rose-700">{financials.totalExpenses.toLocaleString()}đ</b></>
                )}
                {kpiDetailModal === 'profit' && (
                  <>Lợi nhuận thuần: <b className={financials.netProfit >= 0 ? 'text-indigo-700' : 'text-red-700'}>{financials.netProfit.toLocaleString()}đ</b></>
                )}
              </span>
              <button
                type="button"
                onClick={() => setKpiDetailModal(null)}
                className="px-5 py-2 bg-gray-900 hover:bg-gray-800 text-white font-black text-xs rounded-xl transition cursor-pointer shadow-xs shrink-0"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL 3: K57 RECEIPT MODAL */}
      {showReceiptModal && selectedReceiptContract && (
        <K57ReceiptModal
          isOpen={showReceiptModal}
          onClose={() => {
            setShowReceiptModal(false);
            setSelectedReceiptContract(null);
          }}
          contract={selectedReceiptContract}
          bankConfig={bankConfig}
        />
      )}
    </div>
  );
}
