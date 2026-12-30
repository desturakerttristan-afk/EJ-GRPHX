import { redirect } from 'next/navigation';

export const peso = (n: any) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(n || 0));

export const wholeQty = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 }).format(Math.sign(n) * Math.round(Math.abs(n))) : '—';
};

export const stockQty = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? new Intl.NumberFormat('en-PH', { maximumFractionDigits: 4 }).format(n) : '—';
};

export const dateFmt = (d: any) =>
  d ? new Date(d).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'Asia/Manila' }) : '—';

export const dateTimeFmt = (d: any) =>
  d ? new Date(d).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' }) : '—';

export const STATUSES = [
  'Pending', 'Awaiting Downpayment', 'Confirmed', 'Design Preparation', 'For Approval', 'Approved',
  'In Production', 'Quality Control', 'Ready for Pickup', 'Partially Delivered', 'Completed', 'Cancelled',
];

export const METHODS = ['Cash', 'GCash', 'Maya', 'Bank Transfer', 'Other'];

export const CUSTOMER_CATEGORIES = [
  'Walk-in Customer', 'Regular Customer', 'Corporate Customer', 'School / Organization',
  'Sports Team', 'Government Account', 'Reseller', 'Manual',
];

export const MAX_PRODUCT_CATEGORIES = 1000;
export const MAX_JOB_ORDER_LINES = 100;
export const PRODUCT_CATEGORY_MAX_LENGTH = 100;

export const DEPARTMENTS = ['Design', 'Printing', 'Cutting', 'Heat Press', 'Sewing', 'Quality Control', 'Packing', 'Delivery'];

export function fail(path: string, msg: string): never {
  return redirect(`${path}${path.includes('?') ? '&' : '?'}error=${encodeURIComponent(msg)}`);
}

export const STAGES = [
  'Pending', 'Design', 'Manager Approval', 'Printing Preparation', 'Printing',
  'Heat Press', 'Cutting', 'Sewing', 'Quality Control', 'Packing', 'Completed', 'Delivery / Release',
];
const STAGE_APPROVER_ROLES: Record<string, string> = {
  Pending: 'cashier',
  Design: 'owner',
  'Manager Approval': 'manager',
  Completed: 'manager',
  'Delivery / Release': 'manager',
};
export const nextProductionStage = (stage: string) => {
  const index = STAGES.findIndex((candidate) => candidate === stage);
  return index >= 0 && index < STAGES.length - 1 ? STAGES[index + 1] : null;
};
export const productionStageApproverRole = (stage: string) => STAGE_APPROVER_ROLES[stage] || 'production';
export const canApproveProductionStage = (role: string, stage: string) =>
  ['Completed', 'Delivery / Release'].includes(stage)
    ? ['owner', 'manager'].includes(role)
    : productionStageApproverRole(stage) === role;
export const productionStageApproverLabel = (stage: string) => {
  if (stage === 'Manager Approval') return 'manager';
  const role = productionStageApproverRole(stage);
  if (role === 'owner') return 'admin';
  if (role === 'designer') return 'designer / artist';
  if (role === 'manager') return 'admin / manager';
  if (role === 'production') return 'production staff';
  return 'cashier';
};
export const WORK_STAGES = STAGES.filter((stage) => !['Pending', 'Manager Approval', 'Completed'].includes(stage));
export const PRODUCTION_WORK_STAGES = WORK_STAGES.filter((stage) => stage !== 'Delivery / Release');

export const displayStaffAssignment = (name: string) => name === 'Owner' ? 'Admin' : name;

const PRODUCTION_STAGE_DEPARTMENT: Record<string, string> = {
  Design: 'Design',
  'Printing Preparation': 'Printing',
  Printing: 'Printing',
  'Heat Press': 'Heat Press',
  Cutting: 'Cutting',
  Sewing: 'Sewing',
  'Quality Control': 'Quality Control',
  Packing: 'Packing',
  'Delivery / Release': 'Delivery',
};

const ASSIGNEE_ROLE_LABEL: Record<string, string> = {
  designer: 'Graphic Artist',
  production: 'Production',
  cashier: 'Cashier',
  inventory: 'Inventory',
  manager: 'Manager',
  owner: 'Admin',
};

export function isAssignedToProductionStage(
  assignedStaff: unknown,
  role: string,
  stage: string,
  fullName?: string,
) {
  if (['owner', 'manager'].includes(role)) return true;
  if (role === 'cashier' && stage === 'Pending') return true;

  const department = PRODUCTION_STAGE_DEPARTMENT[stage];
  if (!department || !assignedStaff || typeof assignedStaff !== 'object') return false;
  const assignee = String((assignedStaff as Record<string, unknown>)[department] ?? '').trim();
  if (!assignee) return false;
  return assignee === ASSIGNEE_ROLE_LABEL[role]
    || (role === 'owner' && assignee === 'Owner')
    || (!!fullName && assignee.toLowerCase() === fullName.trim().toLowerCase());
}

// Jobs past their deadline that have not yet reached the customer-ready stage.
const DONE = ['Ready for Pickup', 'Partially Delivered', 'Completed', 'Cancelled'];
export const todayPH = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
export const isDelayed = (deadline: string | null, status: string, stage?: string) =>
  !!deadline && deadline < todayPH() && !DONE.includes(status) && stage !== 'Completed';

// ---------- Phase 3 ----------
export const EXPENSE_CATEGORIES = [
  'Raw Materials', 'Ink & Supplies', 'Materials', 'Supplies', 'Salaries', 'Rent',
  'Electricity', 'Water', 'Internet', 'Utilities', 'Equipment', 'Maintenance',
  'Machine Maintenance', 'Transportation', 'Marketing', 'Office Expenses', 'Other', 'Other Expenses',
];
export const CASH_IN_SOURCES = ['Owner Capital', 'Walk-in Sale (no Job Order)', 'Refund Received', 'Loan / Advance', 'Other'];
export const STOCK_KINDS = ['Stock In', 'Stock Out', 'Adjustment'];
export const SELL_ROLES = ['owner', 'manager', 'cashier'];
export const STOCK_ROLES = ['owner', 'manager', 'inventory'];

export const STAFF_DEPARTMENTS = [
  'Admin Department',
  'Sales & Customer Service',
  'Finance & Accounting Department',
  'Graphic Design Department',
  'Cutting Department',
  'Sewing & Production Department',
  'Quality Control (QC) Department',
  'Packaging and Delivery Department',
] as const;

export type StaffDepartment = typeof STAFF_DEPARTMENTS[number];

export function roleForDepartments(departments: readonly string[]) {
  if (departments.includes('Admin Department')) return 'owner';
  if (departments.includes('Sales & Customer Service') || departments.includes('Finance & Accounting Department')) return 'cashier';
  if (departments.includes('Graphic Design Department')) return 'designer';
  if (departments.some((department) => [
    'Cutting Department', 'Sewing & Production Department', 'Quality Control (QC) Department', 'Packaging and Delivery Department',
  ].includes(department))) return 'production';
  return null;
}

export const addDays = (ymd: string, n: number) =>
  new Date(new Date(`${ymd}T00:00:00Z`).getTime() + n * 86400000).toISOString().slice(0, 10);
export const isYmd = (s: any): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
