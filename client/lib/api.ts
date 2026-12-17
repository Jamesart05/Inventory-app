const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: 'include', // send the httpOnly auth cookie
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  let data: any = null;
  try {
    data = await res.json();
  } catch {
    // no body
  }

  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }

  return data as T;
}

// ---- Auth ----
export interface User {
  id: string;
  name: string;
  email: string;
}

export const authApi = {
  signup: (name: string, email: string, password: string) =>
    request<{ user: User }>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),
  signin: (email: string, password: string) =>
    request<{ user: User }>('/auth/signin', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  logout: () => request<{ message: string }>('/auth/logout', { method: 'POST' }),
  me: () => request<{ user: User }>('/auth/me'),
};

// ---- Items ----
export interface Item {
  id: string;
  name: string;
  description?: string;
  barcode?: string;
  sku?: string;
  category?: string;
  unit: string;
  quantity: number;
  costPrice: number | string;
  retailPrice: number | string;
  wholesalePrice: number | string;
  reorderLevel: number;
  imageUrl?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ItemInput {
  name: string;
  description?: string;
  barcode?: string;
  sku?: string;
  category?: string;
  unit?: string;
  quantity?: number;
  costPrice?: number;
  retailPrice?: number;
  wholesalePrice?: number;
  reorderLevel?: number;
  imageUrl?: string;
}

export interface ImportResult {
  imported: number;
  total: number;
  errors: { row: number; reason: string }[];
}

export const itemsApi = {
  list: (params: { q?: string; barcode?: string; page?: number; pageSize?: number } = {}) => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') search.set(k, String(v));
    });
    const qs = search.toString();
    return request<{ items: Item[]; total: number }>(`/items${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) => request<{ item: Item & { movements: Movement[] } }>(`/items/${id}`),
  getByBarcode: (code: string) => request<{ item: Item }>(`/items/barcode/${encodeURIComponent(code)}`),
  create: (data: ItemInput) =>
    request<{ item: Item }>('/items', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<ItemInput> & { isActive?: boolean }) =>
    request<{ item: Item }>(`/items/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: (id: string) => request<{ message: string }>(`/items/${id}`, { method: 'DELETE' }),
  import: async (file: File): Promise<ImportResult> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`${API_URL}/items/import`, {
      method: 'POST',
      credentials: 'include',
      body: formData, // no Content-Type header — the browser sets the multipart boundary
    });
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      // no body
    }
    if (!res.ok) {
      throw new ApiError(data?.error || `Import failed (${res.status})`, res.status);
    }
    return data as ImportResult;
  },
};

// ---- Movements ----
export interface Movement {
  id: string;
  type: 'STOCK_IN' | 'STOCK_OUT';
  quantity: number;
  unitPrice: string | number;
  reference?: string | null;
  note?: string | null;
  createdAt: string;
  item?: { id: string; name: string; barcode?: string | null; unit: string };
}

export interface MovementInput {
  itemId: string;
  type: 'STOCK_IN' | 'STOCK_OUT';
  quantity: number;
  unitPrice?: number;
  reference?: string;
  note?: string;
}

export interface MovementsSummary {
  from: string;
  to: string;
  sales: { total: number; count: number };
  purchases: { total: number; count: number };
  adjustments: {
    stockIn: { count: number; quantity: number };
    stockOut: { count: number; quantity: number };
  };
}

export const movementsApi = {
  list: (
    params: {
      itemId?: string;
      type?: string;
      category?: 'sale' | 'purchase' | 'adjustment';
      from?: string;
      to?: string;
      page?: number;
      pageSize?: number;
    } = {}
  ) => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') search.set(k, String(v));
    });
    const qs = search.toString();
    return request<{ movements: Movement[]; total: number }>(`/movements${qs ? `?${qs}` : ''}`);
  },
  summary: (from: string, to: string) =>
    request<MovementsSummary>(`/movements/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  create: (data: MovementInput) =>
    request<{ movement: Movement; item: Item }>('/movements', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  remove: (id: string) => request<{ message: string }>(`/movements/${id}`, { method: 'DELETE' }),
};

// ---- Sales & Purchases ----
export type DiscountType = 'AMOUNT' | 'PERCENT';

export interface TxLineInput {
  itemId: string;
  quantity: number;
  unitPrice: number;
}

export interface SaleLine extends TxLineInput {
  id: string;
  name: string;
  unit: string;
  lineTotal: number | string;
  shortBy: number;
}

export interface Sale {
  id: string;
  clientId: string;
  customerName?: string | null;
  note?: string | null;
  priceType: 'RETAIL' | 'WHOLESALE';
  subtotal: number | string;
  discountType: DiscountType;
  discountValue: number | string;
  total: number | string;
  hasStockConflict: boolean;
  createdAt: string;
  items: SaleLine[];
}

export interface SaleInput {
  clientId: string;
  customerName?: string;
  note?: string;
  priceType?: 'RETAIL' | 'WHOLESALE';
  discountType?: DiscountType;
  discountValue?: number;
  items: TxLineInput[];
}

export const salesApi = {
  list: (params: { page?: number; pageSize?: number } = {}) => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined) search.set(k, String(v));
    });
    const qs = search.toString();
    return request<{ sales: Sale[]; total: number }>(`/sales${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) => request<{ sale: Sale }>(`/sales/${id}`),
  create: (data: SaleInput) =>
    request<{ sale: Sale; idempotent?: boolean }>('/sales', { method: 'POST', body: JSON.stringify(data) }),
};

export interface PurchaseLine extends TxLineInput {
  id: string;
  name: string;
  unit: string;
  lineTotal: number | string;
}

export interface Purchase {
  id: string;
  clientId: string;
  supplierName?: string | null;
  note?: string | null;
  subtotal: number | string;
  discountType: DiscountType;
  discountValue: number | string;
  total: number | string;
  createdAt: string;
  items: PurchaseLine[];
}

export interface PurchaseInput {
  clientId: string;
  supplierName?: string;
  note?: string;
  discountType?: DiscountType;
  discountValue?: number;
  items: TxLineInput[];
}

export const purchasesApi = {
  list: (params: { page?: number; pageSize?: number } = {}) => {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined) search.set(k, String(v));
    });
    const qs = search.toString();
    return request<{ purchases: Purchase[]; total: number }>(`/purchases${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) => request<{ purchase: Purchase }>(`/purchases/${id}`),
  create: (data: PurchaseInput) =>
    request<{ purchase: Purchase; idempotent?: boolean }>('/purchases', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
};
