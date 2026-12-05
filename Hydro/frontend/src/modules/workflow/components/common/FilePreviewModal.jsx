import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  GitCompareArrows,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { fileApi } from '../../services/fileApi.js';
import { FILE_SCAN_STATUS_BADGES } from '../../constants/tasks.js';
import { Button } from './Button.jsx';
import { StatusBadge } from './StatusBadge.jsx';
import { Alert } from './Alert.jsx';
import { LoadingSpinner } from './LoadingSpinner.jsx';
import {
  detectPreviewKind,
  formatBytes,
  formatDateTime,
  formatPersonName,
  parseCsvRows,
} from '../../utils/fileHelpers.js';

function PreviewKindIcon({ kind }) {
  if (kind === 'image') return <ImageIcon className="h-4 w-4 text-slate-600" />;
  if (kind === 'csv' || kind === 'office') {
    return <FileSpreadsheet className="h-4 w-4 text-slate-600" />;
  }
  return <FileText className="h-4 w-4 text-slate-600" />;
}

/**
 * Lightweight inline file preview modal backed by signed MinIO download URLs.
 * Supports images, PDFs, CSV tables, text/JSON, and clean download/analysis fallback for spreadsheets.
 */
export function FilePreviewModal({
  isOpen,
  onClose,
  taskId,
  fileItem,
  version,
  isManager = false,
  comparisonId = null,
  resolveDownloadUrl = null,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const previewMeta = useMemo(
    () => detectPreviewKind(version?.originalFilename, version?.mimeType),
    [version?.originalFilename, version?.mimeType]
  );

  const canResolveDefault = Boolean(taskId && fileItem?.id && version?.id);
  const urlQuery = useQuery({
    queryKey: ['file-preview-url', taskId || 'custom', fileItem?.id || 'item', version?.id || 'ver'],
    queryFn: () =>
      resolveDownloadUrl
        ? resolveDownloadUrl()
        : fileApi.getVersionDownloadUrl(taskId, fileItem.id, version.id),
    enabled: Boolean(isOpen && (resolveDownloadUrl || canResolveDefault)),
    staleTime: 60_000,
  });

  const downloadUrl = urlQuery.data?.downloadUrl || null;
  const needsTextFetch = previewMeta.kind === 'csv' || previewMeta.kind === 'text';

  const textQuery = useQuery({
    queryKey: ['file-preview-text', taskId, fileItem?.id, version?.id, previewMeta.kind],
    queryFn: async () => {
      const response = await fetch(downloadUrl);
      if (!response.ok) {
        throw new Error(`Unable to load file preview (${response.status})`);
      }
      return response.text();
    },
    enabled: Boolean(isOpen && downloadUrl && needsTextFetch),
    retry: 1,
    staleTime: 60_000,
  });

  const csvData = useMemo(() => {
    if (previewMeta.kind !== 'csv' || !textQuery.data) return null;
    return parseCsvRows(textQuery.data, 150);
  }, [previewMeta.kind, textQuery.data]);

  const formattedText = useMemo(() => {
    if (previewMeta.kind !== 'text' || !textQuery.data) return '';
    if (version?.originalFilename?.toLowerCase().endsWith('.json')) {
      try {
        return JSON.stringify(JSON.parse(textQuery.data), null, 2);
      } catch {
        return textQuery.data;
      }
    }
    return textQuery.data;
  }, [previewMeta.kind, textQuery.data, version?.originalFilename]);

  if (!isOpen || !fileItem || !version) return null;

  const scanMeta = FILE_SCAN_STATUS_BADGES[version.scanStatus] || {
    label: version.scanStatus || 'Uploaded',
    variant: 'neutral',
  };
  const showManagerAnalysisLink = Boolean(isManager && comparisonId);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${version.originalFilename}`}
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white">
              <PreviewKindIcon kind={previewMeta.kind} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-slate-900">
                  {version.originalFilename || fileItem.title}
                </h2>
                {version.versionNumber && (
                  <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">
                    v{version.versionNumber}
                  </span>
                )}
                <StatusBadge label={scanMeta.label} variant={scanMeta.variant} />
              </div>
              <p className="mt-0.5 text-xs text-slate-500">
                {previewMeta.label} • {formatBytes(version.fileSize)} • Uploaded{' '}
                {formatDateTime(version.uploadedAt)}
                {version.uploader ? ` by ${formatPersonName(version.uploader)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {showManagerAnalysisLink && (
              <Link
                to={`/workflow/tasks/${taskId}/analysis/${comparisonId}`}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-xs transition hover:bg-slate-100"
              >
                <GitCompareArrows className="h-3.5 w-3.5 text-slate-600" />
                Open Visual Analysis
              </Link>
            )}

            {downloadUrl && (
              <a
                href={downloadUrl}
                target="_blank"
                rel="noreferrer"
                download={version.originalFilename}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-slate-900"
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 overflow-y-auto bg-slate-100/60 p-5">
          {urlQuery.isLoading && <LoadingSpinner label="Preparing secure file preview..." />}

          {urlQuery.isError && (
            <Alert variant="error" title="Could not load file URL">
              {urlQuery.error?.response?.data?.message ||
                urlQuery.error?.message ||
                'Signed download link could not be generated.'}
            </Alert>
          )}

          {!urlQuery.isLoading && !urlQuery.isError && downloadUrl && (
            <>
              {previewMeta.kind === 'image' && (
                <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-4">
                  <img
                    src={downloadUrl}
                    alt={version.originalFilename}
                    className="max-h-[65vh] w-auto rounded-lg object-contain"
                  />
                </div>
              )}

              {previewMeta.kind === 'pdf' && (
                <div className="space-y-2">
                  <iframe
                    src={downloadUrl}
                    title={version.originalFilename}
                    className="h-[66vh] w-full rounded-xl border border-slate-200 bg-white"
                  />
                  <div className="flex justify-end">
                    <a
                      href={downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Open PDF in new browser tab
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              )}

              {previewMeta.kind === 'csv' && (
                <>
                  {textQuery.isLoading && <LoadingSpinner label="Parsing CSV rows..." />}
                  {textQuery.isError && (
                    <Alert variant="warning" title="Inline CSV preview unavailable">
                      {textQuery.error?.message || 'Download the CSV file to view all rows locally.'}
                    </Alert>
                  )}
                  {csvData && (
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
                      <div className="max-h-[62vh] overflow-auto">
                        <table className="min-w-full border-collapse text-left text-xs">
                          <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
                            <tr>
                              <th className="border-b border-r border-slate-200 px-3 py-2 font-semibold text-slate-500">
                                #
                              </th>
                              {(csvData.rows[0] || []).map((header, idx) => (
                                <th
                                  key={idx}
                                  className="border-b border-r border-slate-200 px-3 py-2 font-semibold whitespace-nowrap"
                                >
                                  {header || `Column ${idx + 1}`}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 text-slate-700">
                            {csvData.rows.slice(1).map((cells, rIdx) => (
                              <tr key={rIdx} className="hover:bg-slate-50/80">
                                <td className="border-r border-slate-200 bg-slate-50/70 px-3 py-1.5 font-mono text-[11px] text-slate-400">
                                  {rIdx + 2}
                                </td>
                                {cells.map((value, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className="border-r border-slate-100 px-3 py-1.5 whitespace-nowrap"
                                  >
                                    {value || '—'}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {csvData.truncated && (
                        <div className="border-t border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                          Showing first 150 rows. Use Download to inspect the full spreadsheet.
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}

              {previewMeta.kind === 'text' && (
                <>
                  {textQuery.isLoading && <LoadingSpinner label="Reading document content..." />}
                  {textQuery.isError && (
                    <Alert variant="warning" title="Inline text preview unavailable">
                      {textQuery.error?.message || 'Use Download to view this file locally.'}
                    </Alert>
                  )}
                  {!textQuery.isLoading && !textQuery.isError && (
                    <pre className="max-h-[64vh] overflow-auto rounded-xl border border-slate-200 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
                      {formattedText || '(Empty file)'}
                    </pre>
                  )}
                </>
              )}

              {(previewMeta.kind === 'office' || previewMeta.kind === 'other') && (
                <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-6 text-center shadow-xs">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                    <PreviewKindIcon kind={previewMeta.kind} />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {version.originalFilename}
                  </h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {previewMeta.label} • {formatBytes(version.fileSize)}
                  </p>

                  {version.changeDescription && (
                    <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs text-slate-700">
                      <span className="font-semibold text-slate-800">Version note: </span>
                      {version.changeDescription}
                    </div>
                  )}

                  <p className="mt-4 text-xs leading-relaxed text-slate-500">
                    Browser inline rendering is unavailable for binary Office packages. Download to
                    open locally
                    {showManagerAnalysisLink
                      ? ', or inspect cell-by-cell worksheet shifts directly in Visual Analysis.'
                      : '.'}
                  </p>

                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                    <a
                      href={downloadUrl}
                      target="_blank"
                      rel="noreferrer"
                      download={version.originalFilename}
                      className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-slate-900"
                    >
                      <Download className="h-4 w-4" />
                      Download {previewMeta.label}
                    </a>
                    {showManagerAnalysisLink && (
                      <Link
                        to={`/workflow/tasks/${taskId}/analysis/${comparisonId}`}
                        onClick={onClose}
                      >
                        <Button variant="secondary" size="md">
                          <GitCompareArrows className="h-4 w-4" />
                          Open Sheet Analysis
                        </Button>
                      </Link>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
