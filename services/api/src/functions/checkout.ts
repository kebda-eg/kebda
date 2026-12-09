import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { randomInt } from 'node:crypto';
import { getPool, sql } from '../lib/db.js';
import { normalizeEgyptianPhone } from '../lib/phone.js';

type CheckoutBody = {
  customerName?: unknown;
  phone?: unknown;
  fulfillment?: unknown;
  address?: unknown;
  area?: unknown;
  paymentMethod?: unknown;
  transferReference?: unknown;
  items?: unknown;
};

function isDeliveryArea(value: unknown): value is { name: string; fee: number } {
  if (!value || typeof value !== 'object') return false;
  const area = value as { name?: unknown; fee?: unknown };
  return typeof area.name === 'string' && area.name.trim().length > 0 &&
    typeof area.fee === 'number' && Number.isFinite(area.fee) && area.fee >= 0;
}

export async function checkout(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  context.log('POST /api/orders');
  let body: CheckoutBody;
  try {
    body = await request.json() as CheckoutBody;
  } catch {
    return { status: 400, jsonBody: { error: 'بيانات الطلب غير صالحة.' } };
  }

  const customerName = typeof body.customerName === 'string' ? body.customerName.trim() : '';
  const phone = typeof body.phone === 'string' ? normalizeEgyptianPhone(body.phone) : null;
  const fulfillment = body.fulfillment;
  const paymentMethod = body.paymentMethod;
  const address = typeof body.address === 'string' ? body.address.trim() : '';
  const area = typeof body.area === 'string' ? body.area.trim() : '';
  const transferReference = typeof body.transferReference === 'string' ? body.transferReference.trim() : '';
  const items = body.items;

  if (!phone) {
    return { status: 400, jsonBody: { error: 'رقم الهاتف المصري غير صالح. راجع الرقم وحاول مرة أخرى.' } };
  }
  if (customerName.length < 2 || customerName.length > 150 ||
      (fulfillment !== 'pickup' && fulfillment !== 'delivery') ||
      (paymentMethod !== 'cash' && paymentMethod !== 'transfer') ||
      (fulfillment === 'delivery' && (!address || !area)) ||
      (transferReference.length > 100) ||
      !Array.isArray(items) || items.length < 1 || items.length > 50) {
    return { status: 400, jsonBody: { error: 'يرجى مراجعة بيانات الطلب.' } };
  }

  const normalizedItems: { productId: string; quantity: number }[] = [];
  for (const item of items) {
    if (!item || typeof item.productId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.productId) ||
        !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) {
      return { status: 400, jsonBody: { error: 'أحد الأصناف أو الكميات غير صالح.' } };
    }
    const existing = normalizedItems.find(x => x.productId === item.productId);
    if (existing) {
      existing.quantity += item.quantity;
      if (existing.quantity > 20) {
        return { status: 400, jsonBody: { error: 'الكمية المطلوبة كبيرة جدًا.' } };
      }
    }
    else normalizedItems.push({ productId: item.productId, quantity: item.quantity });
  }

  let transaction: sql.Transaction | undefined;
  try {
    const pool = await getPool();
    transaction = new sql.Transaction(pool);
    await transaction.begin();

    const productRequest = new sql.Request(transaction);
    const productConditions = normalizedItems.map((item, index) => {
      productRequest.input(`product${index}`, sql.UniqueIdentifier, item.productId);
      return `@product${index}`;
    });
    const products = await productRequest.query(`
      SELECT Id, PriceMinor FROM Products
      WHERE IsAvailable = 1 AND Id IN (${productConditions.join(', ')})
    `);
    if (products.recordset.length !== normalizedItems.length) {
      await transaction.rollback();
      return { status: 409, jsonBody: { error: 'بعض الأصناف لم تعد متاحة.' } };
    }

    const priceById = new Map<string, number>(
      products.recordset.map((product: { Id: string; PriceMinor: number }) => [product.Id.toLowerCase(), product.PriceMinor])
    );
    const subtotalMinor = normalizedItems.reduce((sum, item) => {
      return sum + (priceById.get(item.productId.toLowerCase()) ?? 0) * item.quantity;
    }, 0);
    if (!Number.isSafeInteger(subtotalMinor) || subtotalMinor <= 0) {
      await transaction.rollback();
      return { status: 400, jsonBody: { error: 'إجمالي الطلب غير صالح.' } };
    }

    let deliveryFeeMinor = 0;
    if (fulfillment === 'delivery' || paymentMethod === 'transfer') {
      const settingsResult = await new sql.Request(transaction).query(`
        SELECT [Key], [Value]
        FROM Settings
        WHERE [Key] IN ('deliveryAreas', 'transferInstructions')
      `);
      const settings = new Map<string, string | null>(
        settingsResult.recordset.map((row: { Key: string; Value: string | null }) => [row.Key, row.Value])
      );

      if (paymentMethod === 'transfer' && !settings.get('transferInstructions')?.trim()) {
        await transaction.rollback();
        return { status: 409, jsonBody: { error: 'الدفع بالمحفظة أو التحويل غير مفعّل حاليًا.' } };
      }

      if (fulfillment === 'delivery') {
        const storedAreas = settings.get('deliveryAreas');
        if (!storedAreas) {
          await transaction.rollback();
          return { status: 409, jsonBody: { error: 'التوصيل غير متاح قبل إضافة مناطق التوصيل.' } };
        }
        const parsedAreas: unknown = JSON.parse(storedAreas);
        if (!Array.isArray(parsedAreas) || !parsedAreas.every(isDeliveryArea)) {
          throw new Error('Stored delivery area settings are invalid.');
        }
        const matchingArea = parsedAreas.find(candidate =>
          candidate.name.trim().toLocaleLowerCase() === area.toLocaleLowerCase()
        );
        if (!matchingArea) {
          await transaction.rollback();
          return { status: 409, jsonBody: { error: 'منطقة التوصيل غير متاحة حاليًا.' } };
        }
        deliveryFeeMinor = Math.round(matchingArea.fee * 100);
      }
    }

    const totalMinor = subtotalMinor + deliveryFeeMinor;
    if (!Number.isSafeInteger(totalMinor)) {
      await transaction.rollback();
      return { status: 400, jsonBody: { error: 'إجمالي الطلب غير صالح.' } };
    }

    const customer = await new sql.Request(transaction)
      .input('name', sql.NVarChar(150), customerName)
      .input('phone', sql.NVarChar(30), phone)
      .input('address', sql.NVarChar(500), address || null)
      .query(`
        INSERT INTO Customers (FullName, Phone, Address)
        OUTPUT INSERTED.Id
        VALUES (@name, @phone, @address)
      `);
    const customerId = customer.recordset[0].Id as string;
    const orderNumber = `KE-${Date.now().toString().slice(-6)}${randomInt(0, 100).toString().padStart(2, '0')}`;
    const order = await new sql.Request(transaction)
      .input('orderNumber', sql.NVarChar(20), orderNumber)
      .input('customerId', sql.UniqueIdentifier, customerId)
      .input('fulfillment', sql.NVarChar(20), fulfillment)
      .input('paymentMethod', sql.NVarChar(20), paymentMethod)
      .input('transferReference', sql.NVarChar(100), transferReference || null)
      .input('subtotal', sql.Int, subtotalMinor)
      .input('deliveryFee', sql.Int, deliveryFeeMinor)
      .input('total', sql.Int, totalMinor)
      .input('address', sql.NVarChar(500), address || null)
      .input('area', sql.NVarChar(150), area || null)
      .query(`
        INSERT INTO Orders
          (OrderNumber, CustomerId, Fulfillment, PaymentMethod, TransferReference,
           SubtotalMinor, DeliveryFeeMinor, TotalMinor, DeliveryAddress, DeliveryArea)
        OUTPUT INSERTED.Id
        VALUES (@orderNumber, @customerId, @fulfillment, @paymentMethod, @transferReference,
                @subtotal, @deliveryFee, @total, @address, @area)
      `);
    const orderId = order.recordset[0].Id as string;

    for (const item of normalizedItems) {
      await new sql.Request(transaction)
        .input('orderId', sql.UniqueIdentifier, orderId)
        .input('productId', sql.UniqueIdentifier, item.productId)
        .input('quantity', sql.Int, item.quantity)
        .input('unitPrice', sql.Int, priceById.get(item.productId.toLowerCase()))
        .query(`
          INSERT INTO OrderItems (OrderId, ProductId, Quantity, UnitPriceMinor)
          VALUES (@orderId, @productId, @quantity, @unitPrice)
        `);
    }

    await transaction.commit();
    return {
      status: 201,
      jsonBody: {
        orderNumber,
        subtotal: subtotalMinor / 100,
        deliveryFee: deliveryFeeMinor / 100,
        total: totalMinor / 100
      }
    };
  } catch (error) {
    if (transaction) {
      try { await transaction.rollback(); } catch { /* transaction may already have rolled back */ }
    }
    context.error('Order creation failed', error);
    return { status: 503, jsonBody: { error: 'تعذر تسجيل الطلب حاليًا. حاول مرة أخرى.' } };
  }
}

app.http('checkout', { methods: ['POST'], authLevel: 'anonymous', route: 'orders', handler: checkout });
