import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { getPool } from '../lib/db.js';

export async function getCatalog(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  context.log('GET /api/catalog');
  try {
    const pool = await getPool();
    const result = await pool.request().query(`
      SELECT p.Id, p.NameAr, p.DescriptionAr, p.PriceMinor, p.ImageUrl, p.IsAvailable,
             c.NameAr AS CategoryName
      FROM Products p
      INNER JOIN Categories c ON c.Id = p.CategoryId
      WHERE p.IsAvailable = 1 AND c.IsActive = 1
      ORDER BY c.SortOrder, p.SortOrder, p.NameAr
    `);
    return {
      status: 200,
      jsonBody: result.recordset.map((row: {
        Id: string; NameAr: string; DescriptionAr: string | null; PriceMinor: number;
        ImageUrl: string | null; IsAvailable: boolean; CategoryName: string;
      }) => ({
        id: row.Id,
        name: row.NameAr,
        description: row.DescriptionAr ?? '',
        price: row.PriceMinor / 100,
        category: row.CategoryName,
        image: row.ImageUrl ?? '',
        available: row.IsAvailable
      }))
    };
  } catch (error) {
    context.error('Catalog query failed', error);
    return { status: 503, jsonBody: { error: 'كتالوج الطعام غير متاح حاليًا.' } };
  }
}

app.http('catalog', { methods: ['GET'], authLevel: 'anonymous', route: 'catalog', handler: getCatalog });
