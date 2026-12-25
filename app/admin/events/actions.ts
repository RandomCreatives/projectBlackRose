"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isSignedIn } from "@/lib/auth";
import {
  createWeekEvent,
  deleteWeekEvent,
  setLegacyCardVisibility,
  updateWeekEvent,
} from "@/lib/week-events-store";
import { eventFormValues, legacyCards, validateWeekEvent, type EventFormState } from "@/lib/week-events";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function requireAdmin() {
  if (!(await isSignedIn())) redirect("/admin/login");
}

function revalidateEvents(id?: string) {
  revalidatePath("/admin/events");
  if (id) revalidatePath(`/admin/events/${id}/edit`);
  revalidatePath("/week");
}

export async function addEvent(_previous: EventFormState, form: FormData): Promise<EventFormState> {
  await requireAdmin();
  const values = eventFormValues(form);
  const result = validateWeekEvent(values, { rejectFinished: true });
  if (!result.ok) return { error: result.error, values };
  try {
    await createWeekEvent(result.value);
  } catch (error) {
    console.error("[week-events] Unable to add event", error);
    return { error: "The event could not be saved. Please try again or contact the site administrator.", values };
  }
  revalidateEvents();
  redirect("/admin/events?notice=added#your-events");
}

export async function saveEvent(_previous: EventFormState, form: FormData): Promise<EventFormState> {
  await requireAdmin();
  const values = eventFormValues(form);
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id)) return { error: "This event could not be found. Return to the event list and try again.", values };
  const result = validateWeekEvent(values);
  if (!result.ok) return { error: result.error, values };
  let saved = false;
  try {
    saved = await updateWeekEvent(id, result.value);
  } catch (error) {
    console.error("[week-events] Unable to update event", error);
    return { error: "The event could not be saved. Please try again or contact the site administrator.", values };
  }
  if (!saved) return { error: "This event no longer exists. Return to the event list and try again.", values };
  revalidateEvents(id);
  redirect(`/admin/events?notice=saved#event-${id}`);
}

function targetVisibility(form: FormData): boolean | null {
  const value = form.get("is_visible");
  return value === "true" ? true : value === "false" ? false : null;
}

export async function toggleEvent(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  const visible = targetVisibility(form);
  if (!UUID.test(id) || visible === null) redirect("/admin/events?err=change");
  let changed = false;
  try {
    changed = await updateWeekEvent(id, { is_visible: visible });
  } catch (error) {
    console.error("[week-events] Unable to change visibility", error);
  }
  if (!changed) redirect("/admin/events?err=change#your-events");
  revalidateEvents(id);
  redirect(`/admin/events?notice=${visible ? "on" : "off"}#event-${id}`);
}

export async function removeEvent(form: FormData) {
  await requireAdmin();
  const id = String(form.get("id") ?? "");
  if (!UUID.test(id)) redirect("/admin/events?err=change");
  let removed = false;
  try {
    removed = await deleteWeekEvent(id);
  } catch (error) {
    console.error("[week-events] Unable to delete event", error);
  }
  if (!removed) redirect("/admin/events?err=change#your-events");
  revalidateEvents(id);
  redirect("/admin/events?notice=deleted#your-events");
}

export async function toggleExistingCard(form: FormData) {
  await requireAdmin();
  const key = String(form.get("key") ?? "");
  const visible = targetVisibility(form);
  if (!legacyCards.some((card) => card.key === key) || visible === null) redirect("/admin/events?err=change");
  let changed = false;
  try {
    changed = await setLegacyCardVisibility(key, visible);
  } catch (error) {
    console.error("[week-events] Unable to change existing card", error);
  }
  if (!changed) redirect("/admin/events?err=change#existing-cards");
  revalidateEvents();
  redirect(`/admin/events?notice=${visible ? "on" : "off"}#existing-cards`);
}
