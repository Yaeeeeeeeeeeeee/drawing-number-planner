import type { PlannerDatabase } from '../../db/database.js';
import { buildProductDirectory, parseProductDirectory } from '../files/directory-policy.js';
import { findBatchProduct } from '../files/material-batch-repository.js';
import type { MaterialBatchService } from '../files/material-batch-service.js';
import { toWorkspacePathKey } from '../files/workspace-paths.js';
import { resolveCanonicalProductId } from '../products/appearance-identity.js';
import { effectiveDrawingProductSql, getDrawingProductEvidence } from './drawing-product-evidence.js';
import {
  classifyLifecycleDrawingColor, inferColorZeroUsage, parseLifecycleDrawingCode, resolveBatchColorRange,
  type LifecycleJudgmentStatus,
} from './drawing-lifecycle-v3-core.js';
import type { DrawingRecord } from './drawing-types.js';

type BatchFacts = ReturnType<MaterialBatchService['getDrawingBatchFacts']>;
interface ProductProfile {
  sku: string | null;
  model: string;
  productCategory: string;
  brand: string;
  productSize: string;
  defaultAppearance: string | null;
}

export function readV3DrawingEvidence(db: PlannerDatabase, drawing: DrawingRecord,
  batches: MaterialBatchService, facts: BatchFacts) {
  const issues = new Set<string>();
  const gaps = new Set<string>();
  const code = parseLifecycleDrawingCode(drawing.fullCode);
  const productIds = new Set<number>();
  const canonical = (id: number) => resolveCanonicalProductId(db,id);
  const evidence = getDrawingProductEvidence(db,drawing.origin,Math.abs(drawing.id));
  for (const fact of evidence) productIds.add(fact.productId);
  const getProfile = db.prepare(`select p.sku,p.model,p.product_category as productCategory,
      brand.code as brand,size.code as productSize,appearance.code as defaultAppearance
    from products p join dictionary_items brand on brand.id=p.brand_id
    join dictionary_items size on size.id=p.product_size_id
    left join dictionary_items appearance on appearance.id=p.default_appearance_id
    where p.id=? and p.deleted_at is null`);
  if (!code) gaps.add('invalid-drawing-code');
  const knownAppearance = db.prepare("select 1 from dictionary_items where type='appearance' and code=?");
  if (!code || !knownAppearance.get(code.appearanceCode)) gaps.add('appearance-code-unverified');

  const directoryEvidence = facts.map(fact => {
    const owner = findBatchProduct(db,parseProductDirectory(fact.productDirectory));
    const candidates = owner.productId === null && !owner.exited
      ? db.prepare('select id from products where deleted_at is null').pluck().all() as number[]
      : owner.productId === null ? [] : [owner.productId];
    const matches = candidates.filter(id => {
      const entry = getProfile.get(id) as ProductProfile|undefined;
      return entry?.sku && toWorkspacePathKey(buildProductDirectory({...entry,sku:entry.sku}))===toWorkspacePathKey(fact.productDirectory);
    });
    const rawId = matches.length===1 ? matches[0] : owner.productId;
    const rawProfile = rawId === null ? undefined : getProfile.get(rawId) as ProductProfile | undefined;
    const matchesDirectory = rawProfile?.sku
      && toWorkspacePathKey(buildProductDirectory({...rawProfile,sku:rawProfile.sku}))===toWorkspacePathKey(fact.productDirectory);
    const directoryProductId = matchesDirectory && rawId !== null ? canonical(rawId) : null;
    if (fact.productConflict || (rawProfile && !matchesDirectory)) issues.add('directory-product-conflict');
    if (directoryProductId !== null) productIds.add(directoryProductId);
    else gaps.add('directory-product-unverified');
    return {batchId:fact.id, directoryProductId, range:resolveBatchColorRange(fact.name)};
  });
  const sameCodeRecords = db.prepare(`select 'planned' as origin,id from drawing_numbers where full_code=? and deleted_at is null
    union all select 'historical',id from historical_drawing_numbers where full_code=? and deleted_at is null`)
    .all(drawing.fullCode,drawing.fullCode) as Array<{origin:'planned'|'historical';id:number}>;
  for (const other of sameCodeRecords) {
    if (other.origin===drawing.origin && other.id===Math.abs(drawing.id)) continue;
    const otherEvidence = getDrawingProductEvidence(db,other.origin,other.id);
    evidence.push(...otherEvidence);
    for (const item of otherEvidence) productIds.add(item.productId);
    for (const fact of batches.getDrawingBatchFacts(other.origin,other.id,null)) {
      const owner = findBatchProduct(db,parseProductDirectory(fact.productDirectory));
      const entry = owner.productId===null ? undefined : getProfile.get(owner.productId) as ProductProfile|undefined;
      if (entry?.sku && owner.productId!==null && toWorkspacePathKey(buildProductDirectory({...entry,sku:entry.sku}))
        ===toWorkspacePathKey(fact.productDirectory)) productIds.add(canonical(owner.productId));
    }
  }
  if (directoryEvidence.some(fact=>fact.range.kind==='uncertain')) issues.add('batch-color-uncertain');
  if (productIds.size>1) issues.add('multiple-product-identities');
  const productId = productIds.size===1 ? [...productIds][0] : null;
  const profile = productId===null ? undefined : getProfile.get(productId) as ProductProfile | undefined;
  if (!profile) gaps.add('product-unverified');
  if (code && profile && (code.brandCode!==profile.brand || code.productSizeCode!==profile.productSize)) {
    issues.add('drawing-product-code-conflict');
  }
  const defaultAppearance = profile?.defaultAppearance ?? null;
  if (code && defaultAppearance && code.appearanceCode!==defaultAppearance) issues.add('default-appearance-mismatch');

  const trustedAppearance = db.prepare(`select dictionary.code,version.status,version.product_id as productId
    from product_appearance_versions version
    left join dictionary_items dictionary on dictionary.id=version.appearance_id and dictionary.type='appearance'
    where version.id=?`);
  for (const item of evidence) {
    if (item.appearanceVersionId===null) continue;
    const version = trustedAppearance.get(item.appearanceVersionId) as
      {code:string|null;status:string;productId:number}|undefined;
    if (version?.status==='draft') continue;
    if (!version?.code) gaps.add('explicit-appearance-code-unverified');
    if (version && canonical(version.productId)!==item.productId) issues.add('explicit-appearance-product-conflict');
    if (version?.code && code && version.code!==code.appearanceCode) issues.add('confirmed-appearance-code-conflict');
  }

  const color = code ? classifyLifecycleDrawingColor(code) : 'unknown';
  if (color==='unknown') gaps.add('unknown-drawing-color');
  const compatibleDirectory = new Set(directoryEvidence.filter(f=>f.directoryProductId===productId).map(f=>f.batchId));
  const positive = new Map(directoryEvidence.filter(f=>f.directoryProductId===productId)
    .map(f=>[f.batchId,{batchId:String(f.batchId),range:f.range,present:true}]));
  if (code && color==='white-or-shared' && productId!==null && !issues.has('multiple-product-identities')
    && !issues.has('drawing-product-code-conflict') && compatibleDirectory.size) {
    // Use indexed peers of the same complete prefix, including earlier version numbers.
    const peers = db.prepare(`
      select 'planned' as origin,id,full_code as code from drawing_numbers
      where full_code between ? and ? and deleted_at is null
      union all select 'historical',id,full_code from historical_drawing_numbers
      where full_code between ? and ? and deleted_at is null`)
      .all(code.prefix+'001',code.prefix+'999',code.prefix+'001',code.prefix+'999') as
      Array<{origin:'planned'|'historical';id:number;code:string}>;
    const verifiedDirectories = new Set(facts.filter(f=>compatibleDirectory.has(f.id)).map(f=>f.productDirectory));
    for (const peer of peers) {
      if (parseLifecycleDrawingCode(peer.code)?.prefix!==code.prefix ||
        (peer.origin===drawing.origin && peer.id===Math.abs(drawing.id))) continue;
      if (getDrawingProductEvidence(db,peer.origin,peer.id).some(item=>item.productId!==productId)) continue;
      for (const fact of batches.getDrawingBatchFacts(peer.origin,peer.id,productId)) {
        if (!fact.productConflict && verifiedDirectories.has(fact.productDirectory)) {
          positive.set(fact.id,{batchId:String(fact.id),range:resolveBatchColorRange(fact.name),present:true});
        }
      }
    }
  }
  const colorZeroUsage = color==='white-or-shared' && productId!==null && !issues.size
    ? inferColorZeroUsage([...positive.values()]) : null;
  const appearanceCodes = new Set<string>();
  if (profile && productId!==null) {
    const prefix = `${profile.brand}.${profile.productSize}.`;
    const assigned = db.prepare(`
      select full_code from drawing_numbers d where deleted_at is null and full_code glob ?
        and ${effectiveDrawingProductSql("'planned'",'d.id')}=?
      union select full_code from historical_drawing_numbers h where deleted_at is null and full_code glob ?
        and ${effectiveDrawingProductSql("'historical'",'h.id')}=?`)
      .pluck().all(prefix+'*',productId,prefix+'*',productId) as string[];
    for (const fullCode of assigned) {
      const parsed = parseLifecycleDrawingCode(fullCode);
      if (parsed && knownAppearance.get(parsed.appearanceCode)) appearanceCodes.add(parsed.appearanceCode);
    }
    if (code && !gaps.has('appearance-code-unverified') && !issues.has('drawing-product-code-conflict')) appearanceCodes.add(code.appearanceCode);
  }
  const judgment: LifecycleJudgmentStatus = issues.size ? 'confirmation-required'
    : gaps.size ? 'undetermined' : 'determined';
  return {code,productId,defaultAppearance,observedAppearanceCodes:[...appearanceCodes].sort(),color,directoryEvidence,colorZeroUsage,judgment,
    issues:[...issues],gaps:[...gaps]};
}


