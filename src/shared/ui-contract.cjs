// Repository-local compact UI contract. Keep values aligned with peer plugins.
const panelHeader = "flex h-8 shrink-0 items-center gap-2 px-2"
const panelTitle = "min-w-0 flex-1 truncate text-[12px] font-medium text-v2-text-text-base"
const sectionHeading = "pb-1 text-[10px] uppercase tracking-wide text-v2-text-text-faint"
const interactiveRow =
  "flex h-8 w-full items-center gap-2 rounded-[6px] px-2 text-left hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus"
const iconButton =
  "flex size-8 shrink-0 items-center justify-center rounded-[6px] text-v2-icon-icon-muted hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus"
const searchField =
  "h-7 min-w-0 flex-1 rounded-[6px] border border-v2-border-border-base bg-v2-overlay-simple-overlay-hover px-2 font-mono text-[11px] text-v2-text-text-base placeholder:text-v2-text-text-faint focus-visible:outline focus-visible:outline-2 focus-visible:outline-v2-border-border-focus"

module.exports = { panelHeader, panelTitle, sectionHeading, interactiveRow, iconButton, searchField }
