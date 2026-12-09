"""Export the pinned shadow run as audit tables. No application state is applied."""
import csv
import hashlib
import json
import sqlite3
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

folder = Path(sys.argv[1])
db_path = Path(sys.argv[2]).resolve()
expected = 'b6d3ec4b32afab3198d3b944c696732f99e304b81e42c3b572f9b780827bdd47'
def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
assert sha(db_path) == expected
assert not list(db_path.parent.glob('planner.db-*'))
inputs = [folder / f'history-{name}.json' for name in ('a', 'normal', 'reverse')]
digests = {p.name: sha(p) for p in inputs}
assert len(set(digests.values())) == 1
data = json.loads(inputs[0].read_text())
batches = {b['id']: b for b in data['integrity']}
dirs = {s['directory']: s for s in data['scopes']}

def csv_out(name, headers, rows):
    with (folder / name).open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow(headers)
        w.writerows(rows)

def joined(values):
    return ' '.join(str(value) for value in values)

with sqlite3.connect(db_path.as_uri()+'?mode=ro&immutable=1', uri=True) as db:
    db.execute('pragma query_only=on')
    file_idx = {r[0]: r[1:] for r in db.execute('''
      select id, content_sha256, last_seen_scan_run_id, conversion_type, match_status, management_state
      from pdf_files''')}
    status = db.execute('select status,count(*) from historical_drawing_numbers group by status').fetchall()
    scope_events = db.execute('select reason,count(*) from drawing_lifecycle_scope_events group by reason').fetchall()
    recorded = {t:list(db.execute(f'select * from {t}')) for t in
                ('drawing_lifecycle_events','drawing_lifecycle_status_events')}
    assert all(not rows for rows in recorded.values()), 'Unexpected history outside the pinned baseline'
    association = db.execute('''
      select id,origin,record_id,previous_product_id,previous_appearance_version_id,product_id,appearance_version_id,created_at
      from drawing_association_audit order by id''').fetchall()
    changes_by_run = db.execute('''
      select scan_run_id,index_kind,change_type,count(*) from file_scan_changes group by 1,2,3
      order by 1,2,3''').fetchall()
assert sha(db_path) == expected and not list(db_path.parent.glob('planner.db-*'))

csv_out('历史归属审计.csv',['auditId','origin','recordId','previousProductId','previousAppearanceVersionId','productId',
    'appearanceVersionId','systemRecordedAt'],association)
csv_out('扫描索引变更统计.csv',['scanRunId','indexKind','changeType','rows'],changes_by_run)
fact_rows = []
for d in data['drawings']:
    for f in d['facts']:
        for fl in f['files']:
            fact_rows.append([d['code'],d['id'],d['status'],d['businessVersionStatus'],f['productDirectory'],f['id'],f['name'],
                f['sequenceNumber'],f['businessDate'],f['productConflict'],f['exclusion'],fl['pdfIndexId'],
                fl['relativePath'],*file_idx[fl['pdfIndexId']]])
fact_header = ['code','signedRecordId','businessStatus','existingVersionStatus','directory','batchId','batch','sequence','businessDate',
    'productConflict','exclusion','pdfIndexId','relativePath','indexedSHA256','lastSeenScanRunId','conversion','matchStatus','management']
csv_out('逐定稿批次事实.csv',fact_header,fact_rows)
assert len({r[11] for r in fact_rows})==len(fact_rows)==2069 and all(r[-3]=='outlined' for r in fact_rows)
assert not any(r[10] is None and (r[4].endswith('-ZU100') or r[0].split('.')[-1][:4]=='0227') for r in fact_rows)

comparison_fields = ['directory','prefix','previousBatchId','batchId','previous','current','kind','judgment','reasons']
def comparison_values(r):
    return [r['directory'],r['prefix'],r['previousBatchId'],r['batchId'],joined(r['previous']),joined(r['current']),
            r['kind'],r['judgment'],joined(r['reasons'])]

source_files = defaultdict(list)
for r in fact_rows:
    source_files[(str(r[5]),r[0])].append(r[11])
def evidence_values(r):
    ids = lambda batch,codes: joined(v for code in codes for v in source_files[(batch,code)])
    return [*comparison_values(r),ids(r['previousBatchId'],r['previous']),ids(r['batchId'],r['current'])]
