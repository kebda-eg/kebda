import { useEffect, useMemo, useState } from 'react';
import { api, type CatalogItem, type NewOrder, type OrderStatus, type StorefrontSettings } from './api';
import AdminDashboard from './pages/AdminDashboard';
import './customer.css';

type CartLine = CatalogItem & { quantity: number };
type IconName = 'cart' | 'pin' | 'clock' | 'phone' | 'pickup' | 'delivery' | 'cash' | 'transfer' | 'search' | 'food' | 'drink' | 'close' | 'check' | 'arrow';
type MenuSection = { id: string; title: string; kind: 'sandwiches' | 'drinks' | 'category'; items: CatalogItem[] };
type OrderConfirmation = { orderNumber: string; phone: string; total: number };
const money = new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 2 });
const baseUrl = import.meta.env.BASE_URL;

function asset(path: string) {
  return `${baseUrl}${path.replace(/^\//, '')}`;
}

function formatMoney(value: number) {
  return money.format(value);
}

function isSandwichCategory(category: string) {
  return /ساندوتش|سندوتش|ساندويش|سندويش|sandwich/i.test(category);
}

function isDrinkCategory(category: string) {
  return /مشروب|ساقع|عصير|مياه|drink|beverage|soda/i.test(category);
}

function getProductImage(item: CatalogItem) {
  const image = item.image.trim();
  if (image) return image.startsWith('/') && !image.startsWith('//') ? asset(image) : image;
  return isSandwichCategory(item.category) ? asset('/assets/product.jpeg') : '';
}

function getSectionImage(section: MenuSection) {
  const image = section.items.find(item => item.image.trim())?.image.trim();
  if (image) return image.startsWith('/') && !image.startsWith('//') ? asset(image) : image;
  return section.kind === 'sandwiches' ? asset('/assets/product.jpeg') : '';
}

function buildMenuSections(catalog: CatalogItem[], search: string): MenuSection[] {
  const normalize = (value: string) => value.trim().toLocaleLowerCase();
  const query = normalize(search);
  const matchingItems = catalog.filter(item =>
    normalize(`${item.name} ${item.description} ${item.category}`).includes(query)
  );
  const sections: Omit<MenuSection, 'id'>[] = [];
  const sandwiches = matchingItems.filter(item => isSandwichCategory(item.category));
  const drinks = matchingItems.filter(item => isDrinkCategory(item.category));

  if (sandwiches.length) sections.push({ title: 'السندوتشات', kind: 'sandwiches', items: sandwiches });
  if (drinks.length) sections.push({ title: 'المشروبات', kind: 'drinks', items: drinks });

  const otherCategories = Array.from(new Set(
    catalog.map(item => item.category.trim()).filter(category => category && !isSandwichCategory(category) && !isDrinkCategory(category))
  ));
  for (const category of otherCategories) {
    const items = matchingItems.filter(item => normalize(item.category) === normalize(category));
    if (items.length) sections.push({ title: category, kind: 'category', items });
  }

  return sections.map((section, index) => ({ ...section, id: `menu-section-${index}` }));
}

