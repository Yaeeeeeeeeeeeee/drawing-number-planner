// @vitest-environment node
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DictionaryService } from '../../src/core/dictionaries/dictionary-service';
import { ProductService } from '../../src/core/products/product-service';
import { ProductCleanupService } from '../../src/core/products/product-cleanup-service';
import { openDatabase, type PlannerDatabase } from '../../src/db/database';
import { migrateDatabase } from '../../src/db/migrations';
import { registerProductRoutes } from '../../src/server/routes/products';

let db: PlannerDatabase;
let refs: { brandId: number; productSizeId: number; defaultAppearanceId: number };

it('accepts explicit independent exit choices and rejects unsupported bypass flags', async () => {
  const service=new ProductService(db);const product=service.create({...refs,sku:'CHOICES',model:'CHOICES',productCategory:'冰柜'});
  const app=Fastify();registerProductRoutes(app,service,new ProductCleanupService(db));
  const preview=(await app.inject({method:'GET',url:`/api/products/${product.id}/cleanup-preview`})).json();
  const payload={confirmed:true,confirmedModel:product.model,selection:{occupancy:'release',history:'purge',expectedFingerprint:preview.choices?.fingerprint,confirmedCodes:[],confirmedHistory:'永久清除历史'}};
  expect((await app.inject({method:'POST',url:`/api/products/${product.id}/cleanup`,payload:{...payload,force:true}})).statusCode).toBe(400);
  expect((await app.inject({method:'POST',url:`/api/products/${product.id}/cleanup`,payload})).statusCode).toBe(200);
  expect(db.prepare('select deleted_at from products where id=?').get(product.id)).toEqual({deleted_at:expect.any(String)});
  await app.close();
});

beforeEach(() => {
  db = openDatabase(':memory:');
  migrateDatabase(db, { databaseExists: false, createBackup: () => undefined });
  const dictionaries = new DictionaryService(db);
  refs = {
    brandId: dictionaries.create({ type: 'brand', code: '02', name: 'SAMKYO' }).id,
    productSizeId: dictionaries.create({ type: 'product_size', code: '0209', name: '冰柜' }).id,
    defaultAppearanceId: dictionaries.create({ type: 'appearance', code: '01', name: '1号外观' }).id,
  };
});
afterEach(() => db.close());