evidence_fields = [*comparison_fields,'previousPdfIndexIds','currentPdfIndexIds']

csv_out('逐前缀业务组.csv',evidence_fields,(evidence_values(r) for r in data['changes']))
for kind,name in [('replacement','替代候选.csv'),('restoration','恢复候选.csv'),('possible-absence','取消使用诊断.csv')]:
    csv_out(name,evidence_fields,(evidence_values(r) for r in data['changes'] if r['kind']==kind))
csv_out('待确认及冲突.csv',evidence_fields,(evidence_values(r) for r in data['changes'] if r['judgment']!='determined'))
by_code = defaultdict(list)
for r in data['changes']:
    for code in sorted(set(r['previous']+r['current'])):
        by_code[code].append(r)
csv_out('逐图号生命周期.csv',['code','signedRecordId','businessStatus','existingVersionStatus','directoryFactCount',
    'identity','identityIssues','identityGaps','shadowProposals','excludedFacts'],(
    [d['code'],d['id'],d['status'],d['businessVersionStatus'],len(d['facts']),(d['evidence'] or {}).get('judgment'),
     joined((d['evidence'] or {}).get('issues',[])),joined((d['evidence'] or {}).get('gaps',[])),
     json.dumps(by_code[d['code']],ensure_ascii=False,separators=(',',':')),
     joined(sorted({f['exclusion'] for f in d['facts'] if f['exclusion']}))] for d in data['drawings']))
csv_out('颜色出现和适用范围.csv',['directory','prefix','appearanceJudgment','colorZeroJudgment','colorZeroPositiveColors',
    'batchId','name','colorRange','colors','observedCodes','quarantine'],(
    [s['directory'],m['prefix'],m['appearance'],(m.get('colorZero') or {}).get('judgment'),
     joined((m.get('colorZero') or {}).get('positiveColors',[])),v['batchId'],batches[v['batchId']]['name'],
     v['range']['kind'],joined(v['range'].get('colors',[])),joined(v['codes']),s['quarantine']]
    for s in data['scopes'] for m in s['matrix'] for v in m['batchPresence']))
csv_out('数据完整性.csv',['id','directory','productId','name','sequence','businessDate','indexedPresent','scanRunId','outlined',
    'eligible03Facts','indexDifference','uniqueIndexed','uniqueForShadow','colorRange','verifiedTraversal'],(
    [b['id'],b['directory'],b['productId'],b['name'],b['sequenceNumber'],b['businessDate'],b['present'],b['scanRunId'],b['outlined'],
     b['evidenceFiles'],b['unresolvedFiles'],b['indexedUniqueCodes'],b['eligibleCodes'],b['colorRange']['kind'],b['verifiedDirectoryTraversal']]
    for b in data['integrity']))

pairs=[]
for s in data['scopes']:
    if s['quarantine'] or s['orderUncertain']:
        continue
    for a,b in zip(s['inputs'],s['inputs'][1:]):
        old,new=set(a['codes']),set(b['codes'])
        pairs.append([s['directory'],a['batchId'],b['batchId'],len(old),len(new),len(new-old),len(old-new),len(old&new)])
csv_out('相邻批次实测分布.csv',['directory','beforeBatchId','afterBatchId','beforeUnique','afterUnique','added','removed','continued'],pairs)
t40 = next(s for s in data['scopes'] if s['directory'].endswith('-T40'))
im12 = next(s for s in data['scopes'] if s['directory'].endswith('-IM12'))
im_before,im_after=(next(b for b in im12['ordered'] if b['name'].startswith(i+'.'))['id'] for i in ('01','02'))
im_pairs=[r for r in data['changes'] if r['previousBatchId']==str(im_before) and r['batchId']==str(im_after) and r['kind']=='replacement']
shadow_batches=[b for b in data['integrity'] if not dirs[b['directory']]['quarantine']]
status_counts=Counter(r['judgment'] for r in data['changes'])
assert 'determined' not in status_counts
assert len(im_pairs)==6
csv_out('IM12六对核对.csv',evidence_fields,map(evidence_values,im_pairs))

