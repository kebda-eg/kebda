import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { getPool, sql } from '../lib/db.js';

type Staff = { subjectId: string; displayName: string; role: string };
type GuardResult = { staff: Staff } | { response: HttpResponseInit };
type DeliveryArea = { name: string; fee: number };
type ProductInput = {
  name?: unknown;
  description?: unknown;
  price?: unknown;
  category?: unknown;
  image?: unknown;
  available?: unknown;
  sortOrder?: unknown;
};

const orderStatuses = [
  'pending',
  'confirmed',
  'preparing',
  'ready_for_pickup',
  'out_for_delivery',
  'completed',
  'cancelled'
] as const;

function unauthorized(): HttpResponseInit {
  return { status: 401, jsonBody: { error: 'يرجى تسجيل الدخول بحساب الإدارة.' } };
}

async function authorize(request: HttpRequest, context: InvocationContext): Promise<GuardResult> {
  const encoded = request.headers.get('x-ms-client-principal');
  if (!encoded) return { response: unauthorized() };

  let principal: { userId?: unknown; userDetails?: unknown };
  try {
    principal = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as typeof principal;
  } catch {
    return { response: unauthorized() };
  }

  const subjectId = typeof principal.userId === 'string' ? principal.userId.trim() : '';
  const displayName = typeof principal.userDetails === 'string' ? principal.userDetails.trim() : '';
  if (!subjectId || !displayName) return { response: unauthorized() };

  const initialAdminEmail = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  if (initialAdminEmail && displayName.toLowerCase() === initialAdminEmail) {
    return { staff: { subjectId, displayName, role: 'owner' } };
  }

  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('subjectId', sql.NVarChar(255), subjectId)
      .query(`
        SELECT SubjectId, DisplayName, RoleName
        FROM StaffRoles
        WHERE SubjectId = @subjectId AND IsActive = 1
      `);
    if (!result.recordset.length) {
      return { response: { status: 403, jsonBody: { error: 'هذا الحساب غير مصرح له بإدارة المتجر.' } } };
    }

    const row = result.recordset[0];
    return {
      staff: {
        subjectId: row.SubjectId,
        displayName: row.DisplayName,
        role: row.RoleName
      }
    };
  } catch (error) {
    context.error('Staff authorization failed', error);
    return { response: { status: 503, jsonBody: { error: 'تعذر التحقق من صلاحيات الإدارة حاليًا.' } } };
  }
}

function ownerOnly(staff: Staff): HttpResponseInit | null {
  return staff.role === 'owner'
    ? null
    : { status: 403, jsonBody: { error: 'هذه العملية متاحة لمالك المتجر فقط.' } };
}

function managerOrOwner(staff: Staff): HttpResponseInit | null {
  return staff.role === 'owner' || staff.role === 'manager'
    ? null
    : { status: 403, jsonBody: { error: 'تحتاج هذه العملية إلى صلاحية مدير.' } };
}

async function parseBody(request: HttpRequest): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function validId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function normalizeProduct(body: ProductInput) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const category = typeof body.category === 'string' ? body.category.trim() : '';
  const image = typeof body.image === 'string' ? body.image.trim() : '';
  const price = typeof body.price === 'number' ? body.price : Number(body.price);
  const sortOrder = body.sortOrder === undefined ? 0 : Number(body.sortOrder);
  const available = body.available === undefined ? true : body.available;

  if (!name || name.length > 150 || description.length > 1000 ||
      !category || category.length > 100 || image.length > 500 ||
      !Number.isFinite(price) || price < 0 || price > 999999 ||
      !Number.isInteger(sortOrder) || sortOrder < 0 || typeof available !== 'boolean') {
    return null;
  }

  const priceMinor = Math.round(price * 100);
  if (!Number.isSafeInteger(priceMinor)) return null;
  return { name, description, category, image, priceMinor, sortOrder, available };
}

async function adminProfile(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;
  return {
    status: 200,
    jsonBody: {
      displayName: guard.staff.displayName,
      role: guard.staff.role
    }
  };
}

