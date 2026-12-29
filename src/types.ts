export interface Camera {
  id: string;
  name: string; // e.g. "Canon EOS R50"
  shortName: string; // e.g. "R50"
  category: 'Body' | 'Lens' | 'Combo' | 'Accessory' | 'Printer';
  dailyRate: number; // Daily price in VND, e.g. 150000
  price6Hours?: number; // Giá thuê 6 tiếng
  price1Day?: number; // Giá thuê 1 ngày
  price2Days?: number; // Giá thuê 2 ngày
  price3Days?: number; // Giá thuê 3 ngày
  price4DaysPlus?: number; // Giá thuê từ ngày thứ 4
  depositAmount?: number; // Trị giá cọc máy quy định (VNĐ)
  status: 'Available' | 'Rented' | 'Maintenance';
  serialNumber: string;
  image?: string;
  description?: string;
  // Cấu hình bảng giá in ảnh theo số lượng tấm (Dành cho Máy in ảnh)
  isPrinter?: boolean;
  printPrice1To2?: number; // Mốc 1-2 tấm: 40.000đ/tấm
  printPrice3To9?: number; // Mốc 3-9 tấm: 35.000đ/tấm
  printPrice10Plus?: number; // Mốc từ 10 tấm trở lên: 33.000đ/tấm
  // Cấu hình máy ký gửi / ăn chia doanh thu
  ownershipType?: 'Owned' | 'Consigned';
  ownerName?: string;
  ownerPhone?: string;
  ownerShareType?: 'Percent' | 'Fixed'; // Chia theo % hoặc số tiền cố định/đơn
  ownerSharePercent?: number; // % doanh thu trả chủ máy (0-100)
  ownerFixedAmount?: number; // Số tiền cố định trả chủ máy cho mỗi đơn (VNĐ)
  allowOverlapBooking?: boolean; // Cho phép đặt nhiều đơn trùng ngày (dùng cho thẻ Máy thuê ngoài chung)
  updatedAt?: string;
}

export type ContractStatus = 'Pending' | 'Active' | 'Completed' | 'Overdue' | 'Cancelled';

export interface RentalContract {
  id: string;
  contractCode: string; // e.g. "HD-2026-001"
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerDocType: 'CCCD' | 'GPLX' | 'Passport' | 'CashDeposit' | 'CCCD_And_1M' | 'Other';
  customerDocNote?: string; // e.g. "Giữ CCCD gốc + Xe máy"
  items: {
    cameraId: string;
    cameraName: string;
    dailyRate: number;
    quantity: number;
    printCount?: number; // Số tấm in nếu là máy in ảnh
    ownershipType?: 'Owned' | 'Consigned';
    ownerName?: string;
    ownerPhone?: string;
    ownerShareType?: 'Percent' | 'Fixed';
    ownerSharePercent?: number;
    ownerFixedAmount?: number;
  }[];
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  is6Hours?: boolean; // Tiêu chí thuê 6 tiếng (nửa ngày)
  startTime?: string; // Giờ nhận máy khi thuê 6 tiếng (VD: "08:00")
  returnTime?: string; // Giờ trả khi thuê 6 tiếng (VD: "14:00")
  totalPrice: number;
  discountPercent?: number; // Tỷ lệ giảm giá (%)
  paidAmount: number;
  depositAmount: number; // Tiền cọc hoặc tài sản cọc quy đổi
  extraFee?: number; // Phí phát sinh (quá giờ, hư tổn, phụ kiện, in thêm ảnh...)
  extraFeeReason?: string; // Lý do thu phí phát sinh
  rentalRules?: string; // Lưu ý & nội quy thuê máy (có thể tùy chỉnh)
  status: ContractStatus;
  note?: string;
  ownerSettled?: boolean; // Đã thanh toán đối soát cho chủ máy ký gửi chưa
  settledAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  idNumber?: string; // CCCD / Passport number
  trustLevel: 'High' | 'Medium' | 'Low';
  rentalCount: number;
  notes?: string;
  totalSpent?: number;
  createdAt?: string;
}

export interface Expense {
  id: string;
  description: string;
  amount: number;
  date: string; // YYYY-MM-DD
  category: 'Maintenance' | 'Equipment' | 'Marketing' | 'Utilities' | 'Rent' | 'Other';
  operator: string;
}

export interface BankConfig {
  bankId: string;
  accountNo: string;
  accountName: string;
}

export interface ContractTemplate {
  id: string;
  templateName: string;
  customerName: string;
  customerPhone: string;
  customerDocType: 'CCCD' | 'GPLX' | 'Passport' | 'CashDeposit' | 'CCCD_And_1M' | 'Other';
  customerDocNote: string;
  selectedCameraIds: string[];
  is6Hours: boolean;
  returnTime: string;
  depositAmount: number;
  paidAmountPct: number;
  paidAmount: number;
  discountPercent?: number; // Tỷ lệ giảm giá (%)
  note: string;
  durationDays?: number;
}

