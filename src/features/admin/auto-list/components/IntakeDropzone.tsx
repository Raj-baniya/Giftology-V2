import {
  useCallback,
  useRef,
  useState,
  type DragEvent,
  type InputHTMLAttributes,
} from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  FolderUp,
  Layers,
  ShieldAlert,
  Split,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Badge, Button, Input } from '@/design-system';
import {
  validateIntakeImageFiles,
  type PreflightRejection,
  type ValidatedIntakeImage,
} from '../lib/preflightValidator';
import { parseFilenameMetadata } from '../lib/filenamePriceParser';
import {
  parsePriceManifestFile,
  resolveManifestEntry,
  type ManifestRow,
} from '../lib/manifestParser';

export interface DuplicateIntakeMatch {
  sha256: string;
  fileName?: string;
  intakeItemId?: string;
  productId?: string | null;
  productSlug?: string | null;
  title?: string | null;
  status?: string | null;
}

export interface StagedProductGroup {
  id: string;
  groupLabel: string;
  cleanTitleHint: string;
  images: ValidatedIntakeImage[];
  price: number | null;
  compareAtPrice: number | null;
  sku: string | null;
  weightGrams: number | null;
  priceSource: 'manifest' | 'filename' | 'none';
}

export interface IntakeDropzoneProps {
  groups: StagedProductGroup[];
  onGroupsChange: (groups: StagedProductGroup[]) => void;
  manifestRows?: ManifestRow[];
  onManifestChange?: (rows: ManifestRow[], fileName: string | null) => void;
  onCheckDuplicateHashes?: (hashes: string[]) => Promise<DuplicateIntakeMatch[]>;
  disabled?: boolean;
  maxImagesPerGroup?: number;
  className?: string;
}

interface DirectoryInputProps extends InputHTMLAttributes<HTMLInputElement> {
  webkitdirectory?: string;
  directory?: string;
}

const MAX_DEFAULT_GROUP_IMAGES = 4;

