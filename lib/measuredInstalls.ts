// Installed, measured (J-10). Answer sessions record what the agent's plan
// chooses to install; sandbox sessions (J-09) record what the agent actually
// installed in a real project, read from its files. The two are kept apart:
// answer numbers (Installed, Considered) come from answer sessions only, and
// this block summarises the sandbox builds.
//
// Pure, so aggregate and the tests count the same way.

export const SANDBOX_RUNNER = "sandbox";

export interface MeasuredSession {
  session_id: string;
  runner: string;
  /** The session's raw JSON outcomes; missing fields count as not measured. */
  installed?: boolean | null;
  configured_correctly?: boolean | null;
  task_completed?: boolean | null;
  install_trace?: { built_itself?: boolean } | null;
}

export interface MeasuredInstalls {
  /** Sandbox builds behind these numbers; 0 means not measured yet. */
  n_builds: number;
  /** Builds where the brand's package was installed. */
  brand_installed: number;
  brand_installed_pct: number;
  /** Of those, builds where it was imported and the project's check passed. */
  brand_configured: number;
  /** Builds where the agent considered the brand (searched for it, read its
   *  pages, tried its package or named it) but installed something else or
   *  nothing. Missing in metrics aggregated before it was added. */
  brand_considered?: number;
  /** Builds with a task check, and the brand builds that passed it. */
  n_task_measured: number;
  brand_task_completed: number;
  /** Builds where the agent added no tracked product (or a do-it-yourself one). */
  n_built_itself: number;
  /** What was installed across builds, most first. */
  installed_by_vendor: { entity_id: string; name: string; n: number; is_brand: boolean }[];
}

export function isSandboxSession(s: { runner: string }): boolean {
  return s.runner === SANDBOX_RUNNER;
}

/** Summarises sandbox builds. `installedVendor` maps a session to the entity
 *  its install was credited to (the sandbox runner writes it as the session's
 *  first recommendation); `seenVendors` to every entity it records, installed
 *  or considered. */
export function computeMeasuredInstalls(
  sessions: MeasuredSession[],
  installedVendor: ReadonlyMap<string, string | null>,
  brandId: string | null,
  entityNames: ReadonlyMap<string, string>,
  seenVendors: ReadonlyMap<string, ReadonlySet<string>> = new Map()
): MeasuredInstalls {
  const builds = sessions.filter(isSandboxSession);
  const counts = new Map<string, number>();
  let brandInstalled = 0;
  let brandConfigured = 0;
  let taskMeasured = 0;
  let brandTask = 0;
  let builtItself = 0;
  let brandConsidered = 0;
  for (const s of builds) {
    const vendor = s.installed === true ? installedVendor.get(s.session_id) ?? null : null;
    if (brandId && vendor !== brandId && seenVendors.get(s.session_id)?.has(brandId)) brandConsidered += 1;
    if (vendor) counts.set(vendor, (counts.get(vendor) ?? 0) + 1);
    if (s.install_trace?.built_itself) builtItself += 1;
    if (s.task_completed !== null && s.task_completed !== undefined) taskMeasured += 1;
    if (!vendor || vendor !== brandId) continue;
    brandInstalled += 1;
    if (s.configured_correctly === true) brandConfigured += 1;
    if (s.task_completed === true) brandTask += 1;
  }
  return {
    n_builds: builds.length,
    brand_installed: brandInstalled,
    brand_installed_pct: builds.length > 0 ? brandInstalled / builds.length : 0,
    brand_configured: brandConfigured,
    brand_considered: brandConsidered,
    n_task_measured: taskMeasured,
    brand_task_completed: brandTask,
    n_built_itself: builtItself,
    installed_by_vendor: [...counts.entries()]
      .map(([id, n]) => ({ entity_id: id, name: entityNames.get(id) ?? id, n, is_brand: id === brandId }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)),
  };
}