describe('product API', () => {
  it('previews central cleanup and requires explicit model confirmation before exiting the product', async () => {
    const service = new ProductService(db); const product = service.create({ ...refs, sku: 'CLEAN', model: 'T40', productCategory: '洗碗机' });
    const app = Fastify(); registerProductRoutes(app, service, new ProductCleanupService(db));
    try {
      const preview = await app.inject({ method: 'GET', url: `/api/products/${product.id}/cleanup-preview` });
      expect(preview.statusCode).toBe(200);
      expect(preview.json()).toMatchObject({ model: 'T40', blockers: [] });
      const legacyDelete = await app.inject({ method: 'DELETE', url: `/api/products/${product.id}` });
      expect(legacyDelete.statusCode).toBe(409);
      expect(legacyDelete.json().error.code).toBe('PRODUCT_CLEANUP_REQUIRED');
      const missing = await app.inject({ method: 'POST', url: `/api/products/${product.id}/cleanup`, payload: { confirmedModel: 'T40' } });
      expect(missing.statusCode).toBe(400);
      const wrong = await app.inject({ method: 'POST', url: `/api/products/${product.id}/cleanup`, payload: { confirmed: true, confirmedModel: 'T41' } });
      expect(wrong.statusCode).toBe(400);
      const done = await app.inject({ method: 'POST', url: `/api/products/${product.id}/cleanup`, payload: { confirmed: true, confirmedModel: 'T40' } });
      expect(done.statusCode).toBe(200);
      expect(service.list({ status: 'all' }).items).toEqual([]);
      expect(db.prepare('select count(*) as n from products').get()).toEqual({ n: 1 });
    } finally { await app.close(); }
  });
  it('requires sku when creating a product', async () => {
    const app = Fastify(); registerProductRoutes(app, new ProductService(db));
    const response = await app.inject({ method: 'POST', url: '/api/products',
      payload: { ...refs, model: 'ZC220', productCategory: '03.冰柜' } });
    expect(response.statusCode).toBe(400);
    await app.close();
  });

  it('creates, retrieves and searches persisted product records', async () => {
    const app = Fastify();
    registerProductRoutes(app, new ProductService(db));
    const created = await app.inject({
      method: 'POST', url: '/api/products',
      payload: { ...refs, sku: 'SKDZC220JP', model: 'ZC220', productCategory: '冰柜' },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().id as number;

    const detail = await app.inject({ method: 'GET', url: `/api/products/${id}` });
    expect(detail.json()).toEqual(expect.objectContaining({ sku: 'SKDZC220JP', model: 'ZC220', brandName: 'SAMKYO' }));
    const listed = await app.inject({ method: 'GET', url: '/api/products?search=SKDZC220JP&brandId=' + refs.brandId });
    expect(listed.json()).toEqual({ items: [expect.objectContaining({ id })] });
    await app.close();
  });

  it('filters products by their existing product category', async () => {
    const products = new ProductService(db);
    products.create({ ...refs, sku: 'FREEZER-1', model: 'ZC220', productCategory: '冰柜' });
    products.create({ ...refs, sku: 'DISHWASHER-1', model: 'T40', productCategory: '洗碗机' });
    const app = Fastify(); registerProductRoutes(app, products);

    const response = await app.inject({ method: 'GET', url: '/api/products?status=all&productCategory=' + encodeURIComponent('洗碗机') });

    expect(response.json()).toEqual({ items: [expect.objectContaining({ sku: 'DISHWASHER-1', productCategory: '洗碗机' })] });
    await app.close();
  });

  it('updates and deactivates through explicit routes', async () => {
    const app = Fastify();
    registerProductRoutes(app, new ProductService(db));
    const created = await app.inject({ method: 'POST', url: '/api/products', payload: { ...refs, sku: 'SKDZC220JP', model: 'ZC220', productCategory: '冰柜' } });
    const id = created.json().id as number;

    const updated = await app.inject({
      method: 'PUT', url: `/api/products/${id}`,
      payload: { ...refs, sku: 'SKDZC220JP', model: 'ZC220A', productCategory: '卧式冰柜' },
    });
    expect(updated.json()).toEqual(expect.objectContaining({ model: 'ZC220A' }));
    const deactivated = await app.inject({ method: 'POST', url: `/api/products/${id}/deactivate` });
    expect(deactivated.json()).toEqual(expect.objectContaining({ status: 'inactive' }));
    await app.close();
  });

  it('activates a deactivated product and deletes an unreferenced product through lifecycle routes', async () => {
    const app = Fastify();
    registerProductRoutes(app, new ProductService(db));
    const created = await app.inject({ method: 'POST', url: '/api/products',
      payload: { ...refs, sku: 'SKU-LIFECYCLE', model: 'ZC220', productCategory: '冰柜' } });
    const id = created.json().id as number;
    await app.inject({ method: 'POST', url: `/api/products/${id}/deactivate` });

    const activated = await app.inject({ method: 'POST', url: `/api/products/${id}/activate` });
    expect(activated.statusCode).toBe(200);
    expect(activated.json()).toEqual(expect.objectContaining({ id, status: 'active' }));

    const deleted = await app.inject({ method: 'DELETE', url: `/api/products/${id}` });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json()).toEqual({ deleted: true });
    expect((await app.inject({ method: 'GET', url: `/api/products/${id}` })).statusCode).toBe(404);
    await app.close();
  });

  it('returns module counts instead of a foreign-key error when deletion is blocked', async () => {
    const service = new ProductService(db);
    const product = service.create({ ...refs, sku: 'SKU-QR', model: 'ZC220', productCategory: '冰柜' });
    db.prepare(`insert into product_qr_codes(product_id,purpose_id,name,target_url,status,created_at,updated_at)
      values(?,1,'已配置二维码','https://example.test/manual','active','2026-10-20','2026-10-20')`).run(product.id);
    const app = Fastify(); registerProductRoutes(app, service);

    const response = await app.inject({ method: 'DELETE', url: `/api/products/${product.id}` });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ error: {
      code: 'PRODUCT_REFERENCED', message: '产品仍被业务记录引用，不能删除',
      referenceSummary: expect.objectContaining({ configuredQrCount: 1 }),
    } });
    await app.close();
  });

  it('returns a stable error for invalid dictionary references', async () => {
    const app = Fastify();
    registerProductRoutes(app, new ProductService(db));
    const response = await app.inject({
      method: 'POST', url: '/api/products',
      payload: { ...refs, brandId: refs.productSizeId, sku: 'SKDZC220JP', model: 'ZC220', productCategory: '冰柜' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: { code: 'INVALID_DICTIONARY_REFERENCE', message: '产品引用了无效或已停用的编码字典' },
    });
    await app.close();
  });

  it('lists and explicitly confirms historical product candidates', async () => {
    db.prepare(`insert into historical_drawing_numbers
      (full_code, brand_code, product_size_code, appearance_code, color_code, main_category_code,
       project_item_code, sequence, detected_sku, detected_model, detected_product_category, first_seen_at, last_seen_at)
      values ('02.0209.010.0401001', '02', '0209', '01', '0', '04', '01', 1,
        'SKDZC220JP', 'ZC220', '03.冰柜', '2026-08-26', '2026-08-26')`).run();
    const app = Fastify(); registerProductRoutes(app, new ProductService(db));

    expect((await app.inject({ method: 'GET', url: '/api/products/historical-candidates' })).json()).toEqual({ items: [
      { productCategory: '03.冰柜', sku: 'SKDZC220JP', model: 'ZC220', historicalDrawingCount: 1, ambiguous: false },
    ] });
    const invalid = await app.inject({ method: 'POST', url: '/api/products/historical-candidates/confirm', payload: {
      productCategory: '03.冰柜', sku: 'SKDZC220JP', model: 'ZC220', ...refs, defaultAppearanceId: null,
    } });
    expect(invalid.statusCode).toBe(400);
    const confirmed = await app.inject({ method: 'POST', url: '/api/products/historical-candidates/confirm', payload: {
      productCategory: '03.冰柜', sku: 'SKDZC220JP', model: 'ZC220', ...refs,
    } });
    expect(confirmed.statusCode).toBe(201);
    expect(confirmed.json()).toEqual({ product: expect.objectContaining({ sku: 'SKDZC220JP' }), linkedHistoricalCount: 1 });
    await app.close();
  });
});