async function ensureCategory(transaction: sql.Transaction, name: string): Promise<string> {
  const existing = await new sql.Request(transaction)
    .input('name', sql.NVarChar(100), name)
    .query('SELECT Id FROM Categories WHERE NameAr = @name AND IsActive = 1');
  if (existing.recordset.length) return existing.recordset[0].Id as string;

  const created = await new sql.Request(transaction)
    .input('name', sql.NVarChar(100), name)
    .query(`
      INSERT INTO Categories (NameAr)
      OUTPUT INSERTED.Id
      VALUES (@name)
    `);
  return created.recordset[0].Id as string;
}

async function adminCatalog(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;
  const permissionError = managerOrOwner(guard.staff);
  if (permissionError) return permissionError;

  try {
    const pool = await getPool();
    if (request.method === 'GET') {
      const [products, categories] = await Promise.all([
        pool.request().query(`
          SELECT p.Id, p.NameAr, p.DescriptionAr, p.PriceMinor, p.ImageUrl, p.IsAvailable,
                 p.SortOrder, c.NameAr AS CategoryName
          FROM Products p
          INNER JOIN Categories c ON c.Id = p.CategoryId
          ORDER BY c.SortOrder, p.SortOrder, p.NameAr
        `),
        pool.request().query('SELECT NameAr FROM Categories WHERE IsActive = 1 ORDER BY SortOrder, NameAr')
      ]);
      return {
        status: 200,
        jsonBody: {
          items: products.recordset.map((row: {
            Id: string; NameAr: string; DescriptionAr: string | null; PriceMinor: number;
            ImageUrl: string | null; IsAvailable: boolean; SortOrder: number; CategoryName: string;
          }) => ({
            id: row.Id,
            name: row.NameAr,
            description: row.DescriptionAr ?? '',
            price: row.PriceMinor / 100,
            image: row.ImageUrl ?? '',
            available: row.IsAvailable,
            sortOrder: row.SortOrder,
            category: row.CategoryName
          })),
          categories: categories.recordset.map((row: { NameAr: string }) => row.NameAr)
        }
      };
    }

    const body = await parseBody(request);
    const product = body && normalizeProduct(body);
    if (!product) return { status: 400, jsonBody: { error: 'بيانات الصنف غير صالحة.' } };

    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      const categoryId = await ensureCategory(transaction, product.category);
      if (request.method === 'POST') {
        const inserted = await new sql.Request(transaction)
          .input('categoryId', sql.UniqueIdentifier, categoryId)
          .input('name', sql.NVarChar(150), product.name)
          .input('description', sql.NVarChar(1000), product.description || null)
          .input('price', sql.Int, product.priceMinor)
          .input('image', sql.NVarChar(500), product.image || null)
          .input('available', sql.Bit, product.available)
          .input('sortOrder', sql.Int, product.sortOrder)
          .query(`
            INSERT INTO Products (CategoryId, NameAr, DescriptionAr, PriceMinor, ImageUrl, IsAvailable, SortOrder)
            OUTPUT INSERTED.Id
            VALUES (@categoryId, @name, @description, @price, @image, @available, @sortOrder)
          `);
        await transaction.commit();
        return { status: 201, jsonBody: { id: inserted.recordset[0].Id } };
      }

      const id = request.params.id ?? '';
      if (!validId(id)) {
        await transaction.rollback();
        return { status: 400, jsonBody: { error: 'معرّف الصنف غير صالح.' } };
      }
      const updated = await new sql.Request(transaction)
        .input('id', sql.UniqueIdentifier, id)
        .input('categoryId', sql.UniqueIdentifier, categoryId)
        .input('name', sql.NVarChar(150), product.name)
        .input('description', sql.NVarChar(1000), product.description || null)
        .input('price', sql.Int, product.priceMinor)
        .input('image', sql.NVarChar(500), product.image || null)
        .input('available', sql.Bit, product.available)
        .input('sortOrder', sql.Int, product.sortOrder)
        .query(`
          UPDATE Products
          SET CategoryId = @categoryId, NameAr = @name, DescriptionAr = @description,
              PriceMinor = @price, ImageUrl = @image, IsAvailable = @available, SortOrder = @sortOrder
          WHERE Id = @id
        `);
      if (!updated.rowsAffected[0]) {
        await transaction.rollback();
        return { status: 404, jsonBody: { error: 'الصنف غير موجود.' } };
      }
      await transaction.commit();
      return { status: 200, jsonBody: { success: true } };
    } catch (error) {
      try { await transaction.rollback(); } catch { /* transaction may already have rolled back */ }
      throw error;
    }
  } catch (error) {
    context.error('Admin catalog request failed', error);
    return { status: 503, jsonBody: { error: 'تعذرت إدارة المنيو حاليًا.' } };
  }
}

