import { createClient } from 'npm:@supabase/supabase-js@2';

type JsonRecord = Record<string, unknown>;
type Role = 'owner' | 'manager' | 'staff';
type StaffProfile = {
  id: string;
  user_id: string;
  email: string;
  display_name: string;
  role_name: Role;
  is_active: boolean;
};

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const supabaseUrl = Deno.env.get('SUPABASE_URL');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY');
if (!supabaseUrl || !serviceKey) throw new Error('Supabase function secrets are not configured.');

const db = createClient(supabaseUrl, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const orderStatuses = [
  'pending', 'confirmed', 'preparing', 'ready_for_pickup',
  'out_for_delivery', 'completed', 'cancelled'
] as const;

const allowedOrigins = new Set(
  (Deno.env.get('ALLOWED_ORIGINS') ?? 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
);

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isOriginAllowed(request: Request): boolean {
  const origin = request.headers.get('origin');
  return !origin || allowedOrigins.has(origin);
}

function json(request: Request, status: number, payload: unknown): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Vary': 'Origin'
  });
  const origin = request.headers.get('origin');
  if (origin && allowedOrigins.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
  return new Response(JSON.stringify(payload), { status, headers });
}

async function readJson(request: Request): Promise<JsonRecord> {
  const declaredSize = Number(request.headers.get('content-length') ?? 0);
  if (declaredSize > 65536) throw new HttpError(413, 'حجم البيانات أكبر من المسموح.');

  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > 65536) {
    throw new HttpError(413, 'حجم البيانات أكبر من المسموح.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'بيانات الطلب غير صالحة.');
  }
  if (!isRecord(parsed)) throw new HttpError(400, 'بيانات الطلب غير صالحة.');
  return parsed;
}

function requireDb<T>(label: string, result: { data: T | null; error: { code?: string } | null }, message: string): T {
  if (result.error) {
    console.error(label, { code: result.error.code ?? 'unknown' });
    throw new HttpError(503, message);
  }
  if (result.data === null) throw new HttpError(503, message);
  return result.data;
}

function normalizeEgyptianPhone(input: string): string | null {
  let digits = input.trim()
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, digit => String(digit.charCodeAt(0) - 0x06f0));
  if (!/^[0-9+().\-\s]+$/.test(digits)) return null;
  digits = digits.replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('20')) digits = `0${digits.slice(2)}`;
  else if (/^1[0125]\d{8}$/.test(digits)) digits = `0${digits}`;
  return /^0(?:1[0125]\d{8}|[2-9]\d{7,9})$/.test(digits) ? digits : null;
}

function isEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function errorResponse(request: Request, error: unknown): Response {
  if (error instanceof HttpError) return json(request, error.status, { error: error.message });
  console.error('Unhandled API request failure', error instanceof Error ? error.name : 'unknown');
  return json(request, 503, { error: 'تعذر تنفيذ الطلب حاليًا. حاول مرة أخرى.' });
}

async function authorize(request: Request): Promise<{ userId: string; profile: StaffProfile }> {
  const match = /^Bearer\s+([^\s]+)$/i.exec(request.headers.get('authorization') ?? '');
  if (!match) throw new HttpError(401, 'سجّل الدخول للمتابعة.');

  const { data: userData, error: authError } = await db.auth.getUser(match[1]);
  if (authError || !userData.user) {
    if (authError && authError.status !== 401 && authError.status !== 403) {
      console.error('Supabase user verification failed', { status: authError.status });
      throw new HttpError(503, 'تعذر التحقق من تسجيل الدخول.');
    }
    throw new HttpError(401, 'انتهت جلسة الدخول. سجّل الدخول مرة أخرى.');
  }

  const user = userData.user;
  const email = (user.email ?? '').trim().toLowerCase();
  const initialAdminEmail = (Deno.env.get('INITIAL_ADMIN_EMAIL') ?? '').trim().toLowerCase();
  if (initialAdminEmail && email === initialAdminEmail) {
    const metadata = user.user_metadata;
    const name = isRecord(metadata) && typeof metadata.full_name === 'string'
      ? metadata.full_name.trim().slice(0, 150)
      : email;
    const result = await db.from('staff_roles').upsert({
      user_id: user.id,
      email,
      display_name: name || email,
      role_name: 'owner',
      is_active: true
    }, { onConflict: 'user_id' });
    if (result.error) {
      console.error('Initial owner provisioning failed', { code: result.error.code ?? 'unknown' });
      throw new HttpError(503, 'تعذر تهيئة حساب المالك.');
    }
  }

  const { data, error } = await db.from('staff_roles')
    .select('id,user_id,email,display_name,role_name,is_active')
    .eq('user_id', user.id)
    .eq('is_active', true)
    .maybeSingle();
  if (error) {
    console.error('Staff authorization lookup failed', { code: error.code ?? 'unknown' });
    throw new HttpError(503, 'تعذر التحقق من صلاحية الحساب.');
  }
  if (!data) throw new HttpError(403, 'هذا الحساب غير مصرح له بإدارة المتجر.');

  const profile = data as StaffProfile;
  return { userId: user.id, profile };
}

