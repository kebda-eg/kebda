import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { getPool, sql } from '../lib/db.js';
import { normalizeEgyptianPhone } from '../lib/phone.js';

export async function orderLookup(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  context.log('GET /api/orders/lookup');
  const orderNumber = request.query.get('orderNumber')?.trim() ?? '';
  const phone = normalizeEgyptianPhone(request.query.get('phone') ?? '');
  if (!/^KE-[0-9]{6,8}$/i.test(orderNumber) || !phone) {
    return { status: 400, jsonBody: { error: 'رقم الطلب أو الهاتف غير صالح.' } };
  }
  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('orderNumber', sql.NVarChar(20), orderNumber)
      .input('phone', sql.NVarChar(30), phone)
      .query(`
        SELECT o.OrderNumber, o.Status, o.TotalMinor, o.CreatedAt
        FROM Orders o INNER JOIN Customers c ON c.Id = o.CustomerId
        WHERE o.OrderNumber = @orderNumber AND c.Phone = @phone
      `);
    if (!result.recordset.length) return { status: 404, jsonBody: { error: 'لم يتم العثور على الطلب.' } };
    const order = result.recordset[0];
    return {
      status: 200,
      jsonBody: {
        orderNumber: order.OrderNumber,
        status: order.Status,
        total: order.TotalMinor / 100,
        createdAt: order.CreatedAt
      }
    };
  } catch (error) {
    context.error('Order lookup failed', error);
    return { status: 503, jsonBody: { error: 'تعذر البحث عن الطلب حاليًا.' } };
  }
}

app.http('orderLookup', { methods: ['GET'], authLevel: 'anonymous', route: 'orders/lookup', handler: orderLookup });
