export interface BusinessBranding {
  primaryColor: string;
  accentName?: string;
}

export interface Business {
  id: string;
  owner_user_id: string;
  name: string;
  slug: string;
  tax_id: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  logo_url: string | null;
  base_currency: "USD" | "VES";
  secondary_currency: "USD" | "VES";
  branding_json: BusinessBranding;
  active_modules_json: string[];
  subscription_plan: string;
  is_demo: boolean;
  is_active: boolean;
}

export interface Branch {
  id: string;
  business_id: string;
  name: string;
  code: string;
  address: string | null;
  phone: string | null;
  is_main: boolean;
  is_active: boolean;
}

export interface Warehouse {
  id: string;
  business_id: string;
  branch_id: string;
  name: string;
  is_default: boolean;
}

export interface ExchangeRate {
  id: string;
  business_id: string;
  base_currency: string;
  quote_currency: string;
  source: "bcv_official" | "bcv_auto" | "custom_manual";
  rate: number;
  effective_at: string;
  is_active: boolean;
  notes: string | null;
}

export interface CashSession {
  id: string;
  business_id: string;
  branch_id: string;
  cash_register_id: string;
  status: "open" | "closed";
  opening_usd: number;
  opening_ves: number;
  expected_usd: number;
  expected_ves: number;
  counted_usd: number | null;
  counted_ves: number | null;
  difference_usd: number | null;
  difference_ves: number | null;
  exchange_rate_open: number;
  exchange_rate_close: number | null;
  opened_at: string;
  closed_at: string | null;
  notes: string | null;
}

export interface AppContext {
  user: {
    id: string;
    email: string;
    fullName: string;
  };
  business: Business;
  businesses: Business[];
  branch: Branch;
  branches: Branch[];
  warehouse: Warehouse;
  exchangeRate: ExchangeRate;
  openCashSession: CashSession | null;
  roleCode: string;
  roleName: string;
  permissions: string[];
  unreadNotifications: number;
  receiptDisclaimer: string;
}
