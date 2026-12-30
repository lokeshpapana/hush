/** Explain a single-use legacy fill failure without hiding verified partial progress. */
export function legacyAutofillFailure(result?: {filled?: number; error?: string}, runtimeError?: string): string {
  const count = typeof result?.filled === "number" && result.filled > 0 ? result.filled : 0;
  return (count ? `Filled ${count} field${count === 1 ? "" : "s"} before stopping. ` : "") +
    (result?.error || runtimeError || "Auto-fill failed") + " Review the page and extract fresh suggestions before retrying.";
}
