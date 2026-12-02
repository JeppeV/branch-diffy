// This script runs only in the filter webview, not in the extension host.
(() => {
  const vscode = acquireVsCodeApi();
  const inputs = ['include', 'exclude'].map((filter) => document.getElementById(filter));
  const validate = (input, message) => {
    const error = document.getElementById(`${input.id}-error`);
    error.textContent = message || '';
    error.hidden = !message;
    input.setAttribute('aria-invalid', String(!!message));
  };
  const focus = (filter) => {
    const input = inputs.find((input) => input.id === filter);
    if (input) {
      input.focus();
      input.select();
    }
  };
  for (const input of inputs) {
    input.addEventListener('input', () => {
      vscode.postMessage({ type: 'change', filter: input.id, value: input.value });
    });
  }
  window.addEventListener('message', ({ data }) => {
    if (data.type === 'state') {
      for (const input of inputs) {
        input.value = data[input.id];
        validate(input);
      }
      focus(data.focus);
    } else if (data.type === 'focus') {
      focus(data.filter);
    } else if (data.type === 'validation') {
      const input = inputs.find((input) => input.id === data.filter);
      // An older validation must not overwrite feedback for newer typing.
      if (input && input.value === data.value) {
        validate(input, data.error);
      }
    }
  });
  vscode.postMessage({ type: 'ready' });
})();