function requireManager(profile: StaffProfile): void {
  if (profile.role_name !== 'owner' && profile.role_name !== 'manager') {
    throw new HttpError(403, 'لا تملك صلاحية تنفيذ هذا الإجراء.');
  }
}

function requireOwner(profile: StaffProfile): void {
  if (profile.role_name !== 'owner') throw new HttpError(403, 'هذا الإجراء متاح للمالك فقط.');
}

function mapProduct(row: JsonRecord, category: string) {
  return {
    id: String(row.id),
    name: String(row.name_ar),
    description: String(row.description_ar ?? ''),
    price: Number(row.price_minor) / 100,
    category,
    image: String(row.image_url ?? ''),
    available: Boolean(row.is_available),
    sortOrder: Number(row.sort_order ?? 0)
  };
}

async function listCategories(activeOnly: boolean) {
  let query = db.from('categories').select('id,name_ar,sort_order,is_active').order('sort_order').order('name_ar');
  if (activeOnly) query = query.eq('is_active', true);
  const result = await query;
  return requireDb('Categories query failed', result, 'تعذر تحميل أقسام المنيو.');
}

async function catalog(admin: boolean) {
  const categories = await listCategories(!admin);
  if (categories.length === 0) return admin ? { items: [], categories: [] } : [];
  let query = db.from('products')
    .select('id,category_id,name_ar,description_ar,price_minor,image_url,is_available,sort_order')
    .in('category_id', categories.map(category => category.id))
    .order('sort_order')
    .order('name_ar');
  if (!admin) query = query.eq('is_available', true);
  const result = await query;
  const products = requireDb('Products query failed', result, 'تعذر تحميل كتالوج الطعام.');
  const categoryNames = new Map(categories.map(category => [category.id, category.name_ar]));
  const items = products.map(product => mapProduct(product, String(categoryNames.get(product.category_id) ?? '')));
  return admin
    ? { items, categories: categories.map(category => category.name_ar) }
    : items.map(({ sortOrder: _sortOrder, ...item }) => item);
}

async function getSettings() {
  const result = await db.from('settings').select('key,value');
  const rows = requireDb('Settings query failed', result, 'تعذر تحميل إعدادات المتجر.');
  const values = new Map(rows.map(row => [String(row.key), row.value]));
  let deliveryAreas: unknown = [];
  const storedAreas = values.get('deliveryAreas');
  if (storedAreas) {
    try {
      deliveryAreas = JSON.parse(storedAreas);
    } catch {
      throw new HttpError(500, 'إعدادات مناطق التوصيل غير صالحة. راجع لوحة الإدارة.');
    }
    if (!Array.isArray(deliveryAreas) || deliveryAreas.some(area =>
      !isRecord(area) || typeof area.name !== 'string' || typeof area.fee !== 'number' ||
      !Number.isFinite(area.fee) || area.fee < 0
    )) {
      throw new HttpError(500, 'إعدادات مناطق التوصيل غير صالحة. راجع لوحة الإدارة.');
    }
  }
  return {
    branchAddress: String(values.get('branchAddress') ?? ''),
    openingHours: String(values.get('openingHours') ?? ''),
    transferInstructions: String(values.get('transferInstructions') ?? ''),
    deliveryAreas
  };
}

