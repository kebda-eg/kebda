import { app, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';
import { getPool } from '../lib/db.js';

type DeliveryArea = { name: string; fee: number };

export async function getStorefrontSettings(
  request: HttpRequest,
  context: InvocationContext
): Promise<HttpResponseInit> {
  context.log('GET /api/storefront/settings');
  try {
    const result = await (await getPool()).request().query(`
      SELECT [Key], [Value]
      FROM Settings
      WHERE [Key] IN ('branchAddress', 'openingHours', 'transferInstructions', 'deliveryAreas')
    `);
    const values = new Map<string, string | null>(
      result.recordset.map((row: { Key: string; Value: string | null }) => [row.Key, row.Value])
    );
    let deliveryAreas: DeliveryArea[] = [];
    const storedAreas = values.get('deliveryAreas');
    if (storedAreas) {
      try {
        const parsed: unknown = JSON.parse(storedAreas);
        if (!Array.isArray(parsed) || parsed.some(area =>
          !area || typeof area.name !== 'string' || typeof area.fee !== 'number' ||
          !Number.isFinite(area.fee) || area.fee < 0
        )) {
          throw new Error('Stored delivery area settings are invalid.');
        }
        deliveryAreas = parsed;
      } catch (error) {
        context.error('Storefront delivery area settings are invalid', error);
        return { status: 500, jsonBody: { error: 'بيانات التوصيل غير متاحة حاليًا.' } };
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
  } catch (error) {
    context.error('Storefront settings query failed', error);
    return { status: 503, jsonBody: { error: 'معلومات الفرع غير متاحة حاليًا.' } };
  }
}

app.http('storefrontSettings', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'storefront/settings',
  handler: getStorefrontSettings
});