# File-list audit and database shadow are independent sources; align them by product, batch names and prefix.
audit_rows = list(csv.DictReader(Path(sys.argv[3]).open(encoding='utf-8-sig')))
def comparison_key(scope, before, after, prefix, left, right):
    return (scope,before,after,prefix,left,right)
old_pairs = {comparison_key(r['产品'],r['前批'],r['后批'],r['完整前缀'],r['消失图号'],r['新增图号'])
    for r in audit_rows if r['集合分类']=='同前缀一对一' and not r['产品'].endswith('-ZU100')
    and not r['完整前缀'].endswith('.0227')}
new_pairs = {comparison_key(r['directory'],batches[int(r['previousBatchId'])]['name'],batches[int(r['batchId'])]['name'],
    r['prefix'],joined(r['previous']),joined(r['current'])) for r in data['changes'] if r['kind']=='replacement'}
csv_out('R01逐项差异.csv',['directory','previousBatch','batch','prefix','previous','current','source'],(
    [*r,origin] for origin,rows in [('file-list-only',old_pairs-new_pairs),('database-only',new_pairs-old_pairs)]
    for r in sorted(rows)))

# Preserve return clues from observed single-code facts even when the calculation cannot confirm a replacement.
returns = []
for scope in data['scopes']:
    if not scope['shadow']:
        continue
    for group in scope['matrix']:
        previous = []
        for row in group['batchPresence']:
            codes = row['codes']
            if len(codes)>1:
                previous.clear()
            elif codes and (not previous or codes!=previous[-1]['codes']):
                previous.append(row)
                if len(previous)>=3 and codes==previous[-3]['codes']:
                    returns.append([scope['directory'],group['prefix'],*[r['batchId'] for r in previous[-3:]],
                        codes[0],previous[-2]['codes'][0],'fact-pattern-only'])
csv_out('历史回返线索.csv',['directory','prefix','firstBatchId','differentBatchId','returnBatchId','returningCode',
    'intermediateCode','evidenceClass'],returns)

summary = {
    'schema':data['schema'],'tables':data['counts'],'scanRuns':data['scanRuns'],'scopeAuditReasonCounts':scope_events,
    'existingBusinessStatus':status, 'directories':len(dirs),'facts':len(fact_rows),'drawingWithFact':len({r[1] for r in fact_rows}),
    'excluded':dict(Counter(r[10] for r in fact_rows if r[10])),
    'batchAssociationConfirmed':sum(b['productId'] is not None for b in data['integrity']),
    'observedColorRanges':dict(Counter(b['colorRange']['kind'] for b in data['integrity'])),
    'pairCount':len(pairs),'pairNetDistribution':dict(sorted(Counter(r[4]-r[3] for r in pairs).items())),
    'eligibleUniquePerBatch':[min(b['eligibleCodes'] for b in shadow_batches),statistics.median(b['eligibleCodes'] for b in shadow_batches),
                              max(b['eligibleCodes'] for b in shadow_batches)],
    'indexedButRejectedOutlineDistribution':dict(Counter(b['unresolvedFiles'] for b in data['integrity'])),
    'orderedScopes':sum(not s['orderUncertain'] for s in data['scopes']),
    'comparedScopes':sum(s['shadow'] is not None for s in data['scopes']),
    'groupCount':sum(len(s['matrix']) for s in data['scopes'] if s['shadow'] is not None),
    'comparisonCounts':dict(Counter(r['kind'] for r in data['changes'])),
    'judgmentCounts':dict(status_counts),
    'reasons':dict(Counter(reason for r in data['changes'] for reason in r['reasons'])),
    'colorZeroCounts':dict(Counter(m['colorZero']['judgment'] for s in data['scopes'] for m in s['matrix'] if m.get('colorZero'))),
    'T40':{'batches':len(t40['ordered']),'counts':dict(Counter(r['kind'] for r in t40['shadow']['comparisons']))},
    'IM12SixMatches':len(im_pairs),'factualReturnPatterns':len(returns),
    'R01SourceAgreement':{'matching':len(old_pairs&new_pairs),'fileListOnly':len(old_pairs-new_pairs),'databaseOnly':len(new_pairs-old_pairs)},
    'databaseSha256':expected,'threeRunSha256':digests,
}
(folder/'全库实测汇总.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n')