async function saveSettings(body: JsonRecord): Promise<void> {
  const branchAddress = typeof body.branchAddress === 'string' ? body.branchAddress.trim() : '';
  const openingHours = typeof body.openingHours === 'string' ? body.openingHours.trim() : '';
  const transferInstructions = typeof body.transferInstructions === 'string' ? body.transferInstructions.trim() : '';
  const deliveryAreas = body.deliveryAreas;
  if (branchAddress.length > 500 || openingHours.length > 200 || transferInstructions.length > 1000 ||
      !Array.isArray(deliveryAreas) || deliveryAreas.length > 100 ||
      deliveryAreas.some(area => !isRecord(area) || typeof area.name !== 'string' ||
        !area.name.trim() || area.name.length > 150 || typeof area.fee !== 'number' ||
        !Number.isFinite(area.fee) || area.fee < 0 || area.fee > 999999)) {
    throw new HttpError(400, 'راجع العنوان والمواعيد ومناطق التوصيل وتعليمات الدفع.');
  }
  const rows = [
    { key: 'branchAddress', value: branchAddress },
    { key: 'openingHours', value: openingHours },
    { key: 'transferInstructions', value: transferInstructions },
    { key: 'deliveryAreas', value: JSON.stringify(deliveryAreas) }
  ];
  const result = await db.from('settings').upsert(rows);
  if (result.error) {
    console.error('Settings save failed', { code: result.error.code ?? 'unknown' });
    throw new HttpError(503, 'تعذر حفظ إعدادات المتجر حاليًا.');
  }
}

