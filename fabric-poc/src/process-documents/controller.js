// One worker and one temporary download per independent run. No persistence.
const maxInputBytes = 384 * 1024 * 1024;
const processingTimeoutMs = 180000;

export function createDocumentRun({
  createWorker,
  onProgress,
  onComplete,
  onError,
  onDiagnostic = () => {},
  timeoutMs = processingTimeoutMs,
}) {
  let worker,
    timer,
    active = false,
    generation = 0;
  function dispose() {
    generation++;
    active = false;
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
  }
  return {
    start(file, generateDiagnostics = false) {
      if (active) throw Error('A processing run is already active.');
      if (!file || !file.name.toLowerCase().endsWith('.zip')) throw Error('Choose one ZIP file.');
      if (file.size > maxInputBytes) throw Error('The ZIP exceeds the 384 MiB input limit.');
      active = true;
      const ticket = ++generation;
      try {
        worker = createWorker();
        timer = setTimeout(() => {
          dispose();
          onError('Processing exceeded the 3-minute limit. Temporary documents were released.');
        }, timeoutMs);
        worker.onerror = () => {
          if (!active || ticket !== generation) return;
          dispose();
          onError(
            'Browser processing stopped. Temporary documents were released. Try a smaller batch.',
          );
        };
        worker.onmessageerror = worker.onerror;
        worker.onmessage = ({ data }) => {
          if (!active || ticket !== generation) return;
          if (data.type === 'diagnostic') onDiagnostic(data.text);
          if (data.type === 'progress') onProgress(data.progress);
          if (data.type === 'complete') {
            dispose();
            onComplete(data);
          }
          if (data.type === 'error') {
            dispose();
            onError(data.message);
          }
        };
        worker.postMessage({ file, generateDiagnostics });
      } catch (error) {
        dispose();
        throw error;
      }
    },
    dispose,
  };
}
