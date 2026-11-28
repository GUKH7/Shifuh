export interface DeliveryTier {
  distance: number;
  time: number;
  price: number;
}

export interface WorkHour {
  day_id: number;
  day_label: string;
  is_open: boolean;
  open_time: string;
  close_time: string;
}

export type { StorefrontTheme } from "../storefront/types";

export interface IfoodIntegrationState {
  merchantId: string;
  merchantName: string;
  catalogId: string;
  authType: "centralized";
  syncMode: "ifood_to_gestor" | "gestor_to_ifood" | "bidirectional";
  status: "disconnected" | "configuring" | "homologation" | "connected";
  catalogSyncEnabled: boolean;
  orderSyncEnabled: boolean;
  importImages: boolean;
  notes: string;
  connectedAt: string | null;
  lastCatalogImportAt: string | null;
  lastCatalogExportAt: string | null;
  lastOrderSyncAt: string | null;
}

export interface IfoodConnectionCheckState {
  status: "idle" | "checking" | "success" | "error";
  summary: string;
  details: string[];
  checkedAt: string | null;
  merchantFound: boolean;
  catalogResolved: boolean;
  catalogsCount: number | null;
  resolvedCatalogId: string | null;
}

export interface IfoodMerchantSnapshot {
  merchants?: unknown;
  details?: unknown;
  status?: unknown;
  interruptions?: unknown;
  openingHours?: unknown;
  checkedAt?: string;
}