async function handle(request: Request): Promise<Response> {
  if (!isOriginAllowed(request)) return json(request, 403, { error: 'المصدر غير مسموح.' });
  if (request.method === 'OPTIONS') {
    const headers = json(request, 200, {}).headers;
    return new Response(null, { status: 204, headers });
  }

  const pathname = new URL(request.url).pathname;
  const route = pathname.replace(/^\/functions\/v1\/api/, '').replace(/\/+$/, '') || '/';
  const url = new URL(request.url);

  if (request.method === 'GET' && route === '/catalog') {
    return json(request, 200, await catalog(false));
  }
  if (request.method === 'GET' && route === '/storefront/settings') {
    return json(request, 200, await getSettings());
  }
  if (request.method === 'POST' && route === '/orders') {
    const body = await readJson(request);
    if (typeof body.phone !== 'string') throw new HttpError(400, 'رقم الهاتف المصري غير صالح. راجع الرقم وحاول مرة أخرى.');
    const phone = normalizeEgyptianPhone(body.phone);
    if (!phone) throw new HttpError(400, 'رقم الهاتف المصري غير صالح. راجع الرقم وحاول مرة أخرى.');
    body.phone = phone;
    const result = await db.rpc('create_order', { p_payload: body });
    if (result.error) {
      if (result.error.code === 'P0001') throw new HttpError(409, result.error.message);
      if (result.error.code?.startsWith('22')) throw new HttpError(400, 'يرجى مراجعة بيانات الطلب.');
      console.error('Order creation failed', { code: result.error.code ?? 'unknown' });
      throw new HttpError(503, 'تعذر تسجيل الطلب حاليًا. حاول مرة أخرى.');
    }
    return json(request, 201, result.data);
  }
  if (request.method === 'GET' && route === '/orders/lookup') {
    const orderNumber = url.searchParams.get('orderNumber')?.trim() ?? '';
    const phone = normalizeEgyptianPhone(url.searchParams.get('phone') ?? '');
    if (!/^KE-\d{8}$/.test(orderNumber) || !phone) {
      throw new HttpError(400, 'رقم الطلب أو الهاتف غير صالح.');
    }
    const result = await db.rpc('lookup_order', { p_order_number: orderNumber, p_phone: phone });
    if (result.error) {
      console.error('Order lookup failed', { code: result.error.code ?? 'unknown' });
      throw new HttpError(503, 'تعذر البحث عن الطلب حاليًا.');
    }
    if (!result.data) throw new HttpError(404, 'لم يتم العثور على طلب بهذا الرقم والهاتف.');
    return json(request, 200, result.data);
  }

  if (!route.startsWith('/admin')) throw new HttpError(404, 'المسار غير موجود.');
  const { profile } = await authorize(request);

  if (request.method === 'GET' && route === '/admin/me') {
    return json(request, 200, { role: profile.role_name });
  }
  if (request.method === 'GET' && route === '/admin/catalog') {
    requireManager(profile);
    return json(request, 200, await catalog(true));
  }
  const productMatch = /^\/admin\/catalog\/([0-9a-f-]{36})$/i.exec(route);
  if (productMatch && request.method === 'DELETE') {
    requireManager(profile);
    const result = await db.from('products').update({ is_available: false }).eq('id', productMatch[1]).select('id').maybeSingle();
    if (result.error) {
      console.error('Product archive failed', { code: result.error.code ?? 'unknown' });
      throw new HttpError(503, 'تعذر تحديث الصنف حاليًا.');
    }
    if (!result.data) throw new HttpError(404, 'الصنف غير موجود.');
    return json(request, 200, { success: true });
  }
  if ((route === '/admin/catalog' && request.method === 'POST') ||
      (productMatch && request.method === 'PUT')) {
    requireManager(profile);
    const body = await readJson(request);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const description = typeof body.description === 'string' ? body.description : '';
    const category = typeof body.category === 'string' ? body.category.trim() : '';
    const image = typeof body.image === 'string' ? body.image : '';
    const price = body.price;
    const available = body.available;
    const sortOrder = body.sortOrder;
    const priceMinor = typeof price === 'number' ? Math.round(price * 100) : Number.NaN;
    if (name.length < 1 || name.length > 160 || description.length > 1000 ||
        category.length < 1 || category.length > 120 || image.length > 1000 ||
        typeof price !== 'number' || !Number.isSafeInteger(priceMinor) || priceMinor < 0 ||
        typeof available !== 'boolean' || !Number.isInteger(sortOrder) || Number(sortOrder) < 0) {
      throw new HttpError(400, 'بيانات الصنف غير صالحة.');
    }
    const result = await db.rpc('save_product', {
      p_id: productMatch?.[1] ?? null,
      p_name: name,
      p_description: description,
      p_category: category,
      p_price_minor: priceMinor,
      p_image_url: image,
      p_available: available,
      p_sort_order: Number(sortOrder)
    });
    if (result.error) {
      if (result.error.code === 'P0002') throw new HttpError(404, 'الصنف غير موجود.');
      if (result.error.code?.startsWith('22')) throw new HttpError(400, 'بيانات الصنف غير صالحة.');
      console.error('Product save failed', { code: result.error.code ?? 'unknown' });
      throw new HttpError(503, 'تعذرت إدارة المنيو حاليًا.');
    }
    return json(request, productMatch ? 200 : 201, productMatch ? { success: true } : { id: result.data });
  }
  if (request.method === 'GET' && route === '/admin/orders') {
    const status = url.searchParams.get('status')?.trim() ?? '';
    const search = url.searchParams.get('search')?.trim().slice(0, 100) ?? '';
    if (status && !orderStatuses.includes(status as typeof orderStatuses[number])) {
      throw new HttpError(400, 'حالة الطلب غير صالحة.');
    }
    const result = await db.rpc('admin_orders', { p_status: status || null, p_search: search || null });
    return json(request, 200, requireDb('Admin orders query failed', result, 'تعذر تحميل الطلبات حاليًا.'));
  }
  const statusMatch = /^\/admin\/orders\/([0-9a-f-]{36})\/status$/i.exec(route);
  if (request.method === 'PATCH' && statusMatch) {
    const body = await readJson(request);
    if (typeof body.status !== 'string' || !orderStatuses.includes(body.status as typeof orderStatuses[number])) {
      throw new HttpError(400, 'معرّف الطلب أو الحالة غير صالح.');
    }
    const result = await db.from('orders').update({ status: body.status }).eq('id', statusMatch[1]).select('id').maybeSingle();
    if (result.error) {
      console.error('Order status update failed', { code: result.error.code ?? 'unknown' });
      throw new HttpError(503, 'تعذر تحديث حالة الطلب حاليًا.');
    }
    if (!result.data) throw new HttpError(404, 'الطلب غير موجود.');
    return json(request, 200, { success: true });
  }
  if (request.method === 'GET' && route === '/admin/customers') {
    const search = url.searchParams.get('search')?.trim().slice(0, 100) ?? '';
    const result = await db.rpc('admin_customers', { p_search: search || null });
    return json(request, 200, requireDb('Admin customers query failed', result, 'تعذر تحميل العملاء حاليًا.'));
  }
  if (route === '/admin/settings' && request.method === 'GET') {
    requireManager(profile);
    return json(request, 200, await getSettings());
  }
  if (route === '/admin/settings' && request.method === 'PATCH') {
    requireManager(profile);
    await saveSettings(await readJson(request));
    return json(request, 200, { success: true });
  }
  if (request.method === 'GET' && route === '/admin/sales') {
    requireManager(profile);
    const from = url.searchParams.get('from')?.trim() ?? '';
    const to = url.searchParams.get('to')?.trim() ?? '';
    const status = url.searchParams.get('status')?.trim() ?? '';
    if ((from && !validDate(from)) || (to && !validDate(to)) ||
        (from && to && from > to) ||
        (status && !orderStatuses.includes(status as typeof orderStatuses[number]))) {
      throw new HttpError(400, 'نطاق التاريخ أو حالة الطلب غير صالحة.');
    }
    const result = await db.rpc('admin_sales', {
      p_from: from || null,
      p_to: to || null,
      p_status: status || null
    });
    return json(request, 200, requireDb('Admin sales query failed', result, 'تعذر تحميل تقرير المبيعات حاليًا.'));
  }
  if (route === '/admin/users' && request.method === 'GET') {
    requireOwner(profile);
    const result = await db.from('staff_roles')
      .select('id,email,display_name,role_name,is_active')
      .order('display_name');
    const rows = requireDb('Staff list query failed', result, 'تعذر إدارة مستخدمي المتجر حاليًا.');
    return json(request, 200, rows.map(row => ({
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      role: row.role_name,
      active: row.is_active
    })));
  }
  if (route === '/admin/users' && request.method === 'POST') {
    requireOwner(profile);
    const body = await readJson(request);
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const role = body.role;
    if (!isEmail(email) || !displayName || displayName.length > 150 ||
        (role !== 'manager' && role !== 'staff')) {
      throw new HttpError(400, 'البريد الإلكتروني والاسم والصلاحية مطلوبة.');
    }
    const redirectTo = Deno.env.get('SUPABASE_AUTH_REDIRECT_URL');
    const inviteOptions = redirectTo
      ? { data: { full_name: displayName }, redirectTo }
      : { data: { full_name: displayName } };
    const invited = await db.auth.admin.inviteUserByEmail(email, inviteOptions);
    if (invited.error) {
      if (invited.error.status === 422) throw new HttpError(409, 'هذا البريد مسجل بالفعل أو لا يمكن دعوته.');
      console.error('Staff invitation failed', { status: invited.error.status });
      throw new HttpError(503, 'تعذرت دعوة المستخدم حاليًا.');
    }
    const userId = invited.data.user?.id;
    if (!userId) throw new HttpError(503, 'لم يتم إنشاء دعوة للمستخدم.');
    const saved = await db.from('staff_roles').insert({
      user_id: userId,
      email,
      display_name: displayName,
      role_name: role,
      is_active: true
    });
    if (saved.error) {
      if (saved.error.code === '23505') throw new HttpError(409, 'هذا البريد مضاف إلى لوحة الإدارة بالفعل.');
      console.error('Staff role creation failed after invitation', { code: saved.error.code ?? 'unknown' });
      throw new HttpError(503, 'أُرسلت الدعوة لكن تعذر تفعيل صلاحية الإدارة. راجع المستخدمين.');
    }
    return json(request, 201, { success: true });
  }
  const staffMatch = /^\/admin\/users\/([0-9a-f-]{36})$/i.exec(route);
  if (request.method === 'PATCH' && staffMatch) {
    requireOwner(profile);
    const body = await readJson(request);
    if ((body.role !== 'manager' && body.role !== 'staff') || typeof body.active !== 'boolean') {
      throw new HttpError(400, 'بيانات المستخدم غير صالحة.');
    }
    const existing = await db.from('staff_roles').select('role_name').eq('id', staffMatch[1]).maybeSingle();
    if (existing.error) {
      console.error('Staff role lookup failed', { code: existing.error.code ?? 'unknown' });
      throw new HttpError(503, 'تعذر تحديث المستخدم حاليًا.');
    }
    if (!existing.data) throw new HttpError(404, 'المستخدم غير موجود.');
    if (existing.data.role_name === 'owner') throw new HttpError(409, 'لا يمكن تغيير حساب المالك من هذه الشاشة.');
    const result = await db.from('staff_roles')
      .update({ role_name: body.role, is_active: body.active })
      .eq('id', staffMatch[1])
      .select('id')
      .maybeSingle();
    if (result.error) {
      console.error('Staff update failed', { code: result.error.code ?? 'unknown' });
      throw new HttpError(503, 'تعذر تحديث المستخدم حاليًا.');
    }
    if (!result.data) throw new HttpError(404, 'المستخدم غير موجود.');
    return json(request, 200, { success: true });
  }
  throw new HttpError(404, 'المسار غير موجود.');
}

Deno.serve(async request => {
  try {
    return await handle(request);
  } catch (error) {
    return errorResponse(request, error);
  }
});
