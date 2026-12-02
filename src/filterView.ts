import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { createFileFilter, FileFilters } from './fileFilters';

/** A compact input view above the native changed-file tree. */
export class FileFiltersView implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private listeners: vscode.Disposable[] = [];
  private ready = false;
  private pendingFocus: keyof FileFilters | undefined;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly filters: FileFilters,
    private readonly onChange: (filter: keyof FileFilters, value: string) => Promise<void>,
  ) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.listeners.forEach((listener) => listener.dispose());
    this.view = view;
    this.ready = false;
    const media = vscode.Uri.joinPath(this.extensionUri, 'media');
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    this.listeners = [
      view.webview.onDidReceiveMessage(async (message: unknown) => {
        if (this.view !== view || !message || typeof message !== 'object' || !('type' in message)) {
          return;
        }
        if (message.type === 'ready') {
          this.ready = true;
          this.update();
          return;
        }
        if (message.type !== 'change' || !('filter' in message) || !('value' in message)
          || (message.filter !== 'include' && message.filter !== 'exclude') || typeof message.value !== 'string') {
          return;
        }
        const { filter, value } = message;
        let error: string | undefined;
        try {
          createFileFilter({ ...this.filters, [filter]: value.trim() });
          await this.onChange(filter, value.trim());
        } catch (reason) {
          error = reason instanceof Error ? reason.message : String(reason);
        }
        if (this.view === view) {
          void view.webview.postMessage({ type: 'validation', filter, value, error });
        }
      }),
      view.onDidDispose(() => {
        if (this.view === view) {
          this.view = undefined;
          this.ready = false;
        }
      }),
    ];
    const nonce = randomBytes(16).toString('hex');
    const script = view.webview.asWebviewUri(vscode.Uri.joinPath(media, 'fileFilters.js'));
    const style = view.webview.asWebviewUri(vscode.Uri.joinPath(media, 'fileFilters.css'));
    view.webview.html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${view.webview.cspSource}; script-src 'nonce-${nonce}';">
  <link rel="stylesheet" href="${style}">
</head>
<body>
  <div class="filter">
    <label for="include">files to include</label>
    <input id="include" type="text" placeholder="e.g. *.ts, src/**" maxlength="4096" spellcheck="false" autocomplete="off" aria-describedby="include-error">
    <div id="include-error" class="error" role="alert" hidden></div>
  </div>
  <div class="filter">
    <label for="exclude">files to exclude</label>
    <input id="exclude" type="text" placeholder="e.g. *.md, **/generated/**" maxlength="4096" spellcheck="false" autocomplete="off" aria-describedby="exclude-error">
    <div id="exclude-error" class="error" role="alert" hidden></div>
  </div>
  <script nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }

  update(): void {
    if (this.ready && this.view) {
      void this.view.webview.postMessage({ type: 'state', ...this.filters, focus: this.pendingFocus });
      this.pendingFocus = undefined;
    }
  }

  async focus(filter: keyof FileFilters = 'include'): Promise<void> {
    this.pendingFocus = filter;
    await vscode.commands.executeCommand('branchDiffy.filters.focus');
    if (this.ready && this.view) {
      void this.view.webview.postMessage({ type: 'focus', filter });
      this.pendingFocus = undefined;
    }
  }

  dispose(): void {
    this.listeners.forEach((listener) => listener.dispose());
    this.view = undefined;
    this.ready = false;
  }
}
