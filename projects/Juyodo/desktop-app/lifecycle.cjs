// One lifecycle belongs to the primary Electron main process, never to a renderer.
function createLifecycle({ resolveProject, createLauncher, loadDashboard }) {
  let launcher, startup, shutdown, cleanup;
  let closing = false;
  let cleanupRequired = false;

  function cleanOwnedWork() {
    if (!cleanupRequired || !launcher) return Promise.resolve();
    if (!cleanup) cleanup = Promise.resolve().then(() => launcher.stop());
    return cleanup;
  }

  function start() {
    if (startup) return startup;
    if (closing) return Promise.reject(Error('Emma is already closing.'));
    startup = Promise.resolve().then(async () => {
      const project = resolveProject(); // Must succeed before constructing a process client.
      launcher = createLauncher(project);
      cleanupRequired = true; // A failed start can have created session-tagged children.
      const result = await launcher.start();
      cleanupRequired = result.serverStarted || result.botStarted;
      if (!closing) await loadDashboard(result.browserUrl);
      return result;
    }).catch(async error => {
      try { await cleanOwnedWork(); } catch (cleanupError) {
        throw new AggregateError([error, cleanupError], 'Emma startup failed and scoped cleanup could not finish. See the launcher logs.');
      }
      throw error;
    });
    return startup;
  }

  function stop() {
    closing = true;
    if (!shutdown) shutdown = (async () => {
      try { await startup; } catch { /* Startup already reports its own failure. */ }
      await cleanOwnedWork();
    })();
    return shutdown;
  }

  return { start, stop };
}

module.exports = { createLifecycle };
