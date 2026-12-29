import { Camera, RentalContract } from '../types';

export interface ConsignedItemSplit {
  cameraId: string;
  cameraName: string;
  ownershipType: 'Owned' | 'Consigned';
  ownerName: string;
  ownerPhone: string;
  ownerShareType: 'Percent' | 'Fixed';
  ownerSharePercent: number;
  ownerFixedAmount: number;
  allocatedRevenue: number;
  ownerPayout: number;
  shopNet: number;
}

export interface ContractSplitResult {
  grossTotal: number;
  ownerPayoutTotal: number;
  shopNetTotal: number;
  hasConsigned: boolean;
  itemSplits: ConsignedItemSplit[];
}

export interface ConsignmentLineItem {
  contractId: string;
  contractCode: string;
  customerName: string;
  startDate: string;
  endDate: string;
  status: RentalContract['status'];
  cameraId: string;
  cameraName: string;
  allocatedRevenue: number;
  ownerShareType: 'Percent' | 'Fixed';
  ownerSharePercent: number;
  ownerFixedAmount: number;
  ownerPayout: number;
  shopNet: number;
  ownerSettled: boolean;
  settledAt?: string;
}

export interface ConsignmentOwnerGroup {
  ownerKey: string;
  ownerName: string;
  ownerPhone: string;
  contractCount: number;
  totalGrossRevenue: number;
  totalOwnerPayout: number;
  totalShopNet: number;
  settledPayout: number;
  unsettledPayout: number;
  lines: ConsignmentLineItem[];
}

/**
 * Snapshot thông tin ký gửi từ kho máy vào từng item của hợp đồng
 * để đảm bảo nếu sau này đổi % ăn chia thì các đơn cũ không bị thay đổi số liệu.
 */
export function enrichContractConsignmentItems(
  contract: RentalContract,
  cameras: Camera[]
): RentalContract {
  const camMap = new Map<string, Camera>();
  (cameras || []).forEach(c => {
    if (c && c.id) camMap.set(c.id, c);
  });

  const enrichedItems = (contract.items || []).map(item => {
    const cam = camMap.get(item.cameraId);
    const ownershipType = item.ownershipType ?? cam?.ownershipType ?? 'Owned';
    if (ownershipType !== 'Consigned') {
      return {
        ...item,
        ownershipType: 'Owned' as const
      };
    }

    const shareType = item.ownerShareType ?? cam?.ownerShareType ?? 'Percent';
    return {
      ...item,
      ownershipType: 'Consigned' as const,
      ownerName: item.ownerName ?? cam?.ownerName ?? 'Chủ máy ký gửi',
      ownerPhone: item.ownerPhone ?? cam?.ownerPhone ?? '',
      ownerShareType: shareType,
      ownerSharePercent:
        typeof item.ownerSharePercent === 'number'
          ? item.ownerSharePercent
          : (cam?.ownerSharePercent ?? 70),
      ownerFixedAmount:
        typeof item.ownerFixedAmount === 'number'
          ? item.ownerFixedAmount
          : (cam?.ownerFixedAmount ?? 0)
    };
  });

  return {
    ...contract,
    items: enrichedItems
  };
}

/**
 * Tính phần ăn chia cho chủ máy và phần giữ lại của tiệm trên 1 hợp đồng.
 * Toàn bộ tiền thuê + phụ phí phát sinh (sau giảm giá) được phân bổ theo tỷ trọng giá trị từng món.
 */
