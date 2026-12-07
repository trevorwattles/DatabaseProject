// Shared shape for server actions used with <ActionForm>.
import { DomainError } from "@/server/context";

export type ActionState = { error?: string; ok?: string; key?: number } | undefined;

/** Run an action body; DomainErrors become a message for the form. */
export async function runAction(fn: () => Promise<string | void>): Promise<ActionState> {
  try {
    const ok = await fn();
    return { ok: ok ?? "Saved", key: Date.now() };
  } catch (err) {
    if (err instanceof DomainError) return { error: err.message, key: Date.now() };
    // Constraint violations from Postgres: show the gist, not a stack trace.
    const cause = (err as { cause?: { message?: string } })?.cause?.message;
    const message = cause ?? (err as Error)?.message ?? "Something went wrong";
    if (/unique|duplicate/i.test(message)) return { error: "That already exists", key: Date.now() };
    throw err;
  }
}

export const str = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
export const optStr = (form: FormData, name: string) => str(form, name) || undefined;
