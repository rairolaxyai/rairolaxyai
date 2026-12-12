// Runs attempts one after another, but does not wait for a slow one: if an attempt has not finished
// after `delayMs` (or fails at once) the next starts. First success wins; the rest are aborted.
async function hedged(tasks, { delayMs = 6000, maxParallel = 2 } = {}) {
  if (!tasks.length) throw new Error("no attempts");
  return new Promise((resolve, reject) => {
    const controllers = [];
    const errors = [];
    let next = 0;
    let running = 0;
    let settled = false;
    let timer = null;

    const finishIfDone = () => {
      if (!settled && running === 0 && next >= tasks.length) {
        settled = true;
        clearTimeout(timer);
        const err = new Error(`${errors.length} attempts failed`);
        err.errors = errors;
        reject(err);
      }
    };

    const launch = () => {
      if (settled || next >= tasks.length || running >= maxParallel) return;
      const index = next++;
      const controller = new AbortController();
      controllers.push(controller);
      running++;
      clearTimeout(timer);
      timer = setTimeout(launch, delayMs);
      Promise.resolve()
        .then(() => tasks[index](controller.signal))
        .then((value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          controllers.forEach((c, i) => i !== controllers.indexOf(controller) && c.abort());
          resolve(value);
        })
        .catch((error) => {
          running--;
          if (settled) return;
          errors.push(error);
          if (next < tasks.length) launch(); // failed: do not wait, start the next one now
          finishIfDone();
        });
    };

    launch();
  });
}

module.exports = { hedged };
