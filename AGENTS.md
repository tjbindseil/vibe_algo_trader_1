# AGENTS.md

## Formatting rule

All changes made by agents must ultimately use the **Prettier scripts** defined in `package.json`:

- `npm run format`   → runs `prettier --write '**/*.{ts,tsx,json}'` and applies formatting to tracked source files.
- `npm run format:check` → runs `prettier --check '**/*.{ts,tsx,json}'` and fails (non-zero exit) if any file is not already formatted.

### Why this matters

Keeping every commit through the Prettier scripts guarantees that the codebase never drifts out of the formatting state enforced by Prettier. If an agent makes a change without running one of these scripts, the resulting diff may contain unintended whitespace or style differences. Always run the appropriate script before saving or pushing the modified file.

## Suggested workflow

1. Edit the file in your preferred editor.
2. Run `npm run format` (or `npm run format:check` to verify).
3. Confirm the output looks correct.
4. Commit only after the script has been executed.

This ensures all agent-generated code stays consistently formatted.