it('saves category and same-category model ordering and rejects stale or cross-category moves', async () => {
  const service = new ProductService(db);
  const create = (model: string, productCategory: string) =>
    service.create({...refs,sku:model,model,productCategory}).id;
  const first = create('FIRST','冰柜'), second = create('SECOND','冰柜'), other = create('OTHER','冰箱');
  const app = Fastify();
  registerProductRoutes(app,service);
  try {
    const put = (payload: object) => app.inject({method:'PUT',url:'/api/products/catalog-order',payload});
    expect((await put({kind:'category',expected:['冰柜','冰箱'],order:['冰箱','冰柜']})).statusCode).toBe(200);
    expect((await put({kind:'product',category:'冰柜',expected:[first,second],order:[second,first]})).statusCode).toBe(200);
    expect((await put({kind:'product',category:'冰柜',expected:[first,second],order:[second,first]})).statusCode).toBe(409);
    expect((await put({kind:'product',category:'冰柜',expected:[second,first],order:[other,first]})).statusCode).toBe(409);
    const added = create('NEW','冰柜'), category = create('M3','洗衣机');
    expect(new ProductService(db).list({status:'all'}).items.map(entry=>entry.id)).toEqual([other,second,first,added,category]);
    expect(service.list({productCategory:'冰柜'}).items.map(entry=>entry.id)).toEqual([second,first,added]);
  } finally { await app.close(); }
});