async function archiveProduct(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;
  const permissionError = managerOrOwner(guard.staff);
  if (permissionError) return permissionError;
  const id = request.params.id ?? '';
  if (!validId(id)) return { status: 400, jsonBody: { error: 'معرّف الصنف غير صالح.' } };

  try {
    const result = await (await getPool()).request()
      .input('id', sql.UniqueIdentifier, id)
      .query('UPDATE Products SET IsAvailable = 0 WHERE Id = @id');
    return result.rowsAffected[0]
      ? { status: 200, jsonBody: { success: true } }
      : { status: 404, jsonBody: { error: 'الصنف غير موجود.' } };
  } catch (error) {
    context.error('Admin product archive failed', error);
    return { status: 503, jsonBody: { error: 'تعذر تحديث الصنف حاليًا.' } };
  }
}

async function adminOrders(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;

  const status = request.query.get('status')?.trim() ?? '';
  const search = request.query.get('search')?.trim() ?? '';
  if (status && !orderStatuses.includes(status as typeof orderStatuses[number])) {
    return { status: 400, jsonBody: { error: 'حالة الطلب غير صالحة.' } };
  }

  try {
    const result = await (await getPool()).request()
      .input('status', sql.NVarChar(30), status || null)
      .input('search', sql.NVarChar(100), search ? `%${search.slice(0, 100)}%` : null)
      .query(`
        SELECT o.Id, o.OrderNumber, o.Fulfillment, o.PaymentMethod, o.Status, o.TotalMinor,
               o.DeliveryAddress, o.DeliveryArea, o.CreatedAt, c.FullName, c.Phone
        FROM Orders o
        INNER JOIN Customers c ON c.Id = o.CustomerId
        WHERE (@status IS NULL OR o.Status = @status)
          AND (@search IS NULL OR o.OrderNumber LIKE @search OR c.Phone LIKE @search OR c.FullName LIKE @search)
        ORDER BY o.CreatedAt DESC
      `);
    return {
      status: 200,
      jsonBody: result.recordset.map((row: {
        Id: string; OrderNumber: string; Fulfillment: string; PaymentMethod: string;
        Status: string; TotalMinor: number; DeliveryAddress: string | null; DeliveryArea: string | null;
        CreatedAt: Date; FullName: string; Phone: string;
      }) => ({
        id: row.Id,
        orderNumber: row.OrderNumber,
        fulfillment: row.Fulfillment,
        paymentMethod: row.PaymentMethod,
        status: row.Status,
        total: row.TotalMinor / 100,
        address: row.DeliveryAddress ?? '',
        area: row.DeliveryArea ?? '',
        createdAt: row.CreatedAt,
        customerName: row.FullName,
        phone: row.Phone
      }))
    };
  } catch (error) {
    context.error('Admin orders query failed', error);
    return { status: 503, jsonBody: { error: 'تعذر تحميل الطلبات حاليًا.' } };
  }
}

async function updateOrderStatus(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;
  const id = request.params.id ?? '';
  const body = await parseBody(request);
  const status = body?.status;
  if (!validId(id) || typeof status !== 'string' ||
      !orderStatuses.includes(status as typeof orderStatuses[number])) {
    return { status: 400, jsonBody: { error: 'معرّف الطلب أو الحالة غير صالح.' } };
  }

  try {
    const result = await (await getPool()).request()
      .input('id', sql.UniqueIdentifier, id)
      .input('status', sql.NVarChar(30), status)
      .query('UPDATE Orders SET Status = @status WHERE Id = @id');
    return result.rowsAffected[0]
      ? { status: 200, jsonBody: { success: true } }
      : { status: 404, jsonBody: { error: 'الطلب غير موجود.' } };
  } catch (error) {
    context.error('Admin order status update failed', error);
    return { status: 503, jsonBody: { error: 'تعذر تحديث حالة الطلب حاليًا.' } };
  }
}

