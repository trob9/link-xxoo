// Background refresh path: once an hour, sync any platform connection older
// than 12 hours (which also renews tokens close to expiry). Runs only in the
// Node server, only when token encryption is configured, and never blocks
// startup. Owners can also press "Sync now" on the dashboard.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const g = globalThis as { __platformSyncTimer?: NodeJS.Timeout };
  if (g.__platformSyncTimer) return;

  const tick = async () => {
    try {
      const { syncDue } = await import("@/lib/platforms/service");
      await syncDue();
    } catch {
      console.error("platform background sync failed");
    }
  };
  g.__platformSyncTimer = setInterval(tick, 60 * 60 * 1000);
  g.__platformSyncTimer.unref();
  setTimeout(tick, 60 * 1000).unref(); // first pass a minute after start
}
