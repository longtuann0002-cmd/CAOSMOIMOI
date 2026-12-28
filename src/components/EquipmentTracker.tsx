import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Camera, RentalContract } from '../types';
import MoneyInput from './MoneyInput';
import { Search, Plus, Filter, Camera as CameraIcon, CheckCircle, Flame, Server, ShieldCheck, RefreshCw, Trash2, Edit2, ChevronLeft, ChevronRight, Download, FileSpreadsheet, Image as ImageIcon, Upload, Link as LinkIcon, Sparkles, ArrowLeft, ArrowRight, GripVertical } from 'lucide-react';
import { matchCamera } from '../utils/searchUtils';
import { useScrollLock } from '../utils/useScrollLock';

interface EquipmentTrackerProps {
  cameras: Camera[];
  onAddCamera: (camera: Camera) => void;
  onUpdateCamera: (camera: Camera) => void;
  onDeleteCamera: (id: string) => void;
  onReorderCameras?: (cameras: Camera[]) => void;
  currentUserRole?: string;
  contracts?: RentalContract[];
  initialSearchQuery?: string;
  systemDate?: string;
}

export default function EquipmentTracker({
  cameras,
  onAddCamera,
  onUpdateCamera,
  onDeleteCamera,
  onReorderCameras,
  currentUserRole,
  contracts = [],
  initialSearchQuery,
  systemDate = '2026-06-17'
}: EquipmentTrackerProps) {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery || '');

  useEffect(() => {
    if (initialSearchQuery !== undefined) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery]);
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [ownershipFilter, setOwnershipFilter] = useState<'ALL' | 'Owned' | 'Consigned'>('ALL');
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingCamera, setEditingCamera] = useState<Camera | null>(null);
  const [cameraToDelete, setCameraToDelete] = useState<Camera | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Lock body scroll whenever modal is open
  useScrollLock(Boolean(showAddModal || cameraToDelete));
  const [expandedPrices, setExpandedPrices] = useState<Record<string, boolean>>({});

  const togglePricingExpanded = (id: string) => {
    setExpandedPrices(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  // Reordering & Drag-and-Drop states
  const [draggedCamId, setDraggedCamId] = useState<string | null>(null);
  const [dragOverCamId, setDragOverCamId] = useState<string | null>(null);
  const [editingOrderCamId, setEditingOrderCamId] = useState<string | null>(null);
  const [editingOrderValue, setEditingOrderValue] = useState<string>('');

  const handleMoveCameraToPosition = (camId: string, targetPosition: number) => {
    const currentIndex = cameras.findIndex(c => c.id === camId);
    if (currentIndex === -1 || isNaN(targetPosition)) return;

    const clampedPos = Math.min(cameras.length, Math.max(1, Math.round(targetPosition)));
    const targetIndex = clampedPos - 1;
    if (targetIndex === currentIndex) return;

    const newCameras = [...cameras];
    const [moved] = newCameras.splice(currentIndex, 1);
    newCameras.splice(targetIndex, 0, moved);

    if (onReorderCameras) {
      onReorderCameras(newCameras);
    }
  };

  const handleMoveCamera = (camId: string, direction: 'left' | 'right') => {
    const currentIndex = cameras.findIndex(c => c.id === camId);
    if (currentIndex === -1) return;
    
    const targetIndex = direction === 'left' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= cameras.length) return;

    const newCameras = [...cameras];
    const [moved] = newCameras.splice(currentIndex, 1);
    newCameras.splice(targetIndex, 0, moved);

    if (onReorderCameras) {
      onReorderCameras(newCameras);
    }
  };

  const handleDragStart = (e: React.DragEvent, camId: string) => {
    e.dataTransfer.setData('text/plain', camId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedCamId(camId);
  };

  const handleDragOver = (e: React.DragEvent, camId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverCamId !== camId) {
      setDragOverCamId(camId);
    }
  };

  const handleDrop = (e: React.DragEvent, targetCamId: string) => {
    e.preventDefault();
    const sourceId = draggedCamId || e.dataTransfer.getData('text/plain');
    if (!sourceId || sourceId === targetCamId) {
      setDraggedCamId(null);
      setDragOverCamId(null);
      return;
    }

    const sourceIndex = cameras.findIndex(c => c.id === sourceId);
    const targetIndex = cameras.findIndex(c => c.id === targetCamId);

    if (sourceIndex !== -1 && targetIndex !== -1) {
      const newCameras = [...cameras];
      const [moved] = newCameras.splice(sourceIndex, 1);
      newCameras.splice(targetIndex, 0, moved);

      if (onReorderCameras) {
        onReorderCameras(newCameras);
      }
    }

    setDraggedCamId(null);
    setDragOverCamId(null);
  };

  const handleDragEnd = () => {
    setDraggedCamId(null);
    setDragOverCamId(null);
  };

  // Form states including tiered pricing fields
  const [formState, setFormState] = useState({
    name: '',
    shortName: '',
    category: 'Body' as Camera['category'],
    isPrinter: false,
    dailyRate: 290000,
    price6Hours: 200000,
    price1Day: 290000,
    price2Days: 550000,
    price3Days: 800000,
    price4DaysPlus: 250000,
    depositAmount: 5000000,
    status: 'Available' as Camera['status'],
    serialNumber: '',
    description: '',
    image: '',
    printPrice1To2: 40000,
    printPrice3To9: 35000,
    printPrice10Plus: 33000,
    ownershipType: 'Owned' as 'Owned' | 'Consigned',
    ownerName: '',
    ownerPhone: '',
    ownerShareType: 'Percent' as 'Percent' | 'Fixed',
    ownerSharePercent: 70,
    ownerFixedAmount: 100000,
    allowOverlapBooking: false,
  });

  const filteredCameras = useMemo(() => {
    return cameras.filter(c => {
      const query = searchQuery.trim();
      const matchesSearch = matchCamera(c, query).matched;

      const matchesCategory = categoryFilter === 'ALL' || c.category === categoryFilter;
      const matchesStatus = statusFilter === 'ALL' || c.status === statusFilter;
      const camOwnership = c.ownershipType === 'Consigned' ? 'Consigned' : 'Owned';
      const matchesOwnership = ownershipFilter === 'ALL' || camOwnership === ownershipFilter;

      return matchesSearch && matchesCategory && matchesStatus && matchesOwnership;
    });
  }, [cameras, searchQuery, categoryFilter, statusFilter, ownershipFilter]);

  // Calculate dynamic device count for each category
  const categoryCounts = useMemo(() => {
    return {
      ALL: cameras.length,
      Body: cameras.filter(c => c.category === 'Body').length,
      Lens: cameras.filter(c => c.category === 'Lens').length,
      Combo: cameras.filter(c => c.category === 'Combo').length,
      Accessory: cameras.filter(c => c.category === 'Accessory').length,
      Printer: cameras.filter(c => c.category === 'Printer').length,
    };
  }, [cameras]);

  // Pagination Configuration
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 6; // 6 equipment items per page

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, categoryFilter, statusFilter, ownershipFilter]);

  const totalPages = Math.ceil(filteredCameras.length / itemsPerPage) || 1;
  const paginatedCameras = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return filteredCameras.slice(startIndex, startIndex + itemsPerPage);
  }, [filteredCameras, currentPage, itemsPerPage]);

  const handleOpenAddModal = () => {
    setFormState({
      name: '',
      shortName: '',
      category: 'Body',
      isPrinter: false,
      dailyRate: 290000,
      price6Hours: 200000,
      price1Day: 290000,
      price2Days: 550000,
      price3Days: 800000,
      price4DaysPlus: 250000,
      depositAmount: 5000000,
      status: 'Available',
      serialNumber: '',
      description: '',
      image: '',
      printPrice1To2: 40000,
      printPrice3To9: 35000,
      printPrice10Plus: 33000,
      ownershipType: 'Owned',
      ownerName: '',
      ownerPhone: '',
      ownerShareType: 'Percent',
      ownerSharePercent: 70,
      ownerFixedAmount: 100000,
      allowOverlapBooking: false,
    });
    setEditingCamera(null);
    setShowAddModal(true);
  };

  const handleOpenEditModal = (cam: Camera) => {
    const p1 = cam.price1Day ?? cam.dailyRate;
    const p6hFallback = Math.round((p1 * 0.7) / 10000) * 10000;
    const p2_daily = Math.max(0, p1 - 30000);
    const p4_daily = Math.max(0, p1 - 40000);
    const p3_daily = p4_daily;

    setFormState({
      name: cam.name,
      shortName: cam.shortName,
      category: cam.category,
      isPrinter: cam.category === 'Printer' || Boolean(cam.isPrinter),
      dailyRate: cam.dailyRate,
      price6Hours: cam.price6Hours ?? p6hFallback,
      price1Day: p1,
      price2Days: Math.round((cam.price2Days ?? ((p1 + p2_daily) / 2)) * 2),
      price3Days: Math.round((cam.price3Days ?? ((p1 + p2_daily + p3_daily) / 3)) * 3),
      price4DaysPlus: cam.price4DaysPlus ?? p4_daily,
      depositAmount: cam.depositAmount ?? (cam.category === 'Printer' ? 1000000 : 5000000),
      status: cam.status,
      serialNumber: cam.serialNumber,
      description: cam.description || '',
      image: cam.image || '',
      printPrice1To2: cam.printPrice1To2 ?? 40000,
      printPrice3To9: cam.printPrice3To9 ?? 35000,
      printPrice10Plus: cam.printPrice10Plus ?? 33000,
      ownershipType: cam.ownershipType === 'Consigned' ? 'Consigned' : 'Owned',
      ownerName: cam.ownerName || '',
      ownerPhone: cam.ownerPhone || '',
      ownerShareType: cam.ownerShareType === 'Fixed' ? 'Fixed' : 'Percent',
      ownerSharePercent: cam.ownerSharePercent ?? 70,
      ownerFixedAmount: cam.ownerFixedAmount ?? 100000,
      allowOverlapBooking: Boolean(cam.allowOverlapBooking),
    });
    setEditingCamera(cam);
    setShowAddModal(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name || !formState.shortName || !formState.serialNumber) {
      setValidationError('Vui lòng điền đầy đủ các trường thông tin bắt buộc (*)!');
      return;
    }
    if (formState.ownershipType === 'Consigned' && !formState.ownerName.trim()) {
      setValidationError('Vui lòng nhập Tên chủ máy ký gửi!');
      return;
    }

    const imageRef = formState.image || 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&q=80&w=400';
    
    // Chia 2 cho giá ngày thứ 2, chia 3 cho ngày thứ 3 để có đơn giá/ngày đúng (giữ số thập phân chính xác tuyệt đối thay vì làm tròn)
    const savedFormState = {
      ...formState,
      isPrinter: formState.category === 'Printer',
      price2Days: formState.price2Days / 2,
      price3Days: formState.price3Days / 3,
      ownershipType: formState.ownershipType,
      ownerName: formState.ownershipType === 'Consigned' ? formState.ownerName.trim() : undefined,
      ownerPhone: formState.ownershipType === 'Consigned' ? formState.ownerPhone.trim() : undefined,
      ownerShareType: formState.ownershipType === 'Consigned' ? formState.ownerShareType : undefined,
      ownerSharePercent: formState.ownershipType === 'Consigned' && formState.ownerShareType === 'Percent'
        ? Math.min(100, Math.max(0, Number(formState.ownerSharePercent) || 0))
        : undefined,
      ownerFixedAmount: formState.ownershipType === 'Consigned' && formState.ownerShareType === 'Fixed'
        ? Math.max(0, Number(formState.ownerFixedAmount) || 0)
        : undefined,
      allowOverlapBooking: formState.ownershipType === 'Consigned' ? Boolean(formState.allowOverlapBooking) : false
    };

    if (editingCamera) {
      // Edit
      onUpdateCamera({
        ...editingCamera,
        ...savedFormState,
        image: imageRef
      });
    } else {
      // New
      const newCam: Camera = {
        id: `cam-${Date.now()}`,
        ...savedFormState,
        image: imageRef
      };
      onAddCamera(newCam);
    }
    setShowAddModal(false);
    setValidationError(null);
  };

  const toggleMaintenance = (cam: Camera) => {
    const updatedStatus = cam.status === 'Maintenance' ? 'Available' : 'Maintenance';
    onUpdateCamera({
      ...cam,
      status: updatedStatus
    });
  };

  const handleExportCSV = () => {
    // UTF-8 BOM to prevent font error in Excel for Vietnamese characters
    const BOM = '\uFEFF';
    
    // CSV Header
    const headers = ['Mã Hệ Thống', 'Tên Thiết Bị', 'Tên Viết Tắt', 'Danh Mục', 'Số Serial', 'Giá Thuê 1 Tiếng/Ngày (VND)', 'Trạng Thái', 'Mô Tả'];
    
    // Rows using filteredCameras so it matches searched/filtered list view context perfectly!
    const rows = filteredCameras.map(cam => {
      let categoryVN = cam.category;
      if (cam.category === 'Body') categoryVN = 'Thân máy';
      else if (cam.category === 'Lens') categoryVN = 'Ống kính';
      else if (cam.category === 'Combo') categoryVN = 'Bộ máy (Combo)';
      else if (cam.category === 'Accessory') categoryVN = 'Phụ kiện';
      else if (cam.category === 'Printer') categoryVN = 'Máy in ảnh';

      let statusVN = cam.status;
      if (cam.status === 'Available') statusVN = 'Sẵn sàng';
      else if (cam.status === 'Rented') statusVN = 'Đang cho thuê';
      else if (cam.status === 'Maintenance') statusVN = 'Đang bảo trì';

      return [
        cam.id,
        `"${cam.name.replace(/"/g, '""')}"`,
        `"${cam.shortName.replace(/"/g, '""')}"`,
        categoryVN,
        `"${cam.serialNumber.replace(/"/g, '""')}"`,
        cam.dailyRate,
        statusVN,
        `"${(cam.description || '').replace(/"/g, '""')}"`
      ];
    });

    const csvContent = BOM + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `bao_cao_kho_thiet_bi_${new Date().toISOString().slice(0,10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* Search and filter tools */}
      <div className="bg-white border border-gray-150 rounded-xl sm:rounded-2xl p-4 sm:p-5 shadow-sm space-y-3.5 sm:space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-black text-gray-900 tracking-tight flex items-center gap-2 select-none">
              <CameraIcon className="text-orange-600 w-4.5 h-4.5 sm:w-5 sm:h-5 shrink-0" /> Quản Lý Đội Thiết Bị (Kho Máy)
            </h2>
            <p className="text-xs text-gray-500 leading-normal">
              Kiểm tra theo dõi tình trạng thiết bị máy ảnh, ống kính và bảo trì định kỳ tránh hư hại.
            </p>
          </div>
          <div className={`grid ${currentUserRole === 'admin' ? 'grid-cols-2' : 'grid-cols-1'} sm:flex sm:flex-wrap gap-2 w-full sm:w-auto`}>
            <button
              onClick={handleExportCSV}
              className="bg-slate-50 border border-gray-200 text-gray-700 font-extrabold sm:font-semibold px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-lg sm:rounded-xl text-[11px] sm:text-sm flex items-center justify-center gap-1.5 hover:bg-slate-100 hover:text-gray-900 transition-all cursor-pointer shadow-4xs"
              title="Xuất định dạng CSV tải về"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 shrink-0" /> Xuất bản CSV
            </button>
            {currentUserRole === 'admin' && (
              <button
                onClick={handleOpenAddModal}
                className="bg-orange-600 text-white font-extrabold sm:font-medium px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-lg sm:rounded-xl text-[11px] sm:text-sm flex items-center justify-center gap-1.5 hover:bg-orange-700 transition-all cursor-pointer shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" /> Thêm thiết bị
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 sm:top-3 h-3.5 w-3.5 sm:h-4 sm:w-4 text-gray-400" />
            <input
              type="text"
              placeholder="Tìm theo tên máy, số serial, viết tắt..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-8.5 pr-4 py-1.5 sm:py-2.5 text-xs sm:text-sm w-full border border-gray-200 rounded-lg sm:rounded-xl focus:ring-2 focus:ring-orange-500 focus:outline-none placeholder-gray-400/80"
            />
          </div>

          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-gray-400 shrink-0" />
            <select
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
              className="text-sm w-full border border-gray-200 rounded-xl p-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              <option value="ALL">Tất cả danh mục</option>
              <option value="Body">Thân máy (Body)</option>
              <option value="Lens">Ống kính (Lens)</option>
              <option value="Combo">Combo Bộ máy</option>
              <option value="Accessory">Phụ kiện kèm theo</option>
              <option value="Printer">Máy in ảnh (Printer)</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-gray-400 shrink-0" />
            <select
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value)}
              className="text-sm w-full border border-gray-200 rounded-xl p-2 bg-white focus:outline-none focus:ring-2 focus:ring-orange-500"
            >
              <option value="ALL">Tất cả trạng thái</option>
              <option value="Available">Sẵn sàng (Available)</option>
              <option value="Rented">Đang cho thuê (Rented)</option>
              <option value="Maintenance">Đang bảo trì (Maintenance)</option>
            </select>
          </div>
        </div>

        {/* Dynamic Category Pill Filters with mobile scroll */}
        <div className="pt-3 border-t border-gray-100/80">
          <div className="text-[10.5px] font-bold text-gray-400 uppercase tracking-wider mb-2 select-none sm:hidden">
            Lọc theo loại thiết bị:
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none sm:flex-wrap">
            <span className="hidden sm:inline text-[11px] font-bold text-gray-400 uppercase tracking-wider mr-2 select-none shrink-0">
              Lọc Đội Thiết Bị:
            </span>
            {[
              { id: 'ALL', name: 'Tất cả', fullName: 'Tất cả thiết bị', count: categoryCounts.ALL, color: 'bg-orange-600 border-orange-600 text-white' },
              { id: 'Body', name: 'Máy ảnh', fullName: 'Máy ảnh / Thân máy', count: categoryCounts.Body, color: 'bg-blue-600 border-blue-600 text-white' },
              { id: 'Lens', name: 'Ống kính', fullName: 'Ống kính (Lens)', count: categoryCounts.Lens, color: 'bg-purple-600 border-purple-600 text-white' },
              { id: 'Combo', name: 'Combo', fullName: 'Bộ máy (Combo)', count: categoryCounts.Combo, color: 'bg-indigo-600 border-orange-500 text-white' },
              { id: 'Accessory', name: 'Phụ kiện', fullName: 'Phụ kiện máy ảnh', count: categoryCounts.Accessory, color: 'bg-emerald-600 border-emerald-600 text-white' },
              { id: 'Printer', name: 'Máy in', fullName: 'Máy in ảnh', count: categoryCounts.Printer, color: 'bg-rose-600 border-rose-600 text-white' },
            ].map(cat => {
              const isSelected = categoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-lg sm:rounded-xl text-[11px] sm:text-xs font-bold flex items-center gap-1.5 sm:gap-2 transition-all cursor-pointer border whitespace-nowrap shrink-0 ${
                    isSelected
                      ? `${cat.color} shadow-xs scale-102`
                      : 'bg-gray-55/60 text-gray-600 border-gray-200 hover:bg-gray-100 hover:text-gray-900'
                  }`}
                >
                  <span className="sm:hidden">{cat.name}</span>
                  <span className="hidden sm:inline">{cat.fullName}</span>
                  <span className={`px-1.5 py-0.2 sm:py-0.5 rounded-full text-[9px] sm:text-[10px] font-extrabold ${
                    isSelected ? 'bg-white/20 text-white' : 'bg-gray-200/80 text-gray-600'
                  }`}>
                    {cat.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Filter theo nguồn sở hữu (Máy tiệm / Máy ký gửi ăn chia) */}
        <div className="pt-2.5 mt-2.5 border-t border-gray-100/80 flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider mr-1.5 select-none">
            Nguồn máy:
          </span>
          {[
            { id: 'ALL' as const, label: 'Tất cả', count: cameras.length },
            { id: 'Owned' as const, label: 'Máy của tiệm', count: cameras.filter(c => c.ownershipType !== 'Consigned').length },
            { id: 'Consigned' as const, label: 'Máy ký gửi (Ăn chia)', count: cameras.filter(c => c.ownershipType === 'Consigned').length },
          ].map(opt => {
            const active = ownershipFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setOwnershipFilter(opt.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer border ${
                  active
                    ? opt.id === 'Consigned'
                      ? 'bg-violet-600 border-violet-600 text-white shadow-xs'
                      : 'bg-gray-800 border-gray-800 text-white shadow-xs'
                    : 'bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100'
                }`}
              >
                <span>{opt.label}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-extrabold ${
                  active ? 'bg-white/20 text-white' : 'bg-gray-200/80 text-gray-600'
                }`}>
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Equipment Grid Layout */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
        {paginatedCameras.map(cam => {
          const globalIndex = cameras.findIndex(c => c.id === cam.id);
          const isFirst = globalIndex === 0;
          const isLast = globalIndex === cameras.length - 1;
          const isDraggingThis = draggedCamId === cam.id;
          const isDragTarget = dragOverCamId === cam.id && !isDraggingThis;

          return (
            <div 
              key={cam.id}
              onDragOver={(e) => handleDragOver(e, cam.id)}
              onDrop={(e) => handleDrop(e, cam.id)}
              className={`bg-white border rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col justify-between relative ${
                isDraggingThis ? 'opacity-35 border-dashed border-orange-500 scale-[0.98]' :
                isDragTarget ? 'border-orange-500 ring-2 ring-orange-400/60 scale-[1.01] shadow-lg' :
                'border-gray-150/65'
              }`}
            >
              <div>
                {/* Product Image and tags */}
                <div className="h-36 sm:h-44 md:h-48 overflow-hidden relative bg-gray-100">
                  <img
                    src={cam.image}
                    alt={cam.name}
                    className="w-full h-full object-cover transform hover:scale-105 transition-transform duration-500"
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1">
                    {currentUserRole === 'admin' && (
                      <div
                        draggable={true}
                        onDragStart={(e) => handleDragStart(e, cam.id)}
                        onDragEnd={handleDragEnd}
                        className="bg-black/60 hover:bg-orange-600 backdrop-blur-xs text-white text-[10px] font-bold p-1 rounded-full cursor-grab active:cursor-grabbing inline-flex items-center justify-center transition-colors shadow-sm"
                        title="Kéo & thả để đổi vị trí thứ tự thiết bị"
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </div>
                    )}
                    <span className="bg-black/60 backdrop-blur-xs text-white text-[9px] sm:text-[10px] uppercase font-bold px-2 py-0.5 rounded-full tracking-wider">
                      {cam.category === 'Body' ? 'Thân máy' :
                       cam.category === 'Lens' ? 'Ống kính' :
                       cam.category === 'Combo' ? 'Bộ Gear' :
                       cam.category === 'Printer' ? 'Máy in ảnh' : 'Phụ kiện'}
                    </span>
                    <span className="bg-orange-600 text-white text-[9px] sm:text-[10px] font-bold px-2 py-0.5 rounded-full">
                      {cam.shortName}
                    </span>
                  </div>
                
                {/* Status Overlay Bubble */}
                <div className="absolute top-2.5 right-2.5 text-xs">
                  <span className={`inline-block font-bold text-[10px] sm:text-[11px] px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full shadow-sm ${
                    cam.status === 'Available' ? 'bg-emerald-500 text-white' :
                    cam.status === 'Rented' ? 'bg-blue-600 text-white' :
                    'bg-amber-500 text-white'
                  }`}>
                    {cam.status === 'Available' ? 'Có sẵn' :
                     cam.status === 'Rented' ? 'Đang thuê' : 'Bảo trì'}
                  </span>
                </div>
              </div>

              {/* Product text details */}
              <div className="p-4 sm:p-5 space-y-3.5">
                <div>
                  <h3 className="font-bold text-gray-900 text-sm sm:text-base hover:text-orange-600 transition-colors line-clamp-1">{cam.name}</h3>
                  <div className="text-gray-400 font-mono text-[11px] sm:text-xs mt-0.5 flex justify-between items-center gap-2">
                    <span>S/N: {cam.serialNumber}</span>
                    {cam.ownershipType === 'Consigned' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold font-sans bg-violet-100 text-violet-800 border border-violet-200 shrink-0">
                        Ký gửi • {cam.ownerName || 'Chủ máy'} ({cam.ownerShareType === 'Fixed'
                          ? `${(cam.ownerFixedAmount ?? 0).toLocaleString('vi-VN')}đ/đơn`
                          : `${cam.ownerSharePercent ?? 70}/${100 - (cam.ownerSharePercent ?? 70)}`})
                        {cam.allowOverlapBooking ? ' • Trùng lịch' : ''}
                      </span>
                    )}
                  </div>
                </div>

                <p className="text-gray-500 text-[11px] sm:text-xs line-clamp-2 h-7 sm:h-8">
                  {cam.description || 'Chưa cung cấp mô tả chi tiết cho sản phẩm.'}
                </p>

                {/* Dynamic Tiered Rates info */}
                {/* Desktop Version: Always visible */}
                {cam.category === 'Printer' ? (
                  <div className="hidden md:block border-t border-gray-100 pt-3 space-y-1.5 bg-rose-50/40 p-3 rounded-xl border border-rose-200/70">
                    <div className="flex justify-between items-center text-[10px] text-gray-500 font-extrabold uppercase tracking-wider pb-0.5 border-b border-rose-200/50">
                      <span>BẢNG GIÁ IN ẢNH</span>
                      <span>ĐƠN GIÁ / TẤM</span>
                    </div>
                    <div className="space-y-1.5 pt-1 text-[11px] font-semibold">
                      <div className="flex justify-between items-center bg-white px-2.5 py-1.5 rounded-lg border border-rose-200 shadow-3xs">
                        <span className="text-gray-700 font-bold">1 - 2 tấm:</span>
                        <span className="font-mono text-rose-700 font-bold">{(cam.printPrice1To2 ?? 40000).toLocaleString()}đ/tấm</span>
                      </div>
                      <div className="flex justify-between items-center bg-white px-2.5 py-1.5 rounded-lg border border-rose-200 shadow-3xs">
                        <span className="text-gray-700 font-bold">3 - 9 tấm:</span>
                        <span className="font-mono text-rose-700 font-bold">{(cam.printPrice3To9 ?? 35000).toLocaleString()}đ/tấm</span>
                      </div>
                      <div className="flex justify-between items-center bg-rose-100/80 px-2.5 py-1.5 rounded-lg border border-rose-300 shadow-3xs">
                        <span className="text-rose-950 font-black">Từ 10 tấm trở lên:</span>
                        <span className="font-mono text-rose-700 font-black">{(cam.printPrice10Plus ?? 33000).toLocaleString()}đ/tấm</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="hidden md:block border-t border-gray-100 pt-3 space-y-1.5 bg-orange-50/30 p-3 rounded-xl border border-orange-200/70">
                    <div className="flex justify-between items-center text-[10px] text-gray-500 font-extrabold uppercase tracking-wider pb-0.5 border-b border-orange-200/50">
                      <span>Thời hạn</span>
                      <span>Đơn giá/ngày (Hoặc buổi)</span>
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-[11px] font-semibold">
                      {(() => {
                        const p1 = cam.price1Day ?? cam.dailyRate;
                        const p6h = cam.price6Hours ?? (Math.round((p1 * 0.7) / 10000) * 10000);
                        const p2_daily = Math.max(0, p1 - 30000);
                        const p4_daily = Math.max(0, p1 - 40000);
                        const p3_daily = p4_daily;
                        const total2Days = Math.round((cam.price2Days ?? ((p1 + p2_daily) / 2)) * 2);
                        const total3Days = Math.round((cam.price3Days ?? ((p1 + p2_daily + p3_daily) / 3)) * 3);
                        const rateFrom4Days = cam.price4DaysPlus ?? p4_daily;

                        return (
                          <>
                            <div className="flex justify-between items-center bg-amber-50 px-2 py-1 rounded-lg border border-amber-300 col-span-2 mb-1 shadow-3xs">
                              <span className="text-amber-900 font-extrabold">Thuê ngắn hạn (6 tiếng):</span>
                              <span className="font-mono text-amber-700 font-extrabold">{p6h.toLocaleString()}đ</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-gray-600 font-medium">Thuê 1 ngày:</span>
                              <span className="font-mono text-gray-800 font-bold">{p1.toLocaleString()}đ</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-gray-600 font-medium">Thuê 2 ngày:</span>
                              <span className="font-mono text-gray-800 font-bold">{total2Days.toLocaleString()}đ</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-gray-600 font-medium">Thuê 3 ngày:</span>
                              <span className="font-mono text-gray-800 font-bold">{total3Days.toLocaleString()}đ</span>
                            </div>
                            <div className="flex justify-between items-center">
                              <span className="text-gray-600 font-medium">Từ 4 ngày:</span>
                              <span className="font-mono text-orange-600 font-extrabold">{rateFrom4Days.toLocaleString()}đ/ngày</span>
                            </div>
                          </>
                        );
                      })()}
                    </div>
                  </div>
                )}

                {/* Mobile Version: Collapsed by default, elegant toggle button */}
                <div className="block md:hidden border-t border-gray-100/60 pt-2.5">
                  {cam.category === 'Printer' ? (
                    <div className="space-y-2">
                      <div className="flex justify-between items-center bg-rose-50/70 p-2 sm:p-2.5 rounded-xl border border-rose-200/80">
                        <div>
                          <span className="text-[9px] text-rose-800 font-extrabold block uppercase tracking-wide">Giá in ảnh</span>
                          <span className="text-xs sm:text-sm font-extrabold text-rose-600">
                            {(cam.printPrice1To2 ?? 40000).toLocaleString()}đ
                            <span className="text-[9px] font-normal text-gray-500">/tấm (từ 33k)</span>
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => togglePricingExpanded(cam.id)}
                          className="px-2.5 py-1.5 text-[9px] sm:text-[10px] bg-white border border-rose-200 text-rose-900 rounded-lg hover:bg-rose-50 active:scale-95 transition-all font-bold cursor-pointer flex items-center gap-1 shrink-0 shadow-3xs"
                        >
                          {expandedPrices[cam.id] ? 'Thu gọn' : 'Chi tiết 3 mốc'}
                          <span className="text-[8px] text-gray-500 transition-transform duration-200" style={{ transform: expandedPrices[cam.id] ? 'rotate(180deg)' : 'rotate(0deg)' }}>▼</span>
                        </button>
                      </div>

                      {expandedPrices[cam.id] && (
                        <div className="space-y-1 bg-rose-50/40 p-2.5 rounded-xl border border-rose-200 text-[10.5px] font-medium">
                          <div className="flex justify-between items-center bg-white p-1.5 rounded-lg border border-rose-100">
                            <span className="text-gray-700">1 - 2 tấm:</span>
                            <span className="font-mono text-rose-700 font-bold">{(cam.printPrice1To2 ?? 40000).toLocaleString()}đ/tấm</span>
                          </div>
                          <div className="flex justify-between items-center bg-white p-1.5 rounded-lg border border-rose-100">
                            <span className="text-gray-700">3 - 9 tấm:</span>
                            <span className="font-mono text-rose-700 font-bold">{(cam.printPrice3To9 ?? 35000).toLocaleString()}đ/tấm</span>
                          </div>
                          <div className="flex justify-between items-center bg-rose-100 p-1.5 rounded-lg border border-rose-200 font-bold">
                            <span className="text-rose-950">Từ 10 tấm:</span>
                            <span className="font-mono text-rose-700 font-black">{(cam.printPrice10Plus ?? 33000).toLocaleString()}đ/tấm</span>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div>
                      <div className="flex justify-between items-center bg-orange-50/50 p-2 sm:p-2.5 rounded-xl border border-orange-200/80">
                        <div>
                          <span className="text-[9px] text-gray-500 font-extrabold block uppercase tracking-wide">Giá ngày cơ bản</span>
                          <span className="text-xs sm:text-sm font-extrabold text-orange-600">
                            {(cam.price1Day ?? cam.dailyRate).toLocaleString()}đ
                            <span className="text-[9px] font-normal text-gray-400">/ngày</span>
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => togglePricingExpanded(cam.id)}
                          className="px-2.5 py-1.5 text-[9px] sm:text-[10px] bg-white border border-gray-300 text-gray-800 rounded-lg hover:bg-gray-50 active:scale-95 transition-all font-bold cursor-pointer flex items-center gap-1 shrink-0 shadow-3xs"
                        >
                          {expandedPrices[cam.id] ? 'Thu gọn bảng giá' : 'Bảng giá lũy tiến'}
                          <span className="text-[8px] text-gray-500 transition-transform duration-200" style={{ transform: expandedPrices[cam.id] ? 'rotate(180deg)' : 'rotate(0deg)' }}>▼</span>
                        </button>
                      </div>

                      {expandedPrices[cam.id] && (
                        <div className="mt-2 space-y-1.5 bg-orange-50/30 p-2.5 rounded-xl border border-orange-200/80 text-[10px] sm:text-[11px] font-medium transition-all duration-300">
                          <div className="flex justify-between items-center text-[9px] text-gray-500 font-bold uppercase tracking-wider pb-0.5 border-b border-orange-200/60">
                            <span>Thời hạn</span>
                            <span>Đơn giá/ngày (hoặc buổi)</span>
                          </div>
                          {(() => {
                            const p1 = cam.price1Day ?? cam.dailyRate;
                            const p6h = cam.price6Hours ?? (Math.round((p1 * 0.7) / 10000) * 10000);
                            const p2_daily = Math.max(0, p1 - 30000);
                            const p4_daily = Math.max(0, p1 - 40000);
                            const p3_daily = p4_daily;
                            const total2Days = Math.round((cam.price2Days ?? ((p1 + p2_daily) / 2)) * 2);
                            const total3Days = Math.round((cam.price3Days ?? ((p1 + p2_daily + p3_daily) / 3)) * 3);
                            const rateFrom4Days = cam.price4DaysPlus ?? p4_daily;

                            return (
                              <>
                                <div className="flex justify-between items-center bg-amber-50 p-1.5 rounded-lg border border-amber-300 font-bold">
                                  <span className="text-amber-900 font-extrabold">Ngắn hạn (6 tiếng):</span>
                                  <span className="font-mono text-amber-700 font-extrabold">{p6h.toLocaleString()}đ</span>
                                </div>
                                <div className="flex justify-between items-center px-1">
                                  <span className="text-gray-600">Thuê 1 ngày:</span>
                                  <span className="font-mono text-gray-800 font-bold">{p1.toLocaleString()}đ</span>
                                </div>
                                <div className="flex justify-between items-center px-1">
                                  <span className="text-gray-600">Thuê 2 ngày:</span>
                                  <span className="font-mono text-gray-800 font-bold">{total2Days.toLocaleString()}đ</span>
                                </div>
                                <div className="flex justify-between items-center px-1">
                                  <span className="text-gray-600">Thuê 3 ngày:</span>
                                  <span className="font-mono text-gray-800 font-bold">{total3Days.toLocaleString()}đ</span>
                                </div>
                                <div className="flex justify-between items-center px-1">
                                  <span className="text-gray-600">Từ 4 ngày:</span>
                                  <span className="font-mono text-orange-600 font-extrabold">{rateFrom4Days.toLocaleString()}đ/ngày</span>
                                </div>
                              </>
                            );
                          })()}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Quick Status and Admin tools bar */}
            <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 bg-gray-50 border-t border-gray-200 flex items-center justify-between gap-1.5 flex-wrap sm:flex-nowrap">
              {currentUserRole === 'admin' ? (
                <>
                  {/* Reorder Buttons: Left & Right */}
                  <div className="flex items-center gap-0.5 bg-white border border-gray-300 rounded-lg p-0.5 shadow-3xs" title="Đổi vị trí thiết bị trong danh sách">
                    <button
                      type="button"
                      onClick={() => handleMoveCamera(cam.id, 'left')}
                      disabled={isFirst}
                      className="p-1 text-gray-600 hover:text-orange-600 hover:bg-orange-50 disabled:opacity-25 disabled:pointer-events-none rounded transition cursor-pointer"
                      title="Di chuyển lên trước (←)"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                    {editingOrderCamId === cam.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const parsed = parseInt(editingOrderValue, 10);
                          if (!isNaN(parsed)) {
                            handleMoveCameraToPosition(cam.id, parsed);
                          }
                          setEditingOrderCamId(null);
                        }}
                        className="inline-flex items-center"
                      >
                        <span className="text-[10px] font-mono font-bold text-orange-600 pl-1">#</span>
                        <input
                          type="number"
                          min={1}
                          max={cameras.length}
                          autoFocus
                          value={editingOrderValue}
                          onChange={(e) => setEditingOrderValue(e.target.value)}
                          onBlur={() => {
                            const parsed = parseInt(editingOrderValue, 10);
                            if (!isNaN(parsed)) {
                              handleMoveCameraToPosition(cam.id, parsed);
                            }
                            setEditingOrderCamId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              setEditingOrderCamId(null);
                            }
                          }}
                          onFocus={(e) => e.target.select()}
                          className="w-10 text-center text-[11px] font-mono font-bold text-orange-700 bg-orange-50 border border-orange-300 rounded px-0.5 py-0.5 focus:outline-none focus:ring-1 focus:ring-orange-500"
                        />
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingOrderCamId(cam.id);
                          setEditingOrderValue(String(globalIndex + 1));
                        }}
                        className="text-[10px] font-mono font-bold text-gray-600 hover:text-orange-600 hover:bg-orange-50 rounded px-1.5 py-0.5 cursor-pointer transition"
                        title={`Bấm để nhập số vị trí (1 - ${cameras.length})`}
                      >
                        #{globalIndex + 1}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleMoveCamera(cam.id, 'right')}
                      disabled={isLast}
                      className="p-1 text-gray-600 hover:text-orange-600 hover:bg-orange-50 disabled:opacity-25 disabled:pointer-events-none rounded transition cursor-pointer"
                      title="Di chuyển về sau (→)"
                    >
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 ml-auto">
                    <button
                      onClick={() => handleOpenEditModal(cam)}
                      className="text-gray-700 hover:text-orange-600 p-1.5 bg-white border border-gray-300 hover:bg-orange-50 rounded-lg transition-colors cursor-pointer shadow-3xs"
                      title="Sửa thông tin (Admin)"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      onClick={() => toggleMaintenance(cam)}
                      className={`text-[11px] px-2.5 py-1.5 font-bold rounded-lg transition-all cursor-pointer shadow-3xs ${
                        cam.status === 'Maintenance'
                          ? 'bg-emerald-50 border border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-amber-50 border border-amber-300 text-amber-800 hover:bg-amber-100'
                      }`}
                      title={cam.status === 'Maintenance' ? 'Chuyển sang Sẵn sàng hoạt động' : 'Chuyển sang trạng thái Đang bảo trì'}
                    >
                      {cam.status === 'Maintenance' ? 'Xong bảo dưỡng' : 'Cần bảo trì'}
                    </button>

                    <button
                      onClick={() => {
                        if (cam.status === 'Rented') {
                          setDeleteError(`Thiết bị "${cam.name}" hiện đang trong trạng thái ĐANG THUÊ (Rented) bởi khách hàng. Vui lòng hoàn tất thu hồi hoặc xử lý hợp đồng của thiết bị này trước khi xóa khỏi hệ thống.`);
                          setCameraToDelete(cam);
                        } else {
                          setDeleteError(null);
                          setCameraToDelete(cam);
                        }
                      }}
                      className="text-gray-500 hover:text-red-650 p-1.5 bg-white border border-gray-300 hover:bg-red-50 hover:border-red-200 rounded-lg transition-all cursor-pointer shadow-3xs"
                      title="Xóa máy"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="text-[11px] font-bold text-gray-500 bg-gray-200/50 px-2 rounded-md py-1 uppercase flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-gray-550 shrink-0" /> Chế độ xem (Staff)
                  </span>

                  <button
                    onClick={() => toggleMaintenance(cam)}
                    className={`text-xs px-3 py-1.5 font-bold rounded-lg transition-all cursor-pointer ${
                      cam.status === 'Maintenance'
                        ? 'bg-emerald-55 border border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                        : 'bg-amber-50 border border-amber-200 text-amber-700 hover:bg-amber-100'
                    }`}
                    title={cam.status === 'Maintenance' ? 'Chuyển sang Sẵn sàng hoạt động' : 'Báo hành/Cần bảo trì'}
                  >
                    {cam.status === 'Maintenance' ? 'Hoàn tất bảo dưỡng' : 'Báo hỏng/Cần bảo trì'}
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
        {filteredCameras.length === 0 && (
          <div className="col-span-full bg-white border border-gray-150 p-12 text-center rounded-2xl text-gray-400 italic font-medium">
            Không tìm thấy máy móc nào trùng khớp với bộ lọc của bạn.
          </div>
        )}
      </div>

      {/* Pagination controls for equipment */}
      {totalPages > 1 && (
        <div className="bg-white border border-gray-150 p-3 sm:p-4 rounded-2xl flex flex-col items-center gap-3 shadow-2xs select-none">
          <span className="text-xs text-gray-500 font-medium text-center">
            Hiển thị từ <span className="font-bold text-gray-800">{(currentPage - 1) * itemsPerPage + 1}</span> tới <span className="font-bold text-gray-800">{Math.min(currentPage * itemsPerPage, filteredCameras.length)}</span> trong tổng số <span className="font-bold text-gray-800">{filteredCameras.length}</span> thiết bị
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

      {/* Camera Add/Edit Modal */}
      {showAddModal && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 z-[9999] animate-fade-in"
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden self-center border border-gray-100 animate-scale-up flex flex-col max-h-[90vh]">
            <div className="bg-orange-600 text-white px-6 py-4 flex justify-between items-center shrink-0">
              <h3 className="font-bold text-lg flex items-center gap-2">
                <CameraIcon className="w-5 h-5" /> {editingCamera ? 'Cập Nhật Thiết Bị' : 'Thêm Máy Mới Vào Kho'}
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
              onSubmit={handleSubmit} 
              className="p-6 space-y-4 flex-1 overflow-y-auto overscroll-contain modal-scrollable"
              style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
            >
              {validationError && (
                <div className="bg-red-50 border border-red-200 text-red-700 p-3 rounded-xl text-xs font-semibold flex items-center gap-2">
                  <span>⚠</span> {validationError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Tên thiết bị đầy đủ *</label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={e => setFormState({ ...formState, name: e.target.value })}
                  className="w-full border border-gray-200 rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                  placeholder="VD: Canon EOS R50 Body"
                />
              </div>

              {/* Category Selector */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Mục thiết bị / Phân loại chính *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { id: 'Body', label: 'Thân máy', sub: 'Body', icon: '📷' },
                    { id: 'Lens', label: 'Ống kính', sub: 'Lens', icon: '🔍' },
                    { id: 'Combo', label: 'Combo bộ máy', sub: 'Combo', icon: '🎒' },
                    { id: 'Accessory', label: 'Phụ kiện kèm', sub: 'Phụ kiện', icon: '⚡' },
                    { id: 'Printer', label: 'Máy in ảnh', sub: 'Máy in', icon: '🖨️' },
                  ].map(cat => {
                    const isSelected = formState.category === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setFormState(prev => ({
                          ...prev,
                          category: cat.id as any,
                          isPrinter: cat.id === 'Printer',
                          depositAmount: cat.id === 'Printer' && prev.depositAmount === 5000000 ? 1000000 : prev.depositAmount,
                          dailyRate: cat.id === 'Printer' && prev.dailyRate === 290000 ? 40000 : prev.dailyRate,
                          price1Day: cat.id === 'Printer' && prev.price1Day === 290000 ? 40000 : prev.price1Day,
                        }))}
                        className={`p-2 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 ${
                          isSelected
                            ? 'bg-orange-50 border-orange-500 text-orange-700 font-bold ring-2 ring-orange-200 shadow-3xs'
                            : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50 hover:border-gray-300 font-medium'
                        }`}
                      >
                        <span className="text-base">{cat.icon}</span>
                        <span className="text-xs leading-tight font-bold">{cat.label}</span>
                        <span className="text-[9.5px] text-gray-400 font-normal">{cat.sub}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Tên viết tắt (Shorthand) *</label>
                  <input
                    type="text"
                    required
                    value={formState.shortName}
                    onChange={e => setFormState({ ...formState, shortName: e.target.value })}
                    className="w-full border border-gray-200 rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                    placeholder="VD: R50"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Số Serial (S/N) *</label>
                  <input
                    type="text"
                    required
                    value={formState.serialNumber}
                    onChange={e => setFormState({ ...formState, serialNumber: e.target.value })}
                    className="w-full border border-gray-200 rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                    placeholder="VD: CAN-R50-1039"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Dòng máy / Phân loại</label>
                  <input
                    type="text"
                    value={formState.type}
                    onChange={e => setFormState({ ...formState, type: e.target.value })}
                    className="w-full border border-gray-200 rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                    placeholder="VD: Mirrorless APS-C"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Hãng sản xuất</label>
                  <input
                    type="text"
                    value={formState.brand}
                    onChange={e => setFormState({ ...formState, brand: e.target.value })}
                    className="w-full border border-gray-200 rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none"
                    placeholder="VD: Canon, Sony, Fujifilm"
                  />
                </div>
              </div>

              {/* Product Cover Image Link / Upload */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-gray-700">
                    Ảnh bìa thiết bị (Link URL hoặc Tải ảnh)
                  </label>
                  {formState.image && (
                    <button
                      type="button"
                      onClick={() => setFormState(prev => ({ ...prev, image: '' }))}
                      className="text-[10px] text-rose-500 hover:text-rose-700 font-bold cursor-pointer transition"
                    >
                      ✕ Xóa ảnh
                    </button>
                  )}
                </div>

                <div className="flex gap-3 items-center">
                  <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl border-2 border-dashed border-gray-300 bg-white overflow-hidden shrink-0 flex items-center justify-center relative shadow-3xs">
                    {formState.image ? (
                      <img
                        src={formState.image}
                        alt="Xem trước ảnh bìa"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&q=80&w=400';
                        }}
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-gray-400 gap-1 p-2 text-center">
                        <ImageIcon className="w-6 h-6 text-gray-300" />
                        <span className="text-[9px] font-semibold">Chưa có ảnh</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 space-y-2">
                    <div>
                      <input
                        type="url"
                        value={formState.image}
                        onChange={e => setFormState(prev => ({ ...prev, image: e.target.value }))}
                        className="w-full border border-gray-200 rounded-lg p-2 text-xs focus:ring-2 focus:ring-orange-500 focus:outline-none font-mono"
                        placeholder="Dán link ảnh URL (VD: https://...)"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 rounded-lg text-xs font-bold transition cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>Tải ảnh từ máy</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={e => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onload = (ev) => {
                                const img = new Image();
                                img.onload = () => {
                                  const maxW = 600;
                                  const scale = img.width > maxW ? maxW / img.width : 1;
                                  const canvas = document.createElement('canvas');
                                  canvas.width = Math.round(img.width * scale);
                                  canvas.height = Math.round(img.height * scale);
                                  const ctx = canvas.getContext('2d')!;
                                  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                                  setFormState(prev => ({ ...prev, image: canvas.toDataURL('image/jpeg', 0.7) }));
                                };
                                img.src = ev.target?.result as string;
                              };
                              reader.readAsDataURL(file);
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <span className="text-[10px] text-gray-400">hoặc dán đường dẫn ảnh trực tiếp</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Tiered Pricing Section: Dedicated for Printer VS Regular for Cameras */}
              {formState.category === 'Printer' ? (
                <div className="bg-rose-50/50 p-3.5 sm:p-4 rounded-xl border border-rose-200 space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-rose-200/80 pb-2">
                    <div className="flex items-center gap-2">
                      <span className="text-lg">🖨️</span>
                      <div>
                        <label className="block text-xs font-black text-rose-950 uppercase tracking-wide">
                          BẢNG GIÁ IN ẢNH THEO SỐ LƯỢNG TẤM
                        </label>
                        <span className="text-[10.5px] text-rose-700 font-medium">Đơn giá tự động nhảy theo đúng số lượng tấm ảnh in</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div className="bg-white p-2.5 rounded-xl border border-rose-200 shadow-3xs space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-gray-700">1 - 2 tấm (Chuẩn)</label>
                        <span className="text-[9.5px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.2 rounded">40K</span>
                      </div>
                      <MoneyInput
                        value={formState.printPrice1To2}
                        onChange={v => setFormState(prev => ({ ...prev, printPrice1To2: v, dailyRate: v, price1Day: v }))}
                        className="border border-gray-250 bg-white rounded-lg p-2 text-xs font-bold text-rose-900 focus:ring-1 focus:ring-rose-500 focus:outline-none"
                        suffixColor="rose"
                        placeholder="40.000"
                      />
                      <span className="text-[9.5px] text-gray-400 block text-right font-medium">40.000đ / tấm</span>
                    </div>

                    <div className="bg-white p-2.5 rounded-xl border border-rose-200 shadow-3xs space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-bold text-gray-700">3 - 9 tấm (Ưu đãi)</label>
                        <span className="text-[9.5px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded">35K</span>
                      </div>
                      <MoneyInput
                        value={formState.printPrice3To9}
                        onChange={v => setFormState(prev => ({ ...prev, printPrice3To9: v }))}
                        className="border border-gray-250 bg-white rounded-lg p-2 text-xs font-bold text-rose-900 focus:ring-1 focus:ring-rose-500 focus:outline-none"
                        suffixColor="rose"
                        placeholder="35.000"
                      />
                      <span className="text-[9.5px] text-gray-400 block text-right font-medium">35.000đ / tấm</span>
                    </div>

                    <div className="bg-rose-100/60 p-2.5 rounded-xl border border-rose-300 shadow-3xs space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-black text-rose-950">Từ 10 tấm trở lên</label>
                        <span className="text-[9.5px] font-extrabold text-white bg-rose-600 px-1.5 py-0.2 rounded">33K</span>
                      </div>
                      <MoneyInput
                        value={formState.printPrice10Plus}
                        onChange={v => setFormState(prev => ({ ...prev, printPrice10Plus: v }))}
                        className="border border-rose-300 bg-white rounded-lg p-2 text-xs font-black text-rose-900 focus:ring-1 focus:ring-rose-500 focus:outline-none"
                        suffixColor="rose"
                        placeholder="33.000"
                      />
                      <span className="text-[9.5px] text-rose-700 block text-right font-bold">33.000đ / tấm</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-orange-50/40 p-3.5 rounded-xl border border-orange-150 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-xs font-extrabold text-orange-950 truncate">
                      BẢNG GIÁ THEO NGÀY (CHÍNH XÁC THEO TỪNG MỐC)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const p1 = formState.price1Day || formState.dailyRate || 290000;
                        const p6h = Math.round((p1 * 0.7) / 10000) * 10000;
                        const p2_daily = Math.max(0, p1 - 30000);
                        const p4_daily = Math.max(0, p1 - 40000);
                        const p3_daily = p4_daily;

                        setFormState(prev => ({
                          ...prev,
                          price6Hours: p6h,
                          price1Day: p1,
                          dailyRate: p1,
                          price2Days: p1 + p2_daily,
                          price3Days: p1 + p2_daily + p3_daily,
                          price4DaysPlus: p4_daily
                        }));
                      }}
                      className="text-[10px] text-orange-850 font-bold bg-orange-100 hover:bg-orange-200 border border-orange-200 px-2 py-0.5 rounded-full transition cursor-pointer shrink-0 flex items-center gap-1"
                      title="Tự động tính các mốc giá theo giá 1 ngày"
                    >
                      <Sparkles className="w-3 h-3 text-orange-600" />
                      <span>Tính giá lũy tiến</span>
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    <div className="bg-amber-50/80 p-2 rounded-lg border border-amber-200">
                      <label className="block text-[11px] font-extrabold text-amber-900 mb-0.5">⚡ Giá thuê gói 6 tiếng (VND)</label>
                      <MoneyInput
                        value={formState.price6Hours}
                        onChange={v => setFormState(prev => ({ ...prev, price6Hours: v }))}
                        className="border border-amber-300 bg-white rounded-lg p-2 text-xs focus:ring-1 focus:ring-amber-500 focus:outline-none"
                        suffixColor="amber"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-gray-650 mb-1">Giá thuê 1 ngày (Chuẩn)</label>
                        <MoneyInput
                          value={formState.price1Day}
                          onChange={v => setFormState(prev => ({ ...prev, price1Day: v, dailyRate: v }))}
                          className="border border-gray-200 rounded-lg p-2 text-xs focus:ring-1 focus:ring-orange-500 focus:outline-none"
                          suffixColor="gray"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-650 mb-1">Giá thuê 2 ngày (VND)</label>
                        <MoneyInput
                          value={formState.price2Days}
                          onChange={v => setFormState(prev => ({ ...prev, price2Days: v }))}
                          className="border border-gray-200 rounded-lg p-2 text-xs focus:ring-1 focus:ring-orange-500 focus:outline-none"
                          suffixColor="gray"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-gray-650 mb-1">Giá thuê 3 ngày (VND)</label>
                        <MoneyInput
                          value={formState.price3Days}
                          onChange={v => setFormState(prev => ({ ...prev, price3Days: v }))}
                          className="border border-gray-200 rounded-lg p-2 text-xs focus:ring-1 focus:ring-orange-500 focus:outline-none"
                          suffixColor="gray"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-gray-650 mb-1">Giá từ ngày thứ 4 trở đi (VND/ngày)</label>
                      <MoneyInput
                        value={formState.price4DaysPlus}
                        onChange={v => setFormState(prev => ({ ...prev, price4DaysPlus: v }))}
                        className="border border-gray-200 rounded-lg p-2 text-xs focus:ring-1 focus:ring-orange-500 focus:outline-none"
                        suffixColor="gray"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Deposit Money Option */}
              {/* Nguồn sở hữu & Ăn chia doanh thu */}
              <div className="bg-violet-50/60 p-3.5 rounded-xl border border-violet-200/80 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-violet-950">
                    Nguồn sở hữu thiết bị & Ăn chia doanh thu
                  </label>
                  <span className="text-[10px] font-bold text-violet-700 bg-violet-100 px-2 py-0.5 rounded-full">
                    {formState.ownershipType === 'Consigned'
                      ? formState.ownerShareType === 'Fixed'
                        ? `Trả chủ ${(formState.ownerFixedAmount || 0).toLocaleString('vi-VN')}đ/đơn`
                        : `Chủ ${formState.ownerSharePercent}% / Tiệm ${100 - formState.ownerSharePercent}%`
                      : 'Tiệm giữ 100%'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFormState(prev => ({ ...prev, ownershipType: 'Owned' }))}
                    className={`py-2 px-3 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                      formState.ownershipType !== 'Consigned'
                        ? 'bg-gray-900 text-white border-gray-900 shadow-xs'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    Máy của tiệm (100%)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormState(prev => ({ ...prev, ownershipType: 'Consigned' }))}
                    className={`py-2 px-3 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
                      formState.ownershipType === 'Consigned'
                        ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                        : 'bg-white text-gray-600 border-gray-200 hover:bg-violet-50'
                    }`}
                  >
                    Máy ký gửi (Ăn chia)
                  </button>
                </div>

                {formState.ownershipType === 'Consigned' && (
                  <div className="space-y-2.5 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-violet-900 mb-1">
                          Tên chủ máy *
                        </label>
                        <input
                          type="text"
                          value={formState.ownerName}
                          onChange={e => setFormState(prev => ({ ...prev, ownerName: e.target.value }))}
                          placeholder="VD: Anh Minh"
                          className="w-full border border-violet-200 rounded-lg p-2 text-xs font-semibold bg-white focus:ring-2 focus:ring-violet-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-violet-900 mb-1">
                          SĐT / STK đối soát
                        </label>
                        <input
                          type="text"
                          value={formState.ownerPhone}
                          onChange={e => setFormState(prev => ({ ...prev, ownerPhone: e.target.value }))}
                          placeholder="VD: 09xx... MB Bank"
                          className="w-full border border-violet-200 rounded-lg p-2 text-xs font-semibold bg-white focus:ring-2 focus:ring-violet-500 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-end">
                      <div>
                        <label className="block text-[11px] font-bold text-violet-900 mb-1">
                          Hình thức ăn chia
                        </label>
                        <div className="grid grid-cols-2 gap-1.5 bg-white p-1 rounded-lg border border-violet-200">
                          <button
                            type="button"
                            onClick={() => setFormState(prev => ({ ...prev, ownerShareType: 'Percent' }))}
                            className={`py-1.5 px-2 rounded-md text-[11px] font-bold transition cursor-pointer ${
                              formState.ownerShareType === 'Percent'
                                ? 'bg-violet-600 text-white shadow-3xs'
                                : 'text-gray-600 hover:bg-violet-50'
                            }`}
                          >
                            Theo %
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormState(prev => ({ ...prev, ownerShareType: 'Fixed' }))}
                            className={`py-1.5 px-2 rounded-md text-[11px] font-bold transition cursor-pointer ${
                              formState.ownerShareType === 'Fixed'
                                ? 'bg-violet-600 text-white shadow-3xs'
                                : 'text-gray-600 hover:bg-violet-50'
                            }`}
                          >
                            Cố định (0 tính ngày)
                          </button>
                        </div>
                      </div>

                      {formState.ownerShareType === 'Fixed' ? (
                        <div>
                          <label className="block text-[11px] font-bold text-violet-900 mb-1">
                            Số tiền trả chủ (Không tính ngày)
                          </label>
                          <MoneyInput
                            value={formState.ownerFixedAmount || 0}
                            onChange={v => setFormState(prev => ({ ...prev, ownerFixedAmount: v }))}
                            placeholder="VD: 150.000"
                            className="border border-violet-200 rounded-lg p-2 text-xs font-bold bg-white focus:ring-2 focus:ring-violet-500 focus:outline-none text-gray-800"
                          />
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-bold text-violet-900 mb-1">
                            % Chủ máy nhận
                          </label>
                          <div className="relative">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={formState.ownerSharePercent}
                              onChange={e => {
                                const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                                setFormState(prev => ({ ...prev, ownerSharePercent: val }));
                              }}
                              className="w-full border border-violet-200 rounded-lg p-2 pr-7 text-xs font-bold font-mono bg-white focus:ring-2 focus:ring-violet-500 focus:outline-none"
                            />
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-violet-700">%</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <label className="flex items-center gap-2 pt-1 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(formState.allowOverlapBooking)}
                        onChange={e => setFormState(prev => ({ ...prev, allowOverlapBooking: e.target.checked }))}
                        className="w-4 h-4 rounded border-violet-300 text-violet-600 focus:ring-violet-500 cursor-pointer"
                      />
                      <span className="text-[11px] font-bold text-violet-900">
                        Cho phép lên nhiều đơn trùng ngày (Dùng cho thẻ &quot;Máy thuê ngoài&quot; chung, không chặn trùng lịch)
                      </span>
                    </label>
                  </div>
                )}
              </div>

              <div className="bg-amber-50/50 p-3.5 rounded-xl border border-amber-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-amber-950">
                    Trị giá cọc máy quy định (VNĐ)
                  </label>
                  <span className="text-[10px] text-amber-800 font-semibold">Tự động điền khi tạo đơn</span>
                </div>
                <MoneyInput
                  value={formState.depositAmount || 0}
                  onChange={v => setFormState({ ...formState, depositAmount: v })}
                  placeholder="VD: 5.000.000"
                  className="border border-amber-200 rounded-lg p-2 text-sm focus:ring-2 focus:ring-amber-500 focus:outline-none bg-white text-gray-800"
                  suffixColor="amber"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Trạng thái thiết bị</label>
                <select
                  value={formState.status}
                  onChange={e => setFormState({ ...formState, status: e.target.value as any })}
                  className="w-full border border-gray-200 rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none bg-white font-medium text-gray-750"
                >
                  <option value="Available">Sẵn sàng cho thuê (Available)</option>
                  <option value="Rented">Đang được khách thuê (Rented)</option>
                  <option value="Maintenance">Bảo trì / Vệ sinh cảm biến (Maintenance)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Ghi chú tình trạng / Phụ kiện kèm theo</label>
                <textarea
                  value={formState.conditionNotes}
                  onChange={e => setFormState({ ...formState, conditionNotes: e.target.value })}
                  className="w-full border border-gray-200 rounded-lg p-2 text-sm focus:ring-2 focus:ring-orange-500 focus:outline-none font-mono text-xs"
                  placeholder="VD: Bao gồm 2 pin, 1 sạc đôi, thẻ nhớ Sandisk 64GB, filter UV..."
                  rows={3}
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-sm font-medium text-gray-650 hover:bg-gray-105 rounded-xl transition-colors cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  className="bg-orange-600 text-white font-medium px-5 py-2 rounded-xl text-sm hover:bg-orange-700 transition-all cursor-pointer"
                >
                  {editingCamera ? 'Lưu thay đổi' : 'Thêm thiết bị'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Custom Delete Confirmation Modal */}
      {cameraToDelete && typeof document !== 'undefined' && createPortal(
        <div 
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[9999] animate-fade-in"
          onTouchMove={(e) => {
            if (e.target === e.currentTarget) e.preventDefault();
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full overflow-hidden border border-gray-100 animate-scale-up">
            <div className="bg-rose-600 text-white px-6 py-4 flex justify-between items-center">
              <h3 className="font-bold text-base flex items-center gap-2">
                ⚠️ Xác nhận xóa thiết bị
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCameraToDelete(null);
                  setDeleteError(null);
                }}
                className="text-white hover:text-rose-100 font-bold text-xl cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="p-6 space-y-4 border-t border-gray-50">
              {deleteError ? (
                <div className="space-y-3">
                  <div className="bg-amber-50 border border-amber-200 text-amber-850 p-4 rounded-xl text-xs font-semibold leading-relaxed">
                    {deleteError}
                  </div>
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCameraToDelete(null);
                        setDeleteError(null);
                      }}
                      className="bg-gray-100 hover:bg-gray-200 text-gray-750 font-bold text-xs px-4 py-2.5 rounded-lg border border-gray-200 transition-all cursor-pointer"
                    >
                      Đã hiểu và Đóng lại
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <p className="text-gray-650 text-sm font-medium leading-relaxed">
                    Bạn có chắc chắn muốn xóa thiết bị <strong className="text-red-700 font-black">{cameraToDelete.name}</strong> (S/N: {cameraToDelete.serialNumber}) ra khỏi hệ thống quản lý kho?
                  </p>
                  <div className="bg-gray-50 border border-gray-150 p-3.5 rounded-xl text-xs text-gray-500 leading-relaxed font-semibold">
                    🔍 <strong>Lưu ý:</strong> Hành động này không thể hoàn tác. Tên thiết bị trong các hợp đồng trong quá khứ vẫn sẽ được giữ nguyên dạng văn bản thô để đảm bảo tính minh bạch hóa đơn.
                  </div>
                  <div className="flex justify-end gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setCameraToDelete(null)}
                      className="bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs px-4 py-2.5 rounded-lg border border-gray-200 transition-all cursor-pointer"
                    >
                      Bỏ qua
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteCamera(cameraToDelete.id);
                        setCameraToDelete(null);
                      }}
                      className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs px-4 py-2.5 rounded-lg border border-rose-600 transition-all shadow-xs cursor-pointer"
                    >
                      Xác nhận xóa hoàn toàn
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

