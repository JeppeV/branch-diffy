import * as path from 'node:path';
import * as vscode from 'vscode';
import { Change, UnstagedChange } from './git';
import { statusInfo } from './status';

interface BranchDecorationBaseline {
  readonly root: vscode.Uri;
  readonly baseName: string;
  readonly changes: readonly Change[];
  readonly repositoryRoots: readonly vscode.Uri[];
}

interface DecoratedFile {
  readonly uri: vscode.Uri;
  readonly status: UnstagedChange['status'];
}

const statusScheme = 'branch-diffy-status';

/** Separate path hierarchies keep native folder propagation scoped to each repository and section. */
export function changeStatusUri(root: vscode.Uri, section: 'committed' | 'unstaged', filePath: string, status?: UnstagedChange['status']): vscode.Uri {
  return vscode.Uri.from({
    scheme: statusScheme,
    path: `/${encodeURIComponent(root.toString())}/${section}/${filePath}`,
    // A deleted file and its replacement folder can coexist at the same path.
    query: status,
  });
}

/** Let VS Code apply Explorer's folder colors and change indicators to visible sidebar files. */
export class ChangedFileDecorations implements vscode.FileDecorationProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri[]>();
  readonly onDidChangeFileDecorations = this.changed.event;
  private readonly registration = vscode.window.registerFileDecorationProvider(this);
  private files = new Map<string, DecoratedFile>();

  update(files: readonly DecoratedFile[]): void {
    const next = new Map(files.map((file) => [file.uri.toString(), file]));
    if (next.size === this.files.size && [...next].every(([key, file]) => this.files.get(key)?.status === file.status)) {
      return;
    }
    const affected = new Map([...this.files, ...next]);
    this.files = next;
    // Prime collapsed folders too, and clear inherited colors for removed/filtered files.
    this.changed.fire([...affected.values()].map((file) => file.uri));
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    const file = uri.scheme === statusScheme ? this.files.get(uri.toString()) : undefined;
    if (!file) {
      return undefined;
    }
    const info = statusInfo[file.status];
    return {
      badge: file.status,
      tooltip: info.label,
      color: new vscode.ThemeColor(info.color),
      propagate: file.status !== 'D',
    };
  }

  dispose(): void {
    this.files.clear();
    this.registration.dispose();
    this.changed.dispose();
  }
}

function fileKey(uri: vscode.Uri): string {
  const key = path.normalize(uri.fsPath);
  return process.platform === 'win32' ? key.toLowerCase() : key;
}

/** Decorates working files and their parent folders like native Git changes. */
export class BranchFileDecorations implements vscode.FileDecorationProvider, vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri[] | undefined>();
  readonly onDidChangeFileDecorations = this.changed.event;
  private readonly registration = vscode.window.registerFileDecorationProvider(this);
  private baseline: BranchDecorationBaseline | undefined;
  private files = new Map<string, DecoratedFile>();

  constructor(private enabled: boolean) {}

  setEnabled(enabled: boolean): void {
    if (enabled !== this.enabled) {
      this.enabled = enabled;
      this.changed.fire([...this.files.values()].map((file) => file.uri));
    }
  }

  prepare(root: vscode.Uri, baseName: string): void {
    if (this.baseline && (this.baseline.root.toString() !== root.toString() || this.baseline.baseName !== baseName)) {
      this.update(undefined);
    }
  }

  update(baseline: BranchDecorationBaseline | undefined): void {
    const files = new Map<string, DecoratedFile>();
    if (baseline) {
      const nestedRoots = baseline.repositoryRoots.filter((root) => root.scheme === 'file').filter((root) => {
        const relative = path.relative(baseline.root.fsPath, root.fsPath);
        return relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
      }).map(fileKey);
      for (const change of baseline.changes) {
        const uri = vscode.Uri.joinPath(baseline.root, ...change.path.split('/'));
        const key = fileKey(uri);
        if (!nestedRoots.some((root) => key === root || key.startsWith(`${root}${path.sep}`))) {
          files.set(key, { uri, status: change.status });
        }
      }
    }
    this.baseline = baseline;
    if (files.size !== this.files.size || [...files].some(([key, file]) => this.files.get(key)?.status !== file.status)) {
      const affected = new Map([...this.files, ...files]);
      this.files = files;
      if (this.enabled) {
        // Explicit resources let VS Code propagate into folders whose children were never revealed.
        // Include removed files so their inherited folder decorations are cleared as well.
        this.changed.fire([...affected.values()].map((file) => file.uri));
      }
    }
  }

  provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (!this.enabled || uri.scheme !== 'file') {
      return undefined;
    }
    const file = this.files.get(fileKey(uri));
    if (!file) {
      return undefined;
    }
    const { status } = file;
    const info = statusInfo[status];
    return {
      badge: status,
      color: new vscode.ThemeColor(info.color),
      tooltip: `${info.label} between the merge base with the comparison branch and HEAD`,
      propagate: status !== 'D',
    };
  }

  dispose(): void {
    this.enabled = false;
    this.files.clear();
    this.registration.dispose();
    this.changed.dispose();
  }
}
