import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type CatalogItem = {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  available: boolean;
};

export type NewOrder = {
  customerName: string;
  phone: string;
  fulfillment: 'pickup' | 'delivery';
  address?: string;
  area?: string;
  paymentMethod: 'cash' | 'transfer';
  transferReference?: string;
  items: { productId: string; quantity: number }[];
};

export type OrderStatus = {
  orderNumber: string;
  status: string;
  total: number;
  createdAt: string;
};

export type AdminProduct = CatalogItem & { sortOrder: number };
export type AdminCatalog = { items: AdminProduct[]; categories: string[] };
export type AdminOrder = {
  id: string;
  orderNumber: string;
  fulfillment: 'pickup' | 'delivery';
  paymentMethod: 'cash' | 'transfer';
  status: string;
  total: number;
  address: string;
  area: string;
  createdAt: string;
  customerName: string;
  phone: string;
};
export type AdminCustomer = {
  id: string;
  name: string;
  phone: string;
  address: string;
  createdAt: string;
  orderCount: number;
  totalSpent: number;
};
export type DeliveryArea = { name: string; fee: number };
export type StoreSettings = {
  branchAddress: string;
  openingHours: string;
  transferInstructions: string;
  deliveryAreas: DeliveryArea[];
};
export type StorefrontSettings = StoreSettings;
export type DailySales = { date: string; orderCount: number; total: number };
export type SalesSummary = { orderCount: number; total: number; daily: DailySales[] };
export type StaffUser = {
  id: string;
  email: string;
  displayName: string;
  role: 'owner' | 'manager' | 'staff';
  active: boolean;
};
export type AdminSession = { userDetails: string; userId: string; role: 'owner' | 'manager' | 'staff' } | null;

export type ApiClient = {
  listCatalog(): Promise<CatalogItem[]>;
  createOrder(order: NewOrder): Promise<{ orderNumber: string; total: number }>;
  lookupOrder(orderNumber: string, phone: string): Promise<OrderStatus>;
  getStorefrontSettings(): Promise<StorefrontSettings>;
  currentUser(): Promise<AdminSession>;
  signIn(email: string, password: string): Promise<Exclude<AdminSession, null>>;
  signOut(): Promise<void>;
  updatePassword(password: string): Promise<void>;
  listAdminCatalog(): Promise<AdminCatalog>;
  saveProduct(product: Omit<AdminProduct, 'id'>, id?: string): Promise<void>;
  archiveProduct(id: string): Promise<void>;
  listAdminOrders(filters?: { status?: string; search?: string }): Promise<AdminOrder[]>;
  updateOrderStatus(id: string, status: string): Promise<void>;
  listCustomers(search?: string): Promise<AdminCustomer[]>;
  getSettings(): Promise<StoreSettings>;
  saveSettings(settings: StoreSettings): Promise<void>;
  getSales(filters?: { from?: string; to?: string; status?: string }): Promise<SalesSummary>;
  listStaff(): Promise<StaffUser[]>;
  addStaff(user: { email: string; displayName: string; role: 'manager' | 'staff' }): Promise<void>;
  updateStaff(id: string, user: { role: 'manager' | 'staff'; active: boolean }): Promise<void>;
};

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
const hasSupabaseConfig = Boolean(supabaseUrl && publishableKey);
const apiBase = (
  import.meta.env.VITE_API_BASE_URL ||
  (hasSupabaseConfig ? `${supabaseUrl}/functions/v1/api` : '/api')
).replace(/\/$/, '');

let supabaseClient: SupabaseClient | undefined;

function getSupabaseClient() {
  if (!hasSupabaseConfig) throw new Error('إعدادات تسجيل الدخول إلى Supabase غير مكتملة.');
  if (!supabaseClient) {
    supabaseClient = createClient(supabaseUrl, publishableKey, {
      auth: { autoRefreshToken: true, detectSessionInUrl: true, persistSession: true }
    });
  }
  return supabaseClient;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (hasSupabaseConfig) {
    headers.set('apikey', publishableKey);
    const { data, error } = await getSupabaseClient().auth.getSession();
    if (error) throw new Error('تعذر التحقق من جلسة الدخول.');
    if (data.session) headers.set('Authorization', `Bearer ${data.session.access_token}`);
  }
  try {
    response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers
    });
  } catch {
    throw new Error('تعذر الاتصال بالخادم. تحقق من تشغيل الخدمة ثم حاول مرة أخرى.');
  }
  const body = await response.json().catch(() => ({})) as { error?: string };
  if (!response.ok) throw new Error(body.error || 'حدث خطأ أثناء تنفيذ الطلب.');
  return body as T;
}