async function adminCustomers(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;

  const search = request.query.get('search')?.trim() ?? '';
  try {
    const result = await (await getPool()).request()
      .input('search', sql.NVarChar(100), search ? `%${search.slice(0, 100)}%` : null)
      .query(`
        SELECT c.Id, c.FullName, c.Phone, c.Address, c.CreatedAt,
               COUNT(o.Id) AS OrderCount,
               COALESCE(SUM(CASE WHEN o.Status <> 'cancelled' THEN o.TotalMinor ELSE 0 END), 0) AS TotalSpentMinor
        FROM Customers c
        LEFT JOIN Orders o ON o.CustomerId = c.Id
        WHERE @search IS NULL OR c.FullName LIKE @search OR c.Phone LIKE @search
        GROUP BY c.Id, c.FullName, c.Phone, c.Address, c.CreatedAt
        ORDER BY c.CreatedAt DESC
      `);
    return {
      status: 200,
      jsonBody: result.recordset.map((row: {
        Id: string; FullName: string; Phone: string; Address: string | null;
        CreatedAt: Date; OrderCount: number; TotalSpentMinor: number;
      }) => ({
        id: row.Id,
        name: row.FullName,
        phone: row.Phone,
        address: row.Address ?? '',
        createdAt: row.CreatedAt,
        orderCount: row.OrderCount,
        totalSpent: row.TotalSpentMinor / 100
      }))
    };
  } catch (error) {
    context.error('Admin customers query failed', error);
    return { status: 503, jsonBody: { error: 'تعذر تحميل العملاء حاليًا.' } };
  }
}

async function adminSettings(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;
  const permissionError = managerOrOwner(guard.staff);
  if (permissionError) return permissionError;

  try {
    const pool = await getPool();
    if (request.method === 'GET') {
      const result = await pool.request().query('SELECT [Key], [Value] FROM Settings');
      const values = new Map<string, string | null>(
        result.recordset.map((row: { Key: string; Value: string | null }) => [row.Key, row.Value])
      );
      let deliveryAreas: DeliveryArea[] = [];
      const storedAreas = values.get('deliveryAreas');
      if (storedAreas) {
        try {
          const parsed = JSON.parse(storedAreas);
          if (!Array.isArray(parsed)) throw new Error('Invalid delivery area settings.');
          deliveryAreas = parsed;
        } catch (error) {
          context.error('Stored delivery area settings are invalid', error);
          return { status: 500, jsonBody: { error: 'إعدادات مناطق التوصيل غير صالحة. راجع لوحة الإدارة.' } };
        }
      }
      return {
        status: 200,
        jsonBody: {
          branchAddress: values.get('branchAddress') ?? '',
          openingHours: values.get('openingHours') ?? '',
          transferInstructions: values.get('transferInstructions') ?? '',
          deliveryAreas
        }
      };
    }

    const body = await parseBody(request);
    if (!body) return { status: 400, jsonBody: { error: 'بيانات الإعدادات غير صالحة.' } };
    const branchAddress = typeof body.branchAddress === 'string' ? body.branchAddress.trim() : '';
    const openingHours = typeof body.openingHours === 'string' ? body.openingHours.trim() : '';
    const transferInstructions = typeof body.transferInstructions === 'string' ? body.transferInstructions.trim() : '';
    const deliveryAreas = body.deliveryAreas;
    if (branchAddress.length > 500 || openingHours.length > 200 || transferInstructions.length > 1000 ||
        !Array.isArray(deliveryAreas) || deliveryAreas.length > 100 ||
        deliveryAreas.some((area: unknown) => !area || typeof area !== 'object' ||
          typeof (area as DeliveryArea).name !== 'string' || !(area as DeliveryArea).name.trim() ||
          (area as DeliveryArea).name.length > 150 || typeof (area as DeliveryArea).fee !== 'number' ||
          !Number.isFinite((area as DeliveryArea).fee) || (area as DeliveryArea).fee < 0 ||
          (area as DeliveryArea).fee > 999999)) {
      return { status: 400, jsonBody: { error: 'راجع العنوان والمواعيد ومناطق التوصيل وتعليمات الدفع.' } };
    }
    const settings = [
      ['branchAddress', branchAddress],
      ['openingHours', openingHours],
      ['transferInstructions', transferInstructions],
      ['deliveryAreas', JSON.stringify(deliveryAreas)]
    ];
    const transaction = new sql.Transaction(pool);
    await transaction.begin();
    try {
      for (const [key, value] of settings) {
        await new sql.Request(transaction)
          .input('key', sql.NVarChar(100), key)
          .input('value', sql.NVarChar(sql.MAX), value)
          .query(`
            UPDATE Settings SET [Value] = @value WHERE [Key] = @key;
            IF @@ROWCOUNT = 0 INSERT INTO Settings ([Key], [Value]) VALUES (@key, @value);
          `);
      }
      await transaction.commit();
    } catch (error) {
      try { await transaction.rollback(); } catch { /* transaction may already have rolled back */ }
      throw error;
    }
    return { status: 200, jsonBody: { success: true } };
  } catch (error) {
    context.error('Admin settings request failed', error);
    return { status: 503, jsonBody: { error: 'تعذر حفظ إعدادات المتجر حاليًا.' } };
  }
}

