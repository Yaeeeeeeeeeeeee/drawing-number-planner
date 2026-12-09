/** Presentation only. File operations use the original name and path. */
export function pdfFileName(name: string): string {
  return name.replace(/\.pdf$/i, '');
}

/** Only use on a rendered basename. Explicit path, copy and export actions use the original value. */
export function displayFileName(name: string | null | undefined): string {
  return (name ?? '').replace(/\.(?:pdf|ai|ait|eps|svg|png|jpe?g|webp|gif|bmp|tiff?|ico|heic|xlsx?|xlsm|csv|docx?|pptx?|txt|zip|rar|7z|msg|eml|sqlite3?|db)$/i, '');
}
