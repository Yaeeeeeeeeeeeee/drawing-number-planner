import type { PlannerDatabase } from '../../db/database.js';
import { resolveCanonicalProductId } from '../products/appearance-identity.js';
import { getDrawingProductEvidence } from './drawing-product-evidence.js';
import type { DrawingRecord } from './drawing-types.js';

export function resolveLifecycleAppearance(db: PlannerDatabase, record: DrawingRecord, productId: number) {
  const facts = getDrawingProductEvidence(db,record.origin,Math.abs(record.id));
  const usages = db.prepare(`select product_id as productId, appearance_version_id as appearanceVersionId
    from drawing_appearance_usages where origin=? and record_id=?`)
    .all(record.origin,Math.abs(record.id)) as {productId:number;appearanceVersionId:number}[];
  const versions = [...new Set(facts.flatMap(fact => fact.appearanceVersionId === null ? [] : [fact.appearanceVersionId]))];
  if ([...facts,...usages].some(fact => resolveCanonicalProductId(db,fact.productId) !== productId)
    || (record.productId !== null && record.productId !== productId)) {
    return { versions: [], reason: '图号的产品证据与当前批次目录冲突' };
  }
  if (usages.length) return { versions: [], reason: '图号已有明确沿用关系，原外观与共用范围待确认' };
  if (versions.length > 1) return { versions, reason: '图号存在跨外观或共用关系，外观证据不唯一' };
  if (!versions.length) return { versions, reason: record.origin === 'historical'
    ? '历史图号缺少已确认的外观版本证据' : '图号缺少已确认的外观版本证据' };
  const version = db.prepare("select product_id as productId from product_appearance_versions where id=? and status<>'draft'")
    .get(versions[0]) as {productId:number} | undefined;
  if (!version || resolveCanonicalProductId(db,version.productId) !== productId) {
    return { versions: [], reason:'外观版本未确认或不属于当前产品' };
  }
  return { versions, id: versions[0] };
}
