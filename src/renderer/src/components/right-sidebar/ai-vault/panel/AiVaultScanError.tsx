export function AiVaultScanError({ error }: { error: string }) {
  return (
    <div className="border-b border-sidebar-border px-3 py-2 text-xs text-destructive wrap-anywhere">
      {error}
    </div>
  )
}