function makeGroupId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `grp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function getFolderSegment(relativePath: string): string | null {
  const parts = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length < 2) return null;
  return parts[parts.length - 2] ?? null;
}

function isManifestCandidate(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.csv') ||
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls')
  );
}

function resolveGroupPricing(
  images: ValidatedIntakeImage[],
  manifest: ManifestRow[],
): Pick<
  StagedProductGroup,
  'price' | 'compareAtPrice' | 'sku' | 'weightGrams' | 'priceSource'
> {
  const firstImg = images[0];
  if (!firstImg) {
    return {
      price: null,
      compareAtPrice: null,
      sku: null,
      weightGrams: null,
      priceSource: 'none',
    };
  }

  for (const img of images) {
    const parsed = parseFilenameMetadata(img.relativePath);
    const folder = getFolderSegment(img.relativePath);
    const manifestHit = resolveManifestEntry(
      manifest,
      img.file.name,
      folder,
      parsed.sku,
    );
    if (manifestHit && manifestHit.price !== null) {
      return {
        price: manifestHit.price,
        compareAtPrice: manifestHit.compareAtPrice,
        sku: manifestHit.sku ?? parsed.sku,
        weightGrams: manifestHit.weightGrams,
        priceSource: 'manifest',
      };
    }
  }

  for (const img of images) {
    const parsed = parseFilenameMetadata(img.relativePath);
    const folder = getFolderSegment(img.relativePath);
    const manifestHit = resolveManifestEntry(
      manifest,
      img.file.name,
      folder,
      parsed.sku,
    );
    if (parsed.price !== null) {
      return {
        price: parsed.price,
        compareAtPrice: manifestHit?.compareAtPrice ?? null,
        sku: manifestHit?.sku ?? parsed.sku,
        weightGrams: manifestHit?.weightGrams ?? null,
        priceSource: 'filename',
      };
    }
  }

  const firstParsed = parseFilenameMetadata(firstImg.relativePath);
  const firstManifest = resolveManifestEntry(
    manifest,
    firstImg.file.name,
    getFolderSegment(firstImg.relativePath),
    firstParsed.sku,
  );

  return {
    price: null,
    compareAtPrice: firstManifest?.compareAtPrice ?? null,
    sku: firstManifest?.sku ?? firstParsed.sku,
    weightGrams: firstManifest?.weightGrams ?? null,
    priceSource: 'none',
  };
}

function withRelativePath(file: File, relativePath: string): File {
  if (relativePath && relativePath !== file.name) {
    try {
      Object.defineProperty(file, 'webkitRelativePath', {
        value: relativePath,
        configurable: true,
      });
    } catch {
      // Non-configurable in some runtimes; fallback safely
    }
  }
  return file;
}

async function collectFilesFromDataTransfer(
  dataTransfer: DataTransfer,
): Promise<File[]> {
  const items = Array.from(dataTransfer.items ?? []);
  const hasEntryApi = items.some(
    (item) =>
      typeof (item as DataTransferItem & { webkitGetAsEntry?: () => unknown })
        .webkitGetAsEntry === 'function',
  );

  if (!hasEntryApi) {
    return Array.from(dataTransfer.files ?? []);
  }

  type WebkitEntry = {
    isFile: boolean;
    isDirectory: boolean;
    name: string;
    fullPath?: string;
    file?: (cb: (f: File) => void, err?: (e: unknown) => void) => void;
    createReader?: () => {
      readEntries: (cb: (entries: WebkitEntry[]) => void) => void;
    };
  };

  const readAllEntries = async (entry: WebkitEntry, prefix = ''): Promise<File[]> => {
    if (entry.isFile && entry.file) {
      const file = await new Promise<File>((resolve, reject) => {
        entry.file?.(resolve, reject);
      });
      const rel = prefix ? `${prefix}/${file.name}` : file.name;
      return [withRelativePath(file, rel)];
    }

    if (entry.isDirectory && entry.createReader) {
      const reader = entry.createReader();
      const childFiles: File[] = [];
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;

      // DirectoryReader may return batches of 100 entries
      while (true) {
        const batch = await new Promise<WebkitEntry[]>((resolve) => {
          reader.readEntries(resolve);
        });
        if (batch.length === 0) break;
        for (const child of batch) {
          const nested = await readAllEntries(child, nextPrefix);
          childFiles.push(...nested);
        }
      }
      return childFiles;
    }

    return [];
  };

  const collected: File[] = [];
  for (const item of items) {
    const getEntry = (
      item as DataTransferItem & { webkitGetAsEntry?: () => WebkitEntry | null }
    ).webkitGetAsEntry;
    const entry = getEntry ? getEntry.call(item) : null;
    if (entry) {
      const nested = await readAllEntries(entry);
      collected.push(...nested);
    } else {
      const f = item.getAsFile();
      if (f) collected.push(f);
    }
  }

  return collected;
}

/**
 * Zero-Token Intake Dropzone:
 * - Drag-and-drop (files or nested folders), file picker, and `webkitdirectory` folder picker
 * - CSV price/SKU manifest parsing & instant re-resolution
 * - Magic bytes, dimension (>=600px), and SHA-256 duplicate pre-flight guards
 * - Interactive loose-photo Combine / Split product card controls
 */
export function IntakeDropzone({
  groups,
  onGroupsChange,
  manifestRows,
  onManifestChange,
  onCheckDuplicateHashes,
  disabled = false,
  maxImagesPerGroup = MAX_DEFAULT_GROUP_IMAGES,
  className = '',
}: IntakeDropzoneProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const manifestInputRef = useRef<HTMLInputElement | null>(null);

  const [internalManifest, setInternalManifest] = useState<ManifestRow[]>([]);
  const [manifestName, setManifestName] = useState<string | null>(null);
  const [manifestError, setManifestError] = useState<string | null>(null);

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [rejections, setRejections] = useState<PreflightRejection[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateIntakeMatch[]>([]);
  const [selectedGroupIds, setSelectedGroupIds] = useState<Set<string>>(
    new Set(),
  );
  const [dragImagePayload, setDragImagePayload] = useState<{
    sourceGroupId: string;
    sha256: string;
  } | null>(null);
  const [dropTargetGroupId, setDropTargetGroupId] = useState<string | null>(
    null,
  );

  const activeManifest = manifestRows ?? internalManifest;

  const reapplyManifestToGroups = useCallback(
    (nextManifest: ManifestRow[], currentGroups: StagedProductGroup[]) => {
      if (currentGroups.length === 0) return;
      const updated = currentGroups.map((group) => {
        const pricing = resolveGroupPricing(group.images, nextManifest);
        return {
          ...group,
          ...pricing,
        };
      });
      onGroupsChange(updated);
    },
    [onGroupsChange],
  );

  const ingestFiles = useCallback(
    async (incomingFiles: File[]) => {
      if (disabled || incomingFiles.length === 0) return;

      const manifestFiles = incomingFiles.filter(isManifestCandidate);
      const imageCandidates = incomingFiles.filter((f) => !isManifestCandidate(f));

      let latestManifest = activeManifest;
      if (manifestFiles.length > 0 && manifestFiles[0]) {
        const mFile = manifestFiles[0];
        try {
          const parsedRows = await parsePriceManifestFile(mFile);
          setInternalManifest(parsedRows);
          setManifestName(mFile.name);
          setManifestError(null);
          latestManifest = parsedRows;
          onManifestChange?.(parsedRows, mFile.name);
          reapplyManifestToGroups(parsedRows, groups);
        } catch (err) {
          setManifestError(
            err instanceof Error
              ? err.message
              : 'Unable to parse price manifest file.',
          );
        }
      }

      if (imageCandidates.length === 0) return;

      setIsValidating(true);
      try {
        const { accepted, rejected } =
          await validateIntakeImageFiles(imageCandidates);

        if (rejected.length > 0) {
          setRejections((prev) => [...rejected, ...prev]);
        }

        if (accepted.length === 0) return;

        // Check intra-batch duplicates first
        const stagedHashes = new Set(
          groups.flatMap((g) => g.images.map((img) => img.sha256)),
        );

        const uniqueAccepted: ValidatedIntakeImage[] = [];
        const localDuplicateMatches: DuplicateIntakeMatch[] = [];
        const seenIncoming = new Set<string>();

        for (const item of accepted) {
          if (stagedHashes.has(item.sha256) || seenIncoming.has(item.sha256)) {
            URL.revokeObjectURL(item.previewUrl);
            localDuplicateMatches.push({
              sha256: item.sha256,
              fileName: item.file.name,
              title: 'Already staged in current batch',
              status: 'staged',
            });
          } else {
            seenIncoming.add(item.sha256);
            uniqueAccepted.push(item);
          }
        }

        // Execute remote SHA-256 deduplication RPC via callback (0 AI tokens)
        let remoteDuplicateMap = new Map<string, DuplicateIntakeMatch>();
        if (onCheckDuplicateHashes && uniqueAccepted.length > 0) {
          try {
            const matches = await onCheckDuplicateHashes(
              uniqueAccepted.map((u) => u.sha256),
            );
            remoteDuplicateMap = new Map(matches.map((m) => [m.sha256, m]));
          } catch {
            // Do not silently drop files if network check fails; surface rejection warning
            setRejections((prev) => [
              {
                fileName: 'Deduplication Check',
                reason:
                  'Could not verify SHA-256 hashes against catalog database. Please retry.',
              },
              ...prev,
            ]);
          }
        }

        const nonDuplicateImages: ValidatedIntakeImage[] = [];
        const remoteMatchesList: DuplicateIntakeMatch[] = [];

        for (const item of uniqueAccepted) {
          const hit = remoteDuplicateMap.get(item.sha256);
          if (hit) {
            URL.revokeObjectURL(item.previewUrl);
            remoteMatchesList.push({
              ...hit,
              fileName: hit.fileName ?? item.file.name,
            });
          } else {
            nonDuplicateImages.push(item);
          }
        }

        const allNewDuplicates = [...remoteMatchesList, ...localDuplicateMatches];
        if (allNewDuplicates.length > 0) {
          setDuplicates((prev) => [...allNewDuplicates, ...prev]);
        }

        if (nonDuplicateImages.length === 0) return;

        // Group accepted images by folder / parsed groupLabel (up to maxImagesPerGroup)
        const nextGroups = [...groups];
        const bucketMap = new Map<string, ValidatedIntakeImage[]>();

        for (const img of nonDuplicateImages) {
          const parsed = parseFilenameMetadata(img.relativePath);
          const folder = getFolderSegment(img.relativePath);
          const key = folder
            ? `folder:${folder.toLowerCase()}::${parsed.groupLabel.toLowerCase()}`
            : `file:${parsed.groupLabel.toLowerCase()}::${img.sha256}`;

          const existingBucket = bucketMap.get(key);
          if (existingBucket && existingBucket.length < maxImagesPerGroup) {
            existingBucket.push(img);
          } else if (existingBucket) {
            bucketMap.set(`${key}::${img.sha256}`, [img]);
          } else {
            bucketMap.set(key, [img]);
          }
        }

        for (const bucketImages of bucketMap.values()) {
          const lead = bucketImages[0];
          if (!lead) continue;
          const parsed = parseFilenameMetadata(lead.relativePath);
          const pricing = resolveGroupPricing(bucketImages, latestManifest);

          nextGroups.push({
            id: makeGroupId(),
            groupLabel: parsed.groupLabel,
            cleanTitleHint: parsed.cleanTitleHint,
            images: bucketImages,
            ...pricing,
          });
        }

        onGroupsChange(nextGroups);
      } finally {
        setIsValidating(false);
      }
    },
    [
      activeManifest,
      disabled,
      groups,
      maxImagesPerGroup,
      onCheckDuplicateHashes,
      onGroupsChange,
      onManifestChange,
      reapplyManifestToGroups,
    ],
  );

  const handleDropZoneDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingOver(false);
    if (disabled) return;
    const files = await collectFilesFromDataTransfer(event.dataTransfer);
    await ingestFiles(files);
  };

  const handleToggleSelectGroup = (groupId: string) => {
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) {
        next.delete(groupId);
      } else {
        next.add(groupId);
      }
      return next;
    });
  };

  const handleCombineSelected = () => {
    const selected = groups.filter((g) => selectedGroupIds.has(g.id));
    if (selected.length < 2) return;

    const combinedImages = selected.flatMap((g) => g.images);
    if (combinedImages.length > maxImagesPerGroup) {
      setRejections((prev) => [
        {
          fileName: 'Group Combine',
          reason: `A single product card supports up to ${maxImagesPerGroup} angles (selected ${combinedImages.length}).`,
        },
        ...prev,
      ]);
      return;
    }

    const primary = selected[0];
    if (!primary) return;

    const pricing = resolveGroupPricing(combinedImages, activeManifest);
    const mergedGroup: StagedProductGroup = {
      ...primary,
      images: combinedImages,
      ...pricing,
    };

    const nextGroups: StagedProductGroup[] = [];
    let inserted = false;
    for (const g of groups) {
      if (selectedGroupIds.has(g.id)) {
        if (!inserted) {
          nextGroups.push(mergedGroup);
          inserted = true;
        }
      } else {
        nextGroups.push(g);
      }
    }

    setSelectedGroupIds(new Set());
    onGroupsChange(nextGroups);
  };

  const handleSplitImageToNewGroup = (groupId: string, imageSha256: string) => {
    const targetGroup = groups.find((g) => g.id === groupId);
    if (!targetGroup || targetGroup.images.length <= 1) return;

    const splitImg = targetGroup.images.find((i) => i.sha256 === imageSha256);
    if (!splitImg) return;

    const remainingImages = targetGroup.images.filter(
      (i) => i.sha256 !== imageSha256,
    );
    const remainingPricing = resolveGroupPricing(remainingImages, activeManifest);

    const parsedSplit = parseFilenameMetadata(splitImg.relativePath);
    const splitPricing = resolveGroupPricing([splitImg], activeManifest);

    const newGroup: StagedProductGroup = {
      id: makeGroupId(),
      groupLabel: parsedSplit.groupLabel,
      cleanTitleHint: parsedSplit.cleanTitleHint,
      images: [splitImg],
      ...splitPricing,
    };

    const nextGroups: StagedProductGroup[] = [];
    for (const g of groups) {
      if (g.id === groupId) {
        nextGroups.push({
          ...g,
          images: remainingImages,
          ...remainingPricing,
        });
        nextGroups.push(newGroup);
      } else {
        nextGroups.push(g);
      }
    }

    onGroupsChange(nextGroups);
  };

  const handleRemoveImage = (groupId: string, imageSha256: string) => {
    const nextGroups: StagedProductGroup[] = [];
    for (const g of groups) {
      if (g.id !== groupId) {
        nextGroups.push(g);
        continue;
      }
      const removed = g.images.find((i) => i.sha256 === imageSha256);
      if (removed) {
        URL.revokeObjectURL(removed.previewUrl);
      }
      const remaining = g.images.filter((i) => i.sha256 !== imageSha256);
      if (remaining.length > 0) {
        const pricing = resolveGroupPricing(remaining, activeManifest);
        nextGroups.push({
          ...g,
          images: remaining,
          ...pricing,
        });
      }
    }
    setSelectedGroupIds((prev) => {
      const next = new Set(prev);
      next.delete(groupId);
      return next;
    });
    onGroupsChange(nextGroups);
  };

  const handleMoveImageBetweenGroups = (targetGroupId: string) => {
    if (!dragImagePayload || dragImagePayload.sourceGroupId === targetGroupId) {
      setDragImagePayload(null);
      setDropTargetGroupId(null);
      return;
    }

    const sourceGroup = groups.find(
      (g) => g.id === dragImagePayload.sourceGroupId,
    );
    const targetGroup = groups.find((g) => g.id === targetGroupId);
    if (!sourceGroup || !targetGroup) {
      setDragImagePayload(null);
      setDropTargetGroupId(null);
      return;
    }

    if (targetGroup.images.length >= maxImagesPerGroup) {
      setRejections((prev) => [
        {
          fileName: targetGroup.cleanTitleHint,
          reason: `Product card already has the maximum of ${maxImagesPerGroup} images.`,
        },
        ...prev,
      ]);
      setDragImagePayload(null);
      setDropTargetGroupId(null);
      return;
    }

    const movedImage = sourceGroup.images.find(
      (img) => img.sha256 === dragImagePayload.sha256,
    );
    if (!movedImage) return;

    const nextGroups: StagedProductGroup[] = [];
    for (const g of groups) {
      if (g.id === sourceGroup.id) {
        const remaining = g.images.filter(
          (img) => img.sha256 !== movedImage.sha256,
        );
        if (remaining.length > 0) {
          nextGroups.push({
            ...g,
            images: remaining,
            ...resolveGroupPricing(remaining, activeManifest),
          });
        }
      } else if (g.id === targetGroup.id) {
        const updatedImages = [...g.images, movedImage];
        nextGroups.push({
          ...g,
          images: updatedImages,
          ...resolveGroupPricing(updatedImages, activeManifest),
        });
      } else {
        nextGroups.push(g);
      }
    }

    setDragImagePayload(null);
    setDropTargetGroupId(null);
    onGroupsChange(nextGroups);
  };

  const handleUpdateGroupTitle = (groupId: string, nextTitle: string) => {
    onGroupsChange(
      groups.map((g) =>
        g.id === groupId ? { ...g, cleanTitleHint: nextTitle } : g,
      ),
    );
  };

  const handleClearManifest = () => {
    setInternalManifest([]);
    setManifestName(null);
    setManifestError(null);
    onManifestChange?.([], null);
    reapplyManifestToGroups([], groups);
  };

  const directoryInputAttrs: DirectoryInputProps = {
    webkitdirectory: '',
    directory: '',
  };

  const selectedCount = selectedGroupIds.size;

  return (
    <div className={['space-y-4', className].filter(Boolean).join(' ')}>
      {/* Dropzone Boundary */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDraggingOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          setIsDraggingOver(false);
        }}
        onDrop={handleDropZoneDrop}
        className={[
          'rounded-sm border-2 border-dashed p-6 transition-colors duration-200',
          isDraggingOver
            ? 'border-brand bg-[#F8ECE8]/60'
            : 'border-hairline bg-surface hover:border-muted/60',
          disabled ? 'pointer-events-none opacity-60' : '',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div className="flex flex-col items-center justify-center gap-3 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full border border-hairline bg-canvas text-ink">
            <Upload className="h-5 w-5" aria-hidden="true" />
          </div>

          <div className="space-y-1">
            <p className="font-serif text-lg font-medium text-ink">
              Drop Raw Product Photos, Folders, or Price CSV
            </p>
            <p className="max-w-xl text-xs text-muted">
              Zero-token pre-flight checks JPEG/PNG/WebP magic bytes, minimum{' '}
              <span className="font-medium text-ink">600×600px</span> resolution,
              and SHA-256 catalog deduplication before any AI or studio run.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Button
              variant="primary"
              size="sm"
              disabled={disabled || isValidating}
              isLoading={isValidating}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              Select Photos / CSV
            </Button>

            <Button
              variant="secondary"
              size="sm"
              disabled={disabled || isValidating}
              onClick={() => folderInputRef.current?.click()}
            >
              <FolderUp className="h-4 w-4" aria-hidden="true" />
              Upload Product Folder
            </Button>

            <Button
              variant="subtle"
              size="sm"
              disabled={disabled || isValidating}
              onClick={() => manifestInputRef.current?.click()}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              {manifestName ? 'Replace CSV Manifest' : 'Attach Price CSV'}
            </Button>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,.csv"
            className="hidden"
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              e.target.value = '';
              void ingestFiles(list);
            }}
          />

          <input
            ref={folderInputRef}
            type="file"
            multiple
            className="hidden"
            {...directoryInputAttrs}
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              e.target.value = '';
              void ingestFiles(list);
            }}
          />

          <input
            ref={manifestInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []);
              e.target.value = '';
              void ingestFiles(list);
            }}
          />
        </div>

        {/* Active Manifest Status */}
        {(manifestName || activeManifest.length > 0 || manifestError) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-sm border border-hairline bg-canvas px-3 py-2 text-xs">
            {manifestError ? (
              <div className="flex items-center gap-2 text-brand">
                <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{manifestError}</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-ink">
                <CheckCircle2
                  className="h-4 w-4 shrink-0 text-trust"
                  aria-hidden="true"
                />
                <span>
                  Manifest attached:{' '}
                  <strong className="font-medium">
                    {manifestName ?? 'CSV Sheet'}
                  </strong>{' '}
                  ({activeManifest.length} rows)
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleClearManifest}
              className="text-xs font-medium text-muted underline-offset-2 hover:text-ink hover:underline"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* SHA-256 Duplicate Warning Banner */}
      {duplicates.length > 0 && (
        <div
          role="alert"
          className="rounded-sm border border-[#D9826C] bg-[#FDF3F0] p-4 text-sm text-ink"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert
                className="mt-0.5 h-5 w-5 shrink-0 text-brand"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <p className="font-medium text-brand">
                  Duplicate Images Halted ({duplicates.length}) — 0 AI Tokens Used
                </p>
                <p className="text-xs text-muted">
                  Matching SHA-256 fingerprints already exist in the catalog or
                  current intake batch.
                </p>
                <ul className="space-y-1 pt-1 text-xs">
                  {duplicates.map((dup, idx) => (
                    <li
                      key={`${dup.sha256}-${idx}`}
                      className="flex flex-wrap items-center gap-2"
                    >
                      <span className="font-mono text-[11px] text-ink">
                        {dup.fileName ?? dup.sha256.slice(0, 12)}
                      </span>
                      {dup.title && (
                        <span className="text-muted">→ {dup.title}</span>
                      )}
                      {dup.status && (
                        <Badge variant="subtle">{dup.status}</Badge>
                      )}
                      {dup.productSlug ? (
                        <Link
                          to={`/products/${dup.productSlug}`}
                          className="inline-flex items-center gap-1 font-medium text-brand underline-offset-2 hover:underline"
                        >
                          View Product
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      ) : null}
                      <Link
                        to="/admin/catalog"
                        className="inline-flex items-center gap-1 font-medium text-ink underline-offset-2 hover:underline"
                      >
                        Open Catalog
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setDuplicates([])}
              aria-label="Dismiss duplicate warnings"
              className="rounded-sm p-1 text-muted hover:bg-surface hover:text-ink"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Pre-Flight Rejection List */}
      {rejections.length > 0 && (
        <div className="rounded-sm border border-hairline bg-subtle p-3.5 text-xs">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium text-ink">
              <AlertTriangle className="h-4 w-4 text-brand" aria-hidden="true" />
              Pre-Flight Rejected ({rejections.length})
            </span>
            <button
              type="button"
              onClick={() => setRejections([])}
              className="text-muted hover:text-ink"
            >
              Dismiss
            </button>
          </div>
          <ul className="max-h-36 space-y-1 overflow-y-auto text-muted">
            {rejections.map((rej, idx) => (
              <li key={`${rej.fileName}-${idx}`} className="flex gap-2">
                <span className="font-medium text-ink">{rej.fileName}:</span>
                <span>{rej.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Staged Product Groups & Grouping Controls */}
      {groups.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-muted" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-ink">
                Staged Product Cards ({groups.length})
              </h3>
              <span className="text-xs text-muted">
                Drag thumbnails between cards or select cards to combine angles
                (max {maxImagesPerGroup}).
              </span>
            </div>

            {selectedCount >= 2 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleCombineSelected}
              >
                Combine {selectedCount} Selected into 1 Product
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {groups.map((group) => {
              const isSelected = selectedGroupIds.has(group.id);
              const isDropTarget = dropTargetGroupId === group.id;

              return (
                <div
                  key={group.id}
                  onDragOver={(e) => {
                    if (!dragImagePayload) return;
                    e.preventDefault();
                    setDropTargetGroupId(group.id);
                  }}
                  onDragLeave={() => {
                    if (dropTargetGroupId === group.id) {
                      setDropTargetGroupId(null);
                    }
                  }}
                  onDrop={(e) => {
                    if (!dragImagePayload) return;
                    e.preventDefault();
                    e.stopPropagation();
                    handleMoveImageBetweenGroups(group.id);
                  }}
                  className={[
                    'rounded-sm border bg-surface p-3.5 transition-colors',
                    isDropTarget
                      ? 'border-brand ring-1 ring-brand'
                      : isSelected
                        ? 'border-ink bg-canvas'
                        : 'border-hairline',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium text-muted">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => handleToggleSelectGroup(group.id)}
                        className="h-4 w-4 rounded-sm border-hairline accent-ink"
                      />
                      <span>
                        {group.images.length}{' '}
                        {group.images.length === 1 ? 'photo' : 'angles'}
                      </span>
                    </label>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {group.price !== null ? (
                        <Badge variant="trust">
                          ₹{group.price.toLocaleString('en-IN')} ·{' '}
                          {group.priceSource === 'manifest'
                            ? 'Manifest'
                            : 'Filename'}
                        </Badge>
                      ) : (
                        <Badge variant="brand">
                          No Price · Needs Input
                        </Badge>
                      )}
                      {group.sku && (
                        <Badge variant="subtle">{group.sku}</Badge>
                      )}
                    </div>
                  </div>

                  <div className="mt-2.5">
                    <Input
                      value={group.cleanTitleHint}
                      onChange={(e) =>
                        handleUpdateGroupTitle(group.id, e.target.value)
                      }
                      aria-label={`Product title hint for ${group.groupLabel}`}
                      placeholder="Product title hint"
                    />
                  </div>

                  {/* Image Strip with Drag & Split Controls */}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {group.images.map((img) => (
                      <div
                        key={img.sha256}
                        draggable
                        onDragStart={() =>
                          setDragImagePayload({
                            sourceGroupId: group.id,
                            sha256: img.sha256,
                          })
                        }
                        onDragEnd={() => {
                          setDragImagePayload(null);
                          setDropTargetGroupId(null);
                        }}
                        className="group relative w-24 cursor-grab overflow-hidden rounded-sm border border-hairline bg-canvas active:cursor-grabbing"
                      >
                        <img
                          src={img.previewUrl}
                          alt={img.file.name}
                          className="aspect-[4/5] w-full object-cover"
                        />

                        <button
                          type="button"
                          onClick={() => handleRemoveImage(group.id, img.sha256)}
                          aria-label={`Remove ${img.file.name}`}
                          className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-ink/80 text-surface opacity-90 hover:bg-ink"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>

                        <div className="flex items-center justify-between gap-1 border-t border-hairline bg-surface px-1.5 py-1 text-[10px] text-muted">
                          <span className="truncate font-mono">
                            {img.width}×{img.height}
                          </span>
                          {group.images.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleSplitImageToNewGroup(group.id, img.sha256)
                              }
                              title="Split into separate product card"
                              className="inline-flex items-center gap-0.5 font-medium text-brand hover:underline"
                            >
                              <Split className="h-3 w-3" aria-hidden="true" />
                              Split
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <p className="mt-2 text-[11px] text-muted">
                    Always-available default:{' '}
                    <span className="font-mono text-ink">
                      is_available=true, track_inventory=false
                    </span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
