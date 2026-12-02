// Run with the test runner's Node (22+), which provides a built-in WebSocket client.
// The extension host cannot inspect the workbench DOM through the public VS Code API.
async function evaluate(target, expression, filters) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  const contexts = [];
  let nextId = 0;
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => { pending.delete(id); reject(new Error(`${method} timed out`)); }, 5000);
    pending.set(id, (message) => {
      clearTimeout(timeout);
      const error = message.error ?? message.result?.exceptionDetails;
      error ? reject(new Error(JSON.stringify(error))) : resolve(message.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.executionContextCreated') {
      contexts.push(message.params.context);
    }
    const complete = pending.get(message.id);
    if (complete) { pending.delete(message.id); complete(message); }
  });
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Workbench debugger connection timed out')), 5000);
      const finish = (error) => { clearTimeout(timeout); error ? reject(error) : resolve(); };
      socket.addEventListener('error', () => finish(new Error('Workbench debugger connection failed')), { once: true });
      socket.addEventListener('open', () => finish(), { once: true });
    });
    let contextId;
    if (filters) {
      await request('Runtime.enable', {});
      for (const context of contexts.filter((context) => context.auxData?.isDefault)) {
        const probe = await request('Runtime.evaluate', {
          expression: 'typeof document !== "undefined" && !!document.getElementById("include")',
          contextId: context.id, returnByValue: true,
        });
        if (probe.result?.value) { contextId = context.id; break; }
      }
      if (contextId === undefined) { return undefined; }
    }
    const result = await request('Runtime.evaluate', { expression, contextId, returnByValue: true });
    return result.result?.value;
  } finally {
    socket.close();
  }
}

async function main() {
  const [port, expression, frame] = process.argv.slice(2);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
  const filters = frame === 'filters';
  const candidates = targets.filter((target) => (target.type === 'page' && target.url.includes('workbench'))
    || (filters && target.url.startsWith('vscode-webview:')));
  if (!candidates.length) { throw new Error('VS Code workbench debugger target not found'); }
  for (const target of candidates) {
    const result = await evaluate(target, expression, filters);
    if (result !== undefined) { console.log(JSON.stringify(result)); return; }
  }
  console.log('null');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
