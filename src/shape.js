// Compute the fan-out band and max depth from the seed review and the corpus
// size (SPEC.md "Graph shape"). Only `null` values in the existing config shape
// are filled; a value the owner already set is kept.

export function median(nums) {
  const sorted = [...nums].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function computeShape(existing, { citedCounts = [], nPapers = 0, nRoots = 0 } = {}) {
  // Fan-out band from the median papers cited per lowest-level problem.
  const counts = citedCounts.filter((c) => Number.isFinite(c) && c > 0);
  const med = median(counts);
  let F;
  let fanMin;
  let fanMax;
  if (med && med > 0) {
    F = med;
    fanMin = Math.max(2, Math.round(F / 2));
    fanMax = Math.round(1.5 * F);
  } else {
    // No usable estimate: default band 3 to 12, and F = 8 for the depth estimate.
    F = 8;
    fanMin = 3;
    fanMax = 12;
  }

  // Depth: ceil(log_F(N / R)) open levels under each root, plus two. Defaults to
  // 5 when there is no corpus to estimate N from.
  let maxDepth = 5;
  if (nPapers > 0 && nRoots > 0 && F > 1) {
    const levels = Math.max(1, Math.ceil(Math.log(nPapers / nRoots) / Math.log(F)));
    maxDepth = levels + 2;
  }

  return {
    fan_out_min: existing.fan_out_min ?? fanMin,
    fan_out_max: existing.fan_out_max ?? fanMax,
    max_depth: existing.max_depth ?? maxDepth
  };
}