async function adminSales(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;
  const permissionError = managerOrOwner(guard.staff);
  if (permissionError) return permissionError;
  const from = request.query.get('from')?.trim() ?? '';
  const to = request.query.get('to')?.trim() ?? '';
  const status = request.query.get('status')?.trim() ?? '';
  const isDate = (value: string) => !value || /^\d{4}-\d{2}-\d{2}$/.test(value);
  if (!isDate(from) || !isDate(to) ||
      (status && !orderStatuses.includes(status as typeof orderStatuses[number]))) {
    return { status: 400, jsonBody: { error: 'نطاق التاريخ أو حالة الطلب غير صالحة.' } };
  }

  try {
    const request = (await getPool()).request()
      .input('from', sql.Date, from || null)
      .input('to', sql.Date, to || null)
      .input('status', sql.NVarChar(30), status || null);
    const result = await request.query(`
      SELECT CONVERT(date, CreatedAt) AS SalesDate,
             COUNT(*) AS OrderCount,
             SUM(TotalMinor) AS TotalMinor
      FROM Orders
      WHERE (@from IS NULL OR CreatedAt >= @from)
        AND (@to IS NULL OR CreatedAt < DATEADD(day, 1, @to))
        AND (@status IS NULL OR Status = @status)
      GROUP BY CONVERT(date, CreatedAt)
      ORDER BY SalesDate
    `);
    const daily = result.recordset.map((row: { SalesDate: Date; OrderCount: number; TotalMinor: number }) => ({
      date: row.SalesDate,
      orderCount: row.OrderCount,
      total: row.TotalMinor / 100
    }));
    return {
      status: 200,
      jsonBody: {
        orderCount: daily.reduce((sum: number, row: { orderCount: number }) => sum + row.orderCount, 0),
        total: daily.reduce((sum: number, row: { total: number }) => sum + row.total, 0),
        daily
      }
    };
  } catch (error) {
    context.error('Admin sales query failed', error);
    return { status: 503, jsonBody: { error: 'تعذر تحميل تقرير المبيعات حاليًا.' } };
  }
}