const evidenceLabels: Record<string,string> = {
  'invalid-drawing-code':'图号编码无法解析',
  'appearance-code-unverified':'图号外观编码不在编码字典',
  'directory-product-conflict':'批次目录与已知产品归属冲突',
  'directory-product-unverified':'批次目录没有可验证的产品档案',
  'batch-color-uncertain':'批次名称中的颜色适用范围无法识别',
  'multiple-product-identities':'同图号有多个不同的产品归属证据',
  'product-unverified':'没有可验证的产品档案',
  'drawing-product-code-conflict':'图号的品牌或品类尺寸与产品档案不一致',
  'default-appearance-mismatch':'图号编码外观与产品默认外观不一致',
  'explicit-appearance-code-unverified':'已关联外观版本缺少字典编码',
  'explicit-appearance-product-conflict':'已关联外观版本属于另一产品',
  'confirmed-appearance-code-conflict':'图号编码与已确认的外观版本冲突',
  'unknown-drawing-color':'图号颜色位无法识别',
};

export function describeDrawingEvidence(evidence:ReturnType<typeof readV3DrawingEvidence>): string | undefined {
  const reasons = [...new Set([...evidence.issues,...evidence.gaps].map(code=>evidenceLabels[code]).filter(Boolean))];
  return reasons.length ? reasons.join('；') : undefined;
}