export const api: ApiClient = {
  listCatalog: () => request<CatalogItem[]>('/catalog'),
  createOrder: order => request('/orders', { method: 'POST', body: JSON.stringify(order) }),
  lookupOrder: (orderNumber, phone) =>
    request(`/orders/lookup?orderNumber=${encodeURIComponent(orderNumber)}&phone=${encodeURIComponent(phone)}`),
  getStorefrontSettings: () => request<StorefrontSettings>('/storefront/settings'),
  currentUser: async () => {
    if (!hasSupabaseConfig) return null;
    const client = getSupabaseClient();
    const { data: sessionData, error: sessionError } = await client.auth.getSession();
    if (sessionError) throw new Error('تعذر التحقق من جلسة الدخول.');
    if (!sessionData.session) return null;
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError) {
      if (userError.status === 401 || userError.status === 403) {
        await client.auth.signOut();
        return null;
      }
      throw new Error('تعذر التحقق من تسجيل الدخول.');
    }
    if (!userData.user) return null;
    const profile = await request<{ role: 'owner' | 'manager' | 'staff' }>('/admin/me');
    const displayName = userData.user.user_metadata?.full_name;
    return {
      userDetails: typeof displayName === 'string' && displayName.trim()
        ? displayName.trim()
        : userData.user.email ?? '',
      userId: userData.user.id,
      role: profile.role
    };
  },
  signIn: async (email, password) => {
    const client = getSupabaseClient();
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error('تعذر تسجيل الدخول. راجع البريد الإلكتروني وكلمة المرور.');
    try {
      const session = await api.currentUser();
      if (!session) throw new Error('هذا الحساب غير مصرح له بإدارة المتجر.');
      return session;
    } catch (signInError) {
      const { error: signOutError } = await client.auth.signOut();
      if (signOutError) throw new Error('تعذر إنهاء جلسة الحساب غير المصرح له.');
      throw signInError;
    }
  },
  signOut: async () => {
    if (!hasSupabaseConfig) return;
    const { error } = await getSupabaseClient().auth.signOut();
    if (error) throw new Error('تعذر تسجيل الخروج. حاول مرة أخرى.');
  },
  updatePassword: async password => {
    const { error } = await getSupabaseClient().auth.updateUser({ password });
    if (error) throw new Error('تعذر حفظ كلمة المرور. تأكد من أنها لا تقل عن 8 أحرف.');
  },
  listAdminCatalog: () => request<AdminCatalog>('/admin/catalog'),
  saveProduct: (product, id) => request(id ? `/admin/catalog/${encodeURIComponent(id)}` : '/admin/catalog', {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(product)
  }),
  archiveProduct: id => request(`/admin/catalog/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  listAdminOrders: filters => {
    const query = new URLSearchParams();
    if (filters?.status) query.set('status', filters.status);
    if (filters?.search) query.set('search', filters.search);
    return request(`/admin/orders${query.size ? `?${query}` : ''}`);
  },
  updateOrderStatus: (id, status) => request(`/admin/orders/${encodeURIComponent(id)}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status })
  }),
  listCustomers: search => request(`/admin/customers${search ? `?search=${encodeURIComponent(search)}` : ''}`),
  getSettings: () => request<StoreSettings>('/admin/settings'),
  saveSettings: settings => request('/admin/settings', { method: 'PATCH', body: JSON.stringify(settings) }),
  getSales: filters => {
    const query = new URLSearchParams();
    if (filters?.from) query.set('from', filters.from);
    if (filters?.to) query.set('to', filters.to);
    if (filters?.status) query.set('status', filters.status);
    return request(`/admin/sales${query.size ? `?${query}` : ''}`);
  },
  listStaff: () => request<StaffUser[]>('/admin/users'),
  addStaff: user => request('/admin/users', { method: 'POST', body: JSON.stringify(user) }),
  updateStaff: (id, user) => request(`/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(user)
  })
};
