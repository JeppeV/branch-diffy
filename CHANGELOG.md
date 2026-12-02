# Changelog

## Unreleased

## 0.2.0 - 2026-12-02

- Use native Explorer-style folder arrows and inherited change colors/indicators in the folder tree, without explicit folder icons.
- Toggle changed files between a flat list and a collapsible folder tree, with the layout remembered per workspace.
- Default File Filters to the minimum pane height and give Changed Files the remaining sidebar space.
- Show visible/total file counts in each changed-file section while a file filter is active.
- Place live **files to include** and **files to exclude** text fields above the changed-file list, with inline pattern validation.
- Add workspace-persisted include/exclude glob filters for both changed-file sections, with Search-style patterns such as `*.md` and comma-separated lists.
- Use PR-style merge-base comparisons for committed changes, diffs, and branch markers, excluding changes made only on the comparison branch.

## 0.1.0

Initial release.

- Browse committed changes between a selected local or remote-tracking branch and `HEAD`.
- Open working files and byte-preserving committed diffs, including additions, deletions, and renames.
- Browse unstaged and untracked files separately, with live index-to-working-copy diffs.
- Show native branch gutter markers alongside built-in Git markers, keeping local edits separate.
- Toggle branch markers and Explorer status decorations from the sidebar, status bar, or Command Palette.
- Remember comparison branches per repository and marker enablement per workspace.

### Known limitations

- On VS Code 1.95.3, native gutter markers classify committed new files as modified rather than added. Sidebar and Explorer status badges and committed diffs remain correct.
- Expensive text comparisons yield to native Git markers. Virtual workspaces and VS Code for the Web are not supported.
