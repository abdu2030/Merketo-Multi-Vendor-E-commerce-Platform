import { Notice } from "@/components/ui/states";

/** What came of saving or loading settings. */
export function SettingsNotice({ done, error, onLoad, state }: { done: string; error: string; onLoad: () => void; state: "DONE" | "OUTDATED" | "SAVING" | null }) {
  if (error) {
    return (
      <Notice className="mt-6">
        {error}{" "}
        {state === "OUTDATED" ? (
          <button className="link" onClick={onLoad} type="button">
            Load them again
          </button>
        ) : null}
      </Notice>
    );
  }

  return state === "DONE" ? (
    <Notice className="mt-6" tone="good">
      {done}
    </Notice>
  ) : null;
}
