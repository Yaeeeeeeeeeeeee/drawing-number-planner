import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { PlannerDatabase } from '../../src/db/database.js';
import { DictionaryService } from '../../src/core/dictionaries/dictionary-service.js';
import { ProductService } from '../../src/core/products/product-service.js';

export const samplePdfPath = '冰柜/测试型号（白色）/03.定稿/01.20261211/测试 图号.pdf';
const attachment = 'BOM附件/测试型号（白色）/示意图.png';
const manualName = '手动 二维码（测试）.pdf';
function fixturePdf(padding = 0): Buffer {
  const stream = 'q\nQ\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f \n'];
  for (const [index, object] of objects.entries()) {
    offsets.push(`${String(body.length).padStart(10, '0')} 00000 n \n`);
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  body += ('%' + ' '.repeat(78) + '\n').repeat(Math.floor(padding / 80));
  return Buffer.from(`${body}xref\n0 5\n${offsets.join('')}trailer\n<< /Root 1 0 R /Size 5 >>\nstartxref\n${body.length}\n%%EOF\n`);
}
const pdf = fixturePdf();
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lZ0AAAAASUVORK5CYII=', 'base64');
const hash = (buffer: Buffer) => createHash('sha256').update(buffer).digest('hex');
const now = '2026-12-11T12:00:00Z';

export function populateWebExportFixture(db: PlannerDatabase, temporary: string, options: { missing?: boolean; large?: boolean; hostileIndex?: boolean } = {}) {
  const workspaceRoot = join(temporary, 'mock-materials');
  const write = (file: string, data: Buffer | string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, data); };
  const pdfBytes = options.large ? fixturePdf(12 * 1024 * 1024) : pdf;
  write(join(workspaceRoot, samplePdfPath), pdfBytes);
  write(join(workspaceRoot, attachment), png);
  const manualFile = join(temporary, 'local-manual', manualName);
  write(manualFile, pdf);
  write(join(workspaceRoot, 'settings.json'), '{"token":"SANDBOX-CREDENTIAL"}');
  write(join(workspaceRoot, '.env'), 'PASSWORD=FIXTURE_SECRET');
  write(join(workspaceRoot, 'logs', 'local.log'), 'synthetic log');
  write(join(workspaceRoot, '历史外发.zip'), 'metadata-only fixture marker');
  const addPdf = db.prepare(`INSERT INTO pdf_files(relative_path,file_name,match_status,conversion_type,size_bytes,modified_at,scanned_at)
    VALUES (?,?,'unmatched','outlined',?,?,?)`);
  addPdf.run(samplePdfPath, '测试 图号.pdf', pdfBytes.length, now, now);
  if (options.missing) addPdf.run('冰柜/缺失.pdf', '缺失.pdf', 50, now, now);
  if (options.hostileIndex) addPdf.run('settings.json', 'settings.json', 30, now, now);
  db.prepare(`INSERT INTO bom_assets(relative_path,original_file_name,mime_type,size_bytes,content_sha256,created_at)
    VALUES (?,?,'image/png',?,?,?)`).run(attachment, '示意图.png', png.length, hash(png), now);
  // Identical physical material listed by both indexes.
  db.prepare(`INSERT INTO qr_code_files(relative_path,path_key,file_name,mime_type,size_bytes,modified_at,match_status,first_seen_at,last_seen_at)
    VALUES (?,?,?,'image/png',?,?,'unmatched',?,?)`).run(attachment.replaceAll('/', '\\'), attachment, '示意图.png', png.length, now, now, now);
  const qr = '二维码/索引二维码.png';
  write(join(workspaceRoot, qr), png);
  db.prepare(`INSERT INTO qr_code_files(relative_path,path_key,file_name,mime_type,size_bytes,modified_at,match_status,first_seen_at,last_seen_at)
    VALUES (?,?,?,'image/png',?,?,'unmatched',?,?)`).run(qr, qr, '索引二维码.png', png.length, now, now, now);
  for (const id of ['test-001', 'test-002']) db.prepare(`INSERT INTO qr_manual_files(id,absolute_path,file_name,size_bytes,modified_ms,content_sha256,created_at)
    VALUES (?,?,?,?,?,?,?)`).run(id, manualFile, manualName, pdf.length, 0, hash(pdf), now);
  const dict = new DictionaryService(db);
  const brand = dict.create({ type: 'brand', code: '98', name: '模拟品牌' });
  const size = dict.create({ type: 'product_size', code: '9898', name: '模拟规格' });
  const product = new ProductService(db).create({ brandId: brand.id, productSizeId: size.id, sku: 'MOCK-EXPORT', model: '仅供测试', productCategory: '冰柜' });
  const old = db.prepare(`INSERT INTO outbound_packages(product_id,material_type,package_mode,package_name,zip_relative_path,status,created_at)
    VALUES (?,'initial','current_complete','模拟历史外发','历史外发.zip','completed',?)`).run(product.id, now);
  db.prepare('INSERT INTO outbound_package_parts(package_id,part_number,zip_relative_path,size_bytes) VALUES (?,1,?,33)')
    .run(old.lastInsertRowid, '历史外发.zip');
  return { workspaceRoot, manualFile };
}
