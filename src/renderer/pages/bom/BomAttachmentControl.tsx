import { ImagePlus, Images } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import type { BomItemAssetView } from '../../data/client';
import { BomAssetPreview } from './BomAssetPreview';

/** Presentation only; upload and reuse continue to use the existing row handlers. */
export function BomAttachmentControl({ index, role, asset, gallery, canReuse, reuse, disabled, previewOnly, onReuse, onUpload, onPreviewChange }: {
  index: number; role: 'image' | 'diagram'; asset: BomItemAssetView | null; gallery?: BomItemAssetView[]; canReuse: boolean; reuse: boolean;
  disabled: boolean; previewOnly: boolean; onReuse(value: boolean): void; onUpload(file: File): void;
  onPreviewChange(assetId: number, failed: boolean): void;
}) {
  const groupId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [dropError, setDropError] = useState('');
  const locked = disabled || previewOnly;
  const name = role === 'image' ? '图片' : '位置示意图';
  return <div className="bom-attachment-field bom-attachment-control" role="group" aria-label={`第 ${index} 行${name}附件`}
    onDragOver={event => {
      if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = locked ? 'none' : 'copy'; }
    }}
    onDrop={event => {
      event.preventDefault();
      if (locked) return;
      if (event.dataTransfer.files.length !== 1) { setDropError('请一次拖放一张图片'); return; }
      setDropError(''); onUpload(event.dataTransfer.files[0]);
    }}>
    <input ref={input} className="bom-file-input" tabIndex={-1} aria-label={`第 ${index} 行${name}`} type="file" accept="image/png,image/jpeg,image/webp" disabled={locked} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file && !locked) { setDropError(''); onUpload(file); } }} />
    {asset && <div className="bom-attachment-summary"><BomAssetPreview assetId={asset.assetId} name={asset.originalFileName} gallery={gallery} onPreviewChange={onPreviewChange} /></div>}
    <button type="button" className="bom-upload-card" disabled={locked} aria-label={`第 ${index} 行选择${name}文件`} onClick={() => input.current?.click()}>
      {!asset && (role === 'image' ? <ImagePlus size={28} aria-hidden="true" /> : <Images size={28} aria-hidden="true" />)}
      <strong>{role === 'image' ? '产品图片' : name}</strong><span>{asset ? '更换图片' : '上传或更换'}</span>{!asset && <span className="sr-only">未关联{name}</span>}
    </button>
    {canReuse && <div className="bom-attachment-sources">
      {canReuse && <label><input type="radio" name={groupId} aria-label={`使用上一版${name}`} checked={reuse} disabled={disabled} onChange={()=>onReuse(true)} />使用上一版{name}</label>}
      <label><input type="radio" name={groupId} aria-label={`更换${name}`} checked={!reuse} disabled={disabled || previewOnly} onChange={()=>input.current?.click()} />更换{name}</label>
    </div>}
    {dropError && <small role="alert">{dropError}</small>}
  </div>;
}