function Icon({ name }: { name: IconName }) {
  const paths = {
    cart: <><path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.4a2 2 0 0 0 2-1.6L21 8H6" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></>,
    pin: <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    phone: <><path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M10 6h4M11 18h2" /></>,
    pickup: <><path d="M3 10h18v10H3z" /><path d="M5 10 7 4h10l2 6M8 14h3M3 20h18" /></>,
    delivery: <><path d="M3 6h11v12H3zM14 10h4l3 3v5h-7z" /><circle cx="7.5" cy="19" r="1.5" /><circle cx="17.5" cy="19" r="1.5" /></>,
    cash: <><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="3" /><path d="M6 9h.01M18 15h.01" /></>,
    transfer: <><path d="M4 7h15M15 3l4 4-4 4M20 17H5m4-4-4 4 4 4" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></>,
    food: <><path d="M4 3v7a3 3 0 0 0 6 0V3M7 3v18M17 3v18M14 9a3 3 0 0 0 6 0V3" /></>,
    drink: <><path d="M6 4h12l-1 16H7L6 4Z" /><path d="M7 9h10M14 4l2-2" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    check: <><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></>,
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>
  } satisfies Record<IconName, React.ReactNode>;
  return <svg className="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

export default function App() {
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [activeMenuSection, setActiveMenuSection] = useState('all');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [lookupInitial, setLookupInitial] = useState<{ orderNumber: string; phone: string } | null>(null);
  const [orderPlaced, setOrderPlaced] = useState<OrderConfirmation | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [storefrontSettings, setStorefrontSettings] = useState<StorefrontSettings | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [menuSearch, setMenuSearch] = useState('');

  useEffect(() => {
    let active = true;
    api.listCatalog()
      .then(items => { if (active) setCatalog(items); })
      .catch(error => { if (active) setCatalogError(error.message); })
      .finally(() => { if (active) setCatalogLoading(false); });
    api.getStorefrontSettings()
      .then(settings => {
        if (active) {
          setStorefrontSettings(settings);
          setSettingsError('');
        }
      })
      .catch(error => {
        if (active) {
          setStorefrontSettings(null);
          setSettingsError(error instanceof Error ? error.message : 'تعذر تحميل خيارات التوصيل والدفع.');
        }
      });
    return () => { active = false; };
  }, []);

  const menuSections = useMemo(() => buildMenuSections(catalog, menuSearch), [catalog, menuSearch]);
  const activeSection = menuSections.find(section => section.id === activeMenuSection);
  const showingCategories = activeMenuSection === 'all' && !menuSearch.trim();
  const visibleMenuSections = activeMenuSection === 'all'
    ? (showingCategories ? [] : menuSections)
    : menuSections.filter(section => section.id === activeMenuSection);
  const count = cart.reduce((n, x) => n + x.quantity, 0);
  const total = cart.reduce((n, x) => n + x.price * x.quantity, 0);
  const basePath = baseUrl.replace(/\/$/, '');
  const appPath = basePath && window.location.pathname.startsWith(basePath)
    ? window.location.pathname.slice(basePath.length) || '/'
    : window.location.pathname;
  const isAdminRoute = appPath === '/admin' || appPath.startsWith('/admin/');

  useEffect(() => {
    if (!cartOpen && !checkoutOpen && !lookupOpen && !orderPlaced) return;
    const foundDialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
    if (!foundDialog) return;
    const dialog: HTMLElement = foundDialog;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const getFocusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(element => element.getClientRects().length > 0);
    (getFocusable()[0] ?? dialog).focus();
    function handleDialogKeydown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setCartOpen(false);
        setCheckoutOpen(false);
        setLookupOpen(false);
        setOrderPlaced(null);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = getFocusable();
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    dialog.addEventListener('keydown', handleDialogKeydown);
    return () => {
      dialog.removeEventListener('keydown', handleDialogKeydown);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [cartOpen, checkoutOpen, lookupOpen, orderPlaced]);

  function add(item: CatalogItem) {
    setCart(lines => {
      const found = lines.find(x => x.id === item.id);
      return found ? lines.map(x => x.id === item.id ? { ...x, quantity: x.quantity + 1 } : x) : [...lines, { ...item, quantity: 1 }];
    });
  }

  function changeQuantity(id: string, delta: number) {
    setCart(lines => lines.map(x => x.id === id ? { ...x, quantity: x.quantity + delta } : x).filter(x => x.quantity > 0));
  }

  function selectMenuSection(id: string) {
    setActiveMenuSection(id);
    document.getElementById('menu')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  if (isAdminRoute) return <AdminDashboard />;

  return (
    <div className="app">
      <header className="header">
        <a className="brand" href={baseUrl} aria-label="كبدة إيجي، الصفحة الرئيسية">
          <img src={asset('/assets/logo.jpeg')} alt="كبدة إيجي" />
          <span>كبدة إيجي</span>
        </a>
        <nav className="header-links">
          <a href="#menu">المنيو</a>
          <button className="nav-btn" type="button" onClick={() => { setLookupInitial(null); setLookupOpen(true); }}>تتبع الطلب</button>
          <a href="tel:+201021036124">اتصل بنا</a>
        </nav>
        <button className="cart-button" type="button" onClick={() => setCartOpen(true)} aria-label={`فتح السلة، ${count} أصناف`} aria-controls="cart-dialog" aria-expanded={cartOpen}>
          <Icon name="cart" /><span>السلة</span>{count > 0 && <b>{count}</b>}
        </button>
      </header>

      <main>
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-image">
            <img src={asset('/assets/hero.jpeg')} alt="صورة كاملة لساندويتشات كبدة إيجي على ورق المطعم" />
          </div>
          <div className="hero-copy">
            <h1 id="hero-title">ساندويتشات<br /><em>على أصولها</em></h1>
            <p>اختار أكلك، واطلبه للاستلام من الفرع أو للتوصيل.</p>
            <a className="primary" href="#menu">ابدأ الطلب</a>
            <a className="hero-phone" href="tel:+201021036124"><Icon name="phone" /> 010 2103 6124</a>
          </div>
        </section>

        <section className="menu-section" id="menu" aria-labelledby="menu-heading">
          <div className="section-heading">
            <div><h2 id="menu-heading">{activeSection?.title ?? 'المنيو'}</h2><p>{activeSection ? `${activeSection.items.length} صنف متاح` : menuSearch.trim() ? 'نتائج البحث في المنيو.' : 'اختار القسم اللي تحبه عشان تشوف أصنافه.'}</p></div>
            <label className="menu-search"><Icon name="search" /><span className="sr-only">ابحث في المنيو</span><input value={menuSearch} onChange={event => { setMenuSearch(event.target.value); setActiveMenuSection('all'); }} placeholder="بتدور على إيه؟" /></label>
          </div>
          <div className="menu-categories" aria-live="polite">
            {catalogError && <p className="menu-message" role="alert">{catalogError}</p>}
            {catalogLoading && <div className="menu-message" role="status">بنجهز المنيو…</div>}
            {!catalogLoading && !catalogError && showingCategories && menuSections.length > 0 && (
              <nav className="menu-category-browser" aria-label="أقسام المنيو">
                {menuSections.map(section => {
                  const image = getSectionImage(section);
                  return (
                    <button className="menu-category-tile" key={section.id} type="button" onClick={() => selectMenuSection(section.id)} aria-label={`عرض قسم ${section.title}، ${section.items.length} صنف`}>
                      <span className="menu-category-tile-image">
                        {image
                          ? <img src={image} alt="" loading="lazy" />
                          : <span className="product-placeholder" aria-hidden="true"><Icon name={section.kind === 'drinks' ? 'drink' : 'food'} /></span>}
                      </span>
                      <span className="menu-category-tile-copy"><strong>{section.title}</strong><span>{section.items.length} صنف</span></span>
                      <span className="menu-category-tile-arrow" aria-hidden="true"><Icon name="arrow" /></span>
                    </button>
                  );
                })}
              </nav>
            )}
            {!catalogLoading && !catalogError && (menuSections.length === 0 || (!showingCategories && visibleMenuSections.length === 0)) && (
              <p className="menu-message">{menuSearch ? 'مفيش أصناف مطابقة للبحث.' : activeMenuSection === 'all' ? 'المنيو لسه بتتجهز. اتصل بينا للطلب.' : 'القسم ده لسه مفيهوش أصناف.'}</p>
            )}
            {activeSection && <button className="section-back" type="button" onClick={() => selectMenuSection('all')}>العودة للأقسام</button>}
            {!catalogLoading && !catalogError && visibleMenuSections.map(section => (
              <section className="menu-category" id={section.id} key={section.id} aria-labelledby={activeMenuSection === 'all' ? `${section.id}-title` : 'menu-heading'}>
                {activeMenuSection === 'all' && <div className="menu-category-heading">
                  <h3 id={`${section.id}-title`}>{section.title}</h3>
                  <span>{section.items.length} صنف</span>
                </div>}
                <div className="menu-product-grid">
                  {section.items.map(item => {
                    const image = getProductImage(item);
                    const hasSpecificImage = item.image.trim().length > 0;
                    return (
                      <article className="menu-product-card" key={item.id}>
                        <div className="menu-product-image">
                          {image
                            ? <img src={image} alt={hasSpecificImage ? item.name : 'صورة عامة لساندوتشات كبدة إيجي'} loading="lazy" />
                            : <span className="product-placeholder" aria-hidden="true"><Icon name={section.kind === 'drinks' ? 'drink' : 'food'} /></span>}
                        </div>
                        <div className="menu-product-copy">
                          <div className="menu-product-header"><h4>{item.name}</h4><strong>{formatMoney(item.price)}</strong></div>
                          {item.description && <p>{item.description}</p>}
                          <button className="add-button" type="button" onClick={() => add(item)} aria-label={`إضافة ${item.name} للسلة`}><span>أضف</span><b>+</b></button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </section>
        {storefrontSettings && (storefrontSettings.branchAddress || storefrontSettings.openingHours) && (
          <section className="info-strip" aria-label="معلومات الفرع">
            {storefrontSettings.branchAddress && <div><Icon name="pin" /><span><small>عنوان الفرع</small><strong>{storefrontSettings.branchAddress}</strong></span></div>}
            {storefrontSettings.openingHours && <div><Icon name="clock" /><span><small>مواعيد العمل</small><strong>{storefrontSettings.openingHours}</strong></span></div>}
            <a href="tel:+201021036124"><Icon name="phone" /><span><small>للطلب والاستفسار</small><strong>010 2103 6124</strong></span></a>
          </section>
        )}
      </main>

      <footer>
        <img src={asset('/assets/logo.jpeg')} alt="" />
        <div><strong>كبدة إيجي</strong><a href="tel:+201021036124">010 2103 6124</a></div>
        <a href="https://www.instagram.com/kebdaegy" target="_blank" rel="noreferrer">Instagram</a>
        <a href="https://www.tiktok.com/@kebdaegy" target="_blank" rel="noreferrer">TikTok</a>
      </footer>

      {cartOpen && (
        <div className="overlay" onMouseDown={() => setCartOpen(false)}>
          <aside className="drawer" id="cart-dialog" role="dialog" aria-modal="true" aria-labelledby="cart-title" tabIndex={-1} onMouseDown={e => e.stopPropagation()}>
            <div className="drawer-head"><div><h2 id="cart-title">سلتك</h2><p>{count} أصناف</p></div><button type="button" onClick={() => setCartOpen(false)} aria-label="إغلاق السلة"><Icon name="close" /></button></div>
            {cart.length === 0 ? <div className="empty"><Icon name="cart" /><h3>السلة فاضية</h3><p>اختار وجبتك اللي تفضلها</p><button className="primary full" type="button" onClick={() => { setCartOpen(false); selectMenuSection('all'); }}>تصفح المنيو</button></div> :
              <>
                <div className="cart-lines" aria-live="polite">{cart.map(line => (
                  <div className="cart-line" key={line.id}>
                    <div className="cart-line-image">{getProductImage(line) ? <img src={getProductImage(line)} alt="" /> : <Icon name={isDrinkCategory(line.category) ? 'drink' : 'food'} />}</div>
                    <div className="cart-line-info"><h3>{line.name}</h3><strong>{formatMoney(line.price * line.quantity)}</strong></div>
                    <div className="stepper" aria-label={`كمية ${line.name}`}>
                      <button type="button" onClick={() => changeQuantity(line.id, -1)} aria-label={`تقليل ${line.name}`}>−</button>
                      <span aria-live="polite">{line.quantity}</span>
                      <button type="button" onClick={() => changeQuantity(line.id, 1)} aria-label={`زيادة ${line.name}`}>+</button>
                    </div>
                  </div>
                ))}</div>
                <div className="cart-summary">
                  <div><span>قيمة الأصناف</span><strong>{formatMoney(total)}</strong></div>
                  <p>رسوم التوصيل تظهر بعد اختيار المنطقة.</p>
                </div>
                <button className="primary full" type="button" onClick={() => { setCartOpen(false); setCheckoutOpen(true); }}>متابعة الطلب</button>
              </>
            }
          </aside>
        </div>
      )}

      {checkoutOpen && <Checkout cart={cart} total={total} settings={storefrontSettings} settingsError={settingsError} onClose={() => setCheckoutOpen(false)} onPlaced={confirmation => { setOrderPlaced(confirmation); setCart([]); setCheckoutOpen(false); }} />}
      {lookupOpen && <OrderLookup initial={lookupInitial} onClose={() => setLookupOpen(false)} />}
      {orderPlaced && (
        <div className="overlay modal-overlay" onMouseDown={() => setOrderPlaced(null)}>
          <section className="order-confirmation" role="dialog" aria-modal="true" aria-labelledby="confirmation-title" tabIndex={-1} onMouseDown={event => event.stopPropagation()}>
            <button className="confirmation-close" type="button" onClick={() => setOrderPlaced(null)} aria-label="إغلاق"><Icon name="close" /></button>
            <Icon name="check" />
            <h2 id="confirmation-title">تم تسجيل طلبك</h2>
            <p>احتفظ برقم الطلب ورقم الهاتف لمتابعة الحالة.</p>
            <dl>
              <div><dt>رقم الطلب</dt><dd dir="ltr">{orderPlaced.orderNumber}</dd></div>
              <div><dt>رقم الهاتف</dt><dd dir="ltr">{orderPlaced.phone}</dd></div>
              <div><dt>الإجمالي</dt><dd>{formatMoney(orderPlaced.total)}</dd></div>
            </dl>
            <button className="primary full" type="button" onClick={() => { setLookupInitial({ orderNumber: orderPlaced.orderNumber, phone: orderPlaced.phone }); setOrderPlaced(null); setLookupOpen(true); }}>تتبع الطلب</button>
            <button className="secondary full" type="button" onClick={() => setOrderPlaced(null)}>العودة للمنيو</button>
          </section>
        </div>
      )}
      {count > 0 && !cartOpen && !checkoutOpen && <button className="mobile-order-bar" type="button" onClick={() => setCartOpen(true)}><span>عرض السلة · {count} أصناف</span><strong>{formatMoney(total)}</strong></button>}
    </div>
  );
}

function Checkout({ cart, total, settings, settingsError, onClose, onPlaced }: { cart: CartLine[]; total: number; settings: StorefrontSettings | null; settingsError: string; onClose(): void; onPlaced(confirmation: OrderConfirmation): void }) {
  const [fulfillment, setFulfillment] = useState<'pickup'|'delivery'>('pickup');
  const [payment, setPayment] = useState<'cash'|'transfer'>('cash');
  const [deliveryArea, setDeliveryArea] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const selectedArea = settings?.deliveryAreas.find(area => area.name === deliveryArea);
  const deliveryFee = fulfillment === 'delivery' ? selectedArea?.fee ?? 0 : 0;
  const finalTotal = total + deliveryFee;

  useEffect(() => {
    if (settings?.deliveryAreas.length && !deliveryArea) setDeliveryArea(settings.deliveryAreas[0].name);
  }, [settings, deliveryArea]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    const form = new FormData(e.currentTarget);
    const order: NewOrder = {
      customerName: String(form.get('name') ?? ''),
      phone: String(form.get('phone') ?? ''),
      fulfillment,
      paymentMethod: payment,
      items: cart.map(item => ({ productId: item.id, quantity: item.quantity })),
      ...(fulfillment === 'delivery' ? { address: String(form.get('address') ?? ''), area: deliveryArea } : {}),
      ...(payment === 'transfer' ? { transferReference: String(form.get('reference') ?? '') } : {})
    };
    try {
      const result = await api.createOrder(order);
      onPlaced({ orderNumber: result.orderNumber, phone: order.phone, total: result.total });
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'تعذر تسجيل الطلب.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="overlay modal-overlay" onMouseDown={onClose}>
      <section className="checkout" role="dialog" aria-modal="true" aria-labelledby="checkout-title" tabIndex={-1} onMouseDown={e => e.stopPropagation()}>
        <div className="drawer-head"><div><h2 id="checkout-title">أكمل طلبك</h2><p>بياناتك بتساعدنا نوصل طلبك صح.</p></div><button type="button" onClick={onClose} aria-label="إغلاق"><Icon name="close" /></button></div>
        <form onSubmit={submit}>
          {settingsError && <p className="checkout-alert" role="status">تعذر تحميل إعدادات التوصيل والدفع. يمكنك اختيار الاستلام من الفرع والدفع نقدًا، أو حاول مرة أخرى لاحقًا.</p>}
          <section className="checkout-section" aria-labelledby="contact-title">
            <h3 id="contact-title">بيانات التواصل</h3>
            <div className="form-grid">
              <label>الاسم<input required name="name" autoComplete="name" placeholder="اسمك" /></label>
              <label>رقم الهاتف<input required name="phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="01XXXXXXXXX" /></label>
            </div>
          </section>
          <fieldset className="checkout-section"><legend>طريقة الاستلام</legend><div className="choice-grid">
            <label className={fulfillment === 'pickup' ? 'choice active' : 'choice'}><input type="radio" name="fulfillment" checked={fulfillment === 'pickup'} onChange={() => setFulfillment('pickup')} /><Icon name="pickup" /><strong>استلام من الفرع</strong></label>
            <label className={fulfillment === 'delivery' ? 'choice active' : 'choice'}><input type="radio" name="fulfillment" checked={fulfillment === 'delivery'} disabled={!settings?.deliveryAreas.length} onChange={() => setFulfillment('delivery')} /><Icon name="delivery" /><strong>توصيل للعنوان</strong></label>
          </div></fieldset>
          {!settings?.deliveryAreas.length && <p className="checkout-note">التوصيل غير متاح حاليًا حتى تُضاف مناطق التوصيل ورسومها.</p>}
          {fulfillment === 'delivery' && <div className="form-grid"><label>المنطقة<select required value={deliveryArea} onChange={event => setDeliveryArea(event.target.value)}><option value="">اختر المنطقة</option>{settings?.deliveryAreas.map(area => <option key={area.name} value={area.name}>{area.name} · {formatMoney(area.fee)}</option>)}</select></label><label>العنوان بالتفصيل<input required name="address" autoComplete="street-address" placeholder="الشارع ورقم المنزل" /></label></div>}
          <fieldset className="checkout-section"><legend>طريقة الدفع</legend><div className="choice-grid">
            <label className={payment === 'cash' ? 'choice active' : 'choice'}><input type="radio" name="payment" checked={payment === 'cash'} onChange={() => setPayment('cash')} /><Icon name="cash" /><strong>الدفع نقدًا</strong></label>
            <label className={payment === 'transfer' ? 'choice active' : 'choice'}><input type="radio" name="payment" checked={payment === 'transfer'} disabled={!settings?.transferInstructions} onChange={() => setPayment('transfer')} /><Icon name="transfer" /><strong>محفظة / تحويل</strong></label>
          </div></fieldset>
          {!settings?.transferInstructions && <p className="checkout-note">الدفع بالمحفظة هيتاح بعد إضافة تعليمات التحويل.</p>}
          {payment === 'transfer' && <div className="transfer-note"><strong>تعليمات التحويل</strong><p>{settings?.transferInstructions}</p><label>رقم مرجع التحويل<input name="reference" inputMode="text" placeholder="الرقم المرجعي (اختياري)" /></label></div>}
          <div className="checkout-summary">
            <div><span>قيمة الأصناف · {cart.reduce((n,x)=>n+x.quantity,0)} أصناف</span><strong>{formatMoney(total)}</strong></div>
            <div><span>التوصيل{selectedArea ? ` · ${selectedArea.name}` : ''}</span><strong>{formatMoney(deliveryFee)}</strong></div>
            <div className="checkout-grand-total"><span>الإجمالي</span><strong>{formatMoney(finalTotal)}</strong></div>
          </div>
          {error && <p role="alert" className="form-error">{error}</p>}
          <button className="primary full" type="submit" disabled={submitting}>{submitting ? 'جارٍ تسجيل الطلب…' : 'تأكيد الطلب'}</button>
        </form>
      </section>
    </div>
  );
}

function OrderLookup({ initial, onClose }: { initial: { orderNumber: string; phone: string } | null; onClose(): void }) {
  const [result, setResult] = useState<OrderStatus | null>(null);
  const [error, setError] = useState('');
  const [searching, setSearching] = useState(false);
  async function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setResult(null);
    setSearching(true);
    const form = new FormData(e.currentTarget);
    try {
      setResult(await api.lookupOrder(String(form.get('orderNumber') ?? ''), String(form.get('phone') ?? '')));
    } catch (lookupError) {
      setError(lookupError instanceof Error ? lookupError.message : 'تعذر البحث عن الطلب.');
    } finally {
      setSearching(false);
    }
  }
  return <div className="overlay modal-overlay" onMouseDown={onClose}><section className="lookup" role="dialog" aria-modal="true" aria-labelledby="lookup-title" tabIndex={-1} onMouseDown={e => e.stopPropagation()}>
    <div className="drawer-head"><div><h2 id="lookup-title">تتبع الطلب</h2><p>اكتب رقم الطلب ورقم الهاتف المستخدم عند الطلب.</p></div><button type="button" onClick={onClose} aria-label="إغلاق"><Icon name="close" /></button></div>
    <form onSubmit={search}>
      <label>رقم الطلب<input required name="orderNumber" dir="ltr" defaultValue={initial?.orderNumber ?? ''} placeholder="KE-123456" /></label>
      <label>رقم الهاتف<input required name="phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" defaultValue={initial?.phone ?? ''} placeholder="01XXXXXXXXX" /></label>
      {error && <p role="alert" className="form-error">{error}</p>}
      <button className="primary full" type="submit" disabled={searching}>{searching ? 'جارٍ البحث…' : 'عرض الحالة'}</button>
    </form>
    {result && <div className="lookup-result" role="status"><Icon name="clock" /><div><small>حالة الطلب {result.orderNumber}</small><strong>{translateStatus(result.status)}</strong><p>الإجمالي: {formatMoney(result.total)}</p></div></div>}
  </section></div>;
}

function translateStatus(status: string) {
  const labels: Record<string, string> = {
    pending: 'قيد المراجعة', confirmed: 'تم التأكيد', preparing: 'قيد التحضير',
    ready_for_pickup: 'جاهز للاستلام', out_for_delivery: 'خرج للتوصيل',
    completed: 'مكتمل', cancelled: 'ملغي'
  };
  return labels[status] ?? status;
}