export function calculateContractOwnerSplit(
  contract: RentalContract,
  cameras: Camera[],
  useEffectivePaid: boolean = true
): ContractSplitResult {
  const fullTotal = (contract.totalPrice || 0) + (contract.extraFee || 0);
  const effectivePaid =
    contract.status === 'Completed'
      ? Math.max(contract.paidAmount || 0, fullTotal)
      : (contract.paidAmount || 0);

  const grossTotal = useEffectivePaid ? effectivePaid : fullTotal;

  const camMap = new Map<string, Camera>();
  (cameras || []).forEach(c => {
    if (c && c.id) camMap.set(c.id, c);
  });

  const items = contract.items || [];
  if (items.length === 0) {
    return {
      grossTotal,
      ownerPayoutTotal: 0,
      shopNetTotal: grossTotal,
      hasConsigned: false,
      itemSplits: []
    };
  }

  const weights = items.map(item => {
    const w = (item.dailyRate || 0) * (item.quantity || 1);
    return w > 0 ? w : 1;
  });
  const totalWeight = weights.reduce((s, w) => s + w, 0) || items.length;

  let ownerPayoutTotal = 0;
  let hasConsigned = false;

  const itemSplits: ConsignedItemSplit[] = items.map((item, idx) => {
    const cam = camMap.get(item.cameraId);
    const ownershipType = item.ownershipType ?? cam?.ownershipType ?? 'Owned';
    const allocatedRevenue = Math.round((grossTotal * weights[idx]) / totalWeight);

    if (ownershipType !== 'Consigned') {
      return {
        cameraId: item.cameraId,
        cameraName: item.cameraName,
        ownershipType: 'Owned',
        ownerName: '',
        ownerPhone: '',
        ownerShareType: 'Percent',
        ownerSharePercent: 0,
        ownerFixedAmount: 0,
        allocatedRevenue,
        ownerPayout: 0,
        shopNet: allocatedRevenue
      };
    }

    hasConsigned = true;
    const shareType: 'Percent' | 'Fixed' =
      (item.ownerShareType ?? cam?.ownerShareType) === 'Fixed' ? 'Fixed' : 'Percent';
    const sharePct = Math.min(
      100,
      Math.max(
        0,
        typeof item.ownerSharePercent === 'number'
          ? item.ownerSharePercent
          : (cam?.ownerSharePercent ?? 70)
      )
    );
    const fixedAmt = Math.max(
      0,
      typeof item.ownerFixedAmount === 'number'
        ? item.ownerFixedAmount
        : (cam?.ownerFixedAmount ?? 0)
    );
    const ownerName = (item.ownerName ?? cam?.ownerName ?? 'Chủ máy ký gửi').trim() || 'Chủ máy ký gửi';
    const ownerPhone = (item.ownerPhone ?? cam?.ownerPhone ?? '').trim();

    // Nếu chia cố định theo đơn: trả đúng số tiền cố định (cho phép âm phần tiệm giữ nếu chấp nhận thuê lỗ)
    const ownerPayout =
      shareType === 'Fixed'
        ? Math.round(fixedAmt * (item.quantity || 1))
        : Math.round((allocatedRevenue * sharePct) / 100);
    const shopNet = allocatedRevenue - ownerPayout;
    ownerPayoutTotal += ownerPayout;

    return {
      cameraId: item.cameraId,
      cameraName: item.cameraName,
      ownershipType: 'Consigned',
      ownerName,
      ownerPhone,
      ownerShareType: shareType,
      ownerSharePercent: sharePct,
      ownerFixedAmount: fixedAmt,
      allocatedRevenue,
      ownerPayout,
      shopNet
    };
  });

  return {
    grossTotal,
    ownerPayoutTotal,
    shopNetTotal: grossTotal - ownerPayoutTotal,
    hasConsigned,
    itemSplits
  };
}

/**
 * Gom nhóm dữ liệu đối soát theo từng Chủ máy ký gửi.
 */
export function buildConsignmentOwnerGroups(
  contracts: RentalContract[],
  cameras: Camera[]
): ConsignmentOwnerGroup[] {
  const groups = new Map<string, ConsignmentOwnerGroup>();

  (contracts || []).forEach(contract => {
    if (!contract || contract.status === 'Cancelled') return;
    const split = calculateContractOwnerSplit(contract, cameras, true);
    if (!split.hasConsigned) return;

    const seenContractsPerOwner = new Set<string>();

    split.itemSplits.forEach(item => {
      if (item.ownershipType !== 'Consigned') return;
      const phoneDigits = (item.ownerPhone || '').replace(/\D/g, '');
      const ownerKey =
        phoneDigits.length >= 6
          ? `phone:${phoneDigits}`
          : `name:${item.ownerName.toLowerCase()}`;
      let group = groups.get(ownerKey);
      if (!group) {
        group = {
          ownerKey,
          ownerName: item.ownerName,
          ownerPhone: item.ownerPhone,
          contractCount: 0,
          totalGrossRevenue: 0,
          totalOwnerPayout: 0,
          totalShopNet: 0,
          settledPayout: 0,
          unsettledPayout: 0,
          lines: []
        };
        groups.set(ownerKey, group);
      }

      if (!group.ownerPhone && item.ownerPhone) {
        group.ownerPhone = item.ownerPhone;
      }
      if (
        (group.ownerName === 'Thuê ngoài' || group.ownerName === 'Chủ máy ký gửi') &&
        item.ownerName &&
        item.ownerName !== 'Thuê ngoài' &&
        item.ownerName !== 'Chủ máy ký gửi'
      ) {
        group.ownerName = item.ownerName;
      }

      if (!seenContractsPerOwner.has(ownerKey)) {
        seenContractsPerOwner.add(ownerKey);
        group.contractCount += 1;
      }

      const settled = Boolean(contract.ownerSettled);
      group.totalGrossRevenue += item.allocatedRevenue;
      group.totalOwnerPayout += item.ownerPayout;
      group.totalShopNet += item.shopNet;
      if (settled) {
        group.settledPayout += item.ownerPayout;
      } else {
        group.unsettledPayout += item.ownerPayout;
      }

      group.lines.push({
        contractId: contract.id,
        contractCode: contract.contractCode,
        customerName: contract.customerName,
        startDate: contract.startDate,
        endDate: contract.endDate,
        status: contract.status,
        cameraId: item.cameraId,
        cameraName: item.cameraName,
        allocatedRevenue: item.allocatedRevenue,
        ownerShareType: item.ownerShareType,
        ownerSharePercent: item.ownerSharePercent,
        ownerFixedAmount: item.ownerFixedAmount,
        ownerPayout: item.ownerPayout,
        shopNet: item.shopNet,
        ownerSettled: settled,
        settledAt: contract.settledAt
      });
    });
  });

  return Array.from(groups.values()).sort((a, b) => b.unsettledPayout - a.unsettledPayout || b.totalOwnerPayout - a.totalOwnerPayout);
}
