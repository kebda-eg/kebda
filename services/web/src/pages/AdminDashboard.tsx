import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  api,
  type AdminCatalog,
  type AdminCustomer,
  type AdminOrder,
  type AdminSession,
  type SalesSummary,
  type StaffUser,
  type StoreSettings
} from '../api';
import './AdminDashboard.css';

type Section = 'overview' | 'orders' | 'menu' | 'customers' | 'settings' | 'staff';

const navigation: { id: Section; label: string; icon: string }[] = [
  { id: 'overview', label: 'نظرة عامة', icon: 'grid' },
  { id: 'orders', label: 'الطلبات', icon: 'receipt' },
  { id: 'menu', label: 'المنيو', icon: 'menu' },
  { id: 'customers', label: 'العملاء', icon: 'users' },
  { id: 'settings', label: 'إعدادات المتجر', icon: 'settings' },
  { id: 'staff', label: 'المستخدمون', icon: 'shield' }
];
const baseUrl = import.meta.env.BASE_URL;

function asset(path: string) {
  return `${baseUrl}${path.replace(/^\//, '')}`;
}

const statusOptions = [
  ['pending', 'قيد المراجعة'],
  ['confirmed', 'تم التأكيد'],
  ['preparing', 'قيد التحضير'],
  ['ready_for_pickup', 'جاهز للاستلام'],
  ['out_for_delivery', 'خرج للتوصيل'],
  ['completed', 'مكتمل'],
  ['cancelled', 'ملغي']
];

const currency = new Intl.NumberFormat('ar-EG', {
  style: 'currency',
  currency: 'EGP',
  maximumFractionDigits: 2
});

function formatMoney(value: number) {
  return currency.format(value);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(new Date(value));
}

