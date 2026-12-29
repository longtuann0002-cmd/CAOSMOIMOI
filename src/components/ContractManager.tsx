import React, { useState, useMemo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { RentalContract, Camera, ContractStatus, BankConfig, ContractTemplate, Customer } from '../types';
import MoneyInput from './MoneyInput';
import { 
  Search, Plus, Filter, Calendar, FileText, Check, AlertCircle, RefreshCw, X, 
  ShieldAlert, Shield, Phone, Briefcase, Trash2, CreditCard, Settings, Download, 
  Image as ImageIcon, ChevronLeft, ChevronRight, ChevronDown, FileSpreadsheet, Copy, Edit2, 
  Save, Clock, DollarSign, User, AlertTriangle, CheckCircle2, Zap, Share2, Printer 
} from 'lucide-react';
import { getCameraRateForDuration, checkBookingConflict, add6Hours, getPrintPrice } from '../utils/pricing';
import { loadStoredData, saveStoredData, cleanSystemNote } from '../utils/mockData';
import { isSupabaseConfigured, syncToSupabase, fetchFromSupabase } from '../utils/supabase';
import { syncDataToFirestore, fetchDataFromFirestore } from '../utils/firebasePush';
import { formatDMY } from '../utils/dateUtils';
import { generateVietQrString, generateQrSvg } from '../utils/vietqr';
import { toPng } from 'html-to-image';
import { matchContract, smartMatch } from '../utils/searchUtils';
import { useScrollLock } from '../utils/useScrollLock';
import { generateNextContractCode } from '../utils/contractUtils';
import { K57ReceiptModal } from './K57ReceiptModal';

interface ContractManagerProps {
  contracts: RentalContract[];
  cameras: Camera[];
  customers?: Customer[];
  onAddContract: (contract: RentalContract) => void;
  onUpdateContract?: (contract: RentalContract) => void;
  onUpdateContractStatus: (id: string, status: ContractStatus, note?: string, paidAmount?: number) => void;
  onDeleteContract?: (id: string) => void;
  onDeleteContracts?: (ids: string[]) => void;
  onUpdateContractNote?: (id: string, note: string) => void;
  onUpdateContractCustomer?: (id: string, customerName: string, customerPhone: string, customerDocType: RentalContract['customerDocType'], customerDocNote: string) => void;
  initialSearchQuery?: string;
  systemDate: string;
  isAdmin?: boolean;
  onFixDuplicateContracts?: () => void;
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

export const VIET_BANKS = [
  { id: 'MB', name: 'MB Bank (Quân Đội)' },
  { id: 'VCB', name: 'Vietcombank (Ngoại Thương)' },
  { id: 'TCB', name: 'Techcombank (Kỹ Thương)' },
  { id: 'ACB', name: 'ACB (Á Châu)' },
  { id: 'BIDV', name: 'BIDV (Đầu tư & Phát triển)' },
  { id: 'ICB', name: 'Vietinbank (Công Thương)' },
  { id: 'VBA', name: 'Agribank (Nông nghiệp)' },
  { id: 'TPB', name: 'TPBank (Tiên Phong)' },
  { id: 'VPB', name: 'VPBank (Thịnh Vượng)' },
  { id: 'VIB', name: 'VIB (Quốc Tế)' },
  { id: 'STB', name: 'Sacombank' },
];

export const renderDocTypeLabel = (docType: string) => {
  switch (docType) {
    case 'CCCD': return 'Giữ CCCD gốc';
    case 'CCCD_And_1M': return 'Giữ CCCD + 1 triệu';
    case 'GPLX': return 'Giữ bằng lái (GPLX)';
    case 'Passport': return 'Giữ hộ chiếu (Passport)';
    case 'CashDeposit': return 'Đặt cọc tiền mặt';
    case 'Other': return 'Thế chấp tài sản khác';
    default: return docType;
  }
};

export const getBankBin = (id: string): string => {
  const bins: Record<string, string> = {
    'MB': '970422',
    'VCB': '970436',
    'TCB': '970407',
    'ACB': '970416',
    'BIDV': '970418',
    'ICB': '970415',
    'VBA': '970405',
    'TPB': '970423',
    'VPB': '970432',
    'VIB': '970441',
    'STB': '970403'
  };
  return bins[id] || id;
};

export function QrDisplay({ 
  customImage,
  bin,
  accountNo,
  className 
}: { 
  customImage?: string;
  bin: string;
  accountNo: string;
  className?: string; 
}) {
  const [svgContent, setSvgContent] = useState<string>('');

  useEffect(() => {
    if (customImage) return;
    let active = true;
    const cleanAccount = (accountNo || '').trim();
    if (!bin || !cleanAccount) return;
    const qrString = generateVietQrString(bin, cleanAccount);
    generateQrSvg(qrString).then(svg => {
      if (active && svg) {
        setSvgContent(svg);
      }
    });
    return () => { active = false; };
  }, [customImage, bin, accountNo]);

  if (customImage) {
    return (
      <img
        src={customImage}
        alt="Mã QR thanh toán"
        className={className || "w-full h-full object-contain rounded"}
      />
    );
  }

  if (svgContent) {
    return (
      <div
        className="w-full h-full flex items-center justify-center [&>svg]:w-full [&>svg]:h-full [&>svg]:object-contain rounded"
        dangerouslySetInnerHTML={{ __html: svgContent }}
      />
    );
  }

  return (
    <div className="w-full h-full flex items-center justify-center text-[9px] text-gray-400 font-mono">
      Đang tải QR...
    </div>
  );
}

export const QrCanvas = QrDisplay;

export default function ContractManager({
  contracts,
  cameras,
  customers = [],
  onAddContract,
  onUpdateContract,
  onUpdateContractStatus,
  onDeleteContract,
  onDeleteContracts,
  onUpdateContractNote,
  onUpdateContractCustomer,
  initialSearchQuery,
  systemDate,
  isAdmin = false,
  onFixDuplicateContracts,
  shopName
}: ContractManagerProps) {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery || '');

  useEffect(() => {
    if (initialSearchQuery !== undefined) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [showAddModal, setShowAddModal] = useState(false);
  const [hideCustomerSuggestions, setHideCustomerSuggestions] = useState(false);
  const [selectedContract, setSelectedContract] = useState<RentalContract | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [customAlertMessage, setCustomAlertMessage] = useState<string | null>(null);

  // States for inline quick notes
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');

  // States for editing customer info in modal
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [customerDraft, setCustomerDraft] = useState({
    name: '',
    phone: '',
    docType: 'CCCD' as RentalContract['customerDocType'],
    docNote: ''
  });

  // Trạng thái chỉnh sửa lịch, danh sách thiết bị và thu phí phát sinh trên hóa đơn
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
  const openContractModal = (c: RentalContract) => {
    setSelectedContract(c);
    setEditingCustomer(false);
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
    if (!selectedContract) return;
    const updated: RentalContract = {
      ...selectedContract,
      depositAmount: depositDraft.amount,
      customerDocType: depositDraft.docType,
      customerDocNote: depositDraft.docNote
    };
    setSelectedContract(updated);
    if (onUpdateContract) {
      onUpdateContract(updated);
    }
    if (onUpdateContractCustomer) {
      onUpdateContractCustomer(
        selectedContract.id,
        selectedContract.customerName,
        selectedContract.customerPhone,
        depositDraft.docType,
        depositDraft.docNote
      );
    }
    setEditingDeposit(false);
  };

  const handleStatusChange = (contractId: string, newStatus: ContractStatus) => {
    onUpdateContractStatus(contractId, newStatus);
    setSelectedContract(prev => prev && prev.id === contractId ? ({ ...prev, status: newStatus }) : prev);
  };

  const handleSaveNote = (id: string) => {
    if (onUpdateContractNote) {
      onUpdateContractNote(id, noteDraft.trim());
    }
    setEditingNoteId(null);
    setNoteDraft('');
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

  // Bank information & QR configuration states
  const [bankConfig, setBankConfig] = useState<BankConfig>(() =>
    loadStoredData('rental_bank_config', {
      bankId: 'MB',
      accountNo: '0387532321',
      accountName: 'TIEM ANH NHA CAO'
    })
  );
  const [showBankSettings, setShowBankSettings] = useState(false);
  const [qrAmountOption, setQrAmountOption] = useState<'remaining' | 'deposit50' | 'full' | 'custom'>('remaining');
  const [customQrAmount, setCustomQrAmount] = useState<number | null>(null);

  const [previewReceiptImage, setPreviewReceiptImage] = useState<{ url: string; filename: string } | null>(null);
  const [selectedContractIds, setSelectedContractIds] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState<boolean>(false);
  const [showK57Modal, setShowK57Modal] = useState<boolean>(false);

  // Lock body scroll whenever any modal is open (placed after all related state declarations)
  useScrollLock(Boolean(selectedContract || showAddModal || deleteConfirmId || customAlertMessage || showBankSettings || previewReceiptImage || showBulkDeleteModal || showK57Modal));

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

  const handleUpdateBankConfig = (newConfig: BankConfig) => {
    setBankConfig(newConfig);
    saveStoredData('rental_bank_config', newConfig);
    syncDataToFirestore('rental_bank_config', newConfig);
    if (isSupabaseConfigured) {
      syncToSupabase('rental_bank_config', newConfig);
    }
  };

  const [bankDraft, setBankDraft] = useState<BankConfig>(bankConfig);

  const [isExporting, setIsExporting] = useState<boolean>(false);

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

  const handleExportImage = async (elementId: string, filename: string) => {
    const element = document.getElementById(elementId);
    if (!element) {
      setCustomAlertMessage('Không tìm thấy dữ liệu để xuất ảnh!');
      return;
    }
    
    setIsExporting(true);
    setEditingCustomer(false);
    
    // Wait for isExporting state to remove edit buttons from DOM
    await new Promise(resolve => setTimeout(resolve, 250));
    
    // Temporarily override inline styles to neutralize margin offset
    // caused by mx-auto on large screens (web), then restore after capture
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
      // Restore original styles
      element.style.marginLeft = prevMarginLeft;
      element.style.marginRight = prevMarginRight;
      element.style.width = prevWidth;
      element.style.minWidth = prevMinWidth;
      element.style.maxWidth = prevMaxWidth;
      setIsExporting(false);
    }
  };

  const handleExportCSV = () => {
    if (filteredContracts.length === 0) {
      setCustomAlertMessage('Không có dữ liệu hợp đồng nào để xuất!');
      return;
    }

    const BOM = '\uFEFF';
    const headers = [
      'Mã Hợp Đồng',
      'Tên Khách Hàng',
      'Số Điện Thoại',
      'Loại Giấy Tờ',
      'Thông Tin Giấy Tờ',
      'Thiết Bị Thuê',
      'Ngày Bàn Giao',
      'Ngày Trả Dự Kiến',
      'Thời Hạn',
      'Tổng Tiền Thuê (VND)',
      'Đã Thanh Toán (VND)',
      'Tiền Đặt Cọc (VND)',
      'Trạng Thái',
      'Ghi Chú',
      'Ngày Lập'
    ];

    const rows = filteredContracts.map(c => {
      const cameraNames = c.items.map(item => item.cameraName).join(' + ');
      const durationText = c.is6Hours ? `Trong ngày (về trước ${c.returnTime || '18:00'})` : 'Hàng ngày';
      
      let statusVN = c.status;
      if (c.status === 'Pending') statusVN = 'Chờ bàn giao';
      else if (c.status === 'Active') statusVN = 'Đang thuê';
      else if (c.status === 'Completed') statusVN = 'Đã trả máy';
      else if (c.status === 'Overdue') statusVN = 'Quá hạn trả';
      else if (c.status === 'Cancelled') statusVN = 'Đã hủy';

      return [
        c.contractCode,
        `"${c.customerName.replace(/"/g, '""')}"`,
        `"${c.customerPhone.replace(/"/g, '""')}"`,
        c.customerDocType,
        `"${(c.customerDocNote || '').replace(/"/g, '""')}"`,
        `"${cameraNames.replace(/"/g, '""')}"`,
        c.startDate,
        c.endDate,
        `"${durationText.replace(/"/g, '""')}"`,
        c.totalPrice,
        c.paidAmount,
        c.depositAmount,
        statusVN,
        `"${(c.note || '').replace(/"/g, '""')}"`,
        c.createdAt ? new Date(c.createdAt).toLocaleDateString('vi-VN') : ''
      ];
    });

    const csvContent = BOM + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `danh_sach_don_thue_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // New Contract form state
  const [newContractForm, setNewContractForm] = useState({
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
    startDate: systemDate,
    endDate: systemDate,
    is6Hours: false,
    startTime: '08:00',
    returnTime: '14:00',
    depositAmount: 1000000,
    paidAmount: 0,
    discountPercent: 0, // Tỷ lệ tự giảm giá (%)
    customFinalPrice: null as number | null,
    note: ''
  });

  const [prevCalculatedTotal, setPrevCalculatedTotal] = useState(0);
  const [newContractCameraSearch, setNewContractCameraSearch] = useState('');
  const contractDocNoteInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!showAddModal) setNewContractCameraSearch('');
  }, [showAddModal]);

  // Predefined Contract/Rental Form templates (Mẫu đơn thuê sẵn có)
  const DEFAULT_TEMPLATES: ContractTemplate[] = useMemo(() => [
    {
      id: 'tpl-1',
      templateName: '📸 Canon Vlog Sinh Viên (6 tiếng)',
      customerName: 'Nguyễn Khánh Vy',
      customerPhone: '0965312389',
      customerDocType: 'CCCD',
      customerDocNote: 'Thẻ sinh viên gốc + CCCD đối chiếu chụp ảnh lưu file',
      selectedCameraIds: ['cam-1', 'cam-5'], // Canon R50 + Sigma 56mm f/1.4
      is6Hours: true,
      returnTime: '17:00',
      depositAmount: 2000000,
      paidAmountPct: 0,
      paidAmount: 0,
      note: 'Học viên câu lạc bộ chụp ảnh thường niên. Hỗ trợ mượn kèm sạc dự phòng + thẻ nhớ 32GB miễn phí.',
      durationDays: 1
    },
    {
      id: 'tpl-2',
      templateName: '🎥 Sự Kiện Sony Chuyên Nghiệp (2 ngày)',
      customerName: 'Phan Anh Đức',
      customerPhone: '0933441122',
      customerDocType: 'Other',
      customerDocNote: 'Giữ xe máy Wave S đỏ biển 29X3-128.91 + Đăng ký xe gốc chính chủ',
      selectedCameraIds: ['cam-3', 'cam-4'], // Sony A7M4 + Sony 24-70GM II
      is6Hours: false,
      returnTime: '18:00',
      depositAmount: 15000000,
      paidAmountPct: 50,
      paidAmount: 750000,
      note: 'Chuẩn bị sẵn 4 pin sạc đầy hơi, dock sạc đôi & thẻ nhớ 128GB chuyên dụng chụp ảnh sự kiện RAW liên tục.',
      durationDays: 2
    },
    {
      id: 'tpl-3',
      templateName: '🎞️ Nghệ Thuật Fujifilm Classic (1 ngày)',
      customerName: 'Lê Minh Tú',
      customerPhone: '0988776655',
      customerDocType: 'Passport',
      customerDocNote: 'Passport gốc chính chủ',
      selectedCameraIds: ['cam-2'], // Fuji XS10
      is6Hours: false,
      returnTime: '18:00',
      depositAmount: 5000000,
      paidAmountPct: 100,
      paidAmount: 250000,
      note: 'Hỗ trợ reset thiết bị cài sẵn profile giả lập màu phim Classic Chrome của tiệm.',
      durationDays: 1
    }
  ], []);

  const [customTemplates, setCustomTemplates] = useState<ContractTemplate[]>(() => 
    loadStoredData('custom_contract_templates', [])
  );

  const [newTemplateName, setNewTemplateName] = useState('');
  const [showSaveTemplateForm, setShowSaveTemplateForm] = useState(false);

  const allTemplates = useMemo(() => {
    return [...DEFAULT_TEMPLATES, ...customTemplates];
  }, [DEFAULT_TEMPLATES, customTemplates]);

  const handleApplyTemplate = (tpl: ContractTemplate) => {
    // Determine dynamic rate for the items in the template using the right duration
    const tplDays = tpl.durationDays || (tpl.is6Hours ? 1 : 1);
    const dailyTotal = tpl.selectedCameraIds.reduce((sum, id) => {
      const cam = cameras.find(c => c.id === id);
      return sum + (cam ? getCameraRateForDuration(cam, tplDays, tpl.is6Hours) : 0);
    }, 0);

    const calculatedTotalRate = tpl.is6Hours ? dailyTotal : dailyTotal * tplDays;
    let computedPaid = tpl.paidAmount;
    if (tpl.paidAmountPct > 0) {
      computedPaid = Math.round(calculatedTotalRate * (tpl.paidAmountPct / 100));
    }

    const calculatedEndDate = () => {
      if (tpl.is6Hours) return systemDate;
      const d = new Date(systemDate + 'T00:00:00');
      d.setDate(d.getDate() + (tplDays - 1));
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}-${mm}-${dd}`;
    };

    setNewContractForm({
      customerName: tpl.customerName,
      customerPhone: tpl.customerPhone,
      customerDocType: tpl.customerDocType,
      customerDocNote: tpl.customerDocNote,
      selectedCameraIds: tpl.selectedCameraIds.filter(id => cameras.some(c => c.id === id)),
      startDate: systemDate,
      endDate: calculatedEndDate(), 
      is6Hours: tpl.is6Hours,
      returnTime: tpl.returnTime || '18:00',
      depositAmount: tpl.depositAmount,
      paidAmount: computedPaid,
      discountPercent: tpl.discountPercent || 0,
      note: tpl.note
    });

    setCustomAlertMessage(`Đã đặt và áp dụng thành công mẫu đơn hàng: "${tpl.templateName}" vào biểu mẫu nhập hợp đồng!`);
  };

  const handleSaveAsTemplate = () => {
    if (!newContractForm.customerName || newContractForm.selectedCameraIds.length === 0) {
      setCustomAlertMessage('Vui lòng nhập tối thiểu tên khách thuê và chọn ít nhất 1 thiết bị để lưu mẫu đơn thuê!');
      return;
    }

    const nameToUse = newTemplateName.trim() || `Mẫu đơn của ${newContractForm.customerName}`;
    const newTpl: ContractTemplate = {
      id: `tpl-custom-${Date.now()}`,
      templateName: `📝 ${nameToUse}`,
      customerName: newContractForm.customerName,
      customerPhone: newContractForm.customerPhone,
      customerDocType: newContractForm.customerDocType,
      customerDocNote: newContractForm.customerDocNote,
      selectedCameraIds: [...newContractForm.selectedCameraIds],
      is6Hours: newContractForm.is6Hours,
      returnTime: newContractForm.returnTime,
      depositAmount: newContractForm.depositAmount,
      paidAmountPct: 0,
      paidAmount: newContractForm.paidAmount,
      discountPercent: newContractForm.discountPercent,
      note: newContractForm.note,
      durationDays: calculatedDays
    };

    const updated = [...customTemplates, newTpl];
    setCustomTemplates(updated);
    saveStoredData('custom_contract_templates', updated);
    setNewTemplateName('');
    setShowSaveTemplateForm(false);
    setCustomAlertMessage(`Đã khởi tạo và ghi nhớ mẫu đơn thuê mới thành công: "${nameToUse}"!`);
  };

  const handleDeleteCustomTemplate = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const updated = customTemplates.filter(t => t.id !== id);
    setCustomTemplates(updated);
    saveStoredData('custom_contract_templates', updated);
  };

  // Filters calculation
  const filteredContracts = useMemo(() => {
    return (contracts || []).filter(c => {
      if (!c) return false;
      const query = searchQuery.trim();
      const matchesSearch = matchContract(c, query).matched;

      let matchesStatus = true;
      if (statusFilter === 'UNPAID_DEPOSIT') {
        const reqDeposit = Math.round((c.totalPrice || 0) * 0.5);
        matchesStatus = c.status === 'Pending' && (c.paidAmount || 0) < reqDeposit;
      } else if (statusFilter === 'UNPAID') {
        matchesStatus = c.status !== 'Cancelled' && ((c.totalPrice || 0) - (c.paidAmount || 0) > 0);
      } else if (statusFilter !== 'ALL') {
        matchesStatus = c.status === statusFilter;
      }

      return matchesSearch && matchesStatus;
    });
  }, [contracts, searchQuery, statusFilter]);

  // Overall Contract Debt Metrics
  const totalContractDebt = useMemo(() => {
    return (contracts || [])
      .filter(c => c && c.status !== 'Cancelled')
      .reduce((sum, c) => sum + Math.max(0, (c.totalPrice || 0) - (c.paidAmount || 0)), 0);
  }, [contracts]);

  const unpaidContractsCount = useMemo(() => {
    return (contracts || []).filter(c => c && c.status !== 'Cancelled' && ((c.totalPrice || 0) > (c.paidAmount || 0))).length;
  }, [contracts]);

  // Pending Deposit (Chỉ tính các đơn Pending CHƯA cọc đủ 50%)
  const pendingDepositContracts = useMemo(() => {
    return (contracts || []).filter(c => {
      if (!c || c.status !== 'Pending') return false;
      const reqDeposit = Math.round((c.totalPrice || 0) * 0.5);
      return (c.paidAmount || 0) < reqDeposit;
    });
  }, [contracts]);

  const pendingDepositTotal = useMemo(() => {
    return pendingDepositContracts.reduce((sum, c) => {
      const reqDeposit = Math.round((c.totalPrice || 0) * 0.5);
      return sum + Math.max(0, reqDeposit - (c.paidAmount || 0));
    }, 0);
  }, [pendingDepositContracts]);

  const pendingContractsCount = pendingDepositContracts.length;

  // Pagination Configuration
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 8;

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, statusFilter]);

  const totalPages = Math.ceil(filteredContracts.length / itemsPerPage) || 1;
  
  const paginatedContracts = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredContracts.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredContracts, currentPage, itemsPerPage]);

  const isAllPageSelected = useMemo(() => {
    if (paginatedContracts.length === 0) return false;
    return paginatedContracts.every(c => selectedContractIds.includes(c.id));
  }, [paginatedContracts, selectedContractIds]);

  const handleToggleSelect = (id: string) => {
    setSelectedContractIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllCurrentPage = () => {
    if (isAllPageSelected) {
      const pageIds = new Set(paginatedContracts.map(c => c.id));
      setSelectedContractIds(prev => prev.filter(id => !pageIds.has(id)));
    } else {
      const pageIds = paginatedContracts.map(c => c.id);
      setSelectedContractIds(prev => Array.from(new Set([...prev, ...pageIds])));
    }
  };

  const handleSelectAllFiltered = () => {
    setSelectedContractIds(filteredContracts.map(c => c.id));
  };

  const handleClearSelection = () => {
    setSelectedContractIds([]);
  };

  const handleBulkDeleteConfirm = () => {
    if (onDeleteContracts) {
      onDeleteContracts(selectedContractIds);
    } else if (onDeleteContract) {
      selectedContractIds.forEach(id => onDeleteContract(id));
    }
    setSelectedContractIds([]);
    setShowBulkDeleteModal(false);
  };

  // Handle building new contract total rate
  const calculatedDays = useMemo(() => {
    if (newContractForm.is6Hours) return 1; // 6-hour is considered 1 event
    if (!newContractForm.startDate || !newContractForm.endDate) return 0;
    const start = new Date(newContractForm.startDate);
    const end = new Date(newContractForm.endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
    return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1);
  }, [newContractForm.startDate, newContractForm.endDate, newContractForm.is6Hours]);

  const totalBeforeDiscount = useMemo(() => {
    let regularDailyTotal = 0;
    let printerTotal = 0;

    newContractForm.selectedCameraIds.forEach(id => {
      const cam = cameras.find(c => c.id === id);
      if (!cam) return;
      if (cam.category === 'Printer' || cam.isPrinter) {
        const prints = newContractForm.printCounts?.[id] || 5;
        const { totalPrice } = getPrintPrice(cam, prints);
        printerTotal += totalPrice;
      } else {
        regularDailyTotal += getCameraRateForDuration(cam, calculatedDays, newContractForm.is6Hours);
      }
    });

    const camerasCost = newContractForm.is6Hours ? regularDailyTotal : regularDailyTotal * calculatedDays;
    const externalTotal = (newContractForm.externalItems || []).reduce((sum, ext) => sum + (ext.customerPrice || 0), 0);
    return camerasCost + printerTotal + externalTotal;
  }, [newContractForm.selectedCameraIds, newContractForm.externalItems, newContractForm.printCounts, calculatedDays, newContractForm.is6Hours, cameras]);

  const calculatedTotal = useMemo(() => {
    if (newContractForm.customFinalPrice !== null && newContractForm.customFinalPrice !== undefined) {
      return Math.max(0, newContractForm.customFinalPrice);
    }
    const discountAmount = Math.round(totalBeforeDiscount * ((newContractForm.discountPercent || 0) / 100));
    return Math.max(0, totalBeforeDiscount - discountAmount);
  }, [totalBeforeDiscount, newContractForm.customFinalPrice, newContractForm.discountPercent]);

  const getCameraRecommendedDeposit = (id: string): number => {
    const cam = cameras.find(c => c.id === id);
    if (cam && typeof cam.depositAmount === 'number') {
      return cam.depositAmount;
    }
    return 0;
  };

  const calculatedRecommendedDeposit = useMemo(() => {
    return newContractForm.selectedCameraIds.reduce((sum, id) => sum + getCameraRecommendedDeposit(id), 0);
  }, [newContractForm.selectedCameraIds, cameras]);

  const [prevRecommendedDeposit, setPrevRecommendedDeposit] = useState(0);

  // Auto-fill deposit amount when selecting equipment or switching to CashDeposit
  useEffect(() => {
    if (calculatedRecommendedDeposit !== prevRecommendedDeposit) {
      if (newContractForm.depositAmount === 0 || newContractForm.depositAmount === prevRecommendedDeposit || newContractForm.customerDocType === 'CashDeposit') {
        setNewContractForm(prev => ({
          ...prev,
          depositAmount: calculatedRecommendedDeposit
        }));
      }
      setPrevRecommendedDeposit(calculatedRecommendedDeposit);
    }
  }, [calculatedRecommendedDeposit, prevRecommendedDeposit, newContractForm.depositAmount, newContractForm.customerDocType]);

  // Synchronize dynamic reservation deposit value, defaulting to exactly 50% of calculated total price
  useEffect(() => {
    if (calculatedTotal !== prevCalculatedTotal) {
      const prevHalfPrice = Math.round(prevCalculatedTotal * 0.5);
      if (prevCalculatedTotal === 0 || newContractForm.paidAmount === prevHalfPrice) {
        setNewContractForm(prev => ({
          ...prev,
          paidAmount: Math.round(calculatedTotal * 0.5)
        }));
      }
      setPrevCalculatedTotal(calculatedTotal);
    }
  }, [calculatedTotal, prevCalculatedTotal, newContractForm.paidAmount]);

  const handleCreateContract = (e?: React.FormEvent, exportReceiptAfterSave = false) => {
    if (e) e.preventDefault();
    if (newContractForm.selectedCameraIds.length === 0 && (newContractForm.externalItems || []).length === 0) {
      setCustomAlertMessage('Vui lòng chọn ít nhất một thiết bị hoặc thêm máy thuê ngoài!');
      return;
    }

    if (!newContractForm.is6Hours && newContractForm.endDate < newContractForm.startDate) {
      setCustomAlertMessage('Ngày trả dự kiến không thể nhỏ hơn ngày bàn giao!');
      return;
    }

    const conflict = checkBookingConflict(
      newContractForm.selectedCameraIds,
      newContractForm.startDate,
      newContractForm.is6Hours ? newContractForm.startDate : newContractForm.endDate,
      newContractForm.is6Hours,
      contracts,
      undefined,
      newContractForm.is6Hours ? (newContractForm.startTime || '08:00') : undefined,
      newContractForm.is6Hours ? (newContractForm.returnTime || '14:00') : undefined,
      cameras
    );
    if (conflict.hasConflict) {
      setCustomAlertMessage(conflict.message);
      return;
    }

    const storeItems = newContractForm.selectedCameraIds.map(id => {
      const cam = cameras.find(c => c.id === id);
      const isPrinter = cam?.category === 'Printer' || Boolean(cam?.isPrinter);
      const prints = isPrinter ? (newContractForm.printCounts?.[id] || 5) : undefined;
      const rate = isPrinter && cam
        ? getPrintPrice(cam, prints!).totalPrice
        : (cam ? getCameraRateForDuration(cam, calculatedDays, newContractForm.is6Hours) : 0);

      const customFixed = newContractForm.customOwnerPayouts?.[id];
      const hasCustomFixed = cam?.ownershipType === 'Consigned' && customFixed !== undefined && customFixed >= 0;
      const customName = newContractForm.customItemNames?.[id]?.trim();
      const customOwner = newContractForm.customOwnerNames?.[id]?.trim();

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

    const extItems = (newContractForm.externalItems || []).map(ext => ({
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

    const newCode = generateNextContractCode(contracts, newContractForm.startDate);

    const contract: RentalContract = {
      id: `con-${Date.now()}`,
      contractCode: newCode,
      customerId: `cust-${Date.now()}`,
      customerName: newContractForm.customerName,
      customerPhone: newContractForm.customerPhone,
      customerDocType: newContractForm.customerDocType,
      customerDocNote: newContractForm.customerDocNote,
      items,
      startDate: newContractForm.startDate,
      endDate: newContractForm.is6Hours ? newContractForm.startDate : newContractForm.endDate,
      is6Hours: newContractForm.is6Hours,
      startTime: newContractForm.is6Hours ? (newContractForm.startTime || '08:00') : undefined,
      returnTime: newContractForm.is6Hours ? (newContractForm.returnTime || '14:00') : undefined,
      totalPrice: calculatedTotal,
      discountPercent: newContractForm.discountPercent,
      paidAmount: newContractForm.paidAmount,
      depositAmount: newContractForm.depositAmount,
      status: 'Pending',
      note: newContractForm.note,
      createdAt: new Date().toISOString()
    };

    onAddContract(contract);
    setShowAddModal(false);
    
    // If user clicked quick invoice export, open the receipt modal right away
    if (exportReceiptAfterSave) {
      openContractModal(contract);
    }

    // Reset form
    setNewContractForm({
      customerName: '',
      customerPhone: '',
      customerDocType: 'CCCD',
      customerDocNote: '',
      selectedCameraIds: [],
      externalItems: [],
      customOwnerPayouts: {},
      customItemNames: {},
      customOwnerNames: {},
      startDate: systemDate,
      endDate: systemDate,
      is6Hours: false,
      returnTime: '18:00',
      depositAmount: 1000000,
      paidAmount: 0,
      discountPercent: 0,
      customFinalPrice: null,
      note: ''
    });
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
        return 'bg-rose-100 text-rose-800 border-rose-200 animate-pulse';
      case 'Cancelled':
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
    }
  };

  // Tính danh sách các mã hợp đồng bị trùng lặp
  const { duplicateCodeSet, duplicateCount } = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of contracts) {
      const code = (c.contractCode || '').trim();
      if (code) {
        counts.set(code, (counts.get(code) || 0) + 1);
      }
    }
    const dups = new Set<string>();
    let dupTotal = 0;
    for (const [code, count] of counts.entries()) {
      if (count > 1) {
        dups.add(code);
        dupTotal += (count - 1);
      }
    }
    return { duplicateCodeSet: dups, duplicateCount: dupTotal };
  }, [contracts]);

  return (
    <div className="space-y-6">
      {/* Search and Filters Header */}
      <div className="bg-white border border-gray-150 rounded-xl sm:rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5 sm:space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-black text-gray-900 tracking-tight flex items-center gap-2 select-none">
              <FileText className="text-orange-600 w-4.5 h-4.5 sm:w-5 sm:h-5 shrink-0" /> Quản Lý Hợp Đồng Thuê Máy
            </h2>
            <p className="text-xs text-gray-500 leading-normal">
              Kiểm tra tính trạng hợp đồng, lưu trữ thủ tục hồ sơ thế chấp và thu tiền cọc khách hàng.
            </p>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 w-full sm:w-auto">
            <button
              onClick={handleExportCSV}
              className="bg-slate-50 border border-gray-200 text-gray-700 font-extrabold sm:font-semibold px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-lg sm:rounded-xl text-[11px] sm:text-sm flex items-center justify-center gap-1.5 hover:bg-slate-100 hover:text-gray-900 transition-all cursor-pointer shadow-4xs"
              title="Xuất định dạng CSV danh sách đã lọc"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 shrink-0" /> Xuất bản CSV
            </button>
            <button
              onClick={() => setShowAddModal(true)}
              className="bg-orange-600 text-white font-extrabold sm:font-medium px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-lg sm:rounded-xl text-[11px] sm:text-sm flex items-center justify-center gap-1.5 hover:bg-orange-700 transition-all cursor-pointer shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> Lập hợp đồng
            </button>
          </div>
        </div>

        {/* Banner cảnh báo phát hiện mã hợp đồng trùng lặp */}
        {duplicateCount > 0 && (
          <div className="bg-amber-50/90 border border-amber-300 rounded-xl p-3 sm:p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2.5 text-amber-900">
              <div className="p-2 bg-amber-200/80 text-amber-800 rounded-lg shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="text-xs">
                <span className="font-black text-amber-950 text-xs sm:text-sm">Phát hiện {duplicateCount} hợp đồng đang bị trùng mã!</span>
                <p className="text-amber-800/90 mt-0.5">
                  Các mã trùng: <strong className="font-mono">{Array.from(duplicateCodeSet).slice(0, 3).join(', ')}{duplicateCodeSet.size > 3 ? '...' : ''}</strong>. Bạn có thể bấm chuẩn hóa để tự động đánh lại số thứ tự duy nhất.
                </p>
              </div>
            </div>
            {onFixDuplicateContracts && (
              <button
                type="button"
                onClick={onFixDuplicateContracts}
                className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition shrink-0 cursor-pointer shadow-xs flex items-center gap-1.5 whitespace-nowrap self-end sm:self-center"
              >
                <CheckCircle2 className="w-4 h-4" /> Chuẩn hóa mã trùng ngay
              </button>
            )}
          </div>
        )}

        {/* Aggregate Financial Metrics Banner: Dư Nợ & Chưa Thanh Toán Cọc */}
        {(unpaidContractsCount > 0 || pendingContractsCount > 0) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
            {/* Card 1: Dư Nợ Chưa Thu */}
            {unpaidContractsCount > 0 && (
              <div className="bg-gradient-to-r from-rose-50 to-rose-100/50 border border-rose-200/90 rounded-xl p-3 sm:p-3.5 flex items-center justify-between gap-2 shadow-3xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 sm:p-2.5 bg-rose-200/80 text-rose-800 rounded-xl shrink-0">
                    <CreditCard className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-[11px] font-bold text-rose-800 uppercase tracking-wider block truncate">Dư Nợ Chưa Thu</span>
                    <span className="font-mono text-base sm:text-lg font-black text-rose-700 block truncate mt-0.5">
                      {totalContractDebt.toLocaleString()}đ
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'UNPAID' ? 'ALL' : 'UNPAID')}
                  className={`text-[10.5px] sm:text-xs font-bold px-2.5 py-1.5 rounded-lg shrink-0 transition cursor-pointer border shadow-3xs whitespace-nowrap ${
                    statusFilter === 'UNPAID'
                      ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                      : 'bg-white text-rose-800 border-rose-300 hover:bg-rose-50'
                  }`}
                >
                  {statusFilter === 'UNPAID' ? '✓ Đang lọc' : `⚠️ ${unpaidContractsCount} đơn nợ`}
                </button>
              </div>
            )}

            {/* Card 2: Chưa Thanh Toán Tiền Cọc 50% Giữ Máy */}
            {pendingContractsCount > 0 && (
              <div className="bg-gradient-to-r from-amber-50 to-amber-100/50 border border-amber-200/90 rounded-xl p-3 sm:p-3.5 flex items-center justify-between gap-2 shadow-3xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 sm:p-2.5 bg-amber-200/80 text-amber-800 rounded-xl shrink-0">
                    <Clock className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[10px] sm:text-[11px] font-bold text-amber-800 uppercase tracking-wider block truncate">Chưa Cọc 50% Giữ Máy</span>
                    <span className="font-mono text-base sm:text-lg font-black text-amber-700 block truncate mt-0.5">
                      {pendingDepositTotal.toLocaleString()}đ
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStatusFilter(statusFilter === 'UNPAID_DEPOSIT' ? 'ALL' : 'UNPAID_DEPOSIT')}
                  className={`text-[10.5px] sm:text-xs font-bold px-2.5 py-1.5 rounded-lg shrink-0 transition cursor-pointer border shadow-3xs whitespace-nowrap ${
                    statusFilter === 'UNPAID_DEPOSIT'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-white text-amber-800 border-amber-300 hover:bg-amber-50'
                  }`}
                >
                  {statusFilter === 'UNPAID_DEPOSIT' ? '✓ Đang lọc' : `⏳ ${pendingContractsCount} đơn chưa cọc`}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3">
          <div className="relative flex-grow">
            <Search className="absolute left-3 top-2.5 sm:top-3 h-3.5 w-3.5 sm:h-4 sm:w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Tìm theo mã HĐ, tên khách hàng, SĐT..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-8.5 pr-4 py-1.5 sm:py-2.5 text-xs sm:text-sm w-full border border-gray-200 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-orange-500 focus:outline-none placeholder-gray-400/80"
            />
          </div>

          <div className="flex items-center gap-2 min-w-[200px]">
            <Filter className="h-4 w-4 text-gray-500 shrink-0" />
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="text-sm w-full border border-gray-200 rounded-xl p-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="UNPAID_DEPOSIT">⏳ Chưa thanh toán cọc 50% giữ máy ({pendingContractsCount})</option>
              <option value="UNPAID">⚠️ Còn dư nợ chưa thu ({unpaidContractsCount})</option>
              <option value="Pending">Chờ giao máy (Pending)</option>
              <option value="Active">Đang cho thuê (Active)</option>
              <option value="Completed">Đã trả máy (Completed)</option>
              <option value="Overdue">Quá hạn trả (Overdue)</option>
              <option value="Cancelled">Đã hủy bỏ (Cancelled)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Contracts Table/List */}
      <div className="bg-white border border-gray-150/70 rounded-2xl shadow-sm overflow-hidden">
        {/* Mobile View Card List */}
        <div className="block lg:hidden divide-y divide-gray-100 bg-gray-50/50">
          {paginatedContracts.length > 0 && (
            <div className="p-3 bg-gray-50 border-b border-gray-150 flex items-center justify-between text-xs font-bold text-gray-750">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isAllPageSelected}
                  onChange={handleSelectAllCurrentPage}
                  className="w-4 h-4 text-orange-600 rounded border-gray-300 focus:ring-orange-500 cursor-pointer accent-orange-600"
                />
                <span>Chọn tất cả trang này ({paginatedContracts.length})</span>
              </label>
              {selectedContractIds.length > 0 && (
                <span className="text-[11px] font-bold text-orange-600 bg-orange-50 px-2 py-0.5 rounded-full border border-orange-200">
                  Đã chọn {selectedContractIds.length}
                </span>
              )}
            </div>
          )}
          {paginatedContracts.length > 0 ? (
            paginatedContracts.map(c => {
              const duration = Math.max(1, Math.ceil((new Date(c.endDate).getTime() - new Date(c.startDate).getTime()) / (1000 * 60 * 60 * 24)) + 1);
              const isSelected = selectedContractIds.includes(c.id);
              return (
                <div key={c.id} className={`p-4 sm:p-5 space-y-3 transition bg-white first:rounded-t-2xl last:rounded-b-2xl ${isSelected ? 'ring-2 ring-orange-500/80 bg-orange-50/20' : 'hover:bg-slate-50/30'}`}>
                  {/* Top section: Checkbox, Code & Status */}
                  <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-2.5">
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => handleToggleSelect(c.id)}
                        className="w-4.5 h-4.5 text-orange-600 rounded border-gray-300 focus:ring-orange-500 cursor-pointer accent-orange-600"
                      />
                      <span className={`font-mono font-bold text-xs px-2.5 py-1 rounded-lg border flex items-center gap-1.5 ${duplicateCodeSet.has(c.contractCode) ? 'bg-rose-50 text-rose-800 border-rose-300' : 'bg-gray-100 text-gray-900 border-gray-200'}`}>
                        {duplicateCodeSet.has(c.contractCode) && <AlertTriangle className="w-3 h-3 text-rose-500 shrink-0" />}
                        {c.contractCode}
                        {duplicateCodeSet.has(c.contractCode) && <span className="text-[9px] font-bold text-rose-600 uppercase ml-0.5">Trùng</span>}
                      </span>
                    </div>
                    <div className="relative inline-block" title="Nhấn để đổi trạng thái" onClick={e => e.stopPropagation()}>
                      <div className={`inline-flex items-center gap-1 border text-[10px] sm:text-xs font-bold px-2.5 py-0.5 rounded-full shadow-3xs cursor-pointer hover:ring-2 hover:ring-orange-400/50 transition-all ${getStatusBadgeClass(c.status)}`}>
                        <span>{getStatusLabel(c.status)}</span>
                        <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                      </div>
                      <select
                        value={c.status}
                        onChange={(e) => {
                          e.stopPropagation();
                          const newStatus = e.target.value as ContractStatus;
                          if (newStatus !== c.status) {
                            handleStatusChange(c.id, newStatus);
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

                  {/* Customer Information with Avatar */}
                  <div className="flex items-start gap-3 pt-0.5">
                    <div className="w-9 h-9 rounded-full bg-orange-100/80 text-orange-700 flex items-center justify-center font-bold text-xs shrink-0 border border-orange-200/45 uppercase select-none">
                      {c.customerName.trim().split(' ').pop()?.slice(0, 2) || 'KH'}
                    </div>
                    <div className="space-y-1 flex-grow">
                      <div className="text-sm font-extrabold text-gray-900">
                        {c.customerName}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5Check">
                        <a href={`tel:${c.customerPhone}`} className="inline-flex items-center gap-1 px-2.5 py-1 bg-orange-50 hover:bg-orange-100 border border-orange-100/60 rounded-lg text-[11px] text-orange-700 font-mono font-bold transition-all shrink-0">
                          <Phone className="w-3 h-3 text-orange-500 fill-orange-500/10" /> {c.customerPhone}
                        </a>
                        <span className="text-[10px] text-gray-500 bg-gray-50 border border-gray-200/50 px-1.5 py-0.5 rounded font-bold">
                          {c.customerDocType === 'Other'
                            ? (c.customerDocNote?.trim() || 'Tài sản khác')
                            : `${renderDocTypeLabel(c.customerDocType)}${c.customerDocNote?.trim() && !['Giữ CCCD gốc + 1.000.000đ', 'Giữ CCCD gốc', 'Giữ GPLX gốc', 'Giữ Hộ chiếu gốc', 'Đặt cọc tiền mặt'].includes(c.customerDocNote.trim()) ? ` (${c.customerDocNote.trim()})` : ''}`}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Equipment list */}
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-gray-400 uppercase tracking-wider select-none">Thiết bị thuê:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {c.items.map((i, idx) => (
                        <span key={idx} className="bg-orange-50/70 text-orange-700 border border-orange-100 text-[10px] sm:text-xs px-2 py-0.5 rounded-lg font-bold inline-flex items-center gap-1">
                          <Briefcase className="w-3 h-3 text-orange-400" /> {i.cameraName}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Timings */}
                  <div className="bg-gray-50/60 p-3 rounded-xl border border-gray-150/60 space-y-1.5 text-xs">
                    <div className="flex items-center gap-2 font-bold text-gray-700">
                      <Calendar className="w-3.5 h-3.5 text-gray-400 font-semibold" />
                      <span>{formatDMY(c.startDate)}{c.is6Hours ? '' : ` đến ${formatDMY(c.endDate)}`}</span>
                    </div>
                    <div className="flex items-center justify-between text-gray-500 border-t border-gray-100 pt-1.5 font-medium">
                      <span>Thời hạn thuê:</span>
                      <span className={c.is6Hours ? 'font-extrabold text-amber-700 bg-amber-50 border border-amber-250 text-[10px] px-2 py-0.5 rounded shadow-3xs inline-block' : 'font-bold text-gray-650'}>{c.is6Hours ? `⚡ 6 Tiếng (${c.startTime || '08:00'} - ${c.returnTime || '14:00'})` : `${duration} ngày`}</span>
                    </div>
                  </div>

                  {/* Pricing details */}
                  <div className="bg-slate-50/50 rounded-xl p-3 border border-slate-100 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-gray-500 font-medium">Tổng tiền thuê:</span>
                      <span className="font-mono font-bold text-gray-900 text-sm flex items-center gap-1.5">
                        {c.discountPercent ? (
                          <span className="text-[9px] font-sans font-bold text-rose-600 bg-rose-50 border border-rose-200 px-1 rounded-sm">
                            -{c.discountPercent}%
                          </span>
                        ) : null}
                        {c.totalPrice.toLocaleString()} đ
                      </span>
                    </div>
                    {c.status === 'Pending' ? (
                      (c.paidAmount || 0) > 0 ? (
                        (() => {
                          const pct = c.totalPrice > 0 ? Math.round(((c.paidAmount || 0) / c.totalPrice) * 100) : 0;
                          return (
                            <>
                              <div className="flex items-center justify-between text-xs pb-1 border-b border-gray-100">
                                <span className="text-emerald-700 font-medium">Đã cọc {pct}% giữ máy:</span>
                                <span className="font-mono font-bold text-emerald-700">
                                  {c.paidAmount.toLocaleString()} đ
                                </span>
                              </div>
                              <div className="pt-1 select-none flex items-center justify-between gap-2">
                                <div className="text-[10px] text-gray-400 font-medium">
                                  Cọc thế chấp: <strong className="text-gray-750">{c.depositAmount > 0 ? `${c.depositAmount.toLocaleString()} đ` : 'Không có'}</strong>
                                </div>
                                <div>
                                  <span className="text-[10px] bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md font-bold shadow-3xs">
                                    ✓ Đã cọc {pct}%
                                  </span>
                                </div>
                              </div>
                            </>
                          );
                        })()
                      ) : (
                        <>
                          <div className="flex items-center justify-between text-xs text-amber-850 bg-amber-50/40 px-1 rounded-sm">
                            <span className="font-medium">Cọc 50% giữ máy cần đóng:</span>
                            <span className="font-mono font-bold">
                              {(Math.round((c.totalPrice || 0) * 0.5)).toLocaleString()} đ
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-xs pb-1 border-b border-gray-100">
                            <span className="text-gray-500 font-medium">Thực tế đã thanh toán:</span>
                            <span className="font-mono font-bold text-gray-400">
                              0 đ
                            </span>
                          </div>
                          <div className="pt-1 select-none flex items-center justify-between gap-2">
                            <div className="text-[10px] text-gray-400 font-medium">
                              Cọc thế chấp: <strong className="text-gray-750">{c.depositAmount > 0 ? `${c.depositAmount.toLocaleString()} đ` : 'Không có'}</strong>
                            </div>
                            <div>
                              <span className="text-[10px] bg-amber-50 text-amber-800 border border-amber-300 px-2 py-0.5 rounded-md font-bold shadow-3xs">
                                ⏳ Chưa cọc 50%: {(Math.round((c.totalPrice || 0) * 0.5)).toLocaleString()} đ
                              </span>
                            </div>
                          </div>
                        </>
                      )
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-xs pb-1 border-b border-gray-100">
                          <span className="text-gray-500 font-medium">Đã thanh toán:</span>
                          <span className="font-mono font-bold text-emerald-600">
                            {c.paidAmount.toLocaleString()} đ
                          </span>
                        </div>
                        {/* Remaining debt & deposit details */}
                        <div className="pt-1 select-none flex items-center justify-between gap-2">
                          <div className="text-[10px] text-gray-400 font-medium">
                            Cọc thế chấp: <strong className="text-gray-750">{c.depositAmount > 0 ? `${c.depositAmount.toLocaleString()}đ` : 'Không có'}</strong>
                          </div>
                          <div>
                            {c.totalPrice - c.paidAmount > 0 ? (
                              <span className="text-[10px] bg-rose-50 text-rose-800 border border-rose-300 px-2 py-0.5 rounded-md font-bold shadow-3xs">
                                Còn nợ: {(c.totalPrice - c.paidAmount).toLocaleString()}đ
                              </span>
                            ) : (
                              <span className="text-[10px] bg-emerald-50 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-md font-bold shadow-3xs">
                                ✓ Đã thanh toán đủ
                              </span>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Ghi chú nhanh (Quick Notes for mobile) */}
                  <div className="pt-1">
                    {editingNoteId === c.id ? (
                      <div className="flex items-center gap-1.5 bg-amber-50/60 p-1.5 rounded-lg border border-amber-200">
                        <input
                          type="text"
                          value={noteDraft}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          className="w-full text-xs px-2.5 py-1.5 bg-white border border-gray-200 rounded-md focus:outline-none focus:border-orange-500 font-sans font-medium text-gray-800"
                          placeholder="Ghi chú nhanh..."
                          autoFocus
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveNote(c.id);
                            if (e.key === 'Escape') setEditingNoteId(null);
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveNote(c.id)}
                          className="p-1 text-emerald-600 hover:bg-emerald-50 rounded-md transition-colors cursor-pointer"
                          title="Lưu"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="p-1 text-rose-500 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                          title="Hủy"
                        >
                          <X className="w-3.5 h-3.5 stroke-[2.5]" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-start gap-1 group/note">
                        {cleanSystemNote(c.note) ? (
                          <div className="text-xs text-amber-800 bg-amber-50/50 border border-amber-100/80 px-3 py-2 rounded-xl flex items-start justify-between gap-1.5 w-full font-medium leading-relaxed relative pr-8">
                            <span className="break-words">{cleanSystemNote(c.note)}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteId(c.id);
                                setNoteDraft(cleanSystemNote(c.note));
                              }}
                              className="absolute right-2 top-2 p-1 text-gray-400 hover:text-orange-600 hover:bg-white rounded-md border border-gray-200 shadow-3xs transition-all cursor-pointer"
                              title="Chỉnh sửa ghi chú"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingNoteId(c.id);
                              setNoteDraft('');
                            }}
                            className="text-xs text-gray-500 hover:text-orange-600 font-bold flex items-center gap-1 hover:underline transition bg-gray-50/40 hover:bg-orange-50/30 border border-gray-250 border-dashed py-1.5 px-3 rounded-lg cursor-pointer w-full justify-center"
                          >
                            <Plus className="w-3.5 h-3.5 text-gray-400" /> Thêm ghi chú nhanh
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Actions Row */}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openContractModal(c)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 text-orange-600 hover:text-white hover:bg-orange-600 border border-orange-200 hover:border-orange-600 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-3xs active:scale-[0.98] h-10"
                    >
                      Xem chi tiết & Xử lý
                    </button>
                    {onDeleteContract && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteConfirmId(c.id);
                        }}
                        className="text-red-500 hover:text-white hover:bg-red-500 border border-red-100 hover:border-red-550 w-10 h-10 rounded-xl transition-all cursor-pointer shrink-0 flex items-center justify-center"
                        title="Xóa Hợp Đồng"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center text-gray-405 font-medium italic text-xs bg-white rounded-2xl">
              Không tìm thấy hợp đồng nào đáp ứng điều kiện.
            </div>
          )}
        </div>

        {/* Desktop View Table */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[800px]">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-100 text-gray-500 font-bold text-xs select-none uppercase tracking-wider">
                <th className="w-12 px-4 py-4 text-center">
                  <input
                    type="checkbox"
                    checked={isAllPageSelected}
                    onChange={handleSelectAllCurrentPage}
                    className="w-4 h-4 text-orange-600 rounded border-gray-300 focus:ring-orange-500 cursor-pointer accent-orange-600"
                    title="Chọn tất cả trên trang này"
                  />
                </th>
                <th className="px-6 py-4">Mã Hợp Đồng</th>
                <th className="px-6 py-4">Khách Hàng</th>
                <th className="px-6 py-4">Thiết Bị Thuê</th>
                <th className="px-6 py-4">Thời Gian Thuê</th>
                <th className="px-6 py-4 text-right">Tổng Chi Phí</th>
                <th className="px-6 py-4 text-center">Trạng Thái</th>
                <th className="px-6 py-4 text-center">Thao Tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-sm">
              {paginatedContracts.length > 0 ? (
                paginatedContracts.map(c => {
                  const duration = Math.max(1, Math.ceil((new Date(c.endDate).getTime() - new Date(c.startDate).getTime()) / (1000 * 60 * 60 * 24)) + 1);
                  const isSelected = selectedContractIds.includes(c.id);
                  return (
                    <tr key={c.id} className={`transition-colors ${isSelected ? 'bg-orange-50/70 hover:bg-orange-100/50' : 'hover:bg-gray-50/50'}`}>
                      <td className="w-12 px-4 py-4 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelect(c.id)}
                          className="w-4 h-4 text-orange-600 rounded border-gray-300 focus:ring-orange-500 cursor-pointer accent-orange-600"
                        />
                      </td>
                      <td className="px-6 py-4 font-mono font-bold text-gray-900">{c.contractCode}</td>
                      <td className="px-6 py-4">
                        <div className="font-semibold text-gray-850">{c.customerName}</div>
                        <div className="text-gray-400 font-mono text-xs flex items-center gap-1">
                          <Phone className="w-3 h-3 text-gray-400" /> {c.customerPhone}
                        </div>
                        
                        {/* Inline Quick Notes (Ghi chú nhanh) */}
                        <div className="mt-2 pt-1.5 border-t border-gray-100/80">
                          {editingNoteId === c.id ? (
                            <div className="flex items-center gap-1 max-w-[210px] bg-amber-50/60 p-1 rounded-lg border border-amber-200">
                              <input
                                type="text"
                                value={noteDraft}
                                onChange={(e) => setNoteDraft(e.target.value)}
                                className="w-full text-xs px-2 py-1 bg-white border border-gray-300 rounded-md focus:outline-hidden focus:border-orange-500 font-sans font-medium text-gray-800"
                                placeholder="Ghi chú nhanh..."
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveNote(c.id);
                                  if (e.key === 'Escape') setEditingNoteId(null);
                                }}
                              />
                              <button
                                onClick={() => handleSaveNote(c.id)}
                                className="p-1 text-emerald-600 hover:bg-emerald-50 rounded-md transition-colors cursor-pointer"
                                title="Lưu"
                              >
                                <Check className="w-3 h-3 stroke-[2.5]" />
                              </button>
                              <button
                                onClick={() => setEditingNoteId(null)}
                                className="p-1 text-rose-500 hover:bg-rose-50 rounded-md transition-colors cursor-pointer"
                                title="Hủy"
                              >
                                <X className="w-3 h-3 stroke-[2.5]" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-start gap-1 group/note max-w-[215px]">
                              {cleanSystemNote(c.note) ? (
                                <div className="text-xs text-amber-800 bg-amber-50/70 border border-amber-100/90 px-2 py-1 rounded-lg flex items-start justify-between gap-1 w-full font-medium leading-normal relative pr-6">
                                  <span className="break-all" title={cleanSystemNote(c.note)}>{cleanSystemNote(c.note)}</span>
                                  <button
                                    onClick={() => {
                                      setEditingNoteId(c.id);
                                      setNoteDraft(cleanSystemNote(c.note));
                                    }}
                                    className="absolute right-1 top-1 p-0.5 text-gray-400 hover:text-orange-600 hover:bg-white rounded border border-gray-200 shadow-3xs transition-all cursor-pointer opacity-0 group-hover/note:opacity-100"
                                    title="Chỉnh sửa ghi chú"
                                  >
                                    <Plus className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => {
                                    setEditingNoteId(c.id);
                                    setNoteDraft('');
                                  }}
                                  className="text-[10px] text-gray-400 hover:text-orange-600 font-bold flex items-center gap-1 hover:underline transition-colors py-0.5 px-2 rounded-md bg-gray-50/40 hover:bg-orange-50/30 border border-gray-200 border-dashed cursor-pointer"
                                >
                                  <Plus className="w-2.5 h-2.5 text-gray-400" /> Thêm ghi chú nhanh
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="max-w-[220px] truncate" title={c.items.map(i => i.cameraName).join(', ')}>
                          {c.items.map((i, idx) => (
                            <span key={idx} className="inline-block bg-orange-50 text-orange-700 border border-orange-100 text-xs px-2 py-0.5 rounded-md font-medium mr-1 mb-1">
                              {i.cameraName}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="text-gray-700 font-medium">{formatDMY(c.startDate)}{c.is6Hours ? '' : ` đến ${formatDMY(c.endDate)}`}</div>
                        <div className="text-gray-400 text-xs">Thời hạn: <span className={c.is6Hours ? 'font-extrabold text-amber-700 bg-amber-50 border border-amber-200 text-[11px] px-1.5 py-0.5 rounded shadow-3xs inline-block' : 'font-bold text-gray-650'}>{c.is6Hours ? `⚡ 6 Tiếng (Trả: ${c.returnTime || '18:00'})` : `${duration} ngày`}</span></div>
                      </td>
                      <td className="px-6 py-4 text-right font-mono font-bold text-gray-900">
                        <div className="flex items-center justify-end gap-1.5">
                          {c.discountPercent ? (
                            <span className="text-[10px] font-sans font-bold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                              -{c.discountPercent}%
                            </span>
                          ) : null}
                          <span>{c.totalPrice.toLocaleString()} đ</span>
                        </div>
                        <div className="text-[10px] text-gray-400 font-sans font-normal">
                          {c.status === 'Pending' ? (
                            (c.paidAmount || 0) > 0 ? (
                              (() => {
                                const pct = c.totalPrice > 0 ? Math.round(((c.paidAmount || 0) / c.totalPrice) * 100) : 0;
                                return (
                                  <span className="text-emerald-700 font-bold inline-block bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 text-[10px]" title={`Đã nhận ${c.paidAmount.toLocaleString()} đ tiền cọc giữ máy (${pct}%)`}>
                                    ✓ Đã cọc {pct}%: {c.paidAmount.toLocaleString()} đ
                                  </span>
                                );
                              })()
                            ) : (
                              <span className="text-amber-700 font-bold inline-block bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 text-[10px]" title="Khoản cọc giữ máy cần chuyển khoản để hoàn thiện duyệt lịch">
                                ⏳ Chưa cọc giữ máy
                              </span>
                            )
                          ) : (
                            <>
                              Đã thanh toán: <span className="text-emerald-600 font-semibold">{c.paidAmount.toLocaleString()} đ</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 text-center">
                        <div className="relative inline-block" title="Nhấn để đổi trạng thái" onClick={e => e.stopPropagation()}>
                          <div className={`inline-flex items-center gap-1 border text-[11px] font-bold px-2.5 py-0.5 rounded-full shadow-3xs cursor-pointer hover:ring-2 hover:ring-orange-400/50 transition-all ${getStatusBadgeClass(c.status)}`}>
                            <span>{getStatusLabel(c.status)}</span>
                            <ChevronDown className="w-3 h-3 opacity-60 shrink-0" />
                          </div>
                          <select
                            value={c.status}
                            onChange={(e) => {
                              e.stopPropagation();
                              const newStatus = e.target.value as ContractStatus;
                              if (newStatus !== c.status) {
                                handleStatusChange(c.id, newStatus);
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
                      </td>
                      <td className="px-6 py-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => openContractModal(c)}
                            className="text-orange-600 hover:text-white hover:bg-orange-600 border border-orange-200 hover:border-orange-600 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer"
                          >
                            Xem chi tiết / Xử lý
                          </button>
                          {onDeleteContract && (
                            <button
                              onClick={() => {
                                setDeleteConfirmId(c.id);
                              }}
                              className="text-red-500 hover:text-white hover:bg-red-500 border border-red-100 hover:border-red-550 p-1.5 rounded-lg transition-all cursor-pointer"
                              title="Xóa Hợp Đồng"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-gray-400 font-medium italic">
                    Không tìm thấy hợp đồng nào đáp ứng điều kiện.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Contract manager pagination controls */}
        {totalPages > 1 && (
          <div className="px-3 sm:px-6 py-3 sm:py-4 border-t border-gray-150 flex flex-col items-center gap-3 bg-gray-50/60 select-none">
            <span className="text-xs text-gray-500 font-medium text-center">
              Hiển thị từ <span className="font-bold text-gray-800">{(currentPage - 1) * itemsPerPage + 1}</span> tới <span className="font-bold text-gray-800">{Math.min(currentPage * itemsPerPage, filteredContracts.length)}</span> trong tổng số <span className="font-bold text-gray-800">{filteredContracts.length}</span> hợp đồng
            </span>
            <div className="flex items-center gap-1 overflow-x-auto max-w-full pb-1" style={{ scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch' }}>
              <button
                type="button"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer shrink-0"
                title="Trang trước"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              
              {Array.from({ length: totalPages }, (_, idx) => idx + 1).map(page => (
                <button
                  key={page}
                  type="button"
                  onClick={() => setCurrentPage(page)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer shrink-0 ${
                    currentPage === page
                      ? 'bg-orange-600 border border-orange-600 text-white shadow-xs'
                      : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  {page}
                </button>
              ))}

              <button
                type="button"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                className="p-1.5 rounded-lg border border-gray-200 bg-white text-gray-600 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer shrink-0"
                title="Trang sau"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Contract Detail & Status Transition Modal */}
      {selectedContract && typeof document !== 'undefined' && createPortal(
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
                  <FileText className="w-4.5 h-4.5 sm:w-5 sm:h-5 shrink-0" /> <span className="truncate">Hợp đồng {selectedContract.contractCode}</span>
                </h3>
                <p className="text-[10px] sm:text-xs text-white/80 mt-0.5 truncate">Lập lúc: {new Date(selectedContract.createdAt).toLocaleString('vi-VN')}</p>
              </div>
              <button
                onClick={() => setSelectedContract(null)}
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
              {/* Overdue Alert banner */}
              {selectedContract.status === 'Overdue' && (
                <div className="bg-rose-50 border border-rose-200 p-3 sm:p-3.5 rounded-xl flex items-start gap-2 text-rose-800">
                  <ShieldAlert className="w-4 h-4 sm:w-5 sm:h-5 shrink-0 mt-0.5" />
                  <div>
                    <h5 className="font-bold text-xs sm:text-sm">Hợp đồng này đang bị QUÁ HẠN TRẢ máy!</h5>
                    <p className="text-[11px] sm:text-xs mt-1">
                      Hãy gọi máy liên hệ ngay cho khách hàng: <span className="font-bold font-mono text-gray-950 underline">{selectedContract.customerPhone}</span>. Lập biên bản phụ thu nếu máy trả muộn so với cam kết ban đầu.
                    </p>
                  </div>
                </div>
              )}

              <div id="contract-receipt-capture" className="bg-white p-3 sm:p-4 rounded-2xl space-y-3 font-sans text-gray-900 w-full box-border">
                {/* Visual Invoice Title for image export */}
                <div className="text-center space-y-1 border-b border-gray-200 pb-2.5">
                  <h3 className="text-base sm:text-lg font-black text-gray-900 uppercase tracking-wide">
                    HÓA ĐƠN BÀN GIAO & THANH TOÁN
                  </h3>
                  <div className="flex items-center justify-center gap-2 text-[10.5px] sm:text-[11px] text-gray-500 font-mono whitespace-nowrap">
                    <span>Mã HĐ: <strong className="text-orange-600 font-bold">{selectedContract.contractCode}</strong></span>
                    <span className="text-gray-300 font-normal">•</span>
                    <span>Ngày lập: {new Date(selectedContract.createdAt).toLocaleString('vi-VN')}</span>
                  </div>
                </div>

                {/* Section 1: Customer details & Timings in Mobile Standardized Layout */}
                <div className="bg-slate-50/80 p-2 sm:p-3.5 border border-slate-200/80 rounded-xl space-y-3" style={{overflow: 'visible'}}>
                  {/* Customer Info & QR Code Row (Synchronized side-by-side on both mobile and desktop) */}
                  <div className={`flex ${editingCustomer ? 'flex-col sm:flex-row' : 'flex-row'} flex-nowrap gap-2 sm:gap-3 items-start justify-between`}>
                    {/* Customer Info */}
                    <div className="space-y-1 min-w-0 flex-1 overflow-hidden">
                      <div className="flex items-center justify-between mb-0.5">
                        <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">THÔNG TIN KHÁCH THUÊ</h4>
                        {onUpdateContractCustomer && !editingCustomer && !isExporting && (
                          <button
                            type="button"
                            data-no-export="true"
                            onClick={() => {
                              setEditingCustomer(true);
                              setCustomerDraft({
                                name: selectedContract.customerName,
                                phone: selectedContract.customerPhone,
                                docType: selectedContract.customerDocType,
                                docNote: selectedContract.customerDocNote || ''
                              });
                            }}
                            className="no-export-item flex items-center gap-1 text-[10px] font-bold text-orange-600 hover:bg-orange-50 border border-orange-200 px-2 py-0.5 rounded-lg transition cursor-pointer"
                            title="Sửa thông tin khách thuê"
                          >
                            <Edit2 className="w-3 h-3" /> Sửa
                          </button>
                        )}
                      </div>

                      {editingCustomer ? (
                        <div className="space-y-2 bg-orange-50/60 border border-orange-200 p-2.5 rounded-xl">
                          <div>
                            <label className="text-[10px] font-extrabold text-gray-500 uppercase block mb-1">Họ tên *</label>
                            <input
                              type="text"
                              value={customerDraft.name}
                              onChange={e => setCustomerDraft(d => ({ ...d, name: e.target.value }))}
                              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-bold focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white text-gray-900"
                              placeholder="Nguyễn Văn A"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-extrabold text-gray-500 uppercase block mb-1">Số điện thoại *</label>
                            <input
                              type="tel"
                              value={customerDraft.phone}
                              onChange={e => setCustomerDraft(d => ({ ...d, phone: e.target.value }))}
                              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white text-gray-900"
                              placeholder="09xxxxxxxx"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] font-extrabold text-gray-500 uppercase block mb-1">Loại thế chấp</label>
                            <select
                              value={customerDraft.docType}
                              onChange={e => setCustomerDraft(d => ({ ...d, docType: e.target.value as RentalContract['customerDocType'] }))}
                              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-bold focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white text-gray-800"
                            >
                              <option value="CCCD">Giữ căn cước (CCCD)</option>
                              <option value="GPLX">Giữ bằng lái (GPLX)</option>
                              <option value="Passport">Giữ hộ chiếu (Passport)</option>
                              <option value="CashDeposit">Đặt cọc tiền mặt</option>
                              <option value="Other">Hình thức khác</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] font-extrabold text-gray-500 uppercase block mb-1">Mô tả thế chấp</label>
                            <input
                              type="text"
                              value={customerDraft.docNote}
                              onChange={e => setCustomerDraft(d => ({ ...d, docNote: e.target.value }))}
                              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-xs font-bold focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white text-gray-900"
                              placeholder="VD: CCCD gốc + xe Wave đỏ"
                            />
                          </div>
                          <div className="flex gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (!customerDraft.name.trim() || !customerDraft.phone.trim()) {
                                  setCustomAlertMessage('Vui lòng nhập đầy đủ tên và số điện thoại!');
                                  return;
                                }
                                onUpdateContractCustomer!(
                                  selectedContract.id,
                                  customerDraft.name.trim(),
                                  customerDraft.phone.trim(),
                                  customerDraft.docType,
                                  customerDraft.docNote.trim()
                                );
                                setSelectedContract(prev => prev ? {
                                  ...prev,
                                  customerName: customerDraft.name.trim(),
                                  customerPhone: customerDraft.phone.trim(),
                                  customerDocType: customerDraft.docType,
                                  customerDocNote: customerDraft.docNote.trim()
                                } : null);
                                setEditingCustomer(false);
                              }}
                              className="flex-1 flex items-center justify-center gap-1.5 bg-orange-600 hover:bg-orange-700 text-white text-xs font-black py-1.5 rounded-lg transition cursor-pointer"
                            >
                              <Save className="w-3.5 h-3.5" /> Lưu thay đổi
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCustomer(false)}
                              className="px-3 py-1.5 text-xs font-bold text-gray-600 bg-white border border-gray-300 hover:bg-gray-100 rounded-lg transition cursor-pointer"
                            >
                              Hủy
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <p className="font-black text-gray-900 text-sm sm:text-base">{selectedContract.customerName}</p>
                          <div className="text-xs space-y-1.5">
                            <p className="text-gray-600 font-mono font-bold">SĐT: {selectedContract.customerPhone}</p>
                            <p className="text-gray-600 text-xs truncate flex items-center gap-1">
                              <span className="text-gray-500 font-medium shrink-0">Thế chấp:</span>
                              <span className="font-bold font-mono text-gray-850 truncate">
                                {selectedContract.customerDocType === 'Other'
                                  ? (selectedContract.customerDocNote?.trim() || 'Tài sản khác')
                                  : `${renderDocTypeLabel(selectedContract.customerDocType)}${
                                      selectedContract.customerDocNote?.trim() && 
                                      !['Giữ CCCD gốc + 1.000.000đ', 'Giữ CCCD gốc', 'Giữ GPLX gốc', 'Giữ Hộ chiếu gốc', 'Đặt cọc tiền mặt'].includes(selectedContract.customerDocNote.trim())
                                        ? ` (${selectedContract.customerDocNote.trim()})`
                                        : ''
                                    }`}
                              </span>
                            </p>
                          </div>
                        </div>
                      )}

                      {/* THÔNG TIN THỜI HẠN NẰM NGAY DƯỚI THẾ CHẤP */}
                      <div className="pt-2 border-t border-dashed border-gray-200 space-y-1">
                        <div className="flex items-center justify-between">
                          <h4 className="text-[10px] uppercase font-bold text-gray-400 tracking-wider">THÔNG TIN THỜI HẠN</h4>
                          {!isExporting && onUpdateContract && !editingDates && (
                            <button
                              type="button"
                              data-no-export="true"
                              onClick={() => {
                                setDateDraft({
                                  startDate: selectedContract.startDate,
                                  endDate: selectedContract.endDate,
                                  is6Hours: Boolean(selectedContract.is6Hours),
                                  startTime: selectedContract.startTime || '08:00',
                                  returnTime: selectedContract.returnTime || '14:00'
                                });
                                setEditingDates(true);
                              }}
                              className="no-export-item flex items-center gap-1 text-[10px] font-bold text-orange-600 hover:bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded-lg transition cursor-pointer"
                              title="Sửa lịch thuê máy"
                            >
                              <Edit2 className="w-3 h-3" /> Sửa lịch
                            </button>
                          )}
                          {!isExporting && editingDates && (
                            <span className="text-[10px] font-bold text-orange-600 bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded-lg animate-pulse">
                              Đang sửa...
                            </span>
                          )}
                        </div>

                        <div className="space-y-1 text-xs">
                          <div className="flex items-center gap-1.5 flex-nowrap">
                            <span className="text-gray-500 font-medium text-[11px] whitespace-nowrap shrink-0">Bắt đầu:</span>
                            <strong className="text-gray-900 font-bold font-mono text-[10.5px] sm:text-xs whitespace-nowrap">{formatDMY(selectedContract.startDate)}</strong>
                          </div>
                          <div className="flex items-center gap-1.5 flex-nowrap">
                            <span className="text-gray-500 font-medium text-[11px] whitespace-nowrap shrink-0">Hạn trả máy:</span>
                            <strong className="text-gray-900 font-bold font-mono text-[10.5px] sm:text-xs whitespace-nowrap">
                              {selectedContract.is6Hours ? `Gói 6h (${selectedContract.startTime || '08:00'} - ${selectedContract.returnTime || '14:00'})` : formatDMY(selectedContract.endDate)}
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
                      <div className={`w-full flex items-center ${isExporting ? 'justify-center' : 'justify-between'} mb-1.5 px-0.5`}>
                        <span className="text-[8px] sm:text-[9.5px] font-black uppercase text-gray-700 tracking-wider whitespace-nowrap">
                          QR THANH TOÁN
                        </span>
                        {!isExporting && isAdmin && (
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
                          if (!isExporting && isAdmin) {
                            setBankDraft(bankConfig);
                            setShowBankSettings(true);
                          }
                        }}
                        className={`w-full mt-1.5 pt-1 border-t border-dashed border-gray-200 flex flex-col items-center justify-center text-center ${!isExporting && isAdmin ? 'cursor-pointer hover:bg-orange-50/70 p-0.5 rounded-lg transition' : ''}`}
                        title={isAdmin ? "Bấm để cài đặt Số tài khoản & Tên tài khoản" : undefined}
                      >
                        <div className="w-full flex items-center justify-center gap-0.5 flex-wrap leading-tight">
                          <span className="text-[8px] sm:text-[9px] font-bold text-gray-400 uppercase tracking-tight">STK:</span>
                          <span 
                            className="text-[10px] sm:text-[11px] font-black font-mono text-gray-900 tracking-tight select-all break-all"
                            title="Số tài khoản"
                          >
                            {bankConfig.accountNo?.trim() || (isAdmin ? 'Chưa nhập' : '---')}
                          </span>
                        </div>
                        <div className="w-full mt-0.5">
                          <span 
                            className="text-[8px] sm:text-[9px] font-extrabold uppercase text-gray-700 tracking-tight leading-tight line-clamp-1 truncate max-w-full block" 
                            title={bankConfig.accountName || 'Tên chủ tài khoản'}
                          >
                            {bankConfig.accountName?.trim() || (isAdmin ? '(Bấm thêm tên)' : '')}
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
                              selectedContract.items.map(i => i.cameraId),
                              dateDraft.startDate,
                              targetEnd,
                              dateDraft.is6Hours,
                              contracts,
                              selectedContract.id,
                              dateDraft.is6Hours ? dateDraft.startTime : undefined,
                              dateDraft.is6Hours ? dateDraft.returnTime : undefined,
                              cameras
                            );

                            if (conflict.hasConflict) {
                              setCustomAlertMessage(conflict.message);
                              return;
                            }

                            const financial = recalculateContractFinancials(
                              selectedContract.items,
                              dateDraft.startDate,
                              targetEnd,
                              dateDraft.is6Hours,
                              selectedContract.discountPercent || 0,
                              cameras
                            );

                            const updated: RentalContract = {
                              ...selectedContract,
                              startDate: dateDraft.startDate,
                              endDate: targetEnd,
                              is6Hours: dateDraft.is6Hours,
                              startTime: dateDraft.is6Hours ? dateDraft.startTime : undefined,
                              returnTime: dateDraft.is6Hours ? dateDraft.returnTime : undefined,
                              items: financial.items,
                              totalPrice: financial.totalPrice
                            };

                            setSelectedContract(updated);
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
                    {!isExporting && onUpdateContract && !editingItems && (
                      <button
                        type="button"
                        data-no-export="true"
                        onClick={() => {
                          setItemsDraft([...selectedContract.items]);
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
                              selectedContract.startDate,
                              selectedContract.endDate,
                              Boolean(selectedContract.is6Hours),
                              contracts,
                              selectedContract.id,
                              selectedContract.startTime,
                              selectedContract.returnTime,
                              cameras
                            );

                            if (conflict.hasConflict) {
                              setCustomAlertMessage(conflict.message);
                              return;
                            }

                            const financial = recalculateContractFinancials(
                              itemsDraft,
                              selectedContract.startDate,
                              selectedContract.endDate,
                              Boolean(selectedContract.is6Hours),
                              selectedContract.discountPercent || 0,
                              cameras
                            );

                            const updated: RentalContract = {
                              ...selectedContract,
                              items: financial.items,
                              totalPrice: financial.totalPrice,
                              depositAmount: financial.depositAmount
                            };

                            setSelectedContract(updated);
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
                      {selectedContract.items.map((i, idx) => (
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
                  {selectedContract.discountPercent ? (
                    <div className="flex justify-between items-center text-xs sm:text-sm">
                      <span className="text-gray-600 font-medium">Giảm giá tự động:</span>
                      <span className="font-bold text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded text-xs shrink-0">-{selectedContract.discountPercent}%</span>
                    </div>
                  ) : null}

                  <div className="flex justify-between items-center text-xs sm:text-sm gap-2">
                    <span className="text-gray-700 font-semibold">Tiền thuê thiết bị:</span>
                    <span className="font-bold text-gray-900 text-sm sm:text-base font-mono shrink-0">{selectedContract.totalPrice.toLocaleString()}đ</span>
                  </div>

                  {/* DÒNG PHÍ PHÁT SINH NẾU CÓ */}
                  {(selectedContract.extraFee && selectedContract.extraFee > 0) ? (
                    <div className="flex justify-between items-center text-xs sm:text-sm gap-2 bg-amber-100/70 border border-amber-300/80 px-2 py-1 rounded-lg">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="font-extrabold text-amber-900 shrink-0">Phí phát sinh:</span>
                        <span className="text-[11px] text-amber-800 font-medium truncate">({selectedContract.extraFeeReason || 'Phụ thu phát sinh'})</span>
                      </div>
                      <span className="font-black text-rose-700 text-sm font-mono shrink-0">+{selectedContract.extraFee.toLocaleString()}đ</span>
                    </div>
                  ) : null}

                  {/* TỔNG TIỀN THANH TOÁN */}
                  <div className="flex justify-between items-center text-xs sm:text-sm border-t border-orange-200/60 pt-2 font-black text-gray-900 gap-2">
                    <span>Tổng tiền thanh toán:</span>
                    <span className="text-orange-700 text-base font-mono shrink-0">
                      {(selectedContract.totalPrice + (selectedContract.extraFee || 0)).toLocaleString()}đ
                    </span>
                  </div>

                  {/* ĐÃ CỌC / ĐÃ THU */}
                  <div className="flex justify-between items-center text-xs sm:text-sm border-t border-orange-200/60 pt-2 text-gray-700 gap-2">
                    <span className="font-medium text-amber-900">
                      {selectedContract.status === 'Pending' ? 'Khách đã cọc (đặt trước):' : 'Khách đã thanh toán:'}
                    </span>
                    <span className="font-bold text-emerald-700 font-mono shrink-0">{selectedContract.paidAmount.toLocaleString()}đ</span>
                  </div>

                  {/* CÒN LẠI */}
                  <div className="flex justify-between items-center text-xs sm:text-sm border-t border-orange-300 pt-2 font-bold text-gray-900 gap-2">
                    <span>
                      {selectedContract.status === 'Pending' ? 'Còn lại khi nhận máy:' : 'Còn lại cần thanh toán:'}
                    </span>
                    {(() => {
                      const remaining = Math.max(0, (selectedContract.totalPrice + (selectedContract.extraFee || 0)) - selectedContract.paidAmount);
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
                          {selectedContract.customerDocNote?.trim() ? selectedContract.customerDocNote.trim() : 'Hoàn trả khi trả máy'}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-bold text-gray-700 font-mono text-sm">{selectedContract.depositAmount.toLocaleString()}đ</span>
                      {!isExporting && onUpdateContract && (
                        <button
                          type="button"
                          data-no-export="true"
                          onClick={() => {
                            setDepositDraft({
                              amount: selectedContract.depositAmount || 0,
                              docType: selectedContract.customerDocType || 'CCCD',
                              docNote: selectedContract.customerDocNote || ''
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
                    {!isExporting && !editingRules && onUpdateContract && (
                      <button
                        type="button"
                        data-no-export="true"
                        onClick={() => {
                          setRulesDraft(selectedContract.rentalRules || localStorage.getItem('caos_default_rental_rules') || DEFAULT_RENTAL_RULES);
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
                                ...selectedContract,
                                rentalRules: rulesDraft.trim()
                              };
                              if (saveRulesAsDefault) {
                                localStorage.setItem('caos_default_rental_rules', rulesDraft.trim());
                              }
                              setSelectedContract(updated);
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
                      {selectedContract.rentalRules || localStorage.getItem('caos_default_rental_rules') || DEFAULT_RENTAL_RULES}
                    </div>
                  )}
                </div>

                {/* KHU VỰC THU PHÍ PHÁT SINH & HOÀN TẤT ĐƠN (Chỉ hiển thị trên giao diện, không xuất ảnh) */}
                {!isExporting && onUpdateContract && (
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
                              const isCompleted = selectedContract.status === 'Completed';
                              const newPaidAmount = isCompleted
                                ? (selectedContract.totalPrice || 0) + extraFeeDraft
                                : selectedContract.paidAmount;

                              const updated: RentalContract = {
                                ...selectedContract,
                                extraFee: extraFeeDraft,
                                extraFeeReason: extraFeeReasonDraft.trim(),
                                paidAmount: newPaidAmount
                              };
                              setSelectedContract(updated);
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
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setExtraFeeDraft(selectedContract.extraFee || 0);
                            setExtraFeeReasonDraft(selectedContract.extraFeeReason || '');
                            setEditingExtraFee(true);
                          }}
                          className="flex-1 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 font-bold text-xs py-2 px-3 rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer shadow-3xs"
                        >
                          <DollarSign className="w-3.5 h-3.5 text-amber-700" />
                          <span>{selectedContract.extraFee ? 'Sửa phụ phí phát sinh' : '+ Thu phí phát sinh'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

              </div>

              {/* Status Update Quick Controls - Centered */}
              <div className="border-t border-gray-150 pt-2 space-y-1.5 shrink-0 text-center">
                <h4 className="text-[9.5px] uppercase font-bold text-gray-400 tracking-wider text-center">
                  XÁC NHẬN CỌC & BÀN GIAO MÁY
                </h4>
                
                <div className="flex flex-wrap gap-1.5 justify-center items-center">
                  {selectedContract.status === 'Pending' && (() => {
                    const totalPrice = selectedContract.totalPrice || 0;
                    const deposit50 = Math.round(totalPrice * 0.5);
                    const paid = selectedContract.paidAmount || 0;
                    const isUnpaid = paid === 0;
                    const isPaidFull = paid >= totalPrice && totalPrice > 0;
                    const isDeposit50 = paid > 0 && !isPaidFull;

                    return (
                      <div className="w-full space-y-1.5">
                        {/* Thanh 3 nấc cọc nhỏ gọn, thanh thoát */}
                        <div className="w-full bg-slate-100/90 border border-slate-200/90 rounded-xl p-0.5 flex items-center gap-0.5">
                          {/* 1. Chưa cọc */}
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateContractStatus(selectedContract.id, 'Pending', 'Khách hàng chưa thanh toán tiền cọc 50% để giữ máy.', 0);
                              setSelectedContract({
                                ...selectedContract,
                                status: 'Pending',
                                paidAmount: 0
                              });
                            }}
                            className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] font-semibold transition-all flex items-center justify-center gap-1 cursor-pointer select-none ${
                              isUnpaid
                                ? 'bg-[#5046e4] text-white shadow-xs font-bold'
                                : 'text-gray-600 hover:text-gray-900 hover:bg-white/70'
                            }`}
                          >
                            <span>⏳ Chưa cọc</span>
                          </button>

                          {/* 2. Cọc 50% */}
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateContractStatus(selectedContract.id, 'Pending', 'Đã nhận đủ 50% tiền cọc giữ máy chuyển khoản từ khách hàng.', deposit50);
                              setSelectedContract({
                                ...selectedContract,
                                status: 'Pending',
                                paidAmount: deposit50
                              });
                            }}
                            className={`flex-1 py-1 px-1.5 rounded-lg text-[11px] font-semibold transition-all flex items-center justify-center gap-1 cursor-pointer select-none ${
                              isDeposit50
                                ? 'bg-[#5046e4] text-white shadow-xs font-bold'
                                : 'text-amber-800 hover:text-amber-950 hover:bg-white/70'
                            }`}
                          >
                            <span>Cọc 50% ({deposit50.toLocaleString()}đ)</span>
                          </button>

                          {/* 3. Đủ 100% */}
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateContractStatus(selectedContract.id, 'Pending', 'Khách hàng đã thanh toán trước đủ 100% tiền thuê.', totalPrice);
                              setSelectedContract({
                                ...selectedContract,
                                status: 'Pending',
                                paidAmount: totalPrice
                              });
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
                            onUpdateContractStatus(selectedContract.id, 'Active', 'Bàn giao thiết bị và chụp ảnh lưu hồ sơ cọc.');
                            setSelectedContract(prev => prev ? ({ ...prev, status: 'Active' }) : null);
                          }}
                          className="w-full bg-[#1e60ff] hover:bg-blue-700 text-white font-bold py-2 px-3 rounded-xl shadow-xs text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition active:scale-[0.99]"
                        >
                          <Check className="w-4 h-4 text-white stroke-[2.5]" />
                          <span>Bàn giao máy (Bắt đầu thuê)</span>
                        </button>
                      </div>
                    );
                  })()}

                  {selectedContract.status === 'Active' && (
                    <div className="w-full space-y-1.5">
                      <button
                        onClick={() => {
                          const finalTotal = selectedContract.totalPrice + (selectedContract.extraFee || 0);
                          onUpdateContractStatus(selectedContract.id, 'Completed', 'Mọi thiết bị được thu hồi đầy đủ và thanh toán tất toán toàn bộ.', finalTotal);
                          setSelectedContract(prev => prev ? ({ ...prev, status: 'Completed', paidAmount: finalTotal }) : null);
                        }}
                        className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-3 rounded-xl shadow-xs text-xs sm:text-sm flex items-center justify-center gap-1.5 cursor-pointer transition active:scale-[0.99]"
                      >
                        <Check className="w-4 h-4 text-white stroke-[2.5]" />
                        <span>✓ Hoàn tất đơn & Trả máy</span>
                      </button>
                      <button
                        onClick={() => {
                          onUpdateContractStatus(selectedContract.id, 'Overdue', 'Hợp đồng trễ hạn chưa trả, liên hệ chưa phản hồi.');
                          setSelectedContract(prev => prev ? ({ ...prev, status: 'Overdue' }) : null);
                        }}
                        className="w-full bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold py-1.5 px-3 rounded-xl text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                        <span>Báo quá hạn (Overdue)</span>
                      </button>
                    </div>
                  )}

                  {selectedContract.status === 'Overdue' && (
                    <button
                      onClick={() => {
                        const finalTotal = selectedContract.totalPrice + (selectedContract.extraFee || 0);
                        onUpdateContractStatus(selectedContract.id, 'Completed', 'Đã thu hồi thành công sau thời gian trễ hạn. Thu thêm phụ thu.', finalTotal);
                        setSelectedContract(prev => prev ? ({ ...prev, status: 'Completed', paidAmount: finalTotal }) : null);
                      }}
                      className="bg-emerald-600 text-white font-bold px-4 py-2 rounded-xl text-xs hover:bg-emerald-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shrink-0"
                    >
                      <Check className="w-4 h-4 text-white" /> Tất toán nhận lại máy (Đã thu hồi)
                    </button>
                  )}

                  {selectedContract.status === 'Completed' && (
                    <p className="text-gray-400 text-xs italic flex items-center justify-center gap-2 py-1">
                      <Check className="w-4 h-4 text-emerald-500 shrink-0" /> Hợp đồng đã hoàn thành chu trình thanh toán & thu hồi thiết bị.
                    </p>
                  )}

                  {selectedContract.status === 'Cancelled' && (
                    <div className="w-full space-y-2 flex flex-col items-center">
                      <p className="text-gray-500 text-xs italic flex items-center justify-center gap-1.5 py-0.5 font-medium">
                        <X className="w-4 h-4 text-rose-500 shrink-0" /> Hợp đồng này đang ở trạng thái <strong className="text-rose-600">ĐÃ HỦY</strong>.
                      </p>
                      <div className="flex flex-wrap gap-2 justify-center items-center">
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateContractStatus(selectedContract.id, 'Pending', 'Khách hàng có nhu cầu đặt lại thiết bị, đã khôi phục hợp đồng.');
                            setSelectedContract(prev => prev ? ({ ...prev, status: 'Pending' }) : null);
                          }}
                          className="bg-amber-600 hover:bg-amber-700 text-white font-bold px-3.5 py-2 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95 whitespace-nowrap"
                          title="Khôi phục trạng thái về Chờ nhận máy"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Khôi phục đặt lịch (Chờ nhận)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateContractStatus(selectedContract.id, 'Active', 'Bàn giao thiết bị và chụp ảnh lưu hồ sơ cọc.');
                            setSelectedContract(prev => prev ? ({ ...prev, status: 'Active' }) : null);
                          }}
                          className="bg-blue-600 text-white font-bold px-3.5 py-2 rounded-xl text-xs hover:bg-blue-700 transition-colors flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 whitespace-nowrap"
                          title="Bàn giao máy và bắt đầu tính thời gian thuê"
                        >
                          <Check className="w-3.5 h-3.5" /> Bàn giao máy ngay (Bắt đầu thuê)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Print Simulate buttons - Centered */}
            <div className="bg-gray-50 px-4 sm:px-5 py-3.5 flex flex-wrap gap-2.5 justify-center items-center border-t border-gray-150 shrink-0">
              <button
                type="button"
                className="bg-white hover:bg-gray-100 border border-gray-300 text-gray-800 font-bold text-xs px-3.5 py-2 rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-4xs min-h-[38px] whitespace-nowrap"
                onClick={() => setShowK57Modal(true)}
                title="In hóa đơn khổ nhiệt K57 (58mm)"
              >
                <Printer className="w-4 h-4 text-gray-700" />
                <span>In Bill K57</span>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExportImage('contract-receipt-capture', `${selectedContract.contractCode}_thong_tin_thue.png`)}
                className="bg-orange-600 hover:bg-orange-700 disabled:bg-orange-400 text-white font-bold text-xs px-3.5 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-4xs border border-transparent min-h-[38px] whitespace-nowrap"
              >
                <ImageIcon className="w-4 h-4" /> {isExporting ? 'Đang tạo...' : 'Xuất ảnh Hợp đồng'}
              </button>

              {selectedContract.status !== 'Cancelled' && selectedContract.status !== 'Completed' && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateContractStatus(selectedContract.id, 'Cancelled', 'Khách hàng hủy đặt lịch do thay đổi kế hoạch.');
                    setSelectedContract(prev => prev ? ({ ...prev, status: 'Cancelled' }) : null);
                  }}
                  className="bg-gray-100 hover:bg-gray-200 border border-gray-300 text-gray-700 font-bold text-xs px-3.5 py-2 rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-4xs min-h-[38px] whitespace-nowrap"
                  title="Hủy lịch đặt hợp đồng này"
                >
                  <X className="w-3.5 h-3.5 text-gray-500" /> Hủy đặt lịch
                </button>
              )}

              {onDeleteContract && (
                <button
                  type="button"
                  onClick={() => {
                    setDeleteConfirmId(selectedContract.id);
                  }}
                  className="bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer px-3.5 py-2 rounded-xl transition-all min-h-[38px] shadow-4xs whitespace-nowrap"
                  title="Xóa vĩnh viễn hợp đồng này"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" /> Xóa Hợp Đồng
                </button>
              )}

              <button
                type="button"
                onClick={() => setSelectedContract(null)}
                className="bg-gray-800 text-white hover:bg-gray-900 border border-transparent font-bold text-xs px-5 py-2 rounded-xl transition-colors cursor-pointer text-center min-h-[38px] whitespace-nowrap"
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
        contract={selectedContract}
        bankConfig={bankConfig}
        customQrImage={customQrImage}
        shopName={shopName}
      />

      {/* Add New Contract Form Modal */}
      {showAddModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-[9999] animate-fade-in"
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden self-center border border-gray-100 animate-scale-up flex flex-col max-h-[90vh]">
            <div className="bg-orange-600 px-6 py-4 text-white flex justify-between items-center shrink-0">
              <h3 className="font-bold text-lg flex items-center gap-2">
                <FileText className="w-5 h-5" /> Lập Hợp Đồng Thuê Máy Mới
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-white hover:text-gray-200 font-bold text-xl cursor-pointer"
              >
                &times;
              </button>
            </div>

            <form 
              onSubmit={handleCreateContract} 
              className="p-6 space-y-4 flex-1 overflow-y-auto overscroll-contain modal-scrollable"
              style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="relative">
                  <label className="block text-xs font-bold text-gray-700 mb-1">Họ tên khách hàng *</label>
                  {(() => {
                    const query = newContractForm.customerName.trim().toLowerCase();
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
                      ? allKnown.filter(k => k.name.toLowerCase().includes(query) && k.name !== newContractForm.customerName)
                      : [];
                    return (
                      <>
                        <div className="relative">
                          <input
                            type="text"
                            required
                            value={newContractForm.customerName}
                            onChange={e => {
                              setHideCustomerSuggestions(false);
                              setNewContractForm({ ...newContractForm, customerName: e.target.value });
                            }}
                            onFocus={() => setHideCustomerSuggestions(false)}
                            onKeyDown={e => {
                              if (e.key === 'Escape') setHideCustomerSuggestions(true);
                            }}
                            className="w-full border border-gray-200 rounded-lg p-2 pr-8 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                            placeholder="Nguyễn Văn A"
                            autoComplete="off"
                          />
                          {newContractForm.customerName && (
                            <button
                              type="button"
                              onClick={() => {
                                setNewContractForm({ ...newContractForm, customerName: '' });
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
                                  setNewContractForm({ ...newContractForm, customerName: sug.name, customerPhone: sug.phone || newContractForm.customerPhone });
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
                    const phone = newContractForm.customerPhone.trim();
                    const matchedCustomer = phone.length >= 8
                      ? (customers.find(c => c.phone === phone) ||
                         contracts.reduce((found: any, c) => found || (c.customerPhone === phone ? { name: c.customerName } : null), null))
                      : null;
                    return (
                      <div className="relative">
                        <input
                          type="tel"
                          required
                          value={newContractForm.customerPhone}
                          onChange={e => {
                            const newPhone = e.target.value;
                            const found = newPhone.trim().length >= 8
                              ? (customers.find(c => c.phone === newPhone.trim()) ||
                                 contracts.reduce((f: any, c) => f || (c.customerPhone === newPhone.trim() ? { name: c.customerName } : null), null))
                              : null;
                            if (found && !newContractForm.customerName) {
                              setNewContractForm({ ...newContractForm, customerPhone: newPhone, customerName: found.name });
                            } else {
                              setNewContractForm({ ...newContractForm, customerPhone: newPhone });
                            }
                          }}
                          className={`w-full border rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none ${matchedCustomer ? 'border-emerald-400 bg-emerald-50/50' : 'border-gray-200'}`}
                          placeholder="0912xxxxxx"
                        />
                        {matchedCustomer && (
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-emerald-700 font-semibold">
                            <span>✓</span>
                            <span>Khách cũ: <span className="font-bold">{matchedCustomer.name}</span></span>
                            {newContractForm.customerName !== matchedCustomer.name && (
                              <button
                                type="button"
                                onClick={() => setNewContractForm({ ...newContractForm, customerName: matchedCustomer.name })}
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
                  <label className="block text-xs font-bold text-gray-700 mb-1">Loại cọc thế chấp</label>
                  <select
                    value={newContractForm.customerDocType}
                    onChange={e => {
                      const val = e.target.value as any;
                      const nextData = { ...newContractForm, customerDocType: val };
                      if (val === 'CCCD_And_1M') {
                        nextData.depositAmount = 1000000;
                      } else if (val === 'Other') {
                        nextData.depositAmount = 0;
                        setTimeout(() => {
                          contractDocNoteInputRef.current?.focus();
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
                      setNewContractForm(nextData);
                    }}
                    className="w-full border border-gray-200 rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white font-medium text-gray-700"
                  >
                    <option value="CCCD">Giữ căn cước (CCCD)</option>
                    <option value="GPLX">Giữ bằng lái (GPLX)</option>
                    <option value="Passport">Giữ hộ chiếu (Passport)</option>
                    <option value="CashDeposit">Đặt cọc tiền mặt</option>
                    <option value="Other">Hình thức khác</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Mô tả cọc thế chấp {newContractForm.customerDocType === 'Other' && <span className="text-orange-600 font-bold">* (Viết ghi chú)</span>}
                  </label>
                  <input
                    ref={contractDocNoteInputRef}
                    type="text"
                    value={newContractForm.customerDocNote}
                    onChange={e => setNewContractForm({ ...newContractForm, customerDocNote: e.target.value })}
                    className={`w-full border rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none transition-all ${
                      newContractForm.customerDocType === 'Other' ? 'border-orange-400 bg-orange-50/20' : 'border-gray-200'
                    }`}
                    placeholder={newContractForm.customerDocType === 'Other' ? 'Viết ghi chú thế chấp (VD: Xe máy, cavet, thẻ SV...)' : 'VD: CCCD chính chủ + xe máy Wave đỏ'}
                  />
                </div>
              </div>

              {/* Equipment Multi Check selectors */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <div className="flex items-center gap-1.5">
                    <div className="w-6 h-6 rounded-lg bg-orange-500 text-white flex items-center justify-center shadow-xs shrink-0">
                      <svg className="w-3.5 h-3.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                      </svg>
                    </div>
                    <span className="text-xs sm:text-sm font-bold text-gray-800">
                      Chọn thiết bị thuê *
                    </span>
                  </div>
                  {newContractForm.selectedCameraIds.length > 0 ? (
                    <span className="bg-orange-50 text-orange-700 border border-orange-200 text-[11px] font-bold px-2.5 py-0.5 rounded-full shadow-2xs">
                      Đã chọn: {newContractForm.selectedCameraIds.length} máy
                    </span>
                  ) : (
                    <span className="text-[11px] text-gray-400 font-medium">
                      Chưa chọn máy nào
                    </span>
                  )}
                </div>

                {/* Ô tìm kiếm thiết bị */}
                <div className="relative mb-2">
                  <Search className="w-3.5 h-3.5 text-orange-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={newContractCameraSearch}
                    onChange={e => setNewContractCameraSearch(e.target.value)}
                    placeholder="Tìm theo tên máy, mã số, seri (VD: R50, XT20, M100...)"
                    className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-gray-250 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-500/50 text-gray-900 placeholder-gray-400 font-medium shadow-3xs transition"
                  />
                  {newContractCameraSearch && (
                    <button
                      type="button"
                      onClick={() => setNewContractCameraSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-0.5 rounded-full hover:bg-gray-100 transition cursor-pointer"
                      title="Xóa tìm kiếm"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Card list */}
                <div className="border border-gray-250 rounded-xl p-2 bg-white shadow-2xs max-h-[220px] overflow-y-auto space-y-1.5">
                  {(() => {
                    const availableCameras = cameras.filter(cam => cam.status !== 'Maintenance');
                    if (availableCameras.length === 0) {
                      return (
                        <p className="text-xs text-gray-400 italic text-center py-4">
                          Hiện không có thiết bị khả dụng (toàn bộ thiết bị đang bảo trì).
                        </p>
                      );
                    }
                    const filteredCameras = newContractCameraSearch.trim()
                      ? availableCameras.filter(cam =>
                          smartMatch(`${cam.name || ''} ${cam.shortName || ''} ${cam.serialNumber || ''} ${cam.category || ''}`, newContractCameraSearch)
                        )
                      : availableCameras;

                    if (filteredCameras.length === 0) {
                      return (
                        <div className="py-4 text-center space-y-1 select-none">
                          <p className="text-xs text-gray-500 font-medium">
                            Không tìm thấy thiết bị nào khớp "{newContractCameraSearch}"
                          </p>
                          <button
                            type="button"
                            onClick={() => setNewContractCameraSearch('')}
                            className="text-[11px] text-orange-600 font-bold hover:underline cursor-pointer"
                          >
                            Xóa bộ lọc để hiện lại {availableCameras.length} thiết bị
                          </button>
                        </div>
                      );
                    }

                    return filteredCameras.map(cam => {
                      const isSelected = newContractForm.selectedCameraIds.includes(cam.id);
                      const isPrinter = cam.category === 'Printer' || Boolean(cam.isPrinter);
                      const printCount = newContractForm.printCounts?.[cam.id] || 5;
                      const printPricing = isPrinter ? getPrintPrice(cam, printCount) : null;

                      const targetEnd = newContractForm.is6Hours ? newContractForm.startDate : (newContractForm.endDate || newContractForm.startDate);
                      const isBusy = Boolean(
                        !cam.allowOverlapBooking &&
                        newContractForm.startDate &&
                        targetEnd &&
                        checkBookingConflict(
                          [cam.id],
                          newContractForm.startDate,
                          targetEnd,
                          newContractForm.is6Hours,
                          contracts,
                          undefined,
                          newContractForm.is6Hours ? (newContractForm.startTime || '08:00') : undefined,
                          newContractForm.is6Hours ? (newContractForm.returnTime || '14:00') : undefined,
                          cameras
                        ).hasConflict
                      );
                      const isDisabledBusy = isBusy && !isSelected;

                      return (
                        <div
                          key={cam.id}
                          onClick={() => {
                            if (isDisabledBusy) return;
                            if (isSelected) {
                              setNewContractForm({
                                ...newContractForm,
                                selectedCameraIds: newContractForm.selectedCameraIds.filter(id => id !== cam.id)
                              });
                            } else {
                              setNewContractForm({
                                ...newContractForm,
                                selectedCameraIds: [...newContractForm.selectedCameraIds, cam.id],
                                printCounts: {
                                  ...newContractForm.printCounts,
                                  [cam.id]: newContractForm.printCounts?.[cam.id] || 5
                                }
                              });
                            }
                          }}
                          title={isDisabledBusy ? 'Thiết bị đã có lịch thuê trong khoảng thời gian này' : undefined}
                          className={`p-2.5 rounded-xl select-none transition-all duration-150 border ${
                            isDisabledBusy
                              ? 'bg-gray-100 border-gray-200 opacity-60 cursor-not-allowed'
                              : isSelected
                                ? 'bg-orange-50 border-orange-300 shadow-sm cursor-pointer'
                                : 'bg-gray-50/60 border-transparent hover:bg-orange-50/40 hover:border-orange-100 cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            {/* Custom checkbox */}
                            <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-all duration-150 ${
                              isDisabledBusy
                                ? 'border-gray-300 bg-gray-200'
                                : isSelected
                                  ? 'bg-orange-500 border-orange-500 shadow-sm'
                                  : 'border-gray-300 bg-white'
                            }`}>
                              {isSelected && <Check className="w-3 h-3 text-white" strokeWidth={3} />}
                            </div>
                            {/* Camera info */}
                            <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className={`text-xs sm:text-sm font-bold truncate ${
                                  isDisabledBusy
                                    ? 'text-gray-500'
                                    : isSelected
                                      ? 'text-orange-700'
                                      : 'text-gray-800'
                                }`}>
                                  {cam.name}
                                </span>
                                <span className="bg-gray-100 text-gray-500 text-[9px] px-1.5 py-0.5 rounded font-mono shrink-0">
                                  {cam.serialNumber}
                                </span>
                              </div>
                              {isDisabledBusy ? (
                                <span className="text-[10px] font-bold shrink-0 px-2 py-0.5 rounded-full bg-gray-200 text-gray-600 border border-gray-300">
                                  Đã kín lịch
                                </span>
                              ) : (
                                <span className={`text-[11px] font-extrabold shrink-0 px-2 py-0.5 rounded-full transition-all ${
                                  isSelected ? 'bg-orange-600 text-white' : 'bg-orange-50 text-orange-700'
                                }`}>
                                  {isPrinter
                                    ? (isSelected
                                        ? `${printPricing?.totalPrice.toLocaleString()}đ (${printCount} tấm)`
                                        : '40k/tấm (từ 33k)'
                                      )
                                    : (newContractForm.is6Hours
                                        ? `${(cam.price6Hours ?? Math.round((cam.price1Day ?? cam.dailyRate) * 0.6)).toLocaleString()}đ /6h`
                                        : (calculatedDays > 0
                                          ? `${Math.round(getCameraRateForDuration(cam, calculatedDays, false)).toLocaleString()}đ/ngày`
                                          : `${(cam.price1Day ?? cam.dailyRate).toLocaleString()}đ/ngày`
                                        )
                                      )
                                  }
                                </span>
                              )}
                            </div>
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
                                      setNewContractForm(prev => ({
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
                                      setNewContractForm(prev => ({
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
                                      setNewContractForm(prev => ({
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
                <div className="mt-2.5 pt-2.5 border-t border-gray-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-violet-900 whitespace-nowrap">
                      Máy thuê ngoài <span className="hidden sm:inline">(Không thuộc kho)</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setNewContractForm(prev => ({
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

                  {(newContractForm.externalItems || []).length > 0 && (
                    <div className="space-y-2">
                      {(newContractForm.externalItems || []).map((ext, idx) => (
                        <div key={ext.id} className="bg-violet-50/80 border border-violet-200 rounded-xl p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-violet-900">
                              Máy thuê ngoài #{idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setNewContractForm(prev => ({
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
                                  setNewContractForm(prev => ({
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
                                  setNewContractForm(prev => ({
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
                                  setNewContractForm(prev => ({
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
                                  setNewContractForm(prev => ({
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
                                  setNewContractForm(prev => ({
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
                      setNewContractForm(prev => ({ ...prev, is6Hours: false }));
                    }}
                    className={`py-2.5 px-2 text-xs sm:text-sm font-bold rounded-xl transition-all duration-200 cursor-pointer border-2 text-center flex flex-col items-center justify-center gap-1 ${
                      !newContractForm.is6Hours
                        ? 'bg-gradient-to-r from-orange-600 to-orange-500 text-white border-orange-600 shadow-md ring-2 ring-orange-300/60 scale-[1.01]'
                        : 'bg-white hover:bg-orange-50 text-gray-700 hover:text-orange-950 border-gray-200 hover:border-orange-300 shadow-xs'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-black whitespace-nowrap">
                      <Calendar className={`w-4 h-4 shrink-0 ${!newContractForm.is6Hours ? 'text-white' : 'text-orange-600'}`} />
                      <span className={!newContractForm.is6Hours ? 'text-white' : 'text-gray-800'}>Thuê theo ngày</span>
                    </div>
                    <span className={`text-[10px] sm:text-[11px] whitespace-nowrap leading-tight ${!newContractForm.is6Hours ? 'text-orange-50 font-semibold' : 'text-gray-500 font-medium'}`}>
                      Tính theo mốc ngày lũy tiến
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setNewContractForm(prev => ({
                        ...prev,
                        is6Hours: true,
                        endDate: prev.startDate,
                        startTime: prev.startTime || '08:00',
                        returnTime: add6Hours(prev.startTime || '08:00')
                      }));
                    }}
                    className={`py-2.5 px-2 text-xs sm:text-sm font-bold rounded-xl transition-all duration-200 cursor-pointer border-2 text-center flex flex-col items-center justify-center gap-1 ${
                      newContractForm.is6Hours
                        ? 'bg-gradient-to-r from-amber-600 to-amber-500 text-white border-amber-600 shadow-md ring-2 ring-amber-300/60 scale-[1.01]'
                        : 'bg-white hover:bg-amber-50 text-gray-700 hover:text-amber-950 border-gray-200 hover:border-amber-300 shadow-xs'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-black whitespace-nowrap">
                      <Zap className={`w-4 h-4 shrink-0 ${newContractForm.is6Hours ? 'text-yellow-300 fill-yellow-300 drop-shadow-sm' : 'text-amber-600 fill-amber-500'}`} />
                      <span className={newContractForm.is6Hours ? 'text-white' : 'text-gray-800'}>Thuê nhanh 6 tiếng</span>
                    </div>
                    <span className={`text-[10px] sm:text-[11px] whitespace-nowrap leading-tight ${newContractForm.is6Hours ? 'text-white font-semibold' : 'text-gray-500 font-medium'}`}>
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
                    <Calendar className="w-3.5 h-3.5 text-orange-600" />
                    <span>Thời gian thuê máy:</span>
                  </label>
                  <span className="text-[11px] font-extrabold text-orange-700 bg-orange-100/90 px-2.5 py-0.5 rounded-full shadow-3xs">
                    {newContractForm.is6Hours 
                      ? `⚡ Thuê 6h (${newContractForm.startTime || '08:00'} - ${newContractForm.returnTime || '14:00'})` 
                      : `📅 Thuê ${calculatedDays > 0 ? calculatedDays : 1} ngày`}
                  </span>
                </div>

                {/* Nội dung chọn ngày/giờ */}
                {newContractForm.is6Hours ? (
                  <div className="space-y-2 w-full min-w-0">
                    <div className="w-full min-w-0">
                      <label className="block text-[11px] sm:text-xs font-bold text-gray-700 mb-1">
                        Ngày thuê máy *
                      </label>
                      <div className="relative w-full cursor-pointer group">
                        <div className="w-full h-10 bg-white border border-gray-300 group-hover:border-orange-500 rounded-xl px-3 flex items-center justify-between shadow-2xs transition-colors">
                          <div className="flex items-center gap-2 min-w-0">
                            <Calendar className="w-4 h-4 text-orange-600 shrink-0" />
                            <span className="text-xs sm:text-sm font-bold text-gray-850 tracking-wide truncate">
                              {newContractForm.startDate ? formatDMY(newContractForm.startDate) : 'Chọn ngày'}
                            </span>
                          </div>
                          <span className="text-[10px] font-semibold text-orange-700 bg-orange-50 group-hover:bg-orange-100 border border-orange-200/80 px-1.5 py-0.5 rounded shrink-0 transition-colors">
                            Đổi
                          </span>
                        </div>
                        <input
                          type="date"
                          required
                          value={newContractForm.startDate}
                          onChange={e => {
                            const d = e.target.value;
                            setNewContractForm(prev => ({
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
                          value={newContractForm.startTime || '08:00'}
                          onChange={e => {
                            let t = e.target.value;
                            if (/^\d{2}$/.test(t) && (newContractForm.startTime || '').length === 1) {
                              t = t + ':';
                            }
                            setNewContractForm(prev => ({
                              ...prev,
                              startTime: t,
                              returnTime: /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? add6Hours(t) : prev.returnTime
                            }));
                          }}
                          onBlur={e => {
                            const t = e.target.value;
                            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
                              setNewContractForm(prev => ({ ...prev, startTime: '08:00', returnTime: add6Hours('08:00') }));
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
                          value={newContractForm.returnTime || '14:00'}
                          onChange={e => {
                            let t = e.target.value;
                            if (/^\d{2}$/.test(t) && (newContractForm.returnTime || '').length === 1) {
                              t = t + ':';
                            }
                            setNewContractForm(prev => ({ ...prev, returnTime: t }));
                          }}
                          onBlur={e => {
                            const t = e.target.value;
                            if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
                              setNewContractForm(prev => ({ ...prev, returnTime: add6Hours(prev.startTime || '08:00') }));
                            }
                          }}
                          className="block w-full max-w-full box-border h-10 border border-amber-300 bg-amber-50/50 rounded-xl px-2 py-1 text-xs sm:text-sm font-bold text-amber-950 focus:ring-2 focus:ring-amber-500 focus:outline-none text-center tracking-wider shadow-2xs"
                          title="Giờ trả máy (định dạng 24h, tự động cộng 6 tiếng từ giờ lấy)"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] text-amber-800 font-semibold bg-amber-100/50 px-2.5 py-1 rounded-lg">
                      ⏱️ Tự động tính: {newContractForm.startTime || '08:00'} ➔ {newContractForm.returnTime || '14:00'} (đủ 6 tiếng)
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
                            <Calendar className="w-4 h-4 text-orange-600 shrink-0" />
                            <span className="text-xs sm:text-sm font-bold text-gray-850 tracking-wide truncate">
                              {newContractForm.startDate ? formatDMY(newContractForm.startDate) : 'Chọn ngày'}
                            </span>
                          </div>
                          <span className="text-[10px] font-semibold text-orange-700 bg-orange-50 group-hover:bg-orange-100 border border-orange-200/80 px-1.5 py-0.5 rounded shrink-0 transition-colors">
                            Đổi
                          </span>
                        </div>
                        <input
                          type="date"
                          required
                          value={newContractForm.startDate}
                          onChange={e => {
                            const d = e.target.value;
                            setNewContractForm(prev => ({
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
                            <Calendar className="w-4 h-4 text-orange-600 shrink-0" />
                            <span className="text-xs sm:text-sm font-bold text-gray-850 tracking-wide truncate">
                              {newContractForm.endDate ? formatDMY(newContractForm.endDate) : 'Chọn ngày'}
                            </span>
                          </div>
                          <span className="text-[10px] font-semibold text-orange-700 bg-orange-50 group-hover:bg-orange-100 border border-orange-200/80 px-1.5 py-0.5 rounded shrink-0 transition-colors">
                            Đổi
                          </span>
                        </div>
                        <input
                          type="date"
                          required
                          min={newContractForm.startDate}
                          value={newContractForm.endDate}
                          onChange={e => setNewContractForm({ ...newContractForm, endDate: e.target.value })}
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
                      value={newContractForm.depositAmount ?? 0}
                      onChange={v => setNewContractForm({ ...newContractForm, depositAmount: v })}
                      placeholder="0"
                      allowZero={true}
                      className="border border-gray-250 bg-white rounded-xl p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                      suffixColor="gray"
                    />
                    {calculatedRecommendedDeposit > 0 && (
                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => setNewContractForm({ ...newContractForm, depositAmount: calculatedRecommendedDeposit })}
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
                      {newContractForm.paidAmount > 0 && calculatedTotal > 0 && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                          newContractForm.paidAmount === Math.round(calculatedTotal * 0.5)
                            ? 'bg-amber-200/80 text-amber-900 border border-amber-300'
                            : 'bg-blue-100 text-blue-900 border border-blue-200'
                        }`}>
                          {newContractForm.paidAmount === Math.round(calculatedTotal * 0.5)
                            ? 'Đúng 50%'
                            : `Cọc ${Math.round((newContractForm.paidAmount / calculatedTotal) * 100)}%`}
                        </span>
                      )}
                    </div>
                    <MoneyInput
                      value={newContractForm.paidAmount || 0}
                      onChange={v => setNewContractForm({ ...newContractForm, paidAmount: v })}
                      placeholder="VD: 500.000"
                      className="border border-gray-250 bg-white rounded-xl p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                      suffixColor="gray"
                    />
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setNewContractForm({ ...newContractForm, paidAmount: Math.round(calculatedTotal * 0.5) })}
                        className={`w-full min-w-0 text-[11px] font-bold py-1 px-1.5 rounded-lg border transition-all cursor-pointer text-center truncate ${
                          newContractForm.paidAmount === Math.round(calculatedTotal * 0.5) && calculatedTotal > 0
                            ? 'bg-amber-500 border-amber-600 text-white shadow-xs font-black'
                            : 'bg-white hover:bg-gray-50 text-gray-700 border-gray-250'
                        }`}
                        title={`Cọc 50% (${(Math.round(calculatedTotal * 0.5)).toLocaleString()} đ)`}
                      >
                        50% ({(Math.round(calculatedTotal * 0.5)).toLocaleString()}đ)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewContractForm({ ...newContractForm, paidAmount: 0 })}
                        className={`w-full min-w-0 text-[11px] font-bold py-1 px-1.5 rounded-lg border transition-all cursor-pointer text-center truncate ${
                          newContractForm.paidAmount === 0
                            ? 'bg-gray-700 border-gray-800 text-white shadow-xs font-black'
                            : 'bg-white hover:bg-gray-50 text-gray-700 border-gray-250'
                        }`}
                        title="Không thu cọc giữ máy (0 đ)"
                      >
                        Không cọc (0đ)
                      </button>
                    </div>
                    <div className="text-[11px] text-gray-600 pt-0.5">
                      {newContractForm.paidAmount > 0 ? (
                        <span>
                          {newContractForm.paidAmount === Math.round(calculatedTotal * 0.5) ? (
                            <span className="text-amber-900 font-semibold">✓ Đã cọc 50% ({(newContractForm.paidAmount).toLocaleString()}đ)</span>
                          ) : (
                            <span className="text-blue-800 font-semibold">✓ Cọc {calculatedTotal > 0 ? Math.round((newContractForm.paidAmount / calculatedTotal) * 100) : 0}% ({(newContractForm.paidAmount).toLocaleString()}đ)</span>
                          )}
                          {calculatedTotal > newContractForm.paidAmount && (
                            <span> · Còn thu: <strong className="text-orange-700 font-bold">{(calculatedTotal - newContractForm.paidAmount).toLocaleString()}đ</strong></span>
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
                      {newContractForm.discountPercent > 0 && totalBeforeDiscount > 0 ? (
                        <span className="text-[10px] font-bold text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full shrink-0">
                          -{(totalBeforeDiscount - calculatedTotal).toLocaleString()}đ (-{newContractForm.discountPercent}%)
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
                          value={newContractForm.discountPercent || ''}
                          onChange={e => {
                            const val = Math.min(100, Math.max(0, parseFloat(e.target.value) || 0));
                            const newFinal = Math.round(totalBeforeDiscount * (1 - val / 100));
                            setNewContractForm(prev => ({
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
                          value={newContractForm.customFinalPrice !== null && newContractForm.customFinalPrice !== undefined ? newContractForm.customFinalPrice : calculatedTotal}
                          onChange={finalPrice => {
                            if (!totalBeforeDiscount || totalBeforeDiscount <= 0) {
                              setNewContractForm(prev => ({ ...prev, discountPercent: 0, customFinalPrice: 0 }));
                              return;
                            }
                            const val = finalPrice ?? 0;
                            let calculatedPct = 0;
                            if (totalBeforeDiscount > 0 && val < totalBeforeDiscount) {
                              const discountAmount = totalBeforeDiscount - val;
                              const rawPct = (discountAmount / totalBeforeDiscount) * 100;
                              calculatedPct = Number(rawPct.toFixed(2));
                            }
                            setNewContractForm(prev => ({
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
                          setNewContractForm(prev => ({
                            ...prev,
                            discountPercent: pct,
                            customFinalPrice: newFinal
                          }));
                        }}
                        className={`py-1 text-[11px] font-bold rounded-lg border transition-all cursor-pointer text-center ${
                          newContractForm.discountPercent === pct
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
                    value={newContractForm.note}
                    onChange={e => setNewContractForm({ ...newContractForm, note: e.target.value })}
                    className="w-full bg-white border border-gray-250 rounded-xl p-2.5 text-xs sm:text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none resize-none flex-1 min-h-[68px]"
                    placeholder="Nhu cầu lấy máy sớm, lens lọc, phụ kiện kèm theo..."
                  />
                </div>
              </div>

              {/* Nhập số tiền trả chủ máy / thuê ngoài riêng cho đơn này (nếu có máy ký gửi) */}
              {(() => {
                const consignedCams = newContractForm.selectedCameraIds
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
                        const hasOverride = newContractForm.customOwnerPayouts?.[cam.id] !== undefined;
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
                                  value={hasOverride ? newContractForm.customOwnerPayouts[cam.id] : defaultVal}
                                  onChange={val => setNewContractForm(prev => ({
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
                                  value={newContractForm.customItemNames?.[cam.id] || ''}
                                  onChange={e => setNewContractForm(prev => ({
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
                                  value={newContractForm.customOwnerNames?.[cam.id] || ''}
                                  onChange={e => setNewContractForm(prev => ({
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
                <div className="bg-gradient-to-r from-orange-50 to-amber-50/40 border border-orange-100 rounded-xl p-2.5 sm:p-3 text-xs text-orange-850 flex items-center justify-between gap-3 font-medium shadow-2xs">
                  <div className="min-w-0 flex-1 leading-snug">
                    <span className="font-extrabold text-orange-900">Chi tiết tạm tính:</span>{' '}
                    <span>
                      {newContractForm.selectedCameraIds.length} thiết bị &times;{' '}
                      {newContractForm.is6Hours ? 'Gói thuê 6 tiếng' : `${calculatedDays} ngày`}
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
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2.5 sm:py-2 text-xs sm:text-sm font-medium text-gray-650 hover:bg-gray-105 rounded-xl transition-colors cursor-pointer text-center whitespace-nowrap"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={() => handleCreateContract(undefined, true)}
                  className="bg-amber-600 hover:bg-amber-700 text-white font-bold px-3.5 sm:px-4 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ImageIcon className="w-4 h-4 shrink-0" />
                  <span>Lưu & Xuất hóa đơn</span>
                </button>
                <button
                  type="submit"
                  className="bg-orange-600 text-white font-bold px-4 sm:px-5 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm hover:bg-orange-700 transition-all cursor-pointer text-center whitespace-nowrap"
                >
                  Tạo hợp đồng
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}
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
              Bạn có chắc chắn muốn xóa vĩnh viễn hợp đồng này? Hành động này sẽ cập nhật lại trạng thái thiết bị và tự động xóa hồ sơ khách hàng tương ứng (nếu khách không còn đơn thuê nào khác).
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
                  setSelectedContract(null); // Close detail modal if open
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
            <div className="flex items-center gap-2.5 text-orange-600">
              <span className="p-2 bg-orange-50 rounded-xl">
                <FileText className="w-5 h-5 text-orange-600" />
              </span>
              <h4 className="font-bold text-base text-gray-900">Thông báo hệ thống</h4>
            </div>
            <p className="text-sm text-gray-655 leading-relaxed">{customAlertMessage}</p>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setCustomAlertMessage(null)}
                className="bg-orange-600 text-white font-medium px-5 py-2 rounded-xl text-sm hover:bg-orange-700 transition-all cursor-pointer"
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {/* Bank & QR Settings Modal */}
      {showBankSettings && isAdmin && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in">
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

      {/* Floating Bulk Action Bar */}
      {selectedContractIds.length > 0 && typeof document !== 'undefined' && createPortal(
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] bg-gray-900/95 backdrop-blur-md text-white px-4 py-3 rounded-2xl shadow-2xl flex items-center gap-3 border border-gray-700/80 max-w-xl w-[94%] sm:w-auto animate-fade-in">
          <div className="flex items-center gap-2 font-bold text-xs sm:text-sm whitespace-nowrap">
            <span className="bg-orange-600 text-white w-6 h-6 rounded-full flex items-center justify-center text-xs font-black shadow-xs">
              {selectedContractIds.length}
            </span>
            <span>Đã chọn</span>
          </div>

          {selectedContractIds.length < filteredContracts.length && (
            <button
              type="button"
              onClick={handleSelectAllFiltered}
              className="text-xs text-orange-400 hover:text-orange-300 underline font-medium cursor-pointer whitespace-nowrap hidden sm:inline"
            >
              Chọn tất cả ({filteredContracts.length})
            </button>
          )}

          <div className="h-4 w-px bg-gray-700 hidden sm:block" />

          {(onDeleteContracts || onDeleteContract) && (
            <button
              type="button"
              onClick={() => setShowBulkDeleteModal(true)}
              className="bg-red-600 hover:bg-red-700 active:bg-red-800 text-white font-bold text-xs sm:text-sm px-3.5 py-1.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer shadow-xs ml-auto sm:ml-0 whitespace-nowrap"
            >
              <Trash2 className="w-4 h-4" />
              <span>Xóa ({selectedContractIds.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleClearSelection}
            className="text-gray-400 hover:text-white text-xs px-2.5 py-1.5 rounded-lg hover:bg-gray-800 transition cursor-pointer whitespace-nowrap font-medium"
          >
            Bỏ chọn
          </button>
        </div>,
        document.body
      )}

      {/* Bulk Delete Confirmation Modal */}
      {showBulkDeleteModal && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[99999] animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden animate-scale-up border border-gray-100 p-6 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <span className="p-2.5 bg-red-50 rounded-xl">
                <Trash2 className="w-6 h-6 text-red-600" />
              </span>
              <div>
                <h3 className="font-black text-lg text-gray-900">Xác nhận xóa hàng loạt</h3>
                <p className="text-xs text-gray-500">Thao tác này sẽ xóa vĩnh viễn dữ liệu</p>
              </div>
            </div>

            <div className="bg-red-50/70 border border-red-200 rounded-xl p-3 text-xs text-red-900 space-y-1">
              <p className="font-bold">
                Bạn đang chuẩn bị xóa vĩnh viễn <span className="text-red-700 font-black text-sm">{selectedContractIds.length}</span> hợp đồng đã chọn.
              </p>
              <p className="text-red-700">
                Toàn bộ các hợp đồng này sẽ bị xóa khỏi bộ nhớ máy và đồng bộ xóa sạch trên máy chủ Cloud.
              </p>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowBulkDeleteModal(false)}
                className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleBulkDeleteConfirm}
                className="bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2 rounded-xl text-sm transition-all cursor-pointer shadow-sm flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Đồng ý xóa ({selectedContractIds.length} đơn)</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