async function adminUsers(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;
  const ownerError = ownerOnly(guard.staff);
  if (ownerError) return ownerError;

  try {
    const pool = await getPool();
    if (request.method === 'GET') {
      const result = await pool.request().query(`
        SELECT Id, SubjectId, DisplayName, RoleName, IsActive
        FROM StaffRoles ORDER BY DisplayName
      `);
      return { status: 200, jsonBody: result.recordset.map((row: {
        Id: string; SubjectId: string; DisplayName: string; RoleName: string; IsActive: boolean;
      }) => ({
        id: row.Id, subjectId: row.SubjectId, displayName: row.DisplayName,
        role: row.RoleName, active: row.IsActive
      })) };
    }

    const body = await parseBody(request);
    const subjectId = typeof body?.subjectId === 'string' ? body.subjectId.trim() : '';
    const displayName = typeof body?.displayName === 'string' ? body.displayName.trim() : '';
    const role = body?.role;
    if (!subjectId || subjectId.length > 255 || !displayName || displayName.length > 150 ||
        (role !== 'manager' && role !== 'staff')) {
      return { status: 400, jsonBody: { error: 'معرّف المستخدم والاسم والدور مطلوبة.' } };
    }
    await pool.request()
      .input('subjectId', sql.NVarChar(255), subjectId)
      .input('displayName', sql.NVarChar(150), displayName)
      .input('role', sql.NVarChar(50), role)
      .query(`
        INSERT INTO StaffRoles (SubjectId, DisplayName, RoleName)
        VALUES (@subjectId, @displayName, @role)
      `);
    return { status: 201, jsonBody: { success: true } };
  } catch (error) {
    context.error('Admin user request failed', error);
    return { status: 503, jsonBody: { error: 'تعذر إدارة مستخدمي المتجر حاليًا.' } };
  }
}

async function updateAdminUser(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  const guard = await authorize(request, context);
  if ('response' in guard) return guard.response;
  const ownerError = ownerOnly(guard.staff);
  if (ownerError) return ownerError;
  const id = request.params.id ?? '';
  const body = await parseBody(request);
  const role = body?.role;
  const active = body?.active;
  if (!validId(id) || (role !== 'manager' && role !== 'staff') || typeof active !== 'boolean') {
    return { status: 400, jsonBody: { error: 'بيانات المستخدم غير صالحة.' } };
  }

  try {
    const result = await (await getPool()).request()
      .input('id', sql.UniqueIdentifier, id)
      .input('role', sql.NVarChar(50), role)
      .input('active', sql.Bit, active)
      .query('UPDATE StaffRoles SET RoleName = @role, IsActive = @active WHERE Id = @id');
    return result.rowsAffected[0]
      ? { status: 200, jsonBody: { success: true } }
      : { status: 404, jsonBody: { error: 'المستخدم غير موجود.' } };
  } catch (error) {
    context.error('Admin user update failed', error);
    return { status: 503, jsonBody: { error: 'تعذر تحديث المستخدم حاليًا.' } };
  }
}

app.http('adminCatalog', { methods: ['GET', 'POST'], authLevel: 'anonymous', route: 'admin/catalog', handler: adminCatalog });
app.http('adminProfile', { methods: ['GET'], authLevel: 'anonymous', route: 'admin/me', handler: adminProfile });
app.http('adminCatalogItem', { methods: ['PUT'], authLevel: 'anonymous', route: 'admin/catalog/{id}', handler: adminCatalog });
app.http('adminCatalogArchive', { methods: ['DELETE'], authLevel: 'anonymous', route: 'admin/catalog/{id}', handler: archiveProduct });
app.http('adminOrders', { methods: ['GET'], authLevel: 'anonymous', route: 'admin/orders', handler: adminOrders });
app.http('adminOrderStatus', { methods: ['PATCH'], authLevel: 'anonymous', route: 'admin/orders/{id}/status', handler: updateOrderStatus });
app.http('adminCustomers', { methods: ['GET'], authLevel: 'anonymous', route: 'admin/customers', handler: adminCustomers });
app.http('adminSettings', { methods: ['GET', 'PATCH'], authLevel: 'anonymous', route: 'admin/settings', handler: adminSettings });
app.http('adminSales', { methods: ['GET'], authLevel: 'anonymous', route: 'admin/sales', handler: adminSales });
app.http('adminUsers', { methods: ['GET', 'POST'], authLevel: 'anonymous', route: 'admin/users', handler: adminUsers });
app.http('adminUserUpdate', { methods: ['PATCH'], authLevel: 'anonymous', route: 'admin/users/{id}', handler: updateAdminUser });