function dateInputValue(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function Icon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    receipt: <><path d="M5 3h14v18l-3-2-4 2-4-2-3 2z" /><path d="M8 8h8M8 12h8M8 16h4" /></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.7a8 8 0 0 1-1.6.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.6-.9l-1.7.7-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.9l-1.4-1.1 1.4-2.4 1.7.7a8 8 0 0 1 1.6-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.6.9l1.7-.7 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.9Z" /></>,
    shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></>
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Message({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'success' }) {
  return <p className={`ops-message ops-message--${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</p>;
}

export default function AdminDashboard() {
  const [session, setSession] = useState<AdminSession | undefined>();
  const [sessionError, setSessionError] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [mustSetPassword, setMustSetPassword] = useState(
    () => new URLSearchParams(window.location.search).has('invite')
  );
  const [newPassword, setNewPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [section, setSection] = useState<Section>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [sales, setSales] = useState<SalesSummary | null>(null);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [catalog, setCatalog] = useState<AdminCatalog>({ items: [], categories: [] });
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [fromDate, setFromDate] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() - 6);
    return dateInputValue(date);
  });
  const [toDate, setToDate] = useState(() => dateInputValue(new Date()));
  const [productFormOpen, setProductFormOpen] = useState(false);
  const [editingProductId, setEditingProductId] = useState('');
  const [saving, setSaving] = useState(false);
  const [staffFormOpen, setStaffFormOpen] = useState(false);

  useEffect(() => {
    let active = true;
    api.currentUser().then(user => {
      if (active) setSession(user);
    }).catch(loadError => {
      if (active) {
        setSession(null);
        setSessionError(loadError instanceof Error ? loadError.message : 'تعذر التحقق من الحساب.');
      }
    });
    return () => { active = false; };
  }, []);

  const reload = useCallback(() => setRefreshKey(value => value + 1), []);

  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoading(true);
    setError('');
    setNotice('');

    const load = async () => {
      try {
        switch (section) {
          case 'overview': {
            const [salesData, ordersData, customersData] = await Promise.all([
              api.getSales({ from: fromDate, to: toDate, status: 'completed' }),
              api.listAdminOrders(),
              api.listCustomers()
            ]);
            if (active) {
              setSales(salesData);
              setOrders(ordersData.slice(0, 5));
              setCustomers(customersData);
            }
            break;
          }
          case 'orders':
            if (active) setOrders(await api.listAdminOrders({ status: statusFilter, search }));
            break;
          case 'menu':
            if (active) setCatalog(await api.listAdminCatalog());
            break;
          case 'customers':
            if (active) setCustomers(await api.listCustomers(search));
            break;
          case 'settings':
            if (active) setSettings(await api.getSettings());
            break;
          case 'staff':
            if (active) setStaff(await api.listStaff());
            break;
        }
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'تعذر تحميل بيانات لوحة الإدارة.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => { active = false; };
  }, [session, section, refreshKey, fromDate, toDate, statusFilter, search]);

  const visibleNavigation = useMemo(
    () => session?.role === 'owner' ? navigation : navigation.filter(item => item.id !== 'staff'),
    [session?.role]
  );
  const activeSection = useMemo(() => visibleNavigation.find(item => item.id === section)?.label ?? '', [section, visibleNavigation]);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginLoading(true);
    setSessionError('');
    try {
      setSession(await api.signIn(loginEmail, loginPassword));
      setLoginPassword('');
    } catch (loginError) {
      setSessionError(loginError instanceof Error ? loginError.message : 'تعذر تسجيل الدخول.');
    } finally {
      setLoginLoading(false);
    }
  }

  async function submitLogout() {
    setError('');
    try {
      await api.signOut();
      setSession(null);
      setSessionError('');
    } catch (logoutError) {
      setError(logoutError instanceof Error ? logoutError.message : 'تعذر تسجيل الخروج.');
    }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword.length < 8 || newPassword !== passwordConfirmation) {
      setSessionError(newPassword.length < 8 ? 'كلمة المرور يجب ألا تقل عن 8 أحرف.' : 'كلمتا المرور غير متطابقتين.');
      return;
    }
    setLoginLoading(true);
    setSessionError('');
    try {
      await api.updatePassword(newPassword);
      setMustSetPassword(false);
      setNewPassword('');
      setPasswordConfirmation('');
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      window.history.replaceState(null, '', url);
    } catch (passwordError) {
      setSessionError(passwordError instanceof Error ? passwordError.message : 'تعذر حفظ كلمة المرور.');
    } finally {
      setLoginLoading(false);
    }
  }

  if (session === undefined) {
    return (
      <div className="ops-gate" dir="rtl">
        <section className="ops-gate-card">
          <img src={asset('/assets/logo.jpeg')} alt="شعار كبدة إيجي" />
          <p className="ops-kicker">إدارة المتجر</p>
          <h1>لوحة كبدة إيجي</h1>
          {sessionError
            ? <Message>{sessionError}</Message>
            : <p className="ops-muted">جارٍ التحقق من صلاحية الدخول…</p>}
          {sessionError && <button className="ops-button ops-button--quiet" onClick={() => window.location.reload()}>إعادة المحاولة</button>}
        </section>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="ops-gate" dir="rtl">
        <section className="ops-gate-card">
          <img src={asset('/assets/logo.jpeg')} alt="شعار كبدة إيجي" />
          <p className="ops-kicker">مساحة خاصة بالموظفين</p>
          <h1>تسجيل دخول الإدارة</h1>
          <p className="ops-muted">سجّل الدخول بحساب المتجر المصرّح له للوصول إلى الطلبات والمنيو والتقارير.</p>
          <form className="ops-login-form" onSubmit={submitLogin}>
            <label>البريد الإلكتروني
              <input type="email" autoComplete="username" value={loginEmail} onChange={event => setLoginEmail(event.target.value)} required />
            </label>
            <label>كلمة المرور
              <input type="password" autoComplete="current-password" value={loginPassword} onChange={event => setLoginPassword(event.target.value)} required />
            </label>
            {sessionError && <Message>{sessionError}</Message>}
            <button className="ops-button ops-button--primary" type="submit" disabled={loginLoading}>
              {loginLoading ? 'جارٍ تسجيل الدخول…' : 'تسجيل الدخول'}
            </button>
          </form>
          <a className="ops-gate-back" href={baseUrl}>العودة إلى المتجر</a>
        </section>
      </div>
    );
  }

  if (mustSetPassword) {
    return (
      <div className="ops-gate" dir="rtl">
        <section className="ops-gate-card">
          <img src={asset('/assets/logo.jpeg')} alt="شعار كبدة إيجي" />
          <p className="ops-kicker">تفعيل حساب الإدارة</p>
          <h1>أنشئ كلمة المرور</h1>
          <p className="ops-muted">اختار كلمة مرور لا تقل عن 8 أحرف لتأمين حسابك.</p>
          <form className="ops-login-form" onSubmit={submitPassword}>
            <label>كلمة المرور الجديدة
              <input type="password" autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} minLength={8} required />
            </label>
            <label>تأكيد كلمة المرور
              <input type="password" autoComplete="new-password" value={passwordConfirmation} onChange={event => setPasswordConfirmation(event.target.value)} minLength={8} required />
            </label>
            {sessionError && <Message>{sessionError}</Message>}
            <button className="ops-button ops-button--primary" type="submit" disabled={loginLoading}>
              {loginLoading ? 'جارٍ الحفظ…' : 'حفظ كلمة المرور'}
            </button>
          </form>
        </section>
      </div>
    );
  }

  const canManageStaff = session.role === 'owner';

  return (
    <div className="ops-shell" dir="rtl">
      <aside className="ops-sidebar">
        <a className="ops-brand" href={baseUrl} aria-label="العودة إلى المتجر">
          <img src={asset('/assets/logo.jpeg')} alt="" />
          <span><strong>كبدة إيجي</strong><small>إدارة المتجر</small></span>
        </a>
        <nav className="ops-nav" aria-label="أقسام الإدارة">
          {visibleNavigation.map(item => (
            <button
              key={item.id}
              className={section === item.id ? 'is-active' : ''}
              aria-current={section === item.id ? 'page' : undefined}
              onClick={() => { setSection(item.id); setSearch(''); setStatusFilter(''); }}
            >
              <Icon name={item.icon} /><span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="ops-sidebar-bottom">
          <span className="ops-account">{session.userDetails}</span>
          <button type="button" onClick={() => void submitLogout()} className="ops-logout">تسجيل الخروج</button>
          <a href={baseUrl} className="ops-store-link">العودة إلى المتجر</a>
        </div>
      </aside>

      <main className="ops-main">
        <header className="ops-topbar">
          <div>
            <p className="ops-kicker">إدارة كبدة إيجي</p>
            <h1>{activeSection}</h1>
          </div>
          <div className="ops-topbar-actions">
            <span className="ops-date">{new Intl.DateTimeFormat('ar-EG', { dateStyle: 'full' }).format(new Date())}</span>
            <button className="ops-button ops-button--quiet" onClick={reload} disabled={loading}>تحديث البيانات</button>
          </div>
        </header>

        {error && <Message>{error}</Message>}
        {notice && <Message tone="success">{notice}</Message>}
        {loading && <div className="ops-loading" role="status">جارٍ تحميل البيانات…</div>}

        {!loading && section === 'overview' && (
          <Overview
            sales={sales}
            orders={orders}
            customers={customers}
            fromDate={fromDate}
            toDate={toDate}
            setFromDate={setFromDate}
            setToDate={setToDate}
            onShowOrders={() => setSection('orders')}
          />
        )}
        {!loading && section === 'orders' && (
          <Orders
            orders={orders}
            search={search}
            setSearch={setSearch}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            onStatusUpdated={() => { setNotice('تم تحديث حالة الطلب.'); reload(); }}
          />
        )}
        {!loading && section === 'menu' && (
          <MenuManager
            catalog={catalog}
            formOpen={productFormOpen}
            setFormOpen={setProductFormOpen}
            editingId={editingProductId}
            setEditingId={setEditingProductId}
            onSaved={() => { setNotice('تم حفظ الصنف.'); setProductFormOpen(false); reload(); }}
            setSaving={setSaving}
            saving={saving}
          />
        )}
        {!loading && section === 'customers' && (
          <Customers customers={customers} search={search} setSearch={setSearch} />
        )}
        {!loading && section === 'settings' && settings && (
          <Settings
            settings={settings}
            onSaved={() => { setNotice('تم حفظ إعدادات المتجر.'); reload(); }}
            setSaving={setSaving}
            saving={saving}
          />
        )}
        {!loading && section === 'staff' && canManageStaff && (
          <Staff
            users={staff}
            formOpen={staffFormOpen}
            setFormOpen={setStaffFormOpen}
            onSaved={() => { setNotice('تم تحديث مستخدمي المتجر.'); reload(); }}
            setSaving={setSaving}
            saving={saving}
          />
        )}
      </main>
    </div>
  );
}

function Overview({
  sales, orders, customers, fromDate, toDate, setFromDate, setToDate, onShowOrders
}: {
  sales: SalesSummary | null;
  orders: AdminOrder[];
  customers: AdminCustomer[];
  fromDate: string;
  toDate: string;
  setFromDate(value: string): void;
  setToDate(value: string): void;
  onShowOrders(): void;
}) {
  const total = sales?.total ?? 0;
  const count = sales?.orderCount ?? 0;
  const maxDaily = Math.max(...(sales?.daily.map(item => item.total) ?? [0]), 1);
  return (
    <div className="ops-content">
      <section className="ops-summary" aria-label="ملخص المبيعات">
        <div className="ops-summary-intro"><h2>ملخص المبيعات</h2><p>الطلبات المكتملة خلال الفترة المحددة</p></div>
        <label>من<input type="date" value={fromDate} max={toDate} onChange={event => setFromDate(event.target.value)} /></label>
        <label>إلى<input type="date" value={toDate} min={fromDate} onChange={event => setToDate(event.target.value)} /></label>
        <div className="ops-summary-stat"><span>المبيعات</span><strong>{formatMoney(total)}</strong></div>
        <div className="ops-summary-stat"><span>الطلبات المكتملة</span><strong>{count}</strong></div>
        <div className="ops-summary-stat"><span>متوسط الطلب</span><strong>{formatMoney(count ? total / count : 0)}</strong></div>
      </section>

      <section className="ops-panel ops-sales-panel">
        <div className="ops-panel-heading"><div><h2>حركة المبيعات اليومية</h2><p>إجمالي الطلبات المكتملة لكل يوم</p></div></div>
        {sales?.daily.length
          ? <div className="ops-chart" role="img" aria-label="رسم بياني لمبيعات الأيام">
              {sales.daily.map(day => (
                <div className="ops-chart-column" key={day.date} title={`${formatDate(day.date)}: ${formatMoney(day.total)}`}>
                  <strong>{formatMoney(day.total)}</strong>
                  <span style={{ height: `${Math.max(4, day.total / maxDaily * 100)}%` }} />
                  <small>{new Intl.DateTimeFormat('ar-EG', { day: 'numeric', month: 'short' }).format(new Date(day.date))}</small>
                </div>
              ))}
            </div>
          : <EmptyState title="لا توجد مبيعات في هذه الفترة" detail="ستظهر هنا الطلبات بعد تسجيلها واكتمالها." />}
      </section>

      <section className="ops-panel">
        <div className="ops-panel-heading">
          <div><h2>أحدث الطلبات</h2><p>آخر خمس طلبات وصلت للمتجر</p></div>
          <button className="ops-text-button" onClick={onShowOrders}>عرض كل الطلبات</button>
        </div>
        {orders.length
          ? <OrderTable orders={orders} compact />
          : <EmptyState title="مافيش طلبات لسه" detail="الطلبات الجديدة هتظهر هنا أول ما الزبائن يطلبوا." />}
      </section>

      <p className="ops-footnote">إجمالي العملاء المسجلين: <strong>{customers.length}</strong></p>
    </div>
  );
}

function Orders({
  orders, search, setSearch, statusFilter, setStatusFilter, onStatusUpdated
}: {
  orders: AdminOrder[];
  search: string;
  setSearch(value: string): void;
  statusFilter: string;
  setStatusFilter(value: string): void;
  onStatusUpdated(): void;
}) {
  const [updating, setUpdating] = useState('');
  const [error, setError] = useState('');
  async function changeStatus(order: AdminOrder, status: string) {
    setUpdating(order.id);
    setError('');
    try {
      await api.updateOrderStatus(order.id, status);
      onStatusUpdated();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'تعذر تحديث حالة الطلب.');
    } finally {
      setUpdating('');
    }
  }
  return (
    <section className="ops-panel">
      <div className="ops-panel-heading"><div><h2>الطلبات</h2><p>راجع تفاصيل الطلبات وحدّث حالتها</p></div></div>
      <div className="ops-toolbar">
        <label className="ops-search"><span>بحث</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="رقم الطلب أو الهاتف أو الاسم" /></label>
        <label><span>الحالة</span><select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="">كل الحالات</option>{statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      </div>
      {error && <Message>{error}</Message>}
      {orders.length ? <OrderTable orders={orders} onStatusChange={changeStatus} updatingId={updating} /> :
        <EmptyState title="مفيش طلبات مطابقة" detail="جرّب تغيير البحث أو الفلتر." />}
    </section>
  );
}

function OrderTable({
  orders, compact = false, onStatusChange, updatingId
}: {
  orders: AdminOrder[];
  compact?: boolean;
  onStatusChange?(order: AdminOrder, status: string): void;
  updatingId?: string;
}) {
  return (
    <div className="ops-table-wrap">
      <table className="ops-table">
        <thead><tr><th>رقم الطلب</th><th>العميل</th><th>الاستلام</th><th>الإجمالي</th><th>الحالة</th>{!compact && <th>التاريخ</th>}</tr></thead>
        <tbody>{orders.map(order => (
          <tr key={order.id}>
            <td><strong className="ops-order-number">{order.orderNumber}</strong>{order.fulfillment === 'delivery' && <small className="ops-table-sub">{order.area} · {order.address}</small>}</td>
            <td>{order.customerName}<small className="ops-table-sub" dir="ltr">{order.phone}</small></td>
            <td>{order.fulfillment === 'pickup' ? 'استلام من الفرع' : 'توصيل'}</td>
            <td>{formatMoney(order.total)}</td>
            <td>{onStatusChange
              ? <select aria-label={`حالة الطلب ${order.orderNumber}`} value={order.status} disabled={updatingId === order.id} onChange={event => onStatusChange(order, event.target.value)}>
                  {statusOptions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              : <span className={`ops-status ops-status--${order.status}`}>{statusLabel(order.status)}</span>}
            </td>
            {!compact && <td>{formatDate(order.createdAt)}</td>}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function MenuManager({
  catalog, formOpen, setFormOpen, editingId, setEditingId, onSaved, setSaving, saving
}: {
  catalog: AdminCatalog;
  formOpen: boolean;
  setFormOpen(value: boolean): void;
  editingId: string;
  setEditingId(value: string): void;
  onSaved(): void;
  setSaving(value: boolean): void;
  saving: boolean;
}) {
  const [formError, setFormError] = useState('');
  const [filter, setFilter] = useState('');
  const selectedProduct = catalog.items.find(item => item.id === editingId);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setFormError('');
    const form = new FormData(event.currentTarget);
    try {
      await api.saveProduct({
        name: String(form.get('name') ?? ''),
        description: String(form.get('description') ?? ''),
        price: Number(form.get('price')),
        category: String(form.get('category') ?? ''),
        image: String(form.get('image') ?? ''),
        available: form.get('available') === 'on',
        sortOrder: Number(form.get('sortOrder') ?? 0)
      }, editingId || undefined);
      onSaved();
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : 'تعذر حفظ الصنف.');
    } finally {
      setSaving(false);
    }
  }

  async function archive(productId: string) {
    setSaving(true);
    setFormError('');
    try {
      await api.archiveProduct(productId);
      onSaved();
    } catch (archiveError) {
      setFormError(archiveError instanceof Error ? archiveError.message : 'تعذر إيقاف الصنف.');
    } finally {
      setSaving(false);
    }
  }

  const visibleItems = catalog.items.filter(item => `${item.name} ${item.category}`.includes(filter));
  return (
    <section className="ops-panel">
      <div className="ops-panel-heading">
        <div><h2>إدارة المنيو</h2><p>{catalog.items.length} صنف في الكتالوج</p></div>
        <button className="ops-button ops-button--primary" onClick={() => { setEditingId(''); setFormOpen(!formOpen); }}>إضافة صنف</button>
      </div>
      {formOpen && (
        <form className="ops-editor" onSubmit={save}>
          <div className="ops-editor-heading"><h3>{selectedProduct ? 'تعديل الصنف' : 'صنف جديد'}</h3><button type="button" className="ops-text-button" onClick={() => { setFormOpen(false); setEditingId(''); }}>إلغاء</button></div>
          <div className="ops-form-grid">
            <label>اسم الصنف<input name="name" required maxLength={150} defaultValue={selectedProduct?.name ?? ''} /></label>
            <label>القسم<input name="category" list="ops-categories" required maxLength={100} defaultValue={selectedProduct?.category ?? ''} /><datalist id="ops-categories">{catalog.categories.map(category => <option key={category} value={category} />)}</datalist><small>استخدم «ساندوتشات» و«مشروبات» لعرضهما كقسمين منفصلين.</small></label>
            <label>السعر بالجنيه<input name="price" type="number" min="0" step="0.01" required defaultValue={selectedProduct?.price ?? ''} /></label>
            <label>رابط الصورة<input name="image" type="text" maxLength={500} defaultValue={selectedProduct?.image ?? ''} placeholder="/assets/product.jpeg" /></label>
            <label className="ops-form-wide">الوصف<textarea name="description" maxLength={1000} defaultValue={selectedProduct?.description ?? ''} /></label>
            <label>ترتيب العرض<input name="sortOrder" type="number" min="0" step="1" defaultValue={selectedProduct?.sortOrder ?? 0} /></label>
            <label className="ops-checkbox"><input type="checkbox" name="available" defaultChecked={selectedProduct?.available ?? true} /> الصنف متاح للطلب</label>
          </div>
          {formError && <Message>{formError}</Message>}
          <button className="ops-button ops-button--primary" type="submit" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ الصنف'}</button>
        </form>
      )}
      <div className="ops-toolbar">
        <label className="ops-search"><span>بحث في الأصناف</span><input value={filter} onChange={event => setFilter(event.target.value)} placeholder="اسم الصنف أو القسم" /></label>
      </div>
      {visibleItems.length ? (
        <div className="ops-table-wrap">
          <table className="ops-table">
            <thead><tr><th>الصنف</th><th>القسم</th><th>السعر</th><th>التوفر</th><th>إجراءات</th></tr></thead>
            <tbody>{visibleItems.map(item => (
              <tr key={item.id}>
                <td><div className="ops-product-cell">{item.image && <img src={item.image} alt="" />}<div><strong>{item.name}</strong><small className="ops-table-sub">{item.description}</small></div></div></td>
                <td>{item.category}</td><td>{formatMoney(item.price)}</td>
                <td><span className={`ops-status ${item.available ? 'ops-status--completed' : 'ops-status--cancelled'}`}>{item.available ? 'متاح' : 'مخفي'}</span></td>
                <td><div className="ops-row-actions"><button className="ops-text-button" onClick={() => { setEditingId(item.id); setFormOpen(true); }}>تعديل</button>{item.available && <button className="ops-text-button ops-text-button--danger" onClick={() => void archive(item.id)} disabled={saving}>إخفاء</button>}</div></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <EmptyState title="المنيو فاضية" detail="أضف أول صنف مع سعره وقسمه علشان يظهر للزبائن." action={<button className="ops-button ops-button--quiet" onClick={() => setFormOpen(true)}>إضافة أول صنف</button>} />}
    </section>
  );
}

function Customers({ customers, search, setSearch }: { customers: AdminCustomer[]; search: string; setSearch(value: string): void }) {
  return (
    <section className="ops-panel">
      <div className="ops-panel-heading"><div><h2>العملاء</h2><p>ملخص العملاء وسجل تعاملاتهم</p></div></div>
      <div className="ops-toolbar"><label className="ops-search"><span>بحث</span><input value={search} onChange={event => setSearch(event.target.value)} placeholder="الاسم أو رقم الهاتف" /></label></div>
      {customers.length ? (
        <div className="ops-table-wrap">
          <table className="ops-table">
            <thead><tr><th>العميل</th><th>رقم الهاتف</th><th>العنوان</th><th>الطلبات</th><th>إجمالي الإنفاق</th><th>تاريخ التسجيل</th></tr></thead>
            <tbody>{customers.map(customer => <tr key={customer.id}>
              <td><strong>{customer.name}</strong></td><td dir="ltr">{customer.phone}</td><td>{customer.address || '—'}</td>
              <td>{customer.orderCount}</td><td>{formatMoney(customer.totalSpent)}</td><td>{formatDate(customer.createdAt)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      ) : <EmptyState title="لسه مفيش عملاء" detail="بيانات العملاء هتظهر تلقائيًا بعد أول طلب." />}
    </section>
  );
}

function Settings({
  settings, onSaved, setSaving, saving
}: {
  settings: StoreSettings;
  onSaved(): void;
  setSaving(value: boolean): void;
  saving: boolean;
}) {
  const [error, setError] = useState('');
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    const form = new FormData(event.currentTarget);
    const deliveryAreas = String(form.get('deliveryAreas') ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => {
      const [name, fee] = line.split('|');
      return { name: name?.trim() ?? '', fee: Number(fee) };
    });
    try {
      await api.saveSettings({
        branchAddress: String(form.get('branchAddress') ?? '').trim(),
        openingHours: String(form.get('openingHours') ?? '').trim(),
        transferInstructions: String(form.get('transferInstructions') ?? '').trim(),
        deliveryAreas
      });
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'تعذر حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="ops-panel">
      <div className="ops-panel-heading"><div><h2>إعدادات المتجر</h2><p>أدخل بيانات الفرع والتوصيل والدفع قبل استقبال الطلبات</p></div></div>
      <form className="ops-settings-form" onSubmit={save}>
        <div className="ops-form-grid">
          <label className="ops-form-wide">عنوان الفرع<textarea name="branchAddress" maxLength={500} defaultValue={settings.branchAddress} placeholder="اكتب العنوان بالتفصيل" /></label>
          <label>مواعيد العمل<input name="openingHours" maxLength={200} defaultValue={settings.openingHours} placeholder="مثال: يوميًا من 12 ظهرًا إلى 12 مساءً" /></label>
          <label className="ops-form-wide">تعليمات المحفظة أو التحويل<textarea name="transferInstructions" maxLength={1000} defaultValue={settings.transferInstructions} placeholder="رقم المحفظة واسم المستفيد وتعليمات الدفع" /></label>
          <label className="ops-form-wide">مناطق التوصيل والرسوم
            <textarea name="deliveryAreas" defaultValue={settings.deliveryAreas.map(area => `${area.name}|${area.fee}`).join('\n')} placeholder={'كل سطر: اسم المنطقة | رسوم التوصيل\nمثال: مدينة نصر | 25'} />
            <small>اكتب منطقة واحدة في كل سطر، وافصل الاسم عن الرسوم بعلامة |. اتركها فارغة لإيقاف طلبات التوصيل.</small>
          </label>
        </div>
        {error && <Message>{error}</Message>}
        <button className="ops-button ops-button--primary" type="submit" disabled={saving}>{saving ? 'جارٍ الحفظ…' : 'حفظ الإعدادات'}</button>
      </form>
    </section>
  );
}

function Staff({
  users, formOpen, setFormOpen, onSaved, setSaving, saving
}: {
  users: StaffUser[];
  formOpen: boolean;
  setFormOpen(value: boolean): void;
  onSaved(): void;
  setSaving(value: boolean): void;
  saving: boolean;
}) {
  const [error, setError] = useState('');
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError('');
    const form = new FormData(event.currentTarget);
    try {
      await api.addStaff({
        email: String(form.get('email') ?? '').trim(),
        displayName: String(form.get('displayName') ?? '').trim(),
        role: String(form.get('role') ?? 'staff') as 'manager' | 'staff'
      });
      setFormOpen(false);
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'تعذر إضافة المستخدم.');
    } finally {
      setSaving(false);
    }
  }
  async function update(user: StaffUser, active: boolean) {
    setSaving(true);
    setError('');
    try {
      await api.updateStaff(user.id, { role: user.role === 'owner' ? 'manager' : user.role, active });
      onSaved();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'تعذر تحديث المستخدم.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="ops-panel">
      <div className="ops-panel-heading"><div><h2>مستخدمو الإدارة</h2><p>أضف الموظفين المصرّح لهم بإدارة المتجر</p></div><button className="ops-button ops-button--primary" onClick={() => setFormOpen(!formOpen)}>إضافة مستخدم</button></div>
      {formOpen && <form className="ops-editor ops-staff-form" onSubmit={add}>
        <h3>إضافة مستخدم إدارة</h3>
        <p>ستصل للموظف دعوة على بريده الإلكتروني لتفعيل حساب الإدارة.</p>
        <div className="ops-form-grid">
          <label>البريد الإلكتروني<input name="email" type="email" required maxLength={254} /></label>
          <label>الاسم<input name="displayName" required maxLength={150} /></label>
          <label>الصلاحية<select name="role"><option value="staff">موظف</option><option value="manager">مدير</option></select></label>
        </div>
        {error && <Message>{error}</Message>}
        <button className="ops-button ops-button--primary" disabled={saving}>{saving ? 'جارٍ الإضافة…' : 'إضافة المستخدم'}</button>
      </form>}
      {users.length ? <div className="ops-table-wrap">
        <table className="ops-table"><thead><tr><th>الاسم</th><th>البريد الإلكتروني</th><th>الصلاحية</th><th>الحالة</th><th>إجراء</th></tr></thead>
          <tbody>{users.map(user => <tr key={user.id}>
            <td>{user.displayName}</td><td><code>{user.email}</code></td><td>{user.role === 'manager' ? 'مدير' : user.role === 'owner' ? 'مالك' : 'موظف'}</td>
            <td>{user.active ? 'نشط' : 'موقوف'}</td><td>{user.role !== 'owner' && <button className="ops-text-button" onClick={() => void update(user, !user.active)} disabled={saving}>{user.active ? 'إيقاف' : 'تفعيل'}</button>}</td>
          </tr>)}</tbody>
        </table>
      </div> : <EmptyState title="مافيش مستخدمين إضافيين" detail="المالك الأول يضاف من إعدادات الدخول، ويمكن إضافة باقي الفريق من هنا." />}
      {error && !formOpen && <Message>{error}</Message>}
    </section>
  );
}

function EmptyState({ title, detail, action }: { title: string; detail: string; action?: ReactNode }) {
  return <div className="ops-empty"><span className="ops-empty-mark" aria-hidden="true" /><h3>{title}</h3><p>{detail}</p>{action}</div>;
}

function statusLabel(status: string) {
  return statusOptions.find(([value]) => value === status)?.[1] ?? status;
}
