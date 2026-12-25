import "server-only";
import {
  localCreateWeekEvent,
  localDeleteWeekEvent,
  localReadPublicWeekEvents,
  localReadWeekEvents,
  localSetLegacyCardVisibility,
  localUpdateWeekEvent,
} from "./local-store";
import { insert, removeReturning, select, storageMode, update } from "./supabase";
import {
  isStoredWeekEvent,
  legacyCards,
  type LegacyCardSetting,
  type WeekEvent,
  type WeekEventInput,
} from "./week-events";

export type WeekEventsData =
  | { available: true; events: WeekEvent[]; legacy: LegacyCardSetting[] }
  | { available: false; events: []; legacy: [] };

function settingsComplete(rows: LegacyCardSetting[]): boolean {
  return legacyCards.every(({ key }) =>
    rows.filter((row) => row.card_key === key && typeof row.is_visible === "boolean").length === 1,
  );
}

/** PostgREST has a row limit. Page by UUID so old records cannot hide newer ones. */
async function selectAllEvents(visibleOnly: boolean): Promise<WeekEvent[]> {
  const events: WeekEvent[] = [];
  let after: string | undefined;
  const limit = 250;
  for (;;) {
    const page: WeekEvent[] = await select<WeekEvent>("week_events", {
      select: "*",
      order: "id.asc",
      limit: String(limit),
      ...(visibleOnly ? { is_visible: "eq.true" } : {}),
      ...(after ? { id: `gt.${after}` } : {}),
    });
    if (page.length === 0) break;
    events.push(...page);
    const last = page[page.length - 1]?.id;
    if (!last || (after && last <= after)) throw new Error("Could not page through events");
    // Keep going even after a short page: a deployment can set a lower
    // PostgREST row limit than the limit requested above.
    after = last;
  }
  return events;
}

/**
 * Do not fall back to the old hard-coded cards on a database error: doing so
 * would put cards that staff switched off back on the public site.
 */
export async function getWeekEvents(forAdmin = false): Promise<WeekEventsData> {
  if (storageMode === "none") return { available: false, events: [], legacy: [] };
  try {
    const data = storageMode === "local"
      ? await (forAdmin ? localReadWeekEvents() : localReadPublicWeekEvents())
      : await (async () => {
          const [events, legacy] = await Promise.all([
            selectAllEvents(!forAdmin),
            select<LegacyCardSetting>("week_card_settings", { select: "card_key,is_visible" }),
          ]);
          return { events, legacy };
        })();
    if (!settingsComplete(data.legacy) || !data.events.every(isStoredWeekEvent) ||
        new Set(data.events.map((event) => event.id)).size !== data.events.length) {
      throw new Error("Events or existing-card settings are incomplete");
    }
    return {
      available: true,
      events: forAdmin ? data.events : data.events.filter((event) => event.is_visible),
      legacy: data.legacy,
    };
  } catch (error) {
    console.error("[week-events] Unable to load events", error);
    return { available: false, events: [], legacy: [] };
  }
}

export async function createWeekEvent(input: WeekEventInput): Promise<void> {
  if (storageMode === "local") { await localCreateWeekEvent(input); return; }
  if (storageMode === "supabase") { await insert("week_events", input); return; }
  throw new Error("Event storage is not configured");
}

export async function updateWeekEvent(id: string, patch: Partial<WeekEventInput>): Promise<boolean> {
  if (storageMode === "local") return Boolean(await localUpdateWeekEvent(id, patch));
  if (storageMode === "supabase") return (await update<WeekEvent>("week_events", { id: `eq.${id}` }, patch)).length === 1;
  throw new Error("Event storage is not configured");
}

export async function deleteWeekEvent(id: string): Promise<boolean> {
  if (storageMode === "local") return localDeleteWeekEvent(id);
  if (storageMode === "supabase") return (await removeReturning<WeekEvent>("week_events", { id: `eq.${id}` })).length === 1;
  throw new Error("Event storage is not configured");
}

export async function setLegacyCardVisibility(key: string, visible: boolean): Promise<boolean> {
  if (storageMode === "local") return localSetLegacyCardVisibility(key, visible);
  if (storageMode === "supabase") {
    return (await update<LegacyCardSetting>("week_card_settings", { card_key: `eq.${key}` }, { is_visible: visible })).length === 1;
  }
  throw new Error("Event storage is not configured");
}
